import crypto from 'node:crypto';

export function getApiBase() {
  return process.env.TIKTOK_SHOP_API_BASE || 'https://open-api.tiktokglobalshop.com';
}

export function getAuthBase() {
  return process.env.TIKTOK_SHOP_AUTH_BASE || 'https://auth.tiktok-shops.com';
}

export function getSellerAuthorizeBase() {
  return process.env.TIKTOK_SHOP_AUTHORIZE_BASE || 'https://services.tiktokshop.com/open/authorize';
}

export function buildSellerAuthUrl({ serviceId, state, authorizeBase = getSellerAuthorizeBase() }) {
  if (!serviceId) throw new Error('TIKTOK_SHOP_SERVICE_ID belum diatur.');
  const url = new URL(authorizeBase);
  url.searchParams.set('service_id', String(serviceId));
  if (state) url.searchParams.set('state', String(state));
  return url.toString();
}

// TikTok Shop Open API 202309+:
// HMAC-SHA256(app_secret + path + sorted(key+value except sign/access_token) + exact body + app_secret)
export function createSignature({ appSecret, path, query = {}, body = '', timestamp = Math.floor(Date.now() / 1000) }) {
  const params = { ...query, timestamp };
  const keys = Object.keys(params)
    .filter((key) => key !== 'sign' && key !== 'access_token' && params[key] !== undefined && params[key] !== null && params[key] !== '')
    .sort();
  const queryString = keys.map((key) => `${key}${params[key]}`).join('');
  const bodyString = typeof body === 'string' ? body : JSON.stringify(body || {});
  const base = `${appSecret}${path}${queryString}${bodyString}${appSecret}`;
  return crypto.createHmac('sha256', appSecret).update(base).digest('hex');
}

async function requestToken({ authBase, params, fetchImpl = fetch }) {
  const url = new URL('/api/v2/token/get', authBase);
  const refreshUrl = new URL('/api/v2/token/refresh', authBase);
  const target = params.grant_type === 'refresh_token' ? refreshUrl : url;
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') target.searchParams.set(key, String(value));
  });
  const response = await fetchImpl(target, { headers: { accept: 'application/json' } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || Number(payload.code) !== 0 || !payload.data?.access_token) {
    throw new Error(payload.message || `TikTok Shop token API HTTP ${response.status}`);
  }
  return payload.data;
}

export async function exchangeCodeForToken({ appKey, appSecret, authCode, authBase = getAuthBase(), fetchImpl = fetch }) {
  return requestToken({
    authBase,
    fetchImpl,
    params: {
      app_key: appKey,
      app_secret: appSecret,
      auth_code: authCode,
      grant_type: 'authorized_code',
    },
  });
}

export async function refreshAccessToken({ appKey, appSecret, refreshToken, authBase = getAuthBase(), fetchImpl = fetch }) {
  return requestToken({
    authBase,
    fetchImpl,
    params: {
      app_key: appKey,
      app_secret: appSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    },
  });
}

function cleanQuery(query) {
  return Object.fromEntries(
    Object.entries(query).filter(([, value]) => value !== undefined && value !== null && value !== '')
  );
}

