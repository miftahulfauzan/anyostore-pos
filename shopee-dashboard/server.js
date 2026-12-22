import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAuthUrl, createSignature, createShopeeClient, fetchAdsOverview, fetchStoreOverview, getShopeeApiBase, refreshAccessToken, validateAdsEditPayload } from './src/shopee-api.js';
import { createSessionAuth } from './src/session-auth.js';
import { loadTokenState, saveTokenState } from './src/token-store.js';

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
const tokenEncryptionKey = process.env.SHOPEE_TOKEN_ENCRYPTION_KEY;
const tokenStore = { filePath: tokenFilePath, encryptionKey: tokenEncryptionKey };
const tokenState = await loadTokenState(tokenStore);
const sessionAuth = createSessionAuth({
  username: process.env.SHOPEE_DASHBOARD_USERNAME,
  password: process.env.SHOPEE_DASHBOARD_PASSWORD,
  secret: process.env.SHOPEE_SESSION_SECRET,
  reviewerUsername: process.env.SHOPEE_REVIEW_USERNAME,
  reviewerPassword: process.env.SHOPEE_REVIEW_PASSWORD,
  reviewerExpiresAt: process.env.SHOPEE_REVIEW_EXPIRES_AT,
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

function client() {
  return createShopeeClient({ accessToken: tokenState.accessToken, shopId: tokenState.shopId });
}

async function ensureValidToken() {
  if (!tokenState.accessToken || !tokenState.shopId) return false;
  if (tokenState.expiresAt && Date.now() >= tokenState.expiresAt - 60_000 && tokenState.refreshToken) {
    const refreshed = await refreshAccessToken({
      partnerId: process.env.SHOPEE_PARTNER_ID,
      partnerKey: process.env.SHOPEE_PARTNER_KEY,
      refreshToken: tokenState.refreshToken,
      shopId: tokenState.shopId,
    });
    tokenState.accessToken = refreshed.access_token;
    tokenState.refreshToken = refreshed.refresh_token || tokenState.refreshToken;
    tokenState.expiresAt = Date.now() + Number(refreshed.expire_in || 4 * 60 * 60) * 1000;
    await saveTokenState({ ...tokenStore, state: tokenState });
  }
  return true;
}

async function routeApi(req, res, url) {
  if (url.pathname === '/api/health') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    return json(res, 200, { ok: true, release_sha: process.env.RELEASE_SHA || 'dev' });
  }
  if (url.pathname === '/api/session') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    return json(res, 200, { authenticated: sessionAuth.isAuthenticated(req) });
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
    const role = sessionAuth.authenticate(body.username, body.password);
    if (!role) {
      recordFailedLogin(clientKey);
      return json(res, 401, { error: 'Username atau password salah.' });
    }
    failedLoginAttempts.delete(clientKey);
    return json(res, 200, { authenticated: true }, { 'set-cookie': sessionAuth.issueCookie(body.username, role) });
  }
  if (url.pathname === '/api/auth/logout') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    return json(res, 200, { authenticated: false }, { 'set-cookie': sessionAuth.clearCookie() });
  }
  if (url.pathname === '/api/auth/callback') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (sessionAuth.getSession(req)?.role !== 'admin') return json(res, 403, { error: 'Otorisasi toko harus dimulai dari akun admin.' });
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
    tokenState.accessToken = payload.access_token;
    tokenState.refreshToken = payload.refresh_token;
    tokenState.shopId = String(shopId);
    tokenState.expiresAt = Date.now() + Number(payload.expire_in || 4 * 60 * 60) * 1000;
    await saveTokenState({ ...tokenStore, state: tokenState });
    res.writeHead(302, { location: `${appOrigin}/#overview?connected=1` });
    return res.end();
  }

  if (!sessionAuth.isAuthenticated(req)) return json(res, 401, { error: 'Silakan masuk untuk melanjutkan.' });
  if (url.pathname === '/api/status') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (sessionAuth.getSession(req)?.role === 'reviewer') {
      return json(res, 200, { configured: false, connected: false, shopId: null, reviewer: true });
    }
    return json(res, 200, { configured: configReady(), connected: Boolean(tokenState.accessToken && tokenState.shopId), shopId: tokenState.shopId || null });
  }
  if (url.pathname === '/api/auth/start') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (sessionAuth.getSession(req)?.role !== 'admin') return json(res, 403, { error: 'Akun reviewer tidak dapat menghubungkan toko.' });
    if (!configReady()) return json(res, 503, { error: 'Partner ID dan Partner Key Shopee belum dikonfigurasi di server.' });
    const { state, nonce } = createOAuthState();
    res.writeHead(302, {
      location: buildAuthUrl({ partnerId: process.env.SHOPEE_PARTNER_ID, redirectUrl, state }),
      'set-cookie': `${oauthCookieName}=${encodeURIComponent(nonce)}; Path=/api/auth/callback; HttpOnly; Secure; SameSite=Lax; Max-Age=900`,
      'cache-control': 'no-store',
    });
    return res.end();
  }
  if (url.pathname === '/api/shop/overview') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (sessionAuth.getSession(req)?.role !== 'admin') return json(res, 403, { error: 'Akun reviewer hanya dapat melihat data demo.' });
    if (!(await ensureValidToken())) return json(res, 401, { error: 'Toko belum terhubung.' });
    return json(res, 200, await fetchStoreOverview(client()));
  }
  if (url.pathname === '/api/ads/overview') {
    if (req.method !== 'GET') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (sessionAuth.getSession(req)?.role !== 'admin') return json(res, 403, { error: 'Akun reviewer tidak dapat mengakses data iklan.' });
    if (!(await ensureValidToken())) return json(res, 401, { error: 'Toko belum terhubung.' });
    const startDate = url.searchParams.get('start_date') || undefined;
    const endDate = url.searchParams.get('end_date') || undefined;
    if ((startDate && !/^\d{2}-\d{2}-\d{4}$/.test(startDate)) || (endDate && !/^\d{2}-\d{2}-\d{4}$/.test(endDate))) {
      return json(res, 400, { error: 'Format tanggal harus DD-MM-YYYY.' });
    }
    return json(res, 200, await fetchAdsOverview(client(), { startDate, endDate }));
  }
  if (url.pathname === '/api/ads/campaign/edit') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Metode tidak diizinkan.' });
    if (!hasSameOrigin(req)) return json(res, 403, { error: 'Permintaan tidak diizinkan.' });
    if (sessionAuth.getSession(req)?.role !== 'admin') return json(res, 403, { error: 'Akun reviewer tidak dapat mengubah iklan.' });
    if (!(await ensureValidToken())) return json(res, 401, { error: 'Toko belum terhubung.' });
    const body = await readJsonBody(req);
    let validated;
    try {
      validated = validateAdsEditPayload(body);
    } catch (error) {
      return json(res, 400, { error: error.message });
    }
    return json(res, 200, await client().editGmsProductCampaign(validated));
  }
  return json(res, 404, { error: 'Endpoint tidak ditemukan.' });
}

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const publicSrcDir = path.resolve(root, 'src');
const publicIndex = path.resolve(root, 'index.html');

function resolvePublicFile(pathname) {
  const requested = pathname === '/' ? '/index.html' : pathname;
  const filePath = path.resolve(root, `.${requested}`);
  if (filePath === publicIndex) return filePath;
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

server.listen(port, host, () => console.log(`Shopee Growth Advisor berjalan di http://${host}:${port}`));
