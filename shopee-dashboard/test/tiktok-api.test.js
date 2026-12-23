import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSellerAuthUrl,
  createSignature,
  createTikTokShopClient,
  exchangeCodeForToken,
  refreshAccessToken,
} from '../src/tiktok-api.js';

test('createSignature follows TikTok Shop HMAC-SHA256 signing rules', () => {
  const sign = createSignature({
    appSecret: 'e59af819cc',
    path: '/authorization/202309/shops',
    query: { app_key: '29a39d' },
    timestamp: 1623812664,
    body: '',
  });
  assert.equal(sign, 'b596b73e0cc6de07ac26f036364178ab16b0a907af13d43f0a0cd2345f582dc8');
});

test('createSignature sorts query params, excludes sign/access_token, and includes body', () => {
  const sign = createSignature({
    appSecret: 'secret',
    path: '/order/202309/orders/search',
    query: { page_size: 20, app_key: 'key', shop_cipher: 'cipher', sign: 'ignored', access_token: 'ignored' },
    timestamp: 1700000000,
    body: '{"page_size":20}',
  });
  assert.equal(sign, createSignature({
    appSecret: 'secret',
    path: '/order/202309/orders/search',
    query: { app_key: 'key', shop_cipher: 'cipher', page_size: '20' },
    timestamp: 1700000000,
    body: '{"page_size":20}',
  }));
  assert.match(sign, /^[0-9a-f]{64}$/);
});

test('buildSellerAuthUrl includes service_id and state', () => {
  const url = new URL(buildSellerAuthUrl({ serviceId: '12345', state: 'abc' }));
  assert.equal(url.origin + url.pathname, 'https://services.tiktokshop.com/open/authorize');
  assert.equal(url.searchParams.get('service_id'), '12345');
  assert.equal(url.searchParams.get('state'), 'abc');
});

test('exchangeCodeForToken and refreshAccessToken call TikTok token endpoints', async () => {
  const calls = [];
  const mockFetch = async (url) => {
    calls.push(String(url));
    return new Response(JSON.stringify({
      code: 0,
      message: 'success',
      data: { access_token: 'tok', refresh_token: 'ref', access_token_expire_in: 1700604800, refresh_token_expire_in: 1701209600, open_id: 'open-1' },
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const exchanged = await exchangeCodeForToken({ appKey: 'k', appSecret: 's', authCode: 'code-1', authBase: 'https://auth.example', fetchImpl: mockFetch });
  assert.equal(exchanged.access_token, 'tok');
  assert.match(calls[0], /\/api\/v2\/token\/get\?/);
  assert.match(calls[0], /grant_type=authorized_code/);
  assert.match(calls[0], /auth_code=code-1/);

  const refreshed = await refreshAccessToken({ appKey: 'k', appSecret: 's', refreshToken: 'ref', authBase: 'https://auth.example', fetchImpl: mockFetch });
  assert.equal(refreshed.refresh_token, 'ref');
  assert.match(calls[1], /\/api\/v2\/token\/refresh\?/);
  assert.match(calls[1], /grant_type=refresh_token/);
});

test('createTikTokShopClient signs requests, sends access token header, and parses data', async () => {
  const calls = [];
  const mockFetch = async (url, init = {}) => {
    calls.push({ url: new URL(String(url)), method: init.method || 'GET', headers: init.headers || {}, body: init.body || '' });
    return new Response(JSON.stringify({ code: 0, message: 'Success', data: { shops: [{ id: '1', name: 'Toko' }] } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const client = createTikTokShopClient({
    appKey: 'key',
    appSecret: 'secret',
    accessToken: 'access-token',
    shopCipher: 'shop-cipher',
    apiBase: 'https://open-api.example',
    fetchImpl: mockFetch,
    now: () => 1700000000,
  });

  const shops = await client.getAuthorizedShops();
  assert.equal(shops.data.shops[0].name, 'Toko');
  assert.equal(calls[0].headers['x-tts-access-token'], 'access-token');
  assert.equal(calls[0].url.searchParams.get('app_key'), 'key');
  assert.equal(calls[0].url.searchParams.get('timestamp'), '1700000000');
  assert.equal(calls[0].url.searchParams.has('shop_cipher'), false);
  const firstParams = Object.fromEntries([...calls[0].url.searchParams].filter(([key]) => key !== 'sign' && key !== 'timestamp'));
  assert.equal(
    calls[0].url.searchParams.get('sign'),
    createSignature({ appSecret: 'secret', path: '/authorization/202309/shops', query: firstParams, timestamp: 1700000000, body: '' })
  );

  await client.searchOrders({ pageSize: 20, sortOrder: 'DESC', filters: { create_time_ge: 100, create_time_lt: 200, order_status: 'COMPLETED' } });
  const orderCall = calls[1];
  assert.equal(orderCall.method, 'POST');
  assert.equal(orderCall.url.pathname, '/order/202309/orders/search');
  assert.equal(orderCall.url.searchParams.get('shop_cipher'), 'shop-cipher');
  assert.equal(orderCall.url.searchParams.get('page_size'), '20');
  const orderBody = JSON.parse(orderCall.body);
  assert.equal(orderBody.page_size, 20);
  assert.equal(orderBody.create_time_ge, 100);
  assert.equal(orderBody.order_status, 'COMPLETED');
  const orderParams = Object.fromEntries([...orderCall.url.searchParams].filter(([key]) => key !== 'sign' && key !== 'timestamp'));
  assert.equal(
    orderCall.url.searchParams.get('sign'),
    createSignature({ appSecret: 'secret', path: '/order/202309/orders/search', query: orderParams, timestamp: 1700000000, body: orderCall.body })
  );
});

test('createTikTokShopClient throws TikTok error message on non-zero code', async () => {
  const mockFetch = async () => new Response(JSON.stringify({ code: 12052260, message: 'The product ID does not exist' }), { status: 200 });
  const client = createTikTokShopClient({
    appKey: 'key',
    appSecret: 'secret',
    accessToken: 'token',
    shopCipher: 'cipher',
    fetchImpl: mockFetch,
  });
  await assert.rejects(() => client.getProduct('123'), /The product ID does not exist \(kode 12052260\)/);
});
