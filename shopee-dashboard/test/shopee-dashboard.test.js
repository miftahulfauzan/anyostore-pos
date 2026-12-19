import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { createDataStore } from '../src/data-store.js';
import {
  buildRecommendations,
  inventoryAlerts,
  parseKeywordCsv,
  recommendCampaigns,
  recommendTitles,
  scoreProduct,
  trendLabel,
} from '../src/recommendations.js';
import { buildAuthUrl, createSignature } from '../src/shopee-api.js';
import { loadTokenState, saveTokenState } from '../src/token-store.js';

test('scoreProduct dan buildRecommendations mengurutkan prioritas dari tertinggi', () => {
  const highPriority = {
    id: 'p1',
    name: 'Kaos Polos',
    title: 'Kaos',
    stock: 0,
    orders7d: 0,
    ordersPrevious7d: 10,
    keywords: [{ keyword: 'kaos polos wanita', volume: 12000 }],
  };
  const stable = {
    id: 'p2',
    name: 'Celana Jeans',
    title: 'Celana Jeans Wanita Highwaist Denim',
    stock: 50,
    orders7d: 12,
    ordersPrevious7d: 10,
    keywords: [],
  };

  const high = scoreProduct(highPriority);
  assert.equal(high.priority, 'Tinggi');
  assert.equal(high.value, 100);
  assert.ok(high.reasons.length >= 3);

  const low = scoreProduct(stable);
  assert.equal(low.priority, 'Rendah');

  const ranked = buildRecommendations([stable, highPriority]);
  assert.deepEqual(ranked.map((item) => item.productId), ['p1', 'p2']);
});

test('recommendTitles menyaring konflik gender dan jenis pakaian', () => {
  const titles = recommendTitles({
    productName: 'Kemeja Denim Wanita',
    category: 'Kemeja Wanita',
    attributes: ['Oversize', 'Biru'],
    keywords: [
      { keyword: 'kemeja denim wanita oversize', volume: 15000 },
      { keyword: 'kemeja denim pria lengan panjang', volume: 25000 },
      { keyword: 'celana jeans wanita highwaist', volume: 30000 },
    ],
  });

  assert.equal(titles.length, 1);
  assert.equal(titles[0].keyword, 'kemeja denim wanita oversize');
  assert.ok(titles[0].title.length <= 120);
});

test('parseKeywordCsv, trendLabel, inventoryAlerts, dan recommendCampaigns bekerja akurat', () => {
  const keywords = parseKeywordCsv('keyword,volume\nkemeja denim,1200\nbaris kosong,0\ninvalid,abc\ncelana jeans,800');
  assert.deepEqual(keywords, [
    { keyword: 'kemeja denim', volume: 1200 },
    { keyword: 'celana jeans', volume: 800 },
  ]);

  assert.equal(trendLabel(10, 5), 'Naik');
  assert.equal(trendLabel(3, 8), 'Turun');
  assert.equal(trendLabel(5, 5), 'Stabil');

  const products = [
    { id: '1', name: 'A', stock: 0, orders7d: 8, margin: 0.3 },
    { id: '2', name: 'B', stock: 4, orders7d: 6, margin: 0.28 },
    { id: '3', name: 'C', stock: 20, orders7d: 10, margin: 0.2 },
    { id: '4', name: 'D', stock: 15, orders7d: 9, margin: 0.35 },
  ];

  assert.deepEqual(
    inventoryAlerts(products).map((item) => [item.productId, item.type]),
    [['1', 'Stok habis'], ['2', 'Stok menipis']],
  );
  assert.deepEqual(
    recommendCampaigns(products).map((item) => item.productId),
    ['4', '2'],
  );
});

