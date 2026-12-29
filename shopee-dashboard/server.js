import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyDailyAdsPpn, applyAdsPpn, buildAuthUrl, createSignature, createShopeeClient, fetchActiveAdsCampaigns, fetchAdsOverview, fetchStoreOverview, getShopeeApiBase, refreshAccessToken, validateAdsEditPayload } from './src/shopee-api.js';
import { createDataStore } from './src/data-store.js';
import { createSessionAuth } from './src/session-auth.js';
import { loadTokenState, saveTokenState } from './src/token-store.js';
import { buildStoreAudit } from './src/recommendations.js';
import { evaluateUnpaidFollowup, isWithinFollowupWindow, jakartaHour } from './src/unpaid-followup.js';
import { createTikTokService } from './src/tiktok-service.js';

const root = path.dirname(fileURLToPath(import.meta.url));
try {
  const envFile = readFileSync(path.join(root, '.env'), 'utf8');
  for (const line of envFile.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
const configuredRedirectUrl = process.env.SHOPEE_REDIRECT_URL || `http://localhost:${port}`;
const redirectUrl = configuredRedirectUrl.endsWith('/api/auth/callback')
  ? configuredRedirectUrl
  : `${configuredRedirectUrl.replace(/\/$/, '')}/api/auth/callback`;
const appOrigin = new URL(redirectUrl).origin;
const tokenFilePath = process.env.SHOPEE_TOKEN_FILE || path.join(root, 'data', 'tokens.enc');
const dataDir = path.dirname(tokenFilePath);
const authFilePath = path.join(dataDir, 'dashboard-auth.json');
const tokenEncryptionKey = process.env.SHOPEE_TOKEN_ENCRYPTION_KEY;
const tokenStore = { filePath: tokenFilePath, encryptionKey: tokenEncryptionKey };
const dataStore = createDataStore(dataDir);
const tokenState = await loadTokenState(tokenStore);
const sessionAuth = await createSessionAuth({
  username: process.env.SHOPEE_DASHBOARD_USERNAME,
  password: process.env.SHOPEE_DASHBOARD_PASSWORD,
  secret: process.env.SHOPEE_SESSION_SECRET,
  authFilePath,
});
const tiktokService = await createTikTokService({
  env: process.env,
  dataDir,
  appOrigin,
  json,
  readJsonBody,
  hasSameOrigin,
});
const oauthCookieName = 'shopee_oauth_nonce';
const failedLoginAttempts = new Map();
const loginWindowMs = 15 * 60 * 1000;
const loginLimit = 5;

function json(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

async function readJsonBody(req, maxBytes = 2048) {
  if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    throw httpError(415, 'Permintaan tidak valid.');
  }
  const contentLength = Number(req.headers['content-length'] || 0);
  if (contentLength > maxBytes) {
    req.resume();
    throw httpError(413, 'Permintaan terlalu besar.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw httpError(413, 'Permintaan terlalu besar.');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || Array.isArray(body) || typeof body !== 'object') throw new Error('Invalid body');
    return body;
  } catch {
    throw httpError(400, 'Isi permintaan tidak valid.');
  }
}

function hasSameOrigin(req) {
  try { return new URL(req.headers.origin || '').origin === appOrigin; }
  catch { return false; }
}

function loginClientKey(req) {
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',')[0].trim().slice(0, 64);
}

function recentLoginAttempts(key, now = Date.now()) {
  const recent = (failedLoginAttempts.get(key) || []).filter((time) => now - time < loginWindowMs);
  if (recent.length) failedLoginAttempts.set(key, recent);
  else failedLoginAttempts.delete(key);
  return recent;
}

function pruneLoginAttempts(now = Date.now()) {
  for (const key of failedLoginAttempts.keys()) recentLoginAttempts(key, now);
  while (failedLoginAttempts.size > 1000) failedLoginAttempts.delete(failedLoginAttempts.keys().next().value);
}

function loginRetryAfter(key, now = Date.now()) {
  const attempts = recentLoginAttempts(key, now);
  return attempts.length < loginLimit ? 0 : Math.max(1, Math.ceil((attempts[0] + loginWindowMs - now) / 1000));
}

function recordFailedLogin(key) {
  pruneLoginAttempts();
  failedLoginAttempts.set(key, [...recentLoginAttempts(key), Date.now()]);
}

function isPlaceholder(value) {
  return !value || /^isi_/i.test(value) || value === 'TEST_PARTNER_KEY';
}

function configReady() {
  return !isPlaceholder(process.env.SHOPEE_PARTNER_ID) && !isPlaceholder(process.env.SHOPEE_PARTNER_KEY);
}

function createOAuthState() {
  const nonce = crypto.randomBytes(32).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ partnerId: String(process.env.SHOPEE_PARTNER_ID), issuedAt: Date.now(), nonce })).toString('base64url');
  const signature = crypto.createHmac('sha256', process.env.SHOPEE_PARTNER_KEY).update(payload).digest('base64url');
  return { state: `${payload}.${signature}`, nonce };
}