export function createTikTokShopClient({
  appKey,
  appSecret,
  accessToken,
  shopCipher = '',
  apiBase = getApiBase(),
  fetchImpl = fetch,
  now = () => Math.floor(Date.now() / 1000),
} = {}) {
  if (!appKey) throw new Error('TIKTOK_SHOP_APP_KEY belum diatur.');
  if (!appSecret) throw new Error('TIKTOK_SHOP_APP_SECRET belum diatur.');

  async function request(path, { method = 'GET', query = {}, body, withShopCipher = true, withAccessToken = true } = {}) {
    const params = cleanQuery({
      app_key: appKey,
      ...(withShopCipher && shopCipher ? { shop_cipher: shopCipher } : {}),
      ...query,
    });
    const timestamp = now();
    const bodyText = body !== undefined ? JSON.stringify(body) : '';
    const sign = createSignature({ appSecret, path, query: params, body: bodyText, timestamp: Number(timestamp) });
    params.timestamp = timestamp;
    params.sign = sign;
    const url = new URL(`${apiBase}${path}`);
    Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, String(value)));
    const headers = { accept: 'application/json', 'content-type': 'application/json' };
    if (withAccessToken) {
      if (!accessToken) throw new Error('TikTok Shop belum terhubung. Otorisasi toko terlebih dahulu.');
      headers['x-tts-access-token'] = accessToken;
    }
    const response = await fetchImpl(url, {
      method,
      headers,
      ...(bodyText ? { body: bodyText } : {}),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || (payload.code !== undefined && Number(payload.code) !== 0)) {
      const code = payload.code !== undefined ? ` (kode ${payload.code})` : '';
      throw new Error(`${payload.message || `TikTok Shop API HTTP ${response.status}`}${code}`);
    }
    return payload;
  }

  return {
    getAuthorizedShops() {
      return request('/authorization/202309/shops', { withShopCipher: false });
    },
    getActiveShops() {
      return request('/seller/202309/shops', { withShopCipher: false });
    },
    searchOrders({ pageSize = 20, pageToken = '', sortField = '', sortOrder = '', filters = {} } = {}) {
      const payload = { page_size: pageSize };
      if (pageToken) payload.page_token = pageToken;
      if (sortField) payload.sort_field = sortField;
      if (sortOrder) payload.sort_order = sortOrder;
      return request('/order/202309/orders/search', {
        method: 'POST',
        query: { page_size: pageSize, ...(pageToken ? { page_token: pageToken } : {}), ...(sortField ? { sort_field: sortField } : {}), ...(sortOrder ? { sort_order: sortOrder } : {}) },
        body: { ...filters, ...payload },
      });
    },
    getOrderDetail(ids) {
      const list = Array.isArray(ids) ? ids : String(ids || '').split(',');
      const clean = list.map((id) => String(id).trim()).filter(Boolean);
      if (!clean.length) throw new Error('ids order wajib diisi.');
      return request('/order/202309/orders', { query: { ids: clean.join(',') } });
    },
    searchProducts({ pageSize = 20, pageToken = '', filters = {} } = {}) {
      return request('/product/202309/products/search', {
        method: 'POST',
        query: { page_size: pageSize, ...(pageToken ? { page_token: pageToken } : {}) },
        body: { page_size: pageSize, ...filters },
      });
    },
    getProduct(productId, { locale } = {}) {
      if (!productId) throw new Error('product_id wajib diisi.');
      return request(`/product/202309/products/${encodeURIComponent(String(productId))}`, {
        query: locale ? { locale } : {},
      });
    },
    updateInventory(productId, skus) {
      if (!productId) throw new Error('product_id wajib diisi.');
      if (!Array.isArray(skus) || !skus.length) throw new Error('skus wajib diisi.');
      return request(`/product/202309/products/${encodeURIComponent(String(productId))}/inventory/update`, {
        method: 'POST',
        body: { skus },
      });
    },
    updatePrice(productId, skus) {
      if (!productId) throw new Error('product_id wajib diisi.');
      if (!Array.isArray(skus) || !skus.length) throw new Error('skus wajib diisi.');
      return request(`/product/202309/products/${encodeURIComponent(String(productId))}/prices/update`, {
        method: 'POST',
        body: { skus },
      });
    },
    searchReturns({ pageSize = 20, pageToken = '', sortField = '', sortOrder = '', filters = {} } = {}) {
      return request('/return_refund/202309/returns/search', {
        method: 'POST',
        query: {
          page_size: String(pageSize),
          ...(pageToken ? { page_token: pageToken } : {}),
          ...(sortField ? { sort_field: sortField } : {}),
          ...(sortOrder ? { sort_order: sortOrder } : {}),
        },
        body: filters,
      });
    },
    getStatements({ statementTimeGe, statementTimeLt, paymentStatus = '', pageSize = 20, pageToken = '', sortOrder = 'DESC' } = {}) {
      return request('/finance/202309/statements', {
        query: {
          statement_time_ge: statementTimeGe,
          statement_time_lt: statementTimeLt,
          ...(paymentStatus ? { payment_status: paymentStatus } : {}),
          page_size: pageSize,
          ...(pageToken ? { page_token: pageToken } : {}),
          sort_field: 'statement_time',
          sort_order: sortOrder,
        },
      });
    },
  };
}