test('createSignature dan buildAuthUrl menghasilkan format Shopee Open Platform yang benar', () => {
  const baseSig = createSignature({
    partnerId: '12345',
    path: '/api/v2/shop/auth_partner',
    timestamp: 1700000000,
    partnerKey: 'secret-key',
  });
  const expectedBase = crypto
    .createHmac('sha256', 'secret-key')
    .update('12345/api/v2/shop/auth_partner1700000000')
    .digest('hex');
  assert.equal(baseSig, expectedBase);

  const shopSig = createSignature({
    partnerId: '12345',
    path: '/api/v2/order/get_order_list',
    timestamp: 1700000000,
    accessToken: 'tok',
    shopId: '999',
    partnerKey: 'secret-key',
  });
  const expectedShop = crypto
    .createHmac('sha256', 'secret-key')
    .update('12345/api/v2/order/get_order_list1700000000tok999')
    .digest('hex');
  assert.equal(shopSig, expectedShop);

  const authUrl = new URL(buildAuthUrl({
    partnerId: '12345',
    redirectUrl: 'https://shopee.anyostore.id/callback',
    state: 'abc-state',
  }));
  assert.equal(authUrl.searchParams.get('partner_id'), '12345');
  assert.equal(authUrl.searchParams.get('auth_type'), 'seller');
  assert.equal(authUrl.searchParams.get('state'), 'abc-state');
});

test('token-store mengenkripsi, mendekripsi, dan menolak kunci yang salah', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'shopee-token-test-'));
  const filePath = join(dir, 'tokens.enc');
  const key = crypto.randomBytes(32).toString('base64');
  const wrongKey = crypto.randomBytes(32).toString('base64');

  try {
    const empty = await loadTokenState({ filePath, encryptionKey: key });
    assert.deepEqual(empty, { activeShopId: '', shops: {} });

    await saveTokenState({
      filePath,
      encryptionKey: key,
      state: {
        activeShopId: '101',
        shops: {
          101: {
            shopId: '101',
            shopName: 'Anyostore',
            accessToken: 'access-123',
            refreshToken: 'refresh-456',
            expiresAt: 1800000000000,
            connectedAt: 1700000000000,
          },
        },
      },
    });

    const loaded = await loadTokenState({ filePath, encryptionKey: key });
    assert.equal(loaded.activeShopId, '101');
    assert.equal(loaded.shops['101'].accessToken, 'access-123');
    assert.equal(loaded.shops['101'].shopName, 'Anyostore');

    await assert.rejects(
      () => loadTokenState({ filePath, encryptionKey: wrongKey }),
      /could not be decrypted/,
    );
    await assert.rejects(
      () => loadTokenState({ filePath, encryptionKey: 'terlalu-pendek' }),
      /exactly 32 bytes/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('data-store menormalisasi HPP, iklan, opex, dan snapshot secara atomik', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'shopee-data-test-'));
  const store = createDataStore(dir);

  try {
    const hpp = await store.saveHpp({ sku1: 45000.6, sku2: -10, sku3: 'bukan-angka' });
    assert.deepEqual(hpp, { sku1: 45001 });
    assert.deepEqual(await store.loadHpp(), { sku1: 45001 });

    const ads = await store.saveAds([
      { shopId: '101', date: '2026-12-01', spend: 50000, gmv: 250000, clicks: 40, orders: 5 },
      { shopId: '101', date: 'invalid-date', spend: 999 },
      { shopId: '101', date: '2026-12-01', spend: 75000, gmv: 300000, clicks: 60, orders: 6 },
    ]);
    assert.equal(ads.length, 1);
    assert.equal(ads[0].spend, 75000);
    assert.deepEqual(await store.loadAds(), ads);

    await store.saveOpex({ dailyFixedCost: 120000.4, packingPerOrder: -500 });
    assert.deepEqual(await store.loadOpex(), { dailyFixedCost: 120000, packingPerOrder: 0 });

    await store.saveSnapshot('shop_101', { ok: true, count: 3 });
    assert.deepEqual(await store.loadSnapshot('shop_101'), { ok: true, count: 3 });
    assert.equal(await store.loadSnapshot('../../../etc/passwd'), await store.loadSnapshot('etcpasswd'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