function readCookie(req, name) {
  const entry = (req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${name}=`));
  if (!entry) return '';
  try { return decodeURIComponent(entry.slice(name.length + 1)); }
  catch { return ''; }
}

function verifyOAuthState(state, nonceCookie) {
  if (!state || !nonceCookie) return false;
  const parts = state.split('.');
  if (parts.length !== 2) return false;
  const [payload, encodedSignature] = parts;
  const suppliedSignature = Buffer.from(encodedSignature, 'base64url');
  const expectedSignature = crypto.createHmac('sha256', process.env.SHOPEE_PARTNER_KEY).update(payload).digest();
  if (suppliedSignature.length !== expectedSignature.length || !crypto.timingSafeEqual(suppliedSignature, expectedSignature)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const age = Date.now() - Number(data.issuedAt);
    return data.partnerId === String(process.env.SHOPEE_PARTNER_ID)
      && data.nonce === nonceCookie
      && Number.isFinite(age)
      && age >= -60_000
      && age <= 15 * 60_000;
  } catch {
    return false;
  }
}

function clearOAuthCookie(res) {
  res.setHeader('set-cookie', `${oauthCookieName}=; Path=/api/auth/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
}

function connectedShops() {
  return Object.values(tokenState.shops || {}).map((shop) => ({
    shopId: shop.shopId,
    shopName: shop.shopName || `Toko ${shop.shopId}`,
    connectedAt: shop.connectedAt || 0,
  }));
}

function clientFor(shop) {
  return createShopeeClient({ accessToken: shop.accessToken, shopId: shop.shopId });
}

function userClientFor(shop) {
  if (!shop?.userId) throw new Error('user_id Shopee belum tersimpan. Otorisasi ulang toko lewat tombol "+ Tambah toko" agar akses Video/User API aktif.');
  return createShopeeClient({ accessToken: shop.accessToken, userId: shop.userId, authMode: 'user' });
}

async function ensureValidToken(shopId) {
  const shop = tokenState.shops?.[shopId];
  if (!shop?.accessToken || !shop?.shopId) return null;
  if (shop.expiresAt && Date.now() >= shop.expiresAt - 60_000 && shop.refreshToken) {
    const refreshed = await refreshAccessToken({
      partnerId: process.env.SHOPEE_PARTNER_ID,
      partnerKey: process.env.SHOPEE_PARTNER_KEY,
      refreshToken: shop.refreshToken,
      shopId: shop.shopId,
    });
    shop.accessToken = refreshed.access_token;
    shop.refreshToken = refreshed.refresh_token || shop.refreshToken;
    shop.expiresAt = Date.now() + Number(refreshed.expire_in || 4 * 60 * 60) * 1000;
    if (refreshed.user_id) shop.userId = String(refreshed.user_id);
    await saveTokenState({ ...tokenStore, state: tokenState });
  }
  return shop;
}

function parsePeriodRange(url) {
  const nowSec = Math.floor(Date.now() / 1000);
  const fromParam = url.searchParams.get('from');
  const toParam = url.searchParams.get('to');
  if (/^\d{4}-\d{2}-\d{2}$/.test(fromParam || '') && /^\d{4}-\d{2}-\d{2}$/.test(toParam || '')) {
    const fromSec = Math.floor(new Date(`${fromParam}T00:00:00+07:00`).getTime() / 1000);
    const toSec = Math.min(nowSec, Math.floor(new Date(`${toParam}T23:59:59+07:00`).getTime() / 1000));
    if (Number.isFinite(fromSec) && Number.isFinite(toSec) && toSec >= fromSec) {
      return { fromSec, toSec };
    }
  }
  const days = Math.min(90, Math.max(1, Number(url.searchParams.get('days') || 7) || 7));
  const todayWib = new Date(nowSec * 1000 + 7 * 3600_000).toISOString().slice(0, 10);
  const startOfTodaySec = Math.floor(new Date(`${todayWib}T00:00:00+07:00`).getTime() / 1000);
  return { fromSec: startOfTodaySec - (days - 1) * 24 * 60 * 60, toSec: nowSec };
}

function mergeOverviews(overviews, period) {
  const products = [];
  const dailyMap = new Map();
  const orders = [];
  const orderSummary = { all: 0, unpaid: 0, toShip: 0, shipped: 0, completed: 0, cancelled: 0, toReturn: 0, urgentShip: 0 };
  const finance = {
    grossRevenue: 0, prevGrossRevenue: 0, grossChangePct: null, ordersChangePct: null,
    escrowTotal: 0, escrowMissingCount: 0, commissionFee: 0, serviceFee: 0,
    sellerVoucher: 0, otherFee: 0, feeBreakdownTotal: 0, totalFees: 0, totalHpp: 0, opexTotal: 0,
    adSpend: 0, adGmv: 0, roas: 0, bepRoas: 0, acos: 0, adsStatus: 'Belum ada iklan', netProfit: 0, netMarginPct: 0,
    prevEscrowTotal: 0, prevNetProfit: 0, prevNetMarginPct: 0, prevAdSpend: 0, prevTotalHpp: 0, prevOpexTotal: 0, prevOrderCount: 0, netProfitChangePct: null,
  };
  for (const ov of overviews) {
    products.push(...(ov.products || []));
    orders.push(...(ov.orders || []));
    for (const key of Object.keys(orderSummary)) orderSummary[key] += Number(ov.orderSummary?.[key] || 0);
    for (const key of ['grossRevenue', 'prevGrossRevenue', 'escrowTotal', 'escrowMissingCount', 'commissionFee', 'serviceFee', 'sellerVoucher', 'otherFee', 'feeBreakdownTotal', 'totalFees', 'totalHpp', 'opexTotal', 'adSpend', 'adGmv', 'netProfit', 'prevEscrowTotal', 'prevNetProfit', 'prevAdSpend', 'prevTotalHpp', 'prevOpexTotal', 'prevOrderCount']) {
      finance[key] += Number(ov.finance?.[key] || 0);
    }
    for (const day of ov.dailyTrend || []) {
      const existing = dailyMap.get(day.date) || { date: day.date, orders: 0, grossRevenue: 0, escrowTotal: 0, fees: 0, hpp: 0, opex: 0, adSpend: 0, adGmv: 0, netProfit: 0 };
      for (const k of ['orders', 'grossRevenue', 'escrowTotal', 'fees', 'hpp', 'opex', 'adSpend', 'adGmv', 'netProfit']) {
        existing[k] += Number(day[k] || 0);
      }
      dailyMap.set(day.date, existing);
    }
  }
  finance.netMarginPct = finance.grossRevenue > 0 ? Number(((finance.netProfit / finance.grossRevenue) * 100).toFixed(1)) : 0;
  finance.prevNetMarginPct = finance.prevGrossRevenue > 0 ? Number(((finance.prevNetProfit / finance.prevGrossRevenue) * 100).toFixed(1)) : 0;
  finance.netProfitChangePct = finance.prevNetProfit !== 0 ? Number((((finance.netProfit - finance.prevNetProfit) / Math.abs(finance.prevNetProfit)) * 100).toFixed(1)) : null;
  finance.grossChangePct = finance.prevGrossRevenue > 0 ? Number((((finance.grossRevenue - finance.prevGrossRevenue) / finance.prevGrossRevenue) * 100).toFixed(1)) : null;
  const marginBeforeAds = finance.grossRevenue > 0 ? (finance.escrowTotal - finance.totalHpp - finance.opexTotal) / finance.grossRevenue : 0;
  finance.bepRoas = marginBeforeAds > 0 ? Number((1 / marginBeforeAds).toFixed(2)) : 0;
  finance.roas = finance.adSpend > 0 ? Number((finance.adGmv / finance.adSpend).toFixed(2)) : 0;
  finance.acos = finance.adGmv > 0 ? Number(((finance.adSpend / finance.adGmv) * 100).toFixed(1)) : 0;
  finance.adsStatus = finance.adSpend <= 0 ? 'Belum ada iklan' : (finance.bepRoas > 0 && finance.roas < finance.bepRoas ? 'Boncos (ROAS < BEP)' : 'Sehat');
  return {
    products,
    finance,
    dailyTrend: [...dailyMap.values()].sort((a, b) => a.date.localeCompare(b.date)),
    orderSummary,
    orders: orders.sort((a, b) => b.createTime - a.createTime).slice(0, 100),
    period,
    fetchedAt: new Date().toISOString(),
    source: 'shopee',
  };
}

async function generateWeeklyReport() {
  const allIds = Object.keys(tokenState.shops || {});
  if (!allIds.length) throw new Error('Toko belum terhubung.');
  const toSec = Math.floor(Date.now() / 1000);
  const fromSec = toSec - 7 * 24 * 60 * 60;
  const [hppMap, adsEntries, posStockData, opex] = await Promise.all([
    dataStore.loadHpp(), dataStore.loadAds(), dataStore.loadPosStock(), dataStore.loadOpex(),
  ]);
  const overviews = [];
  for (const id of allIds) {
    const shop = await ensureValidToken(id);
    if (!shop) continue;
    try {
      const fresh = await fetchStoreOverview(clientFor(shop), {
        fromSec, toSec, hppMap, posStockMap: posStockData.items, adsEntries, opex,
        shopId: shop.shopId, shopName: shop.shopName || `Toko ${shop.shopId}`,
      });
      overviews.push(fresh);
    } catch { /* lanjut toko lain */ }
  }
  if (!overviews.length) throw new Error('Tidak dapat mengambil data toko untuk laporan.');
  const result = overviews.length === 1 ? overviews[0] : mergeOverviews(overviews, overviews[0].period);
  const audit = buildStoreAudit({ products: result.products || [], finance: result.finance || {}, orderSummary: result.orderSummary || {} });
  let returnsCount = 0;
  let unreadChat = 0;
  try {
    const shop = await ensureValidToken(allIds[0]);
    if (shop) {
      const client = clientFor(shop);
      const [ret, chat] = await Promise.allSettled([
        client.getReturnList({ pageNo: 1, pageSize: 100 }),
        client.getChatConversations({ type: 'unread', pageSize: 50 }),
      ]);
      if (ret.status === 'fulfilled') returnsCount = (ret.value?.response?.return || ret.value?.response?.return_list || []).length;
      if (chat.status === 'fulfilled') unreadChat = (chat.value?.response?.conversations || []).reduce((sum, item) => sum + Number(item.unread_count || 0), 0);
    }
  } catch { /* opsional */ }
  const finance = result.finance || {};
  const orderSummary = result.orderSummary || {};
  const topProducts = [...(result.products || [])]
    .sort((a, b) => (Number(b.revenue || 0) - Number(a.revenue || 0)) || (Number(b.orders7d || 0) - Number(a.orders7d || 0)))
    .slice(0, 10)
    .map((p) => ({ name: p.name, orders7d: Number(p.orders7d || 0), revenue: Number(p.revenue || 0), stock: Number(p.stock || 0), hppUnit: Number(p.hppUnit || 0), estProfit: Number(p.estProfit || 0) }));
  return {
    generatedAt: new Date().toISOString(),
    period: result.period,
    summary: {
      grossRevenue: finance.grossRevenue || 0,
      netProfit: finance.netProfit || 0,
      netMarginPct: finance.netMarginPct || 0,
      prevNetProfit: finance.prevNetProfit ?? null,
      netProfitChangePct: finance.netProfitChangePct ?? null,
      orders: orderSummary.all || 0,
      completed: orderSummary.completed || 0,
      cancelled: orderSummary.cancelled || 0,
      unpaid: orderSummary.unpaid || 0,
      adSpend: finance.adSpend || 0,
      adGmv: finance.adGmv || 0,
      roas: finance.roas || 0,
      unreadChat,
      returnsCount,
    },
    topProducts,
    audit: { score: audit.score, grade: audit.grade, issues: (audit.issues || []).slice(0, 5) },
  };
}

function formatWeeklyReportText(report) {
  const s = report.summary || {};
  const nf = new Intl.NumberFormat('id-ID');
  const rp = (value) => `Rp${nf.format(Math.round(Number(value) || 0))}`;
  const lines = [
    `Laporan Mingguan Shopee (${report.period?.from || '-'} s/d ${report.period?.to || '-'})`,
    `Omzet kotor: ${rp(s.grossRevenue)}`,
    `Laba bersih: ${rp(s.netProfit)} (margin ${s.netMarginPct}%)`,
    `Order: ${s.orders} (selesai ${s.completed}, batal ${s.cancelled}, belum bayar ${s.unpaid})`,
    `Iklan: biaya ${rp(s.adSpend)}, GMV ${rp(s.adGmv)}, ROAS ${s.roas}x`,
    `Chat belum dibaca: ${s.unreadChat} | Retur: ${s.returnsCount}`,
    `Skor audit: ${report.audit?.score}/100 (${report.audit?.grade})`,
  ];
  if (report.topProducts?.length) {
    lines.push('Produk terlaris:');
    for (const p of report.topProducts.slice(0, 5)) {
      lines.push(`- ${String(p.name).slice(0, 50)}: ${p.orders7d} order, ${rp(p.revenue)}`);
    }
  }
  return lines.join('\n');
}

async function routeApi(req, res, url) {
  if (url.pathname === '/api/health') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    return json(res, 200, { ok: true, release_sha: process.env.RELEASE_SHA || 'dev' });
  }
  if (url.pathname === '/api/session') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    const session = sessionAuth.getSession(req);
    return json(res, 200, session ? { authenticated: true, username: session.username, role: session.role } : { authenticated: false });
  }
  if (url.pathname === '/api/auth/login') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    const clientKey = loginClientKey(req);
    const retryAfter = loginRetryAfter(clientKey);
    if (retryAfter) return json(res, 429, { error: 'Terlalu banyak percobaan masuk. Coba lagi nanti.' }, { 'retry-after': String(retryAfter) });
    const body = await readJsonBody(req);
    if (typeof body.username !== 'string' || typeof body.password !== 'string'
      || body.username.length > 128 || body.password.length > 1024) {
      return json(res, 400, { error: 'Username atau password tidak valid.' });
    }
    const user = sessionAuth.authenticateUser(body.username, body.password);
    if (!user) {
      recordFailedLogin(clientKey);
      return json(res, 401, { error: 'Username atau password salah.' });
    }
    failedLoginAttempts.delete(clientKey);
    return json(res, 200, { authenticated: true, username: user.username, role: user.role }, { 'set-cookie': sessionAuth.issueCookie(user.username, user.role, body.remember === true) });
  }
  if (url.pathname === '/api/auth/logout') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    return json(res, 200, { authenticated: false }, { 'set-cookie': sessionAuth.clearCookie() });
  }
  if (url.pathname === '/api/auth/callback') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    const code = url.searchParams.get('code');
    const shopId = url.searchParams.get('shop_id');
    const mainAccountId = url.searchParams.get('main_account_id');
    const state = url.searchParams.get('state');
    if (!code) return json(res, 400, { error: 'Callback Shopee tidak menyertakan parameter code.' });
    if (!shopId) {
      return json(res, 400, {
        error: mainAccountId
          ? 'Shopee mengembalikan main_account_id (akun merchant), bukan shop_id. Pilih otorisasi toko seller satuan atau gunakan akun test shop.'
          : 'Callback Shopee tidak menyertakan shop_id.',
      });
    }
    if (!verifyOAuthState(state, readCookie(req, oauthCookieName))) {
      return json(res, 400, { error: 'Sesi otorisasi tidak valid atau kedaluwarsa. Mulai ulang dari tombol Hubungkan Shopee.' });
    }
    clearOAuthCookie(res);
    const timestamp = Math.floor(Date.now() / 1000);
    const apiPath = '/api/v2/auth/token/get';
    const sign = createSignature({ partnerId: process.env.SHOPEE_PARTNER_ID, path: apiPath, timestamp, partnerKey: process.env.SHOPEE_PARTNER_KEY });
    const response = await fetch(`${getShopeeApiBase()}${apiPath}?partner_id=${encodeURIComponent(process.env.SHOPEE_PARTNER_ID)}&timestamp=${timestamp}&sign=${encodeURIComponent(sign)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, shop_id: Number(shopId), partner_id: Number(process.env.SHOPEE_PARTNER_ID) }) });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.error) {
      if (payload.error === 'error_expire') return json(res, 410, { error: 'Kode otorisasi Shopee sudah kedaluwarsa. Mulai ulang dari tombol Hubungkan Shopee.' });
      return json(res, 502, { error: 'Gagal mengambil token Shopee. Periksa konfigurasi dan coba lagi.' });
    }
    if (!payload.access_token || !payload.refresh_token) return json(res, 502, { error: 'Respons token Shopee tidak lengkap.' });
    const shopKey = String(shopId);
    let shopName = tokenState.shops?.[shopKey]?.shopName || '';
    try {
      const shopInfo = await createShopeeClient({ accessToken: payload.access_token, shopId: shopKey }).getShopInfo();
      shopName = shopInfo?.shop_name || shopInfo?.response?.shop_name || shopName;
    } catch { /* nama toko opsional jika endpoint belum diizinkan */ }
    const authorizedUserId = payload.user_id || payload.userid || tokenState.shops?.[shopKey]?.userId || '';
    tokenState.shops[shopKey] = {
      shopId: shopKey,
      shopName,
      userId: authorizedUserId ? String(authorizedUserId) : '',
      accessToken: payload.access_token,
      refreshToken: payload.refresh_token,
      expiresAt: Date.now() + Number(payload.expire_in || 4 * 60 * 60) * 1000,
      connectedAt: Date.now(),
    };
    tokenState.activeShopId = shopKey;
    await saveTokenState({ ...tokenStore, state: tokenState });
    res.writeHead(302, { location: `${appOrigin}/#overview?connected=1` });
    return res.end();
  }
  if (await tiktokService.handlePublicRoute(req, res, url)) return;

  const session = sessionAuth.getSession(req);
  if (!session) return json(res, 401, { error: 'Silakan masuk untuk melanjutkan.' });
  const isOwner = session.role === 'owner';
  async function writeAudit(action, target, detail = {}) {
    try {
      await dataStore.appendAuditLog({ actor: session.username, action, target, detail });
    } catch { /* audit log tidak boleh menggagalkan aksi utama */ }
  }
  if (await tiktokService.handleRoute(req, res, url, { session, writeAudit })) return;
  if (url.pathname === '/api/auth/change-password') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    const body = await readJsonBody(req, 4096);
    if (typeof body.currentPassword !== 'string' || typeof body.newPassword !== 'string'
      || body.currentPassword.length > 1024 || body.newPassword.length > 1024) {
      return json(res, 400, { error: 'Format password tidak valid.' });
    }
    const result = await sessionAuth.updatePassword(body.currentPassword, body.newPassword, session.username);
    if (!result.ok) return json(res, result.status, { error: result.error });
    return json(res, 200, { ok: true }, { 'set-cookie': sessionAuth.issueCookie(session.username, session.role, session.remember === true) });
  }
  if (url.pathname === '/api/status') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    const shops = connectedShops();
    return json(res, 200, {
      configured: configReady(),
      connected: shops.length > 0,
      shopId: tokenState.activeShopId || null,
      activeShopId: tokenState.activeShopId || null,
      shops,
      username: session.username,
      role: session.role,
    });
  }
  if (url.pathname === '/api/audit-log') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat melihat audit log.' });
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 100)));
    const items = await dataStore.loadAuditLog();
    return json(res, 200, { items: items.slice(-limit).reverse() });
  }
  if (url.pathname === '/api/users' || url.pathname.startsWith('/api/users/')) {
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat mengelola pengguna.' });
    if (url.pathname === '/api/users' && req.method === 'GET') {
      return json(res, 200, { users: sessionAuth.listUsers() });
    }
    if (url.pathname === '/api/users' && req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 4096);
      const result = await sessionAuth.upsertUser({ username: body.username, password: body.password, role: body.role });
      if (!result.ok) return json(res, result.status, { error: result.error });
      return json(res, 200, { users: result.users });
    }
    if (url.pathname.startsWith('/api/users/') && req.method === 'DELETE') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const target = decodeURIComponent(url.pathname.slice('/api/users/'.length));
      const result = await sessionAuth.deleteUser(target);
      if (!result.ok) return json(res, result.status, { error: result.error });
      return json(res, 200, { users: result.users });
    }
    return json(res, 405, { error: 'Metode tidak diizinkan.' });
  }
  if (url.pathname === '/api/shops') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    return json(res, 200, { activeShopId: tokenState.activeShopId || '', shops: connectedShops() });
  }
  if (url.pathname === '/api/shops/select') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    const body = await readJsonBody(req);
    const target = String(body.shopId || '');
    if (target !== 'all' && !tokenState.shops?.[target]) {
      return json(res, 404, { error: 'Toko tidak ditemukan.' });
    }
    tokenState.activeShopId = target;
    await saveTokenState({ ...tokenStore, state: tokenState });
    return json(res, 200, { activeShopId: tokenState.activeShopId });
  }
  if (url.pathname.startsWith('/api/shops/')) {
    if (req.method !== 'DELETE') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat memutus koneksi toko.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    const target = decodeURIComponent(url.pathname.slice('/api/shops/'.length));
    if (!tokenState.shops?.[target]) return json(res, 404, { error: 'Toko tidak ditemukan.' });
    delete tokenState.shops[target];
    if (tokenState.activeShopId === target) {
      tokenState.activeShopId = Object.keys(tokenState.shops)[0] || '';
    }
    await saveTokenState({ ...tokenStore, state: tokenState });
    return json(res, 200, { activeShopId: tokenState.activeShopId, shops: connectedShops() });
  }
  if (url.pathname === '/api/hpp') {
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat mengakses HPP.' });
    if (req.method === 'GET') return json(res, 200, { items: await dataStore.loadHpp() });
    if (req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 262144);
      const current = await dataStore.loadHpp();
      const merged = body.replace ? (body.items || {}) : { ...current, ...(body.items || {}) };
      const saved = await dataStore.saveHpp(merged);
      await writeAudit('hpp.save', `${Object.keys(saved).length} produk`, { items: Object.keys(body.items || {}).length });
      return json(res, 200, { items: saved });
    }
    return json(res, 405, { error: 'Metode tidak diizinkan.' });
  }
  if (url.pathname === '/api/opex') {
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat mengakses biaya operasional.' });
    if (req.method === 'GET') return json(res, 200, await dataStore.loadOpex());
    if (req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 4096);
      const saved = await dataStore.saveOpex(body);
      await writeAudit('opex.save', 'Biaya operasional', { dailyFixedCost: saved.dailyFixedCost, packingPerOrder: saved.packingPerOrder });
      return json(res, 200, saved);
    }
    return json(res, 405, { error: 'Metode tidak diizinkan.' });
  }
  if (url.pathname === '/api/ads') {
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat mengakses data iklan.' });
    if (req.method === 'GET') return json(res, 200, { entries: await dataStore.loadAds() });
    if (req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 262144);
      const current = await dataStore.loadAds();
      const incoming = Array.isArray(body.entries) ? body.entries : [body];
      const saved = await dataStore.saveAds(body.replace ? incoming : [...current, ...incoming]);
      return json(res, 200, { entries: saved });
    }
    return json(res, 405, { error: 'Metode tidak diizinkan.' });
  }
  if (url.pathname === '/api/ads/sync') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat sinkronisasi iklan.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 400, { error: 'Toko belum terhubung.' });
    const targetIds = tokenState.activeShopId === 'all' ? allIds : [tokenState.activeShopId || allIds[0]];
    const now = Date.now();
    const fmt = (ms) => {
      const d = new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
      const [y, m, day] = d.split('-');
      return `${day}-${m}-${y}`;
    };
    const startDate = fmt(now - 7 * 86400_000);
    const endDate = fmt(now);
    const synced = [];
    for (const id of targetIds) {
      const shop = await ensureValidToken(id);
      if (!shop) continue;
      try {
        const resAds = await clientFor(shop).getAdsDailyPerformance({ startDate, endDate });
        const list = resAds?.response?.records || resAds?.response || [];
        if (Array.isArray(list)) {
          for (const row of list) {
            const rawDate = String(row.date || '').trim();
            const isoDate = /^\d{2}-\d{2}-\d{4}$/.test(rawDate) ? rawDate.split('-').reverse().join('-') : rawDate;
            if (/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
              synced.push({
                shopId: shop.shopId,
                date: isoDate,
                spend: applyAdsPpn(row.expense || row.cost || 0),
                expenseIncludesPpn: true,
                gmv: Math.round(Number(row.direct_gmv || row.broad_gmv || row.gmv || 0)),
                clicks: Math.round(Number(row.clicks || 0)),
                orders: Math.round(Number(row.direct_order || row.broad_order || 0)),
              });
            }
          }
        }
      } catch (err) {
        return json(res, 502, { error: `Shopee Ads API belum aktif atau ditolak (${err.message}). Gunakan form/import CSV di bawah.` });
      }
    }
    const current = await dataStore.loadAds();
    const saved = await dataStore.saveAds([...current, ...synced]);
    await checkAndSendBoncosAdsAlert(targetIds, saved).catch(() => {});
    return json(res, 200, { synced: synced.length, entries: saved });
  }
  if (url.pathname === '/api/products/update-title') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat mengubah judul produk Shopee.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    const body = await readJsonBody(req, 4096);
    const itemId = Number(body.itemId);
    const title = String(body.title || '').trim();
    if (!Number.isFinite(itemId) || itemId <= 0) return json(res, 400, { error: 'ID produk Shopee tidak valid.' });
    if (!title || title.length > 120) return json(res, 400, { error: 'Judul produk harus 1–120 karakter.' });
    const targetShopId = String(body.shopId || tokenState.activeShopId || Object.keys(tokenState.shops || {})[0] || '');
    const shop = await ensureValidToken(targetShopId);
    if (!shop) return json(res, 400, { error: 'Toko Shopee belum terhubung atau token kedaluwarsa.' });
    try {
      const updated = await clientFor(shop).updateItemTitle({ itemId, itemName: title });
      if (updated?.error) return json(res, 502, { error: updated.message || updated.error });
      await writeAudit('product.update_title', `Item ${itemId}`, { title });
      return json(res, 200, { ok: true, itemId, title });
    } catch (err) {
      return json(res, 502, { error: `Gagal memperbarui judul di Shopee (${err.message}).` });
    }
  }
  if (url.pathname === '/api/affiliates') {
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat mengakses data affiliate.' });
    if (req.method === 'GET') {
      return json(res, 200, { entries: await dataStore.loadAffiliates() });
    }
    if (req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 65536);
      const incoming = Array.isArray(body.entries) ? body.entries : [body];
      const current = await dataStore.loadAffiliates();
      const saved = await dataStore.saveAffiliates([...current, ...incoming]);
      return json(res, 200, { entries: saved });
    }
    return json(res, 405, { error: 'Metode tidak diizinkan.' });
  }
  if (url.pathname === '/api/affiliates/sync') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat sinkronisasi affiliate.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 400, { error: 'Toko belum terhubung.' });
    const targetIds = tokenState.activeShopId === 'all' ? allIds : [tokenState.activeShopId || allIds[0]];
    const now = Date.now();
    const synced = [];
    for (const id of targetIds) {
      const shop = await ensureValidToken(id);
      if (!shop) continue;
      try {
        const shopClient = clientFor(shop);
        let latestDate = '';
        try {
          const updateInfo = await shopClient.getAmsPerformanceUpdateTime();
          latestDate = String(updateInfo?.response?.last_report_date || updateInfo?.response?.latest_data_date || '').replace(/[^0-9-]/g, '');
        } catch { /* pakai tanggal kemarin jika marker gagal */ }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(latestDate)) {
          const yesterday = new Date(now + 7 * 3600_000 - 86400_000).toISOString().slice(0, 10);
          latestDate = yesterday;
        }
        const endMs = new Date(`${latestDate}T00:00:00Z`).getTime();
        const startDate = new Date(endMs - 6 * 86400_000).toISOString().slice(0, 10);
        const endDate = latestDate;
        for (let pageNo = 1; pageNo <= 5; pageNo++) {
          const resAff = await shopClient.getAffiliatePerformance({ periodType: 'Last7d', startDate, endDate, pageNo, pageSize: 20 });
          const list = resAff?.response?.list || resAff?.response?.records || [];
          if (Array.isArray(list)) {
            for (const row of list) {
              synced.push({
                shopId: shop.shopId,
                date: endDate,
                name: String(row.affiliate_name || row.affiliate_username || row.item_name || row.name || 'Shopee Affiliate').trim(),
                orders: Math.round(Number(row.orders || row.order_count || 0)),
                gmv: Math.round(Number(row.sales || row.gmv || 0)),
                commission: Math.round(Number(row.est_commission || row.commission || row.estimated_commission || 0)),
              });
            }
          }
          if (!resAff?.response?.has_more) break;
        }
      } catch (err) {
        return json(res, 502, { error: `Shopee AMS/Affiliate API gagal (${err.message}). Pastikan aplikasi bertipe Affiliate Marketing Solution Management dan scope AMS aktif.` });
      }
    }
    const current = await dataStore.loadAffiliates();
    const saved = await dataStore.saveAffiliates([...current, ...synced]);
    return json(res, 200, { synced: synced.length, entries: saved });
  }
  if (url.pathname === '/api/videos') {
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat mengakses data Shopee Video.' });
    if (req.method === 'GET') {
      return json(res, 200, { entries: await dataStore.loadVideos() });
    }
    if (req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 65536);
      const incoming = Array.isArray(body.entries) ? body.entries : [body];
      const current = await dataStore.loadVideos();
      const saved = await dataStore.saveVideos([...current, ...incoming]);
      return json(res, 200, { entries: saved });
    }
    return json(res, 405, { error: 'Metode tidak diizinkan.' });
  }
  if (url.pathname === '/api/videos/sync') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat sinkronisasi Shopee Video.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 400, { error: 'Toko belum terhubung.' });
    const targetIds = tokenState.activeShopId === 'all' ? allIds : [tokenState.activeShopId || allIds[0]];
    const now = Date.now();
    const fmt = (ms) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
    const endDate = fmt(now - 86400_000);
    const synced = [];
    for (const id of targetIds) {
      const shop = await ensureValidToken(id);
      if (!shop) continue;
      try {
        const resVid = await userClientFor(shop).getVideoPerformanceList({ periodType: 'Last7d', endDate, pageNo: 1, pageSize: 20, orderBy: 'Views', sort: 'desc' });
        const list = resVid?.response?.list || resVid?.response?.video_list || resVid?.response || [];
        if (Array.isArray(list)) {
          for (const row of list) {
            const rawDate = row.create_time ? fmt(Number(row.create_time) * 1000) : endDate;
            synced.push({
              shopId: shop.shopId,
              videoId: String(row.video_id || row.id || ''),
              date: rawDate,
              title: String(row.caption || row.title || row.video_id || 'Video Shopee').trim(),
              views: Math.round(Number(row.views || row.view_count || 0)),
              likes: Math.round(Number(row.likes || row.like_count || 0)),
              orders: Math.round(Number(row.placed_orders || row.orders || row.order_count || 0)),
              gmv: Math.round(Number(row.placed_sales || row.gmv || row.sales || 0)),
            });
          }
        }
      } catch (err) {
        return json(res, 502, { error: `Shopee Video API gagal (${err.message}). Pastikan user_id tersimpan (otorisasi ulang) dan aplikasi bertipe Shopee Video Management.` });
      }
    }
    const current = await dataStore.loadVideos();
    const saved = await dataStore.saveVideos([...current, ...synced]);
    return json(res, 200, { synced: synced.length, entries: saved });
  }
  if (url.pathname === '/api/notifications') {
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat mengatur notifikasi.' });
    if (req.method === 'GET') {
      const cfg = await dataStore.loadNotifications();
      return json(res, 200, { enabled: cfg.enabled, hasToken: Boolean(cfg.telegramBotToken), telegramChatId: cfg.telegramChatId, dailyHourWib: cfg.dailyHourWib, lastSentDate: cfg.lastSentDate });
    }
    if (req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 4096);
      const saved = await dataStore.saveNotifications(body);
      return json(res, 200, { enabled: saved.enabled, hasToken: Boolean(saved.telegramBotToken), telegramChatId: saved.telegramChatId, dailyHourWib: saved.dailyHourWib });
    }
    return json(res, 405, { error: 'Metode tidak diizinkan.' });
  }
  if (url.pathname === '/api/notifications/test') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat mengirim uji notifikasi.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    const result = await sendDailyTelegramReport({ force: true });
    if (!result.ok) return json(res, 400, { error: result.error });
    return json(res, 200, { ok: true });
  }
  if (url.pathname === '/api/pos/preview') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat melihat preview sinkron POS.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    const body = await readJsonBody(req, 4096);
    const email = String(body.email || '').trim();
    const password = String(body.password || '');
    if (!email || !password) return json(res, 400, { error: 'Email/username dan password POS wajib diisi.' });
    let posOrigin = 'https://anyostore.id';
    if (body.posUrl) {
      let parsed;
      try { parsed = new URL(String(body.posUrl).trim()); }
      catch { return json(res, 400, { error: 'URL POS tidak valid.' }); }
      const isLocal = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
      if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) {
        return json(res, 400, { error: 'URL POS harus menggunakan HTTPS.' });
      }
      posOrigin = parsed.origin;
    }
    try {
      const loginRes = await fetch(`${posOrigin}/api/auth/login?mobile=1`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const loginPayload = await loginRes.json().catch(() => ({}));
      const token = loginPayload?.data?.accessToken;
      if (!loginRes.ok || !token) return json(res, 401, { error: loginPayload?.message || 'Login ke POS gagal.' });
      const currentHpp = await dataStore.loadHpp();
      const diffs = [];
      let scanned = 0;
      let missing = 0;
      for (let page = 1; page <= 20; page++) {
        const prodRes = await fetch(`${posOrigin}/api/products?limit=500&page=${page}`, {
          headers: { authorization: `Bearer ${token}` },
        });
        const prodPayload = await prodRes.json().catch(() => ({}));
        if (!prodRes.ok || !Array.isArray(prodPayload?.data)) return json(res, 502, { error: 'Gagal mengambil daftar produk dari POS.' });
        for (const item of prodPayload.data) {
          scanned++;
          const sku = String(item.sku || '').trim();
          const nameKey = String(item.name || '').trim().toLowerCase();
          const cost = Math.round(Number(item.cost || 0));
          if (!Number.isFinite(cost) || cost <= 0) continue;
          const currentRaw = (sku && currentHpp[sku] !== undefined) ? currentHpp[sku] : (nameKey && currentHpp[nameKey] !== undefined ? currentHpp[nameKey] : null);
          const current = currentRaw === null ? null : Number(currentRaw);
          if (current === null) missing++;
          if (current !== cost) {
            diffs.push({
              id: String(item.id || ''),
              sku,
              name: String(item.name || '').slice(0, 100),
              cost,
              currentHpp: current,
              diff: current === null ? cost : cost - current,
            });
          }
        }
        const totalPages = Number(prodPayload?.pagination?.totalPages || 1);
        if (page >= totalPages || !prodPayload.data.length) break;
      }
      diffs.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
      const posStockMeta = await dataStore.loadPosStock();
      return json(res, 200, {
        scanned,
        changed: diffs.length,
        missing,
        lastSyncedAt: posStockMeta.syncedAt || 0,
        diffs: diffs.slice(0, 150),
        truncated: diffs.length > 150,
      });
    } catch (error) {
      return json(res, 502, { error: error.message || 'Gagal mengambil preview HPP POS.' });
    }
  }
  if (url.pathname === '/api/pos/sync') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat sinkronisasi POS.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    const body = await readJsonBody(req, 4096);
    const email = String(body.email || '').trim();
    const password = String(body.password || '');
    if (!email || !password) return json(res, 400, { error: 'Email/username dan password POS wajib diisi.' });
    let posOrigin = 'https://anyostore.id';
    if (body.posUrl) {
      let parsed;
      try { parsed = new URL(String(body.posUrl).trim()); }
      catch { return json(res, 400, { error: 'URL POS tidak valid.' }); }
      const isLocal = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
      if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) {
        return json(res, 400, { error: 'URL POS harus menggunakan HTTPS.' });
      }
      posOrigin = parsed.origin;
    }
    const loginRes = await fetch(`${posOrigin}/api/auth/login?mobile=1`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const loginPayload = await loginRes.json().catch(() => ({}));
    const token = loginPayload?.data?.accessToken;
    if (!loginRes.ok || !token) {
      return json(res, 401, { error: loginPayload?.message || 'Login ke POS gagal.' });
    }
    const currentHpp = await dataStore.loadHpp();
    const posStock = {};
    let syncedProducts = 0;
    let hppUpdated = 0;
    for (let page = 1; page <= 20; page++) {
      const prodRes = await fetch(`${posOrigin}/api/products?limit=500&page=${page}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      const prodPayload = await prodRes.json().catch(() => ({}));
      if (!prodRes.ok || !Array.isArray(prodPayload?.data)) {
        return json(res, 502, { error: 'Gagal mengambil daftar produk dari POS.' });
      }
      for (const item of prodPayload.data) {
        syncedProducts++;
        const sku = String(item.sku || '').trim();
        const nameKey = String(item.name || '').trim().toLowerCase();
        const cost = Number(item.cost || 0);
        const stock = Number(item.stock ?? 0);
        if (Number.isFinite(cost) && cost > 0) {
          if (sku) currentHpp[sku] = Math.round(cost);
          if (nameKey) currentHpp[nameKey] = Math.round(cost);
          hppUpdated++;
        }
        if (Number.isFinite(stock)) {
          if (sku) posStock[sku] = Math.round(stock);
          if (nameKey) posStock[nameKey] = Math.round(stock);
        }
      }
      const totalPages = Number(prodPayload?.pagination?.totalPages || 1);
      if (page >= totalPages || !prodPayload.data.length) break;
    }
    const [savedHpp, savedStock] = await Promise.all([dataStore.saveHpp(currentHpp), dataStore.savePosStock(posStock)]);
    await writeAudit('pos.sync', `${syncedProducts} produk`, { hppUpdated });
    return json(res, 200, { syncedProducts, hppUpdated, syncedAt: savedStock.syncedAt, hppCount: Object.keys(savedHpp).length });
  }
  if (url.pathname === '/api/auth/start') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!configReady()) return json(res, 503, { error: 'Partner ID dan Partner Key Shopee belum dikonfigurasi di server.' });
    const { state, nonce } = createOAuthState();
    res.writeHead(302, {
      location: buildAuthUrl({ partnerId: process.env.SHOPEE_PARTNER_ID, redirectUrl, state }),
      'set-cookie': `${oauthCookieName}=${encodeURIComponent(nonce)}; Path=/api/auth/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=900`,
      'cache-control': 'no-store',
    });
    return res.end();
  }
  if (url.pathname === '/api/products/low-stock') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengakses cek stok.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const shop = await ensureValidToken(url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    const threshold = Math.max(0, Number(url.searchParams.get('threshold') || 10));
    try {
      const shopeeClient = clientFor(shop);
      const listRes = await shopeeClient.getItemList({ offset: 0, pageSize: 100 });
      const ids = (listRes?.response?.item || []).map((i) => i.item_id).filter(Boolean).slice(0, 50);
      const infoRes = ids.length ? await shopeeClient.getItemBaseInfo(ids) : { response: { item_list: [] } };
      const items = (infoRes?.response?.item_list || []).map((item) => {
        const stock = Number(
          item.stock_info_v2?.summary_info?.total_available_stock
          ?? item.stock_info?.[0]?.current_stock
          ?? 0
        );
        return { itemId: item.item_id, name: item.item_name, stock, hasModel: Boolean(item.has_model) };
      }).filter((item) => item.stock <= threshold).sort((a, b) => a.stock - b.stock);
      return json(res, 200, { threshold, totalScanned: ids.length, count: items.length, items });
    } catch (error) {
      return json(res, 502, { error: error.message || 'Gagal memeriksa stok menipis.' });
    }
  }
  if (url.pathname === '/api/products/snapshot') {
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat mengelola snapshot produk.' });
    if (req.method === 'GET') {
      const items = await dataStore.loadProductSnapshots();
      return json(res, 200, { items: items.slice(-30) });
    }
    if (req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 2 * 1024 * 1024).catch(() => ({}));
      try {
        const date = String(body.date || new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }));
        const saved = await dataStore.saveProductSnapshot({ date, products: body.products });
        await writeAudit('products.snapshot', date, { products: Array.isArray(body.products) ? body.products.length : 0 });
        return json(res, 200, { ok: true, date, snapshots: saved.length });
      } catch (error) {
        return json(res, 400, { error: error.message || 'Gagal menyimpan snapshot.' });
      }
    }
    return json(res, 405, { error: 'Metode tidak diizinkan.' });
  }
  if (url.pathname === '/api/products/boost/config') {
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat mengatur boost produk.' });
    if (req.method === 'GET') return json(res, 200, await dataStore.loadBoostConfig());
    if (req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 4096).catch(() => ({}));
      const current = await dataStore.loadBoostConfig();
      const saved = await dataStore.saveBoostConfig({
        enabled: body.enabled !== undefined ? body.enabled : current.enabled,
        itemIds: Array.isArray(body.itemIds) ? body.itemIds : current.itemIds,
        autoRotate: body.autoRotate !== undefined ? Boolean(body.autoRotate) : current.autoRotate,
        candidateIds: Array.isArray(body.candidateIds) ? body.candidateIds : current.candidateIds,
        rotationIndex: body.rotationIndex !== undefined ? body.rotationIndex : current.rotationIndex,
        lastRunAt: current.lastRunAt,
        lastResult: current.lastResult,
      });
      await writeAudit('product.boost_config', `${saved.itemIds.length} produk`, { enabled: saved.enabled });
      return json(res, 200, saved);
    }
    return json(res, 405, { error: 'Metode tidak diizinkan.' });
  }
  if (url.pathname === '/api/products/boost/status') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat melihat status boost.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const requestedBoostShop = url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0];
    const shop = await ensureValidToken(requestedBoostShop === 'all' ? allIds[0] : requestedBoostShop);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    try {
      const [payload, config] = await Promise.all([clientFor(shop).getBoostedList(), dataStore.loadBoostConfig()]);
      return json(res, 200, { response: payload?.response || {}, config });
    } catch (error) {
      return json(res, 502, { error: error.message || 'Gagal mengambil status boost produk.' });
    }
  }
  if (url.pathname === '/api/products/boost/run') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat menjalankan boost produk.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const requestedBoostShop = url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0];
    const shop = await ensureValidToken(requestedBoostShop === 'all' ? allIds[0] : requestedBoostShop);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    const config = await dataStore.loadBoostConfig();
    if (!config.enabled) return json(res, 200, { ok: true, skipped: true, reason: 'Boost otomatis nonaktif. Simpan pilihan produk terlebih dahulu.' });
    if (!config.itemIds.length) return json(res, 400, { error: 'Pilih minimal 1 produk (maks 5) untuk di-boost terlebih dahulu.' });
    try {
      const shopeeClient = clientFor(shop);
      const boostedPayload = await shopeeClient.getBoostedList();
      const cooldowns = {};
      for (const item of boostedPayload?.response?.item_list || []) {
        cooldowns[String(item.item_id)] = Number(item.cool_down_second || 0);
      }
      let plannedIds = config.itemIds;
      let nextRotationIndex = config.rotationIndex;
      if (config.autoRotate && config.candidateIds.length) {
        const candidates = config.candidateIds;
        const startIdx = candidates.length ? config.rotationIndex % candidates.length : 0;
        const picked = [];
        for (let offset = 0; offset < candidates.length && picked.length < 5; offset++) {
          const id = candidates[(startIdx + offset) % candidates.length];
          if (Number(cooldowns[String(id)] || 0) > 0) continue;
          if (!picked.includes(id)) picked.push(id);
        }
        if (picked.length) {
          plannedIds = picked;
          nextRotationIndex = (startIdx + picked.length) % candidates.length;
        }
      }
      const eligible = plannedIds.filter((id) => !(Number(cooldowns[String(id)] || 0) > 0));
      if (!eligible.length) {
        const result = { ok: true, skipped: true, reason: 'Semua produk pilihan masih cooldown boost.', cooldowns, boostedAt: Date.now() };
        await dataStore.saveBoostConfig({ ...config, lastRunAt: Date.now(), lastResult: result });
        return json(res, 200, result);
      }
      try {
        const boostPayload = await shopeeClient.boostItem(eligible);
        const success = boostPayload?.response?.success_list?.item_id_list || [];
        const failures = boostPayload?.response?.failure_list || [];
        const result = { ok: true, skipped: false, attempted: eligible, success, failures, rotated: config.autoRotate, boostedAt: Date.now() };
        await dataStore.saveBoostConfig({
          ...config,
          itemIds: config.autoRotate && success.length ? eligible : config.itemIds,
          rotationIndex: config.autoRotate && success.length ? nextRotationIndex : config.rotationIndex,
          lastRunAt: Date.now(),
          lastResult: result,
        });
        if (success.length > 0) await writeAudit('product.boost_run', `${success.length} produk`, { attempted: eligible.length, success: success.length, rotated: Boolean(config.autoRotate) });
        return json(res, 200, result);
      } catch (boostError) {
        const message = String(boostError?.message || '');
        if (/bump slot limit|slot limit|can not boost/i.test(message)) {
          const remaining = Object.values(cooldowns).map(Number).filter((n) => n > 0);
          const nextAvailableSec = remaining.length ? Math.min(...remaining) : 0;
          const skippedResult = {
            ok: true, skipped: true,
            reason: `Slot Naikkan Produk toko sedang penuh (${message}). Coba lagi otomatis saat cooldown habis${nextAvailableSec ? ` (~${Math.ceil(nextAvailableSec / 60)} menit)` : ''}.`,
            cooldowns, boostedAt: Date.now(),
          };
          await dataStore.saveBoostConfig({ ...config, lastRunAt: Date.now(), lastResult: skippedResult });
          return json(res, 200, skippedResult);
        }
        throw boostError;
      }
    } catch (error) {
      return json(res, 502, { error: error.message || 'Gagal menjalankan boost produk.' });
    }
  }
  if (url.pathname === '/api/integrations/status') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat mengecek integrasi API.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const shop = await ensureValidToken(tokenState.activeShopId !== 'all' ? (tokenState.activeShopId || allIds[0]) : allIds[0]);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    const shopClient = clientFor(shop);
    const result = {
      shopId: shop.shopId,
      shopName: shop.shopName || `Toko ${shop.shopId}`,
      userIdStored: Boolean(shop.userId),
      ads: { ok: false, error: '' },
      video: { ok: false, error: '' },
      ams: { ok: false, error: '' },
    };
    try {
      await shopClient.getAdsTotalBalance();
      result.ads = { ok: true, error: '' };
    } catch (error) {
      result.ads = { ok: false, error: error.message || 'Gagal memanggil Ads API' };
    }
    try {
      const endDate = new Date(Date.now() + 7 * 3600_000 - 86400_000).toISOString().slice(0, 10);
      await userClientFor(shop).getVideoPerformanceList({ periodType: 'Last7d', endDate, pageNo: 1, pageSize: 1 });
      result.video = { ok: true, error: '' };
    } catch (error) {
      result.video = { ok: false, error: error.message || 'Gagal memanggil Video API' };
    }
    try {
      const updateInfo = await shopClient.getAmsPerformanceUpdateTime();
      const latestDate = String(updateInfo?.response?.last_report_date || '').slice(0, 10);
      result.ams = { ok: true, error: '', latestDate };
      try {
        if (/^\d{4}-\d{2}-\d{2}$/.test(latestDate)) {
          const endMs = new Date(`${latestDate}T00:00:00Z`).getTime();
          const startDate = new Date(endMs - 6 * 86400_000).toISOString().slice(0, 10);
          await shopClient.getAffiliatePerformance({ periodType: 'Last7d', startDate, endDate: latestDate, pageNo: 1, pageSize: 1 });
        }
      } catch (perfError) {
        result.ams = { ok: false, error: perfError.message || 'AMS performance gagal', latestDate };
      }
    } catch (error) {
      result.ams = { ok: false, error: error.message || 'Gagal memanggil AMS API' };
    }
    return json(res, 200, result);
  }
  if (url.pathname === '/api/reports/weekly') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat melihat laporan mingguan.' });
    try {
      return json(res, 200, await generateWeeklyReport());
    } catch (error) {
      return json(res, 502, { error: error.message || 'Gagal membuat laporan mingguan.' });
    }
  }
  if (url.pathname === '/api/reports/weekly/send') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat mengirim laporan mingguan.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    try {
      const report = await generateWeeklyReport();
      const cfg = await dataStore.loadNotifications();
      if (!cfg.telegramBotToken || !cfg.telegramChatId) {
        return json(res, 400, { error: 'Telegram belum dikonfigurasi (token/chat ID kosong). Atur di menu Notifikasi Telegram.' });
      }
      const sent = await sendTelegramMessage({ ...cfg, enabled: true }, formatWeeklyReportText(report));
      if (!sent.ok) return json(res, 502, { error: sent.error || 'Gagal mengirim laporan ke Telegram.' });
      await writeAudit('report.weekly_send', 'Telegram', { period: report.period });
      return json(res, 200, { ok: true, report });
    } catch (error) {
      return json(res, 502, { error: error.message || 'Gagal mengirim laporan mingguan.' });
    }
  }
  if (url.pathname === '/api/backup/export') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat export data.' });
    const [hpp, opex, ads, affiliates, videos, posStock, followupTemplates, faq, boost] = await Promise.all([
      dataStore.loadHpp(), dataStore.loadOpex(), dataStore.loadAds(), dataStore.loadAffiliates(), dataStore.loadVideos(),
      dataStore.loadPosStock(), dataStore.loadFollowupTemplates(), dataStore.loadFaqAutoReply(), dataStore.loadBoostConfig(),
    ]);
    return json(res, 200, {
      exportedAt: new Date().toISOString(),
      version: 1,
      data: {
        hpp, opex, ads, affiliates, videos, posStock: posStock.items,
        followupTemplates,
        faqRules: faq.rules,
        faqConfig: { activeStartHour: faq.activeStartHour, activeEndHour: faq.activeEndHour, maxRepliesPerBuyerPerDay: faq.maxRepliesPerBuyerPerDay },
        boost,
      },
    });
  }
  if (url.pathname === '/api/backup/import') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat import data.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    const body = await readJsonBody(req, 2 * 1024 * 1024).catch(() => ({}));
    const data = body?.data && typeof body.data === 'object' ? body.data : {};
    const imported = [];
    try {
      if (data.hpp && typeof data.hpp === 'object') { await dataStore.saveHpp(data.hpp); imported.push('hpp'); }
      if (data.opex && typeof data.opex === 'object') { await dataStore.saveOpex(data.opex); imported.push('opex'); }
      if (Array.isArray(data.ads)) { await dataStore.saveAds(data.ads); imported.push('ads'); }
      if (Array.isArray(data.affiliates)) { await dataStore.saveAffiliates(data.affiliates); imported.push('affiliates'); }
      if (Array.isArray(data.videos)) { await dataStore.saveVideos(data.videos); imported.push('videos'); }
      if (data.posStock && typeof data.posStock === 'object') { await dataStore.savePosStock(data.posStock); imported.push('posStock'); }
      if (data.followupTemplates && typeof data.followupTemplates === 'object') {
        await dataStore.saveFollowupTemplates(data.followupTemplates); imported.push('followupTemplates');
      }
      if (Array.isArray(data.faqRules) || (data.faqConfig && typeof data.faqConfig === 'object')) {
        const currentFaq = await dataStore.loadFaqAutoReply();
        await dataStore.saveFaqAutoReply({
          rules: Array.isArray(data.faqRules) ? data.faqRules : currentFaq.rules,
          lastRunAt: currentFaq.lastRunAt,
          repliedIds: currentFaq.repliedIds,
          activeStartHour: data.faqConfig?.activeStartHour ?? currentFaq.activeStartHour,
          activeEndHour: data.faqConfig?.activeEndHour ?? currentFaq.activeEndHour,
          maxRepliesPerBuyerPerDay: data.faqConfig?.maxRepliesPerBuyerPerDay ?? currentFaq.maxRepliesPerBuyerPerDay,
        });
        imported.push('faq');
      }
      if (data.boost && typeof data.boost === 'object') { await dataStore.saveBoostConfig(data.boost); imported.push('boost'); }
      await writeAudit('backup.import', `${imported.length} bagian`, { imported });
      return json(res, 200, { ok: true, imported });
    } catch (error) {
      return json(res, 500, { error: error.message || 'Gagal import data.' });
    }
  }
  if (url.pathname === '/api/products/reply-comment') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat membalas ulasan.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    const body = await readJsonBody(req, 4096).catch(() => ({}));
    const commentId = Number(body.comment_id);
    const comment = String(body.comment || '').trim();
    if (!Number.isSafeInteger(commentId) || commentId <= 0 || !comment || comment.length > 500) {
      return json(res, 400, { error: 'comment_id valid dan balasan 1-500 karakter wajib diisi.' });
    }
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const requestedReplyShop = body.shopId || url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0];
    const shop = await ensureValidToken(requestedReplyShop === 'all' ? allIds[0] : requestedReplyShop);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    try {
      const result = await clientFor(shop).replyComment([{ comment_id: commentId, comment }]);
      await writeAudit('product.reply_comment', `Komentar ${commentId}`, { preview: comment.slice(0, 80) });
      return json(res, 200, result);
    } catch (error) {
      return json(res, 502, { error: error.message || 'Gagal membalas ulasan (mungkin butuh izin API reply_comment).' });
    }
  }
  if (url.pathname === '/api/products/review-summary') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengakses ringkasan ulasan.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const requestedReviewShop = url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0];
    const shop = await ensureValidToken(requestedReviewShop === 'all' ? allIds[0] : requestedReviewShop);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    const refresh = url.searchParams.get('refresh') === '1';
    const ids = String(url.searchParams.get('ids') || '').split(',').map((id) => id.trim()).filter((id) => /^\d+$/.test(id)).slice(0, 80);
    if (!ids.length) return json(res, 200, { items: [], fetched: 0 });
    const stored = await dataStore.loadReviewSummary();
    const now = Date.now();
    const staleIds = ids.filter((id) => {
      const entry = stored[id];
      return refresh || !entry || !entry.fetchedAt || now - Number(entry.fetchedAt) > 7 * 86400000;
    });
    let fetched = 0;
    const shopeeClient = clientFor(shop);
    for (let i = 0; i < staleIds.length; i += 5) {
      const batch = staleIds.slice(i, i + 5);
      const results = await Promise.allSettled(batch.map((id) => shopeeClient.getItemComments(Number(id), { pageSize: 20 })));
      results.forEach((result, index) => {
        if (result.status !== 'fulfilled') return;
        const id = batch[index];
        const comments = result.value?.response?.item_comment_list || [];
        const ratings = comments.map((c) => Number(c.rating_star || 0)).filter((n) => n > 0);
        const avgRating = ratings.length ? Number((ratings.reduce((sum, n) => sum + n, 0) / ratings.length).toFixed(2)) : 0;
        stored[id] = { avgRating, count: comments.length, fetchedAt: now };
        fetched++;
      });
    }
    if (fetched > 0) await dataStore.saveReviewSummary(stored);
    const items = ids.map((id) => ({ id, ...(stored[id] || { avgRating: 0, count: 0, fetchedAt: 0 }) }));
    return json(res, 200, { items, fetched });
  }
  if (url.pathname === '/api/products/models' || url.pathname === '/api/products/stock' || url.pathname === '/api/products/price' || url.pathname === '/api/products/model/delete') {
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengelola produk.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const shop = await ensureValidToken(url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    if (url.pathname === '/api/products/models') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      const itemId = Number(url.searchParams.get('item_id'));
      if (!Number.isSafeInteger(itemId) || itemId <= 0) return json(res, 400, { error: 'item_id wajib angka bulat positif.' });
      try {
        return json(res, 200, await clientFor(shop).getModelList(itemId));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil variasi produk.' });
      }
    }
    if (url.pathname === '/api/products/stock') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 16384);
      const itemId = Number(body.item_id);
      if (!Number.isSafeInteger(itemId) || itemId <= 0 || !Array.isArray(body.stock_list) || !body.stock_list.length) {
        return json(res, 400, { error: 'item_id dan stock_list wajib diisi.' });
      }
      try {
        const result = await clientFor(shop).updateProductStock({ itemId, stockList: body.stock_list });
        await writeAudit('product.update_stock', `Item ${itemId}`, { models: body.stock_list.length });
        return json(res, 200, result);
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal memperbarui stok produk.' });
      }
    }
    if (url.pathname === '/api/products/price') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 16384);
      const itemId = Number(body.item_id);
      if (!Number.isSafeInteger(itemId) || itemId <= 0 || !Array.isArray(body.price_list) || !body.price_list.length) {
        return json(res, 400, { error: 'item_id dan price_list wajib diisi.' });
      }
      try {
        const result = await clientFor(shop).updateProductPrice({ itemId, priceList: body.price_list });
        await writeAudit('product.update_price', `Item ${itemId}`, { models: body.price_list.length });
        return json(res, 200, result);
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal memperbarui harga produk.' });
      }
    }
    if (url.pathname === '/api/products/model/delete') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req);
      const itemId = Number(body.item_id);
      const modelId = Number(body.model_id);
      if (!Number.isSafeInteger(itemId) || itemId <= 0 || !Number.isSafeInteger(modelId) || modelId <= 0) {
        return json(res, 400, { error: 'item_id dan model_id wajib angka bulat positif.' });
      }
      try {
        const result = await clientFor(shop).deleteProductModel({ itemId, modelId });
        await writeAudit('product.delete_model', `Item ${itemId}`, { modelId });
        return json(res, 200, result);
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal menghapus variasi produk.' });
      }
    }
  }
  if (url.pathname.startsWith('/api/products/')) {
    const rest = url.pathname.slice('/api/products/'.length);
    const [itemIdStr, action] = rest.split('/');
    const itemId = Number(itemIdStr);
    if (!Number.isInteger(itemId) || itemId <= 0) return json(res, 400, { error: 'ID produk tidak valid.' });
    const shopId = url.searchParams.get('shopId') || (tokenState.activeShopId !== 'all' ? tokenState.activeShopId : Object.keys(tokenState.shops || {})[0]);
    const shop = await ensureValidToken(shopId);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    if (action === 'models' && req.method === 'GET') {
      const payload = await clientFor(shop).getModelList(itemId);
      const models = (payload?.response?.model || []).map((m) => ({
        modelId: m.model_id,
        name: m.model_name || '-',
        sku: m.model_sku || '',
        stock: m.stock_info_v2?.summary_info?.total_available_stock ?? m.stock_info?.[0]?.current_stock ?? 0,
        price: m.price_info?.[0]?.current_price ?? m.price_info?.[0]?.original_price ?? 0,
      }));
      return json(res, 200, { models });
    }
    if (action === 'comments' && req.method === 'GET') {
      const payload = await clientFor(shop).getItemComments(itemId);
      const comments = (payload?.response?.item_comment_list || []).map((c) => ({
        commentId: c.comment_id ? String(c.comment_id) : '',
        user: c.buyer_username || 'Pembeli',
        rating: Number(c.rating_star || 0),
        comment: c.comment || '',
        createTime: Number(c.create_time || 0),
        reply: c.comment_reply?.comment || c.reply?.comment || '',
      }));
      return json(res, 200, { comments });
    }
    return json(res, 404, { error: 'Endpoint produk tidak ditemukan.' });
  }
  if (url.pathname === '/api/orders/unpaid-followup/history') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat melihat riwayat follow-up.' });
    const records = await dataStore.loadUnpaidFollowups();
    const items = Object.entries(records)
      .map(([orderSn, record]) => ({
        orderSn,
        count: Number(record?.count || 0),
        lastSentAt: Number(record?.lastSentAt || 0),
      }))
      .sort((a, b) => b.lastSentAt - a.lastSentAt);
    return json(res, 200, { items });
  }
  if (url.pathname === '/api/orders/unpaid-followup/templates') {
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat mengatur template follow-up.' });
    if (req.method === 'GET') return json(res, 200, await dataStore.loadFollowupTemplates());
    if (req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 4096).catch(() => ({}));
      const saved = await dataStore.saveFollowupTemplates({ attempt1: body.attempt1, attempt2: body.attempt2 });
      await writeAudit('followup.templates_save', 'Template follow-up', {});
      return json(res, 200, saved);
    }
    return json(res, 405, { error: 'Metode tidak diizinkan.' });
  }
  if (url.pathname === '/api/orders/unpaid-followup') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya Owner yang dapat menjalankan follow-up order.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    const body = await readJsonBody(req, 4096).catch(() => ({}));
    const dryRun = Boolean(body.dry_run);
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const shop = await ensureValidToken(url.searchParams.get('shopId') || body.shopId || tokenState.activeShopId || allIds[0]);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    const nowMs = Date.now();
    const windowOpen = isWithinFollowupWindow(nowMs);
    if (!windowOpen && !dryRun) {
      return json(res, 200, {
        ok: true, dryRun: false, windowOpen: false, wibHour: jakartaHour(nowMs),
        scanned: 0, sent: 0, skipped: 0, failed: 0, results: [],
        note: 'Di luar jam follow-up (08.00-21.00 WIB).',
      });
    }
    try {
      const nowSec = Math.floor(nowMs / 1000);
      const windowDays = 3;
      const listPayload = await clientFor(shop).getOrderList({
        timeFrom: nowSec - windowDays * 24 * 60 * 60,
        timeTo: nowSec,
        pageSize: 50,
        orderStatus: 'UNPAID',
      });
      const orderSns = (listPayload?.response?.order_list || []).map((entry) => entry?.order_sn).filter(Boolean);
      const detailed = [];
      for (let i = 0; i < orderSns.length; i += 50) {
        const chunk = orderSns.slice(i, i + 50);
        const detailPayload = await clientFor(shop).getOrderDetail(chunk);
        detailed.push(...(detailPayload?.response?.order_list || []));
      }
      const history = await dataStore.loadUnpaidFollowups();
      const templates = await dataStore.loadFollowupTemplates();
      const results = [];
      let sent = 0;
      let skipped = 0;
      let failed = 0;
      let changed = false;
      for (const order of detailed) {
        const record = history[order.order_sn];
        const decision = evaluateUnpaidFollowup({ order, record, nowMs, dryRun, templates });
        if (decision.action === 'skip') {
          skipped++;
          results.push({ orderSn: decision.orderSn || order.order_sn, action: 'skip', reason: decision.reason });
          continue;
        }
        if (decision.action === 'preview') {
          results.push({ orderSn: decision.orderSn, action: 'preview', attempt: decision.attempt, message: decision.message });
          continue;
        }
        try {
          await clientFor(shop).sendChatMessage({ toId: decision.buyerUserId, text: decision.message });
          history[decision.orderSn] = {
            count: decision.attempt,
            lastSentAt: nowSec,
            buyerUserId: decision.buyerUserId,
          };
          changed = true;
          sent++;
          results.push({ orderSn: decision.orderSn, action: 'sent', attempt: decision.attempt });
        } catch (error) {
          failed++;
          results.push({ orderSn: decision.orderSn, action: 'failed', attempt: decision.attempt, error: error.message || 'Gagal mengirim chat.' });
        }
      }
      if (changed) {
        await dataStore.saveUnpaidFollowups(history);
        await writeAudit('followup.send', `${sent} order`, { sent, skipped, failed });
      }
      return json(res, 200, {
        ok: true, dryRun, windowOpen, wibHour: jakartaHour(nowMs),
        scanned: detailed.length, sent, previewed: results.filter((r) => r.action === 'preview').length,
        skipped, failed, results,
      });
    } catch (error) {
      return json(res, 502, { error: error.message || 'Gagal menjalankan follow-up order.' });
    }
  }
  if (url.pathname === '/api/orders/list') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengakses daftar pesanan.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const shop = await ensureValidToken(url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    const nowSec = Math.floor(Date.now() / 1000);
    const timeTo = Number(url.searchParams.get('time_to') || nowSec);
    const timeFrom = Number(url.searchParams.get('time_from') || (timeTo - 7 * 24 * 60 * 60));
    const orderStatus = url.searchParams.get('order_status') || undefined;
    try {
      return json(res, 200, await clientFor(shop).getOrderList({
        timeFrom,
        timeTo,
        cursor: url.searchParams.get('cursor') || '',
        pageSize: Math.min(100, Math.max(1, Number(url.searchParams.get('page_size') || 50))),
        ...(orderStatus ? { orderStatus } : {}),
      }));
    } catch (error) {
      return json(res, 502, { error: error.message || 'Gagal mengambil daftar pesanan.' });
    }
  }
  if (url.pathname === '/api/orders/detail') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengakses detail pesanan.' });
    const raw = String(url.searchParams.get('order_sn_list') || '').trim();
    const orderSnList = raw.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 50);
    if (!orderSnList.length) return json(res, 400, { error: 'order_sn_list wajib diisi (dipisah koma).' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const shop = await ensureValidToken(url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    try {
      return json(res, 200, await clientFor(shop).getOrderDetail(orderSnList));
    } catch (error) {
      return json(res, 502, { error: error.message || 'Gagal mengambil detail pesanan.' });
    }
  }
  if (url.pathname.startsWith('/api/orders/')) {
    const rest = url.pathname.slice('/api/orders/'.length);
    const [orderSn, action] = rest.split('/');
    if (!orderSn) return json(res, 400, { error: 'Nomor pesanan tidak valid.' });
    const body = req.method === 'POST' ? await readJsonBody(req, 4096).catch(() => ({})) : {};
    const shopId = url.searchParams.get('shopId') || body.shopId || (tokenState.activeShopId !== 'all' ? tokenState.activeShopId : Object.keys(tokenState.shops || {})[0]);
    const shop = await ensureValidToken(shopId);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    if (action === 'tracking' && req.method === 'GET') {
      const payload = await clientFor(shop).getTrackingNumber(orderSn);
      return json(res, 200, { trackingNumber: payload?.response?.tracking_number || '' });
    }
    if (action === 'ship' && req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const paramRes = await clientFor(shop).getShippingParameter(orderSn);
      const infoNeeded = paramRes?.response?.info_needed || {};
      const pickupParam = paramRes?.response?.pickup;
      const dropoffParam = paramRes?.response?.dropoff;
      let pickup;
      let dropoff;
      if (Array.isArray(infoNeeded.dropoff) && dropoffParam) {
        dropoff = {};
      } else if (Array.isArray(infoNeeded.pickup) && pickupParam?.address_list?.length) {
        const addr = pickupParam.address_list[0];
        const slot = addr.time_slot_list?.[0];
        pickup = { address_id: addr.address_id, ...(slot ? { pickup_time_id: slot.pickup_time_id } : {}) };
      } else {
        dropoff = {};
      }
      await clientFor(shop).shipOrder({ orderSn, pickup, dropoff });
      return json(res, 200, { ok: true, orderSn });
    }
    return json(res, 404, { error: 'Endpoint pesanan tidak ditemukan.' });
  }
  if (url.pathname === '/api/shop/overview') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const requestedShop = url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0];
    const targetIds = requestedShop === 'all' ? allIds : [requestedShop];
    const { fromSec, toSec } = parsePeriodRange(url);
    const forceRefresh = url.searchParams.get('refresh') === '1';
    const [hppMap, adsEntries, posStockData, opex] = await Promise.all([dataStore.loadHpp(), dataStore.loadAds(), dataStore.loadPosStock(), dataStore.loadOpex()]);

    const overviews = [];
    for (const id of targetIds) {
      const shop = await ensureValidToken(id);
      if (!shop) continue;
      const cacheKey = `${id}-${fromSec}-${toSec}`;
      if (!forceRefresh) {
        const cached = await dataStore.loadSnapshot(cacheKey);
        if (cached && cached.fetchedAt && Date.now() - Date.parse(cached.fetchedAt) < 5 * 60_000) {
          overviews.push(cached);
          continue;
        }
      }
      const fresh = await fetchStoreOverview(clientFor(shop), {
        fromSec,
        toSec,
        hppMap,
        posStockMap: posStockData.items,
        adsEntries,
        opex,
        shopId: shop.shopId,
        shopName: shop.shopName || `Toko ${shop.shopId}`,
      });
      await dataStore.saveSnapshot(cacheKey, fresh);
      overviews.push(fresh);
    }
    if (!overviews.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const result = overviews.length === 1 ? overviews[0] : mergeOverviews(overviews, overviews[0].period);
    const audit = buildStoreAudit({
      products: result.products || [],
      finance: result.finance || {},
      orderSummary: result.orderSummary || {},
    });
    if (!isOwner) {
      return json(res, 200, {
        ...result,
        finance: null,
        audit: {
          ...audit,
          issues: audit.issues.filter((item) => item.area !== 'Keuangan'),
        },
        dailyTrend: [],
        products: (result.products || []).map(({ hppUnit, hppTotal, estProfit, margin, marginPct, revenue, ...rest }) => rest),
        orders: (result.orders || []).map(({ hpp, escrowAmount, fees, ...rest }) => rest),
      });
    }
    return json(res, 200, { ...result, audit });
  }
  if (url.pathname === '/api/ads/overview') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengakses data iklan.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const requestedShop = url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0];
    const shop = await ensureValidToken(requestedShop);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    const startDate = url.searchParams.get('start_date') || undefined;
    const endDate = url.searchParams.get('end_date') || undefined;
    if ((startDate && !/^\d{2}-\d{2}-\d{4}$/.test(startDate)) || (endDate && !/^\d{2}-\d{2}-\d{4}$/.test(endDate))) {
      return json(res, 400, { error: 'Format tanggal harus DD-MM-YYYY.' });
    }
    return json(res, 200, await fetchAdsOverview(clientFor(shop), { startDate, endDate }));
  }
  if (url.pathname === '/api/ads/campaigns') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengakses daftar campaign iklan.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const requestedShop = url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0];
    const targetIds = requestedShop === 'all' ? allIds : [requestedShop];
    const startDate = url.searchParams.get('start_date') || undefined;
    const endDate = url.searchParams.get('end_date') || undefined;
    if ((startDate && !/^\d{2}-\d{2}-\d{4}$/.test(startDate)) || (endDate && !/^\d{2}-\d{2}-\d{4}$/.test(endDate))) {
      return json(res, 400, { error: 'Format tanggal harus DD-MM-YYYY.' });
    }
    const includeAll = url.searchParams.get('include_all') === '1';
    const campaigns = [];
    let range = null;
    for (const targetId of targetIds) {
      const shop = await ensureValidToken(targetId);
      if (!shop) continue;
      try {
        const result = await fetchActiveAdsCampaigns(clientFor(shop), { startDate, endDate, includeAll });
        range = range || result.range;
        for (const campaign of result.campaigns || []) {
          campaigns.push({ ...campaign, shopId: shop.shopId, shopName: shop.shopName || `Toko ${shop.shopId}` });
        }
      } catch { /* lanjutkan toko lain saat mode gabungan */ }
    }
    const editHistory = await dataStore.loadCampaignEdits();
    return json(res, 200, {
      range: range || { startDate: startDate || '-', endDate: endDate || '-' },
      totalDiscovered: campaigns.length,
      totalReturned: campaigns.length,
      campaigns,
      editHistory,
    });
  }
  if (url.pathname === '/api/ads/campaign/edit') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengubah iklan.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const body = await readJsonBody(req);
    const requestedShop = String(body.shopId || url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
    const shop = await ensureValidToken(requestedShop);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    let validated;
    try {
      validated = validateAdsEditPayload(body);
    } catch (error) {
      return json(res, 400, { error: error.message });
    }
    const shopeeClient = clientFor(shop);
    const editRecords = await dataStore.loadCampaignEdits();
    const record = editRecords[validated.campaignId] || {};
    const now = Date.now();
    const todayWib = new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
    if (record.lastEditDate === todayWib) {
      return json(res, 429, { error: 'Guardrail: campaign ini sudah diubah hari ini. Maksimal 1x perubahan per campaign per hari.' });
    }
    const isSettingChange = ['change_budget', 'change_roas_target', 'change_duration'].includes(validated.editAction);
    if (isSettingChange && record.lastEditAt && now - Number(record.lastEditAt) < 7 * 86400000) {
      const unlock = new Date(Number(record.lastEditAt) + 7 * 86400000).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
      return json(res, 429, { error: `Guardrail: campaign masih masa belajar 7 hari setelah perubahan terakhir. Boleh diubah lagi setelah ${unlock}.` });
    }
    if (isSettingChange && ['change_budget', 'change_roas_target'].includes(validated.editAction)) {
      try {
        const settingPayload = await shopeeClient.getProductLevelCampaignSettingInfo({ campaignIdList: [validated.campaignId], infoTypeList: [1, 3, 4] });
        const entry = (settingPayload?.response?.campaign_list || settingPayload?.campaign_list || [])[0];
        const common = entry?.common_info || {};
        const autoBidding = entry?.auto_bidding_info || {};
        if (validated.editAction === 'change_budget') {
          const currentBudget = Number(common.campaign_budget);
          if (Number.isFinite(currentBudget) && currentBudget > 0) {
            const deltaPct = Math.abs(validated.dailyBudget - currentBudget) / currentBudget * 100;
            if (deltaPct > 20.0001) {
              return json(res, 400, { error: `Guardrail: perubahan budget maksimal 20% per langkah (saat ini Rp${Math.round(currentBudget).toLocaleString('id-ID')}, diminta Rp${Math.round(validated.dailyBudget).toLocaleString('id-ID')}).` });
            }
          }
        }
        if (validated.editAction === 'change_roas_target') {
          const currentRoas = Number(autoBidding.roas_target);
          if (Number.isFinite(currentRoas) && currentRoas > 0) {
            const deltaPct = Math.abs(validated.roasTarget - currentRoas) / currentRoas * 100;
            if (deltaPct > 20.0001) {
              return json(res, 400, { error: `Guardrail: perubahan target ROAS maksimal 20% per langkah (saat ini ${currentRoas}, diminta ${validated.roasTarget}).` });
            }
          }
        }
      } catch { /* jika setting lama tidak terbaca, lanjutkan dengan guardrail harian */ }
    }
    try {
      const response = validated.mode === 'gms'
        ? await shopeeClient.editGmsProductCampaign(validated)
        : await shopeeClient.editManualProductAds(validated);
      editRecords[validated.campaignId] = { lastEditAt: now, lastEditDate: todayWib, lastAction: validated.editAction };
      await dataStore.saveCampaignEdits(editRecords);
      await writeAudit('ads.campaign_edit', `Campaign ${validated.campaignId}`, { action: validated.editAction, dailyBudget: validated.dailyBudget, roasTarget: validated.roasTarget });
      return json(res, 200, response);
    } catch (error) {
      return json(res, 502, { error: error.message || 'Gagal mengubah campaign Shopee Ads.' });
    }
  }
  if (url.pathname.startsWith('/api/chat/')) {
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengakses Chat Shopee.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    if (url.pathname === '/api/chat/conversations') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      const shop = await ensureValidToken(url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
      if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
      try {
        return json(res, 200, await clientFor(shop).getChatConversations({
          direction: url.searchParams.get('direction') || 'latest',
          type: url.searchParams.get('type') || 'all',
          pageSize: Math.min(50, Math.max(1, Number(url.searchParams.get('page_size') || 25))),
          nextTimestampNano: url.searchParams.get('next_timestamp_nano') || undefined,
        }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil daftar chat.' });
      }
    }
    if (url.pathname === '/api/chat/messages') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      const conversationId = url.searchParams.get('conversation_id') || '';
      if (!conversationId) return json(res, 400, { error: 'conversation_id wajib diisi.' });
      const shop = await ensureValidToken(url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
      if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
      try {
        return json(res, 200, await clientFor(shop).getChatMessages({
          conversationId,
          offset: url.searchParams.get('offset') || '',
          pageSize: Math.min(50, Math.max(1, Number(url.searchParams.get('page_size') || 25))),
        }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil pesan chat.' });
      }
    }
    if (url.pathname === '/api/chat/send') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req);
      const toId = Number(body.to_id);
      const text = String(body.text || '').trim();
      if (!Number.isSafeInteger(toId) || toId <= 0) return json(res, 400, { error: 'to_id harus angka bulat positif.' });
      if (!text || text.length > 1000) return json(res, 400, { error: 'text wajib diisi (maks 1000 karakter).' });
      const shop = await ensureValidToken(String(body.shopId || url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]));
      if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
      try {
        const result = await clientFor(shop).sendChatMessage({ toId, text });
        await writeAudit('chat.send', `Buyer ${toId}`, { preview: text.slice(0, 80) });
        return json(res, 200, result);
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengirim pesan chat.' });
      }
    }
    if (url.pathname === '/api/chat/read') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req);
      if (!body.conversation_id || !body.last_read_message_id) {
        return json(res, 400, { error: 'conversation_id dan last_read_message_id wajib diisi.' });
      }
      const shop = await ensureValidToken(String(body.shopId || url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]));
      if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
      try {
        return json(res, 200, await clientFor(shop).readChatConversation({
          conversationId: body.conversation_id,
          lastReadMessageId: body.last_read_message_id,
        }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal menandai chat dibaca.' });
      }
    }
    if (['/api/chat/pin', '/api/chat/unpin', '/api/chat/mute', '/api/chat/unmute'].includes(url.pathname)) {
      if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 2048).catch(() => ({}));
      if (!body.conversation_id) return json(res, 400, { error: 'conversation_id wajib diisi.' });
      const shop = await ensureValidToken(String(body.shopId || url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]));
      if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
      const action = url.pathname.split('/').pop();
      const client = clientFor(shop);
      try {
        let result;
        if (action === 'pin') result = await client.pinConversation({ conversationId: body.conversation_id });
        else if (action === 'unpin') result = await client.unpinConversation({ conversationId: body.conversation_id });
        else if (action === 'mute') result = await client.muteConversation({ conversationId: body.conversation_id });
        else result = await client.unmuteConversation({ conversationId: body.conversation_id });
        return json(res, 200, result);
      } catch (error) {
        return json(res, 502, { error: error.message || `Gagal ${action} percakapan.` });
      }
    }
    if (url.pathname === '/api/chat/faq') {
      if (req.method === 'GET') {
        const state = await dataStore.loadFaqAutoReply();
        return json(res, 200, state);
      }
      if (req.method === 'POST') {
        if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
        const body = await readJsonBody(req, 65536).catch(() => ({}));
        const current = await dataStore.loadFaqAutoReply();
        const nowSec = Math.floor(Date.now() / 1000);
        const nextLastRunAt = current.lastRunAt > 0 ? current.lastRunAt : nowSec;
        const saved = await dataStore.saveFaqAutoReply({
          rules: body.rules,
          lastRunAt: nextLastRunAt,
          repliedIds: current.repliedIds,
          activeStartHour: body.activeStartHour !== undefined ? body.activeStartHour : current.activeStartHour,
          activeEndHour: body.activeEndHour !== undefined ? body.activeEndHour : current.activeEndHour,
          maxRepliesPerBuyerPerDay: body.maxRepliesPerBuyerPerDay !== undefined ? body.maxRepliesPerBuyerPerDay : current.maxRepliesPerBuyerPerDay,
        });
        await writeAudit('faq.save_rules', `${saved.rules.length} aturan`, { activeStartHour: saved.activeStartHour, activeEndHour: saved.activeEndHour });
        return json(res, 200, saved);
      }
      return json(res, 405, { error: 'Metode tidak diizinkan.' });
    }
    if (url.pathname === '/api/chat/faq/log') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      const items = await dataStore.loadFaqLog();
      return json(res, 200, { items: items.slice(-100).reverse() });
    }
    if (url.pathname === '/api/chat/faq/run') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const state = await dataStore.loadFaqAutoReply();
      const activeRules = state.rules.filter((rule) => rule.enabled && rule.keyword && rule.reply);
      if (!activeRules.length) return json(res, 200, { checked: 0, replied: 0, results: [], note: 'Belum ada aturan FAQ aktif.' });
      const nowMs = Date.now();
      const hourWib = jakartaHour(nowMs);
      if (hourWib < state.activeStartHour || hourWib >= state.activeEndHour) {
        return json(res, 200, { checked: 0, replied: 0, results: [], note: `Di luar jam kerja auto-reply (${state.activeStartHour}:00-${state.activeEndHour}:00 WIB). Sekarang ${hourWib}:00 WIB.` });
      }
      const shop = await ensureValidToken(url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
      if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
      const shopeeClient = clientFor(shop);
      const nowSec = Math.floor(nowMs / 1000);
      const repliedIds = new Set(state.repliedIds);
      const results = [];
      let checked = 0;
      let replied = 0;
      const todayWib = new Date(nowMs).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
      const logs = await dataStore.loadFaqLog();
      const perBuyerToday = {};
      for (const entry of logs) {
        const entryDate = new Date(Number(entry.at || 0)).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
        if (entryDate !== todayWib || entry.status !== 'sent') continue;
        const key = String(entry.buyerId || entry.conversationId || '');
        perBuyerToday[key] = (perBuyerToday[key] || 0) + 1;
      }
      try {
        const convPayload = await shopeeClient.getChatConversations({ direction: 'latest', type: 'unread', pageSize: 50 });
        const conversations = convPayload?.response?.conversations || [];
        for (const conv of conversations) {
          if (replied >= 10) break;
          if (Number(conv.unread_count || 0) <= 0) continue;
          let messages = [];
          try {
            const msgPayload = await shopeeClient.getChatMessages({ conversationId: conv.conversation_id, pageSize: 10 });
            messages = msgPayload?.response?.messages || [];
          } catch { continue; }
          checked++;
          const latestIncoming = messages.find((m) => String(m.from_shop_id || '') !== String(conv.shop_id || '') && Number(m.to_shop_id || conv.shop_id) === Number(conv.shop_id || 0));
          if (!latestIncoming) continue;
          const ts = Number(latestIncoming.created_timestamp || 0);
          if (ts && ts < state.lastRunAt) continue;
          if (repliedIds.has(String(latestIncoming.message_id))) continue;
          const text = String(latestIncoming?.content?.text || '').trim();
          if (!text) continue;
          const lowered = text.toLowerCase();
          const matched = activeRules.find((rule) => lowered.includes(String(rule.keyword || '').toLowerCase()));
          if (!matched) continue;
          const buyerKey = String(conv.to_id || conv.conversation_id);
          if ((perBuyerToday[buyerKey] || 0) >= state.maxRepliesPerBuyerPerDay) {
            results.push({ conversationId: conv.conversation_id, buyer: conv.to_name || '', keyword: matched.keyword, skipped: 'limit_per_buyer' });
            continue;
          }
          try {
            await shopeeClient.sendChatMessage({ toId: conv.to_id, text: matched.reply });
            repliedIds.add(String(latestIncoming.message_id));
            perBuyerToday[buyerKey] = (perBuyerToday[buyerKey] || 0) + 1;
            replied++;
            results.push({ conversationId: conv.conversation_id, buyer: conv.to_name || '', keyword: matched.keyword, messageId: latestIncoming.message_id, status: 'sent' });
            await dataStore.appendFaqLog({
              at: Date.now(), conversationId: conv.conversation_id, buyerId: conv.to_id, buyer: conv.to_name || '',
              messageId: latestIncoming.message_id, keyword: matched.keyword, reply: matched.reply, status: 'sent',
            });
            try {
              await shopeeClient.readChatConversation({ conversationId: conv.conversation_id, lastReadMessageId: String(latestIncoming.message_id) });
            } catch { /* tandai dibaca opsional */ }
          } catch (error) {
            results.push({ conversationId: conv.conversation_id, buyer: conv.to_name || '', error: error.message || 'Gagal membalas' });
            await dataStore.appendFaqLog({
              at: Date.now(), conversationId: conv.conversation_id, buyerId: conv.to_id, buyer: conv.to_name || '',
              messageId: latestIncoming.message_id, keyword: matched.keyword, reply: matched.reply, status: 'failed', error: error.message || '',
            });
          }
        }
        const saved = await dataStore.saveFaqAutoReply({
          rules: state.rules,
          lastRunAt: nowSec,
          repliedIds: [...repliedIds],
          activeStartHour: state.activeStartHour,
          activeEndHour: state.activeEndHour,
          maxRepliesPerBuyerPerDay: state.maxRepliesPerBuyerPerDay,
        });
        if (replied > 0) await writeAudit('faq.auto_reply', `${replied} chat`, { replied });
        return json(res, 200, { checked, replied, results, lastRunAt: saved.lastRunAt, activeStartHour: saved.activeStartHour, activeEndHour: saved.activeEndHour });
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal menjalankan auto-reply FAQ.' });
      }
    }
    return json(res, 404, { error: 'Endpoint chat tidak ditemukan.' });
  }
  if (url.pathname.startsWith('/api/flash-sale/')) {
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengakses Flash Sale.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const shop = await ensureValidToken(url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    if (url.pathname === '/api/flash-sale/list') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      try {
        return json(res, 200, await clientFor(shop).getShopFlashSaleList({
          type: Number(url.searchParams.get('type') || 0),
          offset: Number(url.searchParams.get('offset') || 0),
          limit: Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 20))),
        }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil daftar Flash Sale.' });
      }
    }
    if (url.pathname === '/api/flash-sale/items') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      const flashSaleId = Number(url.searchParams.get('flash_sale_id'));
      if (!Number.isSafeInteger(flashSaleId) || flashSaleId <= 0) return json(res, 400, { error: 'flash_sale_id wajib angka bulat positif.' });
      try {
        return json(res, 200, await clientFor(shop).getShopFlashSaleItems({
          flashSaleId,
          offset: Number(url.searchParams.get('offset') || 0),
          limit: Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 50))),
        }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil item Flash Sale.' });
      }
    }
    if (url.pathname === '/api/flash-sale/slots') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      const nowSec = Math.floor(Date.now() / 1000);
      const startTime = Number(url.searchParams.get('start_time') || nowSec);
      const endTime = Number(url.searchParams.get('end_time') || (startTime + 3 * 24 * 60 * 60));
      try {
        return json(res, 200, await clientFor(shop).getShopFlashSaleTimeSlots({ startTime, endTime }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil slot waktu Flash Sale.' });
      }
    }
    if (url.pathname === '/api/flash-sale/create') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req);
      const timeslotId = Number(body.timeslot_id);
      if (!Number.isSafeInteger(timeslotId) || timeslotId <= 0) return json(res, 400, { error: 'timeslot_id wajib angka bulat positif.' });
      try {
        return json(res, 200, await clientFor(shop).createShopFlashSale({ timeslotId }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal membuat Flash Sale.' });
      }
    }
    if (url.pathname === '/api/flash-sale/items/add') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 65536);
      const flashSaleId = Number(body.flash_sale_id);
      if (!Number.isSafeInteger(flashSaleId) || flashSaleId <= 0) return json(res, 400, { error: 'flash_sale_id wajib angka bulat positif.' });
      if (!Array.isArray(body.items) || !body.items.length) return json(res, 400, { error: 'items wajib array tidak kosong.' });
      try {
        return json(res, 200, await clientFor(shop).addShopFlashSaleItems({ flashSaleId, items: body.items }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal menambahkan item Flash Sale.' });
      }
    }
    return json(res, 404, { error: 'Endpoint flash sale tidak ditemukan.' });
  }
  if (url.pathname.startsWith('/api/follow-prize/')) {
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengakses Follow Prize.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const shop = await ensureValidToken(url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    if (url.pathname === '/api/follow-prize/list') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      try {
        return json(res, 200, await clientFor(shop).getFollowPrizeList({
          status: url.searchParams.get('status') || 'all',
          pageNo: Math.max(1, Number(url.searchParams.get('page_no') || 1)),
          pageSize: Math.min(100, Math.max(1, Number(url.searchParams.get('page_size') || 20))),
        }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil daftar Follow Prize.' });
      }
    }
    if (url.pathname === '/api/follow-prize/detail') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      const campaignId = Number(url.searchParams.get('campaign_id'));
      if (!Number.isSafeInteger(campaignId) || campaignId <= 0) return json(res, 400, { error: 'campaign_id wajib angka bulat positif.' });
      try {
        return json(res, 200, await clientFor(shop).getFollowPrizeDetail({ campaignId }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil detail Follow Prize.' });
      }
    }
    if (url.pathname === '/api/follow-prize/create') {
      if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 8192);
      try {
        return json(res, 200, await clientFor(shop).addFollowPrize(body));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal membuat Follow Prize.' });
      }
    }
    return json(res, 404, { error: 'Endpoint follow prize tidak ditemukan.' });
  }
  if (url.pathname === '/api/ads/hourly') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengakses data iklan.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const shop = await ensureValidToken(url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    const performanceDate = url.searchParams.get('performance_date') || '';
    if (!/^\d{2}-\d{2}-\d{4}$/.test(performanceDate)) return json(res, 400, { error: 'performance_date harus format DD-MM-YYYY.' });
    try {
      const payload = await clientFor(shop).getAdsHourlyPerformance({ performanceDate });
      const response = Array.isArray(payload?.response) ? payload.response.map(applyDailyAdsPpn) : payload?.response;
      return json(res, 200, response !== undefined ? { ...payload, response } : payload);
    } catch (error) {
      return json(res, 502, { error: error.message || 'Gagal mengambil performa iklan per jam.' });
    }
  }
  if (url.pathname === '/api/ads/recommendations') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengakses rekomendasi iklan.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const shop = await ensureValidToken(url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    try {
      return json(res, 200, await clientFor(shop).getAdsRecommendedItemList());
    } catch (error) {
      return json(res, 502, { error: error.message || 'Gagal mengambil rekomendasi produk iklan.' });
    }
  }
  if (url.pathname === '/api/ads/keywords') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengakses rekomendasi keyword.' });
    const itemId = Number(url.searchParams.get('item_id'));
    if (!Number.isSafeInteger(itemId) || itemId <= 0) return json(res, 400, { error: 'item_id wajib angka bulat positif.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const shop = await ensureValidToken(url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    try {
      return json(res, 200, await clientFor(shop).getAdsRecommendedKeywordList({ itemId, inputKeyword: url.searchParams.get('input_keyword') || '' }));
    } catch (error) {
      return json(res, 502, { error: error.message || 'Gagal mengambil rekomendasi keyword.' });
    }
  }
  if (url.pathname === '/api/health/shop') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengakses kesehatan toko.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const requestedHealthShop = url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0];
    const shop = await ensureValidToken(requestedHealthShop === 'all' ? allIds[0] : requestedHealthShop);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    try {
      const payload = await clientFor(shop).getShopPerformance();
      const metrics = {};
      for (const metric of payload?.response?.metric_list || []) {
        if (metric?.metric_name && metric.current_period !== null && metric.current_period !== undefined) {
          metrics[metric.metric_name] = Number(metric.current_period);
        }
      }
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
      const history = await dataStore.loadHealthSnapshots();
      const nextHistory = history.filter((item) => item.date !== today);
      nextHistory.push({
        date: today,
        rating: Number(payload?.response?.overall_performance?.rating || 0),
        metrics,
      });
      const savedHistory = await dataStore.saveHealthSnapshots(nextHistory);
      return json(res, 200, { ...payload, history: savedHistory });
    } catch (error) {
      return json(res, 502, { error: error.message || 'Gagal mengambil performa kesehatan toko.' });
    }
  }
  if (url.pathname.startsWith('/api/returns/')) {
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengakses retur.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const requestedReturnShop = url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0];
    if (url.pathname === '/api/returns/list') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      try {
        const query = {
          pageNo: Number(url.searchParams.get('page_no') || 0),
          pageSize: Math.min(100, Math.max(1, Number(url.searchParams.get('page_size') || 20))),
          status: url.searchParams.get('status') || undefined,
          createTimeFrom: url.searchParams.get('create_time_from') || undefined,
          createTimeTo: url.searchParams.get('create_time_to') || undefined,
        };
        if (requestedReturnShop === 'all') {
          const merged = [];
          for (const id of allIds) {
            const s = await ensureValidToken(id);
            if (!s) continue;
            try {
              const payload = await clientFor(s).getReturnList(query);
              const list = payload?.response?.return || payload?.response?.return_list || [];
              merged.push(...list.map((item) => ({ ...item, shopId: s.shopId, shopName: s.shopName || `Toko ${s.shopId}` })));
            } catch { /* lanjut toko lain */ }
          }
          return json(res, 200, { response: { return: merged.slice(0, query.pageSize) } });
        }
        const shop = await ensureValidToken(requestedReturnShop);
        if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
        return json(res, 200, await clientFor(shop).getReturnList(query));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil daftar retur.' });
      }
    }
    const shop = await ensureValidToken(requestedReturnShop);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    if (url.pathname === '/api/returns/detail') {
      if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
      const returnSn = url.searchParams.get('return_sn') || '';
      if (!returnSn) return json(res, 400, { error: 'return_sn wajib diisi.' });
      try {
        return json(res, 200, await clientFor(shop).getReturnDetail({ returnSn }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil detail retur.' });
      }
    }
    return json(res, 404, { error: 'Endpoint retur tidak ditemukan.' });
  }
  if (url.pathname.startsWith('/api/discount/')) {
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengelola Promo Toko.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const shop = await ensureValidToken(url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    if (url.pathname === '/api/discount/list' && req.method === 'GET') {
      try {
        return json(res, 200, await clientFor(shop).getDiscountList({
          discountStatus: url.searchParams.get('discount_status') || 'all',
          pageNo: Number(url.searchParams.get('page_no') || 1),
          pageSize: Math.min(100, Math.max(1, Number(url.searchParams.get('page_size') || 20))),
        }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil daftar Promo Toko.' });
      }
    }
    if (url.pathname === '/api/discount/detail' && req.method === 'GET') {
      const discountId = Number(url.searchParams.get('discount_id'));
      if (!Number.isSafeInteger(discountId) || discountId <= 0) return json(res, 400, { error: 'discount_id wajib angka bulat positif.' });
      try {
        return json(res, 200, await clientFor(shop).getDiscountDetail({ discountId }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil detail Promo Toko.' });
      }
    }
    if (url.pathname === '/api/discount/create' && req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 8192);
      try {
        return json(res, 200, await clientFor(shop).addDiscount(body));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal membuat Promo Toko.' });
      }
    }
    if (url.pathname === '/api/discount/items/add' && req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 65536);
      const discountId = Number(body.discount_id);
      if (!Number.isSafeInteger(discountId) || discountId <= 0 || !Array.isArray(body.item_list) || !body.item_list.length) {
        return json(res, 400, { error: 'discount_id dan item_list wajib diisi.' });
      }
      try {
        return json(res, 200, await clientFor(shop).addDiscountItem({ discountId, itemList: body.item_list }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal menambahkan produk ke Promo Toko.' });
      }
    }
    if (url.pathname === '/api/discount/end' && req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req);
      const discountId = Number(body.discount_id);
      if (!Number.isSafeInteger(discountId) || discountId <= 0) return json(res, 400, { error: 'discount_id wajib angka bulat positif.' });
      try {
        return json(res, 200, await clientFor(shop).endDiscount({ discountId }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengakhiri Promo Toko.' });
      }
    }
    return json(res, 404, { error: 'Endpoint promo toko tidak ditemukan.' });
  }
  if (url.pathname.startsWith('/api/voucher/')) {
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengelola Voucher.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const shop = await ensureValidToken(url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    if (url.pathname === '/api/voucher/list' && req.method === 'GET') {
      try {
        return json(res, 200, await clientFor(shop).getVoucherList({
          status: url.searchParams.get('status') || 'all',
          pageNo: Number(url.searchParams.get('page_no') || 1),
          pageSize: Math.min(100, Math.max(1, Number(url.searchParams.get('page_size') || 20))),
        }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil daftar Voucher.' });
      }
    }
    if (url.pathname === '/api/voucher/detail' && req.method === 'GET') {
      const voucherId = Number(url.searchParams.get('voucher_id'));
      if (!Number.isSafeInteger(voucherId) || voucherId <= 0) return json(res, 400, { error: 'voucher_id wajib angka bulat positif.' });
      try {
        return json(res, 200, await clientFor(shop).getVoucherDetail({ voucherId }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil detail Voucher.' });
      }
    }
    if (url.pathname === '/api/voucher/create' && req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 8192);
      try {
        return json(res, 200, await clientFor(shop).addVoucher(body));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal membuat Voucher.' });
      }
    }
    if (url.pathname === '/api/voucher/end' && req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req);
      const voucherId = Number(body.voucher_id);
      if (!Number.isSafeInteger(voucherId) || voucherId <= 0) return json(res, 400, { error: 'voucher_id wajib angka bulat positif.' });
      try {
        return json(res, 200, await clientFor(shop).endVoucher({ voucherId }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengakhiri Voucher.' });
      }
    }
    return json(res, 404, { error: 'Endpoint voucher tidak ditemukan.' });
  }
  if (url.pathname.startsWith('/api/bundle/')) {
    if (!isOwner) return json(res, 403, { error: 'Hanya akun admin yang dapat mengelola Paket Diskon.' });
    const allIds = Object.keys(tokenState.shops || {});
    if (!allIds.length) return json(res, 401, { error: 'Toko belum terhubung.' });
    const shop = await ensureValidToken(url.searchParams.get('shopId') || tokenState.activeShopId || allIds[0]);
    if (!shop) return json(res, 401, { error: 'Toko belum terhubung.' });
    if (url.pathname === '/api/bundle/list' && req.method === 'GET') {
      try {
        return json(res, 200, await clientFor(shop).getBundleDealList({
          timeStatus: Number(url.searchParams.get('time_status') || 1),
          pageNo: Number(url.searchParams.get('page_no') || 1),
          pageSize: Math.min(100, Math.max(1, Number(url.searchParams.get('page_size') || 20))),
        }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil daftar Paket Diskon.' });
      }
    }
    if (url.pathname === '/api/bundle/detail' && req.method === 'GET') {
      const bundleDealId = Number(url.searchParams.get('bundle_deal_id'));
      if (!Number.isSafeInteger(bundleDealId) || bundleDealId <= 0) return json(res, 400, { error: 'bundle_deal_id wajib angka bulat positif.' });
      try {
        return json(res, 200, await clientFor(shop).getBundleDealDetail({ bundleDealId }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengambil detail Paket Diskon.' });
      }
    }
    if (url.pathname === '/api/bundle/create' && req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 8192);
      try {
        return json(res, 200, await clientFor(shop).addBundleDeal(body));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal membuat Paket Diskon.' });
      }
    }
    if (url.pathname === '/api/bundle/items/add' && req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req, 65536);
      const bundleDealId = Number(body.bundle_deal_id);
      if (!Number.isSafeInteger(bundleDealId) || bundleDealId <= 0 || !Array.isArray(body.item_list) || !body.item_list.length) {
        return json(res, 400, { error: 'bundle_deal_id dan item_list wajib diisi.' });
      }
      try {
        return json(res, 200, await clientFor(shop).addBundleDealItem({ bundleDealId, itemList: body.item_list }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal menambahkan produk ke Paket Diskon.' });
      }
    }
    if (url.pathname === '/api/bundle/end' && req.method === 'POST') {
      if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
      const body = await readJsonBody(req);
      const bundleDealId = Number(body.bundle_deal_id);
      if (!Number.isSafeInteger(bundleDealId) || bundleDealId <= 0) return json(res, 400, { error: 'bundle_deal_id wajib angka bulat positif.' });
      try {
        return json(res, 200, await clientFor(shop).endBundleDeal({ bundleDealId }));
      } catch (error) {
        return json(res, 502, { error: error.message || 'Gagal mengakhiri Paket Diskon.' });
      }
    }
    return json(res, 404, { error: 'Endpoint paket diskon tidak ditemukan.' });
  }
  return json(res, 404, { error: 'Endpoint tidak ditemukan.' });
}

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml' };
const publicSrcDir = path.resolve(root, 'src');
const publicIndex = path.resolve(root, 'index.html');
const publicRootFiles = new Set([publicIndex, path.resolve(root, 'manifest.webmanifest'), path.resolve(root, 'sw.js')]);

function resolvePublicFile(pathname) {
  const requested = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.resolve(root, `.${requested}`);
  if (publicRootFiles.has(filePath)) return filePath;
  if (filePath.startsWith(`${publicSrcDir}${path.sep}`)) return filePath;
  return null;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith('/api/')) return await routeApi(req, res, url);
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    const filePath = resolvePublicFile(url.pathname);
    if (!filePath) return json(res, 403, { error: 'Forbidden' });
    const data = await fs.readFile(filePath);
    res.writeHead(200, { 'content-type': mime[path.extname(filePath)] || 'application/octet-stream' });
    res.end(data);
  } catch (error) {
    if (res.headersSent) return res.end();
    const status = error.statusCode || (error.code === 'ENOENT' ? 404 : 500);
    console.error(`Shopee dashboard request failed (${status}, ${error.name || 'Error'}).`);
    json(res, status, { error: error.statusCode ? error.message : status === 404 ? 'Halaman tidak ditemukan.' : 'Permintaan gagal diproses.' });
  }
});

async function sendTelegramMessage(cfg, text) {
  const tgRes = await fetch(`https://api.telegram.org/bot${encodeURIComponent(cfg.telegramBotToken)}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: cfg.telegramChatId, text }),
  });
  if (!tgRes.ok) {
    return { ok: false, error: `Gagal mengirim ke Telegram (HTTP ${tgRes.status}).` };
  }
  return { ok: true };
}

