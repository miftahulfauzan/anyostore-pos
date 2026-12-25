import crypto from 'node:crypto';
import path from 'node:path';
import {
  buildSellerAuthUrl,
  createTikTokShopClient,
  exchangeCodeForToken,
  refreshAccessToken,
} from './tiktok-api.js';
import { loadTokenState, saveTokenState } from './tiktok-token-store.js';
import { createTikTokSyncService } from './tiktok-sync.js';

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function isPlaceholder(value) {
  return !value || /^isi_/i.test(value) || value === 'TEST_PARTNER_KEY';
}

function clampInt(raw, fallback, min, max) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export async function createTikTokService({
  env = process.env,
  dataDir,
  appOrigin,
  json,
  readJsonBody,
  hasSameOrigin,
  fetchImpl = fetch,
}) {
  const tokenFilePath = env.TIKTOK_SHOP_TOKEN_FILE || path.join(dataDir, 'tiktok-tokens.enc');
  const encryptionKey = env.TIKTOK_SHOP_TOKEN_ENCRYPTION_KEY || '';
  const tokenStore = { filePath: tokenFilePath, encryptionKey };
  let tokenState = { activeShopId: '', sellers: {} };
  let tokenStoreReady = false;
  if (!isPlaceholder(encryptionKey)) {
    tokenState = await loadTokenState(tokenStore);
    tokenStoreReady = true;
  }
  const oauthCookieName = 'tiktok_oauth_nonce';
  const stateSecret = env.TIKTOK_SHOP_SESSION_SECRET || env.SHOPEE_SESSION_SECRET || '';
  const syncService = createTikTokSyncService({ dataDir, fetchImpl });

  function missingConfig() {
    const missing = [];
    if (isPlaceholder(env.TIKTOK_SHOP_APP_KEY)) missing.push('TIKTOK_SHOP_APP_KEY');
    if (isPlaceholder(env.TIKTOK_SHOP_APP_SECRET)) missing.push('TIKTOK_SHOP_APP_SECRET');
    if (isPlaceholder(env.TIKTOK_SHOP_SERVICE_ID)) missing.push('TIKTOK_SHOP_SERVICE_ID');
    if (!tokenStoreReady) missing.push('TIKTOK_SHOP_TOKEN_ENCRYPTION_KEY');
    return missing;
  }

  function configReady() {
    return missingConfig().length === 0;
  }

  function createOAuthState() {
    const nonce = crypto.randomBytes(32).toString('base64url');
    const payload = Buffer.from(JSON.stringify({
      serviceId: String(env.TIKTOK_SHOP_SERVICE_ID || ''),
      issuedAt: Date.now(),
      nonce,
    })).toString('base64url');
    const signature = crypto.createHmac('sha256', stateSecret).update(payload).digest('base64url');
    return { state: `${payload}.${signature}`, nonce };
  }

  function readCookie(req, name) {
    const entry = (req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
    if (!entry) return '';
    try { return decodeURIComponent(entry.slice(name.length + 1)); }
    catch { return ''; }
  }

  function verifyOAuthState(state, nonceCookie) {
    if (!state || !stateSecret) return false;
    const parts = state.split('.');
    if (parts.length !== 2) return false;
    const [payload, encodedSignature] = parts;
    const suppliedSignature = Buffer.from(encodedSignature, 'base64url');
    const expectedSignature = crypto.createHmac('sha256', stateSecret).update(payload).digest();
    if (suppliedSignature.length !== expectedSignature.length || !crypto.timingSafeEqual(suppliedSignature, expectedSignature)) return false;
    try {
      const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      const age = Date.now() - Number(data.issuedAt);
      const nonceOk = !nonceCookie || data.nonce === nonceCookie;
      return data.serviceId === String(env.TIKTOK_SHOP_SERVICE_ID || '')
        && nonceOk
        && Number.isFinite(age)
        && age >= -60_000
        && age <= 15 * 60_000;
    } catch {
      return false;
    }
  }

  function oauthCookieHeader(value, maxAge = 600) {
    const secure = appOrigin.startsWith('https://') ? '; Secure' : '';
    return `${oauthCookieName}=${encodeURIComponent(value)}; Path=/api/tiktok/auth/callback; HttpOnly${secure}; SameSite=Lax; Max-Age=${maxAge}`;
  }

  function clearOAuthCookie(res) {
    const secure = appOrigin.startsWith('https://') ? '; Secure' : '';
    res.setHeader('set-cookie', `${oauthCookieName}=; Path=/api/tiktok/auth/callback; HttpOnly${secure}; SameSite=Lax; Max-Age=0`);
  }

  function allShops() {
    const shops = [];
    for (const seller of Object.values(tokenState.sellers || {})) {
      for (const shop of seller.shops || []) {
        shops.push({ ...shop, sellerOpenId: seller.openId, sellerName: seller.sellerName || '' });
      }
    }
    return shops;
  }

  function shopListPayload() {
    return allShops().map((shop) => ({
      id: shop.id,
      name: shop.name,
      cipher: shop.cipher,
      region: shop.region,
      sellerType: shop.sellerType,
      code: shop.code,
      sellerOpenId: shop.sellerOpenId,
      sellerName: shop.sellerName,
      active: shop.id === tokenState.activeShopId,
    }));
  }

  function findShopContext(shopId = tokenState.activeShopId) {
    for (const seller of Object.values(tokenState.sellers || {})) {
      const shop = (seller.shops || []).find((entry) => entry.id === shopId);
      if (shop) return { seller, shop };
    }
    return null;
  }

  function setActiveFallbackShop() {
    if (findShopContext(tokenState.activeShopId)) return;
    tokenState.activeShopId = allShops()[0]?.id || '';
  }

  async function persistState() {
    if (!tokenStoreReady) throw httpError(503, 'TIKTOK_SHOP_TOKEN_ENCRYPTION_KEY belum diatur.');
    await saveTokenState({ ...tokenStore, state: tokenState });
  }

  async function ensureFreshSeller(seller) {
    if (!seller?.accessToken) throw httpError(400, 'Belum ada toko TikTok Shop terhubung.');
    const now = Date.now();
    if (Number(seller.accessTokenExpiresAt) && now >= Number(seller.accessTokenExpiresAt) - 5 * 60_000) {
      if (!seller.refreshToken || (Number(seller.refreshTokenExpiresAt) && now >= Number(seller.refreshTokenExpiresAt))) {
        throw httpError(401, 'Token TikTok Shop kedaluwarsa. Hubungkan ulang toko.');
      }
      const refreshed = await refreshAccessToken({
        appKey: env.TIKTOK_SHOP_APP_KEY,
        appSecret: env.TIKTOK_SHOP_APP_SECRET,
        refreshToken: seller.refreshToken,
        authBase: env.TIKTOK_SHOP_AUTH_BASE || undefined,
        fetchImpl,
      });
      seller.accessToken = refreshed.access_token;
      seller.refreshToken = refreshed.refresh_token || seller.refreshToken;
      seller.accessTokenExpiresAt = Number(refreshed.access_token_expire_in || 0) * 1000;
      seller.refreshTokenExpiresAt = Number(refreshed.refresh_token_expire_in || 0) * 1000;
      await persistState();
    }
    return seller;
  }

  async function activeContext() {
    const context = findShopContext();
    if (!context) throw httpError(400, 'Belum ada toko TikTok Shop terhubung.');
    const seller = await ensureFreshSeller(context.seller);
    return { seller, shop: context.shop };
  }

  async function activeClient() {
    const { seller, shop } = await activeContext();
    return {
      seller,
      shop,
      client: createTikTokShopClient({
        appKey: env.TIKTOK_SHOP_APP_KEY,
        appSecret: env.TIKTOK_SHOP_APP_SECRET,
        accessToken: seller.accessToken,
        shopCipher: shop?.cipher || '',
        apiBase: env.TIKTOK_SHOP_API_BASE || undefined,
        fetchImpl,
      }),
    };
  }

  function parsePeriodRange(url, { defaultDays = 7, startParam = 'start_date', endParam = 'end_date' } = {}) {
    const nowSec = Math.floor(Date.now() / 1000);
    const fromParam = url.searchParams.get(startParam);
    const toParam = url.searchParams.get(endParam);
    if (/^\d{4}-\d{2}-\d{2}$/.test(fromParam || '') && /^\d{4}-\d{2}-\d{2}$/.test(toParam || '')) {
      const fromSec = Math.floor(new Date(`${fromParam}T00:00:00+07:00`).getTime() / 1000);
      const toSec = Math.floor(new Date(`${toParam}T00:00:00+07:00`).getTime() / 1000) + 24 * 60 * 60;
      if (Number.isFinite(fromSec) && Number.isFinite(toSec) && toSec > fromSec) return { fromSec, toSec };
    }
    const days = clampInt(url.searchParams.get('days') || defaultDays, defaultDays, 1, 90);
    const todayWib = new Date(nowSec * 1000 + 7 * 3600_000).toISOString().slice(0, 10);
    const startOfTodaySec = Math.floor(new Date(`${todayWib}T00:00:00+07:00`).getTime() / 1000);
    return { fromSec: startOfTodaySec - (days - 1) * 24 * 60 * 60, toSec: nowSec + 1 };
  }

  async function handleCallback(req, res, url) {
    const errorParam = url.searchParams.get('error');
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state') || '';
    const nonceCookie = readCookie(req, oauthCookieName);
    clearOAuthCookie(res);
    if (errorParam || !code || code === 'null') {
      return redirect(res, `${appOrigin}/#tiktok?error=${encodeURIComponent(errorParam || 'no_code')}`);
    }
    if (!verifyOAuthState(state, nonceCookie)) {
      console.warn(`[tiktok-oauth] invalid state (cookie=${nonceCookie ? 'yes' : 'no'})`);
      return redirect(res, `${appOrigin}/#tiktok?error=invalid_state`);
    }
    if (!configReady()) {
      return redirect(res, `${appOrigin}/#tiktok?error=not_configured`);
    }
    const tokenData = await exchangeCodeForToken({
      appKey: env.TIKTOK_SHOP_APP_KEY,
      appSecret: env.TIKTOK_SHOP_APP_SECRET,
      authCode: code,
      authBase: env.TIKTOK_SHOP_AUTH_BASE || undefined,
      fetchImpl,
    });
    const accessToken = tokenData.access_token;
    const shopClient = createTikTokShopClient({
      appKey: env.TIKTOK_SHOP_APP_KEY,
      appSecret: env.TIKTOK_SHOP_APP_SECRET,
      accessToken,
      apiBase: env.TIKTOK_SHOP_API_BASE || undefined,
      fetchImpl,
    });
    let shopsPayload;
    try {
      shopsPayload = await shopClient.getAuthorizedShops();
    } catch (error) {
      const scopes = Array.isArray(tokenData.granted_scopes) ? tokenData.granted_scopes.join(', ') : '';
      console.error(`[tiktok-oauth] getAuthorizedShops failed: ${error.message} | granted_scopes=${scopes || 'none'}`);
      throw error;
    }
    const shops = (shopsPayload?.data?.shops || []).map((shop) => ({
      id: String(shop.id || ''),
      name: shop.name || '',
      cipher: shop.cipher || '',
      region: shop.region || '',
      sellerType: shop.seller_type || '',
      code: shop.code || '',
    })).filter((shop) => shop.id);
    const openId = String(tokenData.open_id || `seller_${Date.now()}`);
    tokenState.sellers[openId] = {
      openId,
      sellerName: tokenData.seller_name || '',
      region: tokenData.seller_base_region || '',
      userType: Number(tokenData.user_type || 0),
      accessToken,
      refreshToken: tokenData.refresh_token || '',
      accessTokenExpiresAt: Number(tokenData.access_token_expire_in || 0) * 1000,
      refreshTokenExpiresAt: Number(tokenData.refresh_token_expire_in || 0) * 1000,
      grantedScopes: Array.isArray(tokenData.granted_scopes) ? tokenData.granted_scopes : [],
      connectedAt: Date.now(),
      shops,
    };
    if (!findShopContext(tokenState.activeShopId) && shops[0]) tokenState.activeShopId = shops[0].id;
    setActiveFallbackShop();
    await persistState();
    console.log(`[tiktok-oauth] connected seller=${tokenData.seller_name || openId} shops=${shops.length}`);
    return redirect(res, `${appOrigin}/#tiktok?connected=1`);
  }

  function redirect(res, location, headers = {}) {
    res.writeHead(302, { location, 'cache-control': 'no-store', ...headers });
    res.end();
  }

  async function handlePublicRoute(req, res, url) {
    if (url.pathname !== '/api/tiktok/auth/callback') return false;
    if (req.method !== 'GET') {
      json(res, 405, { error: 'Metode tidak diizinkan.' });
      return true;
    }
    try {
      await handleCallback(req, res, url);
    } catch (error) {
      console.error(`[tiktok-oauth] callback failed: ${error.message || error}`);
      const message = encodeURIComponent(error.message || 'callback_error');
      redirect(res, `${appOrigin}/#tiktok?error=${message}`);
    }
    return true;
  }

  async function handleRoute(req, res, url, { session, writeAudit = async () => {} }) {
    if (!url.pathname.startsWith('/api/tiktok/')) return false;

    if (url.pathname === '/api/tiktok/status') {
      if (req.method !== 'GET') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
      const context = findShopContext();
      const shops = shopListPayload();
      json(res, 200, {
        configured: configReady(),
        missing: missingConfig(),
        connected: shops.length > 0,
        activeShopId: tokenState.activeShopId || '',
        shops,
        redirectUrl: `${appOrigin}/api/tiktok/auth/callback`,
        connectUrl: `${appOrigin}/api/tiktok/auth/start`,
        sellerName: context?.seller.sellerName || '',
        tokenExpiresAt: context?.seller.accessTokenExpiresAt || 0,
      });
      return true;
    }

    if (url.pathname === '/api/tiktok/auth/start') {
      if (req.method !== 'GET') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
      if (!configReady()) {
        redirect(res, `${appOrigin}/#tiktok?error=not_configured`);
        return true;
      }
      const { state, nonce } = createOAuthState();
      const target = buildSellerAuthUrl({
        serviceId: env.TIKTOK_SHOP_SERVICE_ID,
        state,
        authorizeBase: env.TIKTOK_SHOP_AUTHORIZE_BASE || undefined,
      });
      redirect(res, target, { 'set-cookie': oauthCookieHeader(nonce) });
      return true;
    }

    if (url.pathname === '/api/tiktok/auth/disconnect') {
      if (req.method !== 'POST') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
      if (!hasSameOrigin(req)) { json(res, 403, { error: 'Permintaan tidak diizinkan.' }); return true; }
      const body = await readJsonBody(req).catch(() => ({}));
      const openId = String(body.openId || body.open_id || '').trim();
      if (openId) delete tokenState.sellers[openId];
      else tokenState.sellers = {};
      setActiveFallbackShop();
      await persistState();
      await writeAudit('tiktok.disconnect', openId || 'semua toko', {});
      json(res, 200, { ok: true, activeShopId: tokenState.activeShopId || '', shops: shopListPayload() });
      return true;
    }

    if (url.pathname === '/api/tiktok/shops') {
      if (req.method !== 'GET') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
      json(res, 200, { activeShopId: tokenState.activeShopId || '', shops: shopListPayload() });
      return true;
    }

    if (url.pathname === '/api/tiktok/shops/select') {
      if (req.method !== 'POST') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
      if (!hasSameOrigin(req)) { json(res, 403, { error: 'Permintaan tidak diizinkan.' }); return true; }
      const body = await readJsonBody(req);
      const shopId = String(body.shopId || body.shop_id || '').trim();
      if (!allShops().some((shop) => shop.id === shopId)) { json(res, 400, { error: 'Toko tidak ditemukan.' }); return true; }
      tokenState.activeShopId = shopId;
      await persistState();
      await writeAudit('tiktok.shop.select', shopId, { by: session?.username || '' });
      json(res, 200, { ok: true, activeShopId: shopId, shops: shopListPayload() });
      return true;
    }

    try {
      if (url.pathname === '/api/tiktok/pos/status') {
        if (req.method !== 'GET') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
        json(res, 200, await syncService.getStatus());
        return true;
      }

      if (url.pathname === '/api/tiktok/pos/preview') {
        if (req.method !== 'POST') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
        if (!hasSameOrigin(req)) { json(res, 403, { error: 'Permintaan tidak diizinkan.' }); return true; }
        const body = await readJsonBody(req);
        const { client } = await activeClient();
        const result = await syncService.preview({
          posUrl: body.posUrl || body.pos_url || 'https://anyostore.id',
          email: body.email,
          password: body.password,
          client,
        });
        await writeAudit('tiktok.pos.preview', `${result.matched}/${result.scanned} produk cocok`, { matched: result.matched, unmatched: result.unmatched });
        json(res, 200, result);
        return true;
      }

      if (url.pathname === '/api/tiktok/pos/sync') {
        if (req.method !== 'POST') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
        if (!hasSameOrigin(req)) { json(res, 403, { error: 'Permintaan tidak diizinkan.' }); return true; }
        const body = await readJsonBody(req);
        const { client } = await activeClient();
        const result = await syncService.sync({
          posUrl: body.posUrl || body.pos_url || 'https://anyostore.id',
          email: body.email,
          password: body.password,
          client,
          options: { price: body.price !== false, stock: body.stock !== false },
        });
        await writeAudit('tiktok.pos.sync', `${result.matched}/${result.scanned} produk cocok`, {
          matched: result.matched,
          unmatched: result.unmatched,
          priceUpdated: result.priceUpdated,
          stockUpdated: result.stockUpdated,
          errorCount: result.errorCount,
        });
        json(res, 200, result);
        return true;
      }

      if (url.pathname === '/api/tiktok/pos/orders/preview' || url.pathname === '/api/tiktok/pos/orders/sync') {
        if (req.method !== 'POST') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
        if (!hasSameOrigin(req)) { json(res, 403, { error: 'Permintaan tidak diizinkan.' }); return true; }
        const body = await readJsonBody(req);
        const { client } = await activeClient();
        const params = {
          posUrl: body.posUrl || body.pos_url || 'https://anyostore.id',
          email: body.email,
          password: body.password,
          client,
          warehouseId: body.warehouseId ?? body.warehouse_id,
          startDate: body.startDate || body.start_date,
          endDate: body.endDate || body.end_date,
        };
        if (url.pathname === '/api/tiktok/pos/orders/preview') {
          const result = await syncService.previewOrders(params);
          await writeAudit('tiktok.pos.orders.preview', `${result.ready}/${result.scannedOrders} order siap`, { ready: result.ready, skipped: result.skipped });
          json(res, 200, result);
          return true;
        }
        const result = await syncService.syncOrders(params);
        await writeAudit('tiktok.pos.orders.sync', `${result.imported} order diimpor`, {
          imported: result.imported, existing: result.existing, failed: result.failed, skipped: result.skipped,
        });
        json(res, 200, result);
        return true;
      }

      if (url.pathname === '/api/tiktok/pos/returns/preview' || url.pathname === '/api/tiktok/pos/returns/sync') {
        if (req.method !== 'POST') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
        if (!hasSameOrigin(req)) { json(res, 403, { error: 'Permintaan tidak diizinkan.' }); return true; }
        const body = await readJsonBody(req);
        const { client } = await activeClient();
        const params = {
          posUrl: body.posUrl || body.pos_url || 'https://anyostore.id',
          email: body.email,
          password: body.password,
          client,
          startDate: body.startDate || body.start_date,
          endDate: body.endDate || body.end_date,
        };
        if (url.pathname === '/api/tiktok/pos/returns/preview') {
          const result = await syncService.previewReturns(params);
          await writeAudit('tiktok.pos.returns.preview', `${result.ready}/${result.scannedReturns} retur siap`, { ready: result.ready, skipped: result.skipped });
          json(res, 200, result);
          return true;
        }
        const result = await syncService.syncReturns(params);
        await writeAudit('tiktok.pos.returns.sync', `${result.imported} retur diimpor`, {
          imported: result.imported, existing: result.existing, failed: result.failed, skipped: result.skipped,
        });
        json(res, 200, result);
        return true;
      }

      if (url.pathname === '/api/tiktok/shop/overview') {
        if (req.method !== 'GET') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
        const { client, seller, shop } = await activeClient();
        const { fromSec, toSec } = parsePeriodRange(url, { defaultDays: 7 });
        const [ordersPayload, productsPayload] = await Promise.all([
          client.searchOrders({
            pageSize: clampInt(url.searchParams.get('page_size'), 50, 1, 100),
            sortField: 'create_time',
            sortOrder: 'DESC',
            filters: { create_time_ge: fromSec, create_time_lt: toSec },
          }),
          client.searchProducts({ pageSize: clampInt(url.searchParams.get('product_page_size'), 50, 1, 100), filters: { status: 'ALL' } }),
        ]);
        json(res, 200, {
          shop,
          sellerName: seller.sellerName || '',
          period: { fromSec, toSec },
          orders: ordersPayload?.data || {},
          products: productsPayload?.data || {},
          fetchedAt: new Date().toISOString(),
        });
        return true;
      }

      if (url.pathname === '/api/tiktok/orders/list') {
        if (req.method !== 'GET') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
        const { client } = await activeClient();
        const { fromSec, toSec } = parsePeriodRange(url, { defaultDays: 7 });
        const status = url.searchParams.get('status') || url.searchParams.get('order_status') || '';
        const pageSize = clampInt(url.searchParams.get('page_size'), 20, 1, 100);
        const pageToken = url.searchParams.get('page_token') || '';
        const sortField = url.searchParams.get('sort_field') || 'create_time';
        const sortOrder = url.searchParams.get('sort_order') || 'DESC';
        const filters = { create_time_ge: fromSec, create_time_lt: toSec };
        if (status) filters.order_status = status;
        const payload = await client.searchOrders({ pageSize, pageToken, sortField, sortOrder, filters });
        json(res, 200, { ...payload, period: { fromSec, toSec } });
        return true;
      }

      if (url.pathname === '/api/tiktok/orders/detail') {
        if (req.method !== 'GET') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
        const { client } = await activeClient();
        const raw = url.searchParams.get('ids') || url.searchParams.get('order_id') || '';
        const ids = String(raw).split(',').map((id) => id.trim()).filter(Boolean);
        if (!ids.length) { json(res, 400, { error: 'ids atau order_id wajib diisi.' }); return true; }
        json(res, 200, await client.getOrderDetail(ids));
        return true;
      }

      if (url.pathname === '/api/tiktok/products/list') {
        if (req.method !== 'GET') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
        const { client } = await activeClient();
        const pageSize = clampInt(url.searchParams.get('page_size'), 20, 1, 100);
        const pageToken = url.searchParams.get('page_token') || '';
        const status = url.searchParams.get('status') || 'ALL';
        const keyword = url.searchParams.get('keyword') || '';
        const filters = { status };
        if (keyword) filters.keyword = keyword;
        json(res, 200, await client.searchProducts({ pageSize, pageToken, filters }));
        return true;
      }

      if (url.pathname === '/api/tiktok/products/detail') {
        if (req.method !== 'GET') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
        const productId = url.searchParams.get('product_id') || '';
        if (!productId) { json(res, 400, { error: 'product_id wajib diisi.' }); return true; }
        const { client } = await activeClient();
        json(res, 200, await client.getProduct(productId, { locale: url.searchParams.get('locale') || undefined }));
        return true;
      }

      if (url.pathname === '/api/tiktok/products/stock') {
        if (req.method !== 'POST') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
        if (!hasSameOrigin(req)) { json(res, 403, { error: 'Permintaan tidak diizinkan.' }); return true; }
        const body = await readJsonBody(req);
        const { client } = await activeClient();
        json(res, 200, await client.updateInventory(body.productId || body.product_id, body.skus));
        await writeAudit('tiktok.product.stock', String(body.productId || body.product_id || ''), { skus: Array.isArray(body.skus) ? body.skus.length : 0 });
        return true;
      }

      if (url.pathname === '/api/tiktok/products/price') {
        if (req.method !== 'POST') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
        if (!hasSameOrigin(req)) { json(res, 403, { error: 'Permintaan tidak diizinkan.' }); return true; }
        const body = await readJsonBody(req);
        const { client } = await activeClient();
        json(res, 200, await client.updatePrice(body.productId || body.product_id, body.skus));
        await writeAudit('tiktok.product.price', String(body.productId || body.product_id || ''), { skus: Array.isArray(body.skus) ? body.skus.length : 0 });
        return true;
      }

      if (url.pathname === '/api/tiktok/returns/list') {
        if (req.method !== 'GET') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
        const { client } = await activeClient();
        const { fromSec, toSec } = parsePeriodRange(url, { defaultDays: 7 });
        const statuses = String(url.searchParams.get('status') || '').split(',').map((status) => status.trim()).filter(Boolean);
        const pageSize = clampInt(url.searchParams.get('page_size'), 20, 10, 50);
        const pageToken = url.searchParams.get('page_token') || '';
        const sortField = url.searchParams.get('sort_field') || 'create_time';
        const sortOrder = url.searchParams.get('sort_order') || 'DESC';
        const filters = { create_time_ge: fromSec, create_time_lt: toSec };
        if (statuses.length) filters.return_status = statuses;
        const payload = await client.searchReturns({ pageSize, pageToken, sortField, sortOrder, filters });
        json(res, 200, { ...payload, period: { fromSec, toSec } });
        return true;
      }

      if (url.pathname === '/api/tiktok/finance/statements') {
        if (req.method !== 'GET') { json(res, 405, { error: 'Metode tidak diizinkan.' }); return true; }
        const { client } = await activeClient();
        const { fromSec, toSec } = parsePeriodRange(url, { defaultDays: 7 });
        const pageSize = clampInt(url.searchParams.get('page_size'), 20, 1, 100);
        const pageToken = url.searchParams.get('page_token') || '';
        const paymentStatus = url.searchParams.get('payment_status') || '';
        const sortOrder = url.searchParams.get('sort_order') || 'DESC';
        const payload = await client.getStatements({
          statementTimeGe: fromSec,
          statementTimeLt: toSec,
          paymentStatus,
          pageSize,
          pageToken,
          sortOrder,
        });
        json(res, 200, { ...payload, period: { fromSec, toSec } });
        return true;
      }
    } catch (error) {
      json(res, Number(error.statusCode) || 502, { error: error.message || 'TikTok Shop API gagal.' });
      return true;
    }

    json(res, 404, { error: 'Endpoint TikTok Shop tidak ditemukan.' });
    return true;
  }

  return { handlePublicRoute, handleRoute, missingConfig, shopListPayload };
}