async function checkAndSendBoncosAdsAlert(shopIds, adsEntries) {
  const cfg = await dataStore.loadNotifications();
  if (!cfg.enabled || !cfg.telegramBotToken || !cfg.telegramChatId) return;
  const nowWib = new Date(Date.now() + 7 * 3600_000);
  const todayWib = nowWib.toISOString().slice(0, 10);
  const fromSec = Math.floor(new Date(Date.now() - 7 * 86400_000).getTime() / 1000);
  const toSec = Math.floor(Date.now() / 1000);
  const [hppMap, posStockData, opex] = await Promise.all([
    dataStore.loadHpp(), dataStore.loadPosStock(), dataStore.loadOpex(),
  ]);
  const overviews = [];
  for (const id of shopIds) {
    const shop = await ensureValidToken(id);
    if (!shop) continue;
    overviews.push(await fetchStoreOverview(clientFor(shop), {
      fromSec, toSec, hppMap, posStockMap: posStockData.items, adsEntries, opex,
      shopId: shop.shopId, shopName: shop.shopName || `Toko ${shop.shopId}`,
    }));
  }
  if (!overviews.length) return;
  const summary = overviews.length === 1 ? overviews[0] : mergeOverviews(overviews, overviews[0].period);
  const f = summary.finance || {};
  if (!String(f.adsStatus || '').startsWith('Boncos')) return;
  const fmt = (v) => `Rp${Number(v || 0).toLocaleString('id-ID')}`;
  const text = [
    `⚠️ ALERT IKLAN BONCOS (${todayWib})`,
    `Status: ${f.adsStatus}`,
    `ROAS Aktual: ${f.roas || 0}x | BEP ROAS: ${f.bepRoas || 0}x`,
    `Biaya Iklan (7h): ${fmt(f.adSpend)} | GMV Iklan: ${fmt(f.adGmv)}`,
    `Laba Bersih: ${fmt(f.netProfit)} (${f.netMarginPct || 0}%)`,
    `Saran: Cek & turunkan bid/matikan kampanye dengan ROAS di bawah ${f.bepRoas || 0}x.`,
  ].join('\n');
  await sendTelegramMessage(cfg, text);
}

async function sendDailyTelegramReport({ force = false } = {}) {
  const cfg = await dataStore.loadNotifications();
  if (!cfg.telegramBotToken || !cfg.telegramChatId) {
    return { ok: false, error: 'Token Bot Telegram dan Chat ID belum diisi.' };
  }
  const nowWib = new Date(Date.now() + 7 * 3600_000);
  const todayWib = nowWib.toISOString().slice(0, 10);
  if (!force) {
    if (!cfg.enabled) return { ok: false, error: 'Notifikasi belum diaktifkan.' };
    if (nowWib.getUTCHours() !== cfg.dailyHourWib || cfg.lastSentDate === todayWib) {
      return { ok: false, error: 'Belum waktunya kirim.' };
    }
  }
  const allIds = Object.keys(tokenState.shops || {});
  if (!allIds.length) return { ok: false, error: 'Belum ada toko terhubung.' };
  const [hppMap, adsEntries, posStockData, opex] = await Promise.all([
    dataStore.loadHpp(), dataStore.loadAds(), dataStore.loadPosStock(), dataStore.loadOpex(),
  ]);
  const isMorningReport = cfg.dailyHourWib < 12;
  const reportDateWib = isMorningReport
    ? new Date(nowWib.getTime() - 24 * 3600_000).toISOString().slice(0, 10)
    : todayWib;
  const fromSec = Math.floor(new Date(`${reportDateWib}T00:00:00+07:00`).getTime() / 1000);
  const toSec = isMorningReport
    ? Math.floor(new Date(`${reportDateWib}T23:59:59+07:00`).getTime() / 1000)
    : Math.floor(Date.now() / 1000);
  const overviews = [];
  for (const id of allIds) {
    const shop = await ensureValidToken(id);
    if (!shop) continue;
    overviews.push(await fetchStoreOverview(clientFor(shop), {
      fromSec, toSec, hppMap, posStockMap: posStockData.items, adsEntries, opex,
      shopId: shop.shopId, shopName: shop.shopName || `Toko ${shop.shopId}`,
    }));
  }
  if (!overviews.length) return { ok: false, error: 'Gagal memuat data toko.' };
  const summary = overviews.length === 1 ? overviews[0] : mergeOverviews(overviews, overviews[0].period);
  const f = summary.finance || {};
  const audit = buildStoreAudit({
    products: summary.products || [],
    finance: f,
    orderSummary: summary.orderSummary || {},
  });
  const emptyStock = audit.stats.emptyStockCount;
  const oversellRisk = audit.stats.oversellRiskCount;
  const fmt = (v) => `Rp${Number(v || 0).toLocaleString('id-ID')}`;
  const adsLine = String(f.adsStatus || '').startsWith('Boncos')
    ? `⚠️ Iklan: ${f.adsStatus} (ROAS ${f.roas || 0}x < BEP ${f.bepRoas || 0}x)`
    : `Iklan: ${f.adsStatus || 'Belum ada iklan'} (ROAS ${f.roas || 0}x | BEP ${f.bepRoas || 0}x)`;
  const issueLines = audit.issues.length
    ? audit.issues.slice(0, 5).map((item, idx) => `${idx + 1}. [${item.severity}] ${item.title} — ${item.action}`)
    : ['✅ Tidak ada masalah besar terdeteksi hari ini.'];
  const headerLabel = isMorningReport
    ? `☀️ Laporan Pagi Shopee (Data ${reportDateWib})`
    : `Laporan Harian Shopee (${reportDateWib})`;
  const text = [
    headerLabel,
    `Skor Kesehatan Toko: ${audit.score}/100 (${audit.grade})`,
    '',
    `Order: ${summary.orderSummary?.all || 0} (Selesai: ${summary.orderSummary?.completed || 0}, Mendesak <24j: ${summary.orderSummary?.urgentShip || 0}, Retur: ${summary.orderSummary?.toReturn || 0})`,
    `Omzet Kotor: ${fmt(f.grossRevenue)}`,
    `Escrow Bersih: ${fmt(f.escrowTotal)} (Potongan: ${fmt(f.totalFees)}${f.escrowMissingCount ? `, ${f.escrowMissingCount} belum final` : ''})`,
    `HPP: ${fmt(f.totalHpp)} | Opex: ${fmt(f.opexTotal)} | Iklan: ${fmt(f.adSpend)}`,
    adsLine,
    `Laba Bersih: ${fmt(f.netProfit)} (${f.netMarginPct || 0}%)`,
    `Stok Kosong: ${emptyStock} | Rawan Oversell (Shopee > POS): ${oversellRisk}`,
    '',
    'Yang Kurang & Perlu Diperbaiki:',
    ...issueLines,
  ].join('\n');

  const sent = await sendTelegramMessage(cfg, text);
  if (!sent.ok) return sent;
  if (!force) await dataStore.saveNotifications({ lastSentDate: todayWib });
  return { ok: true };
}

setInterval(() => {
  sendDailyTelegramReport({ force: false }).catch(() => {});
}, 60_000).unref();

server.listen(port, host, () => console.log(`Shopee Growth Advisor berjalan di http://${host}:${port}`));
