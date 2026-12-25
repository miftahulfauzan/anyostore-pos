import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { createDataStore } from '../src/data-store.js';
import {
  buildRecommendations,
  buildStoreAudit,
  inventoryAlerts,
  parseKeywordCsv,
  recommendCampaigns,
  recommendTitles,
  scoreProduct,
  trendLabel,
} from '../src/recommendations.js';
import { aggregateMetrics, buildAuthUrl, createSignature, extractStock, fetchStoreOverview } from '../src/shopee-api.js';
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
    // 75.000 sebelum PPN → 83.250 incl. PPN 11%
    assert.equal(ads[0].spend, 83250);
    assert.equal(ads[0].expenseIncludesPpn, true);
    assert.equal(ads[0].spendExPpn, 75000);
    assert.equal(ads[0].ppnAmount, 8250);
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

test('extractStock membaca stok summary, seller_stock, model_stock_total, dan legacy stock_info', () => {
  assert.equal(extractStock({ stock_info_v2: { summary_info: { total_available_stock: 15 } } }), 15);
  assert.equal(extractStock({ stock_info_v2: { summary_info: { total_available_stock: 0 }, seller_stock: [{ stock: 4 }, { stock: 6 }] } }), 10);
  assert.equal(extractStock({ stock_info_v2: { summary_info: { total_available_stock: 0 }, shopee_stock: [{ available_stock: 7 }] } }), 7);
  assert.equal(extractStock({ has_model_stock_fetched: true, model_stock_total: 23, stock_info_v2: { summary_info: { total_available_stock: 0 } } }), 23);
  assert.equal(extractStock({ stock_info: [{ current_stock: 3 }, { normal_stock: 5 }] }), 8);
  assert.equal(extractStock({}), 0);
});

test('fetchStoreOverview menarik stok model varian dan menyelaraskan potongan dengan escrow', async () => {
  const client = {
    async getItemList() {
      return { response: { item: [{ item_id: 10 }], has_next_page: false } };
    },
    async getItemBaseInfo() {
      return {
        response: {
          item_list: [
            { item_id: 10, item_name: 'Kemeja Denim Wanita Oversize', has_model: true, stock_info_v2: { summary_info: { total_available_stock: 0 } } },
          ],
        },
      };
    },
    async getModelList() {
      return {
        response: {
          model: [
            { stock_info_v2: { seller_stock: [{ stock: 8 }] } },
            { stock_info_v2: { seller_stock: [{ stock: 12 }] } },
          ],
        },
      };
    },
    async getOrderList({ timeFrom }) {
      const isCurrent = timeFrom >= 1700100000;
      return { response: { order_list: [{ order_sn: isCurrent ? 'ORD-CUR' : 'ORD-PREV' }], more: false } };
    },
    async getOrderDetail(list) {
      if (list[0] === 'ORD-CUR') {
        return { response: { order_list: [{ order_sn: 'ORD-CUR', order_status: 'COMPLETED', create_time: 1700100100, total_amount: 100000, item_list: [{ item_id: 10, model_quantity_purchased: 1, model_discounted_price: 100000 }] }] } };
      }
      return { response: { order_list: [{ order_sn: 'ORD-PREV', order_status: 'COMPLETED', create_time: 1700000100, total_amount: 80000, item_list: [{ item_id: 10, model_quantity_purchased: 1, model_discounted_price: 80000 }] }] } };
    },
    async getEscrowDetail() {
      return {
        response: {
          order_income: {
            order_selling_price: 100000,
            buyer_total_amount: 85000,
            escrow_amount: 88000,
            commission_fee: 8000,
            service_fee: 4000,
            voucher_from_seller: 15000,
          },
        },
      };
    },
  };

  const overview = await fetchStoreOverview(client, { fromSec: 1700100000, toSec: 1700186400 });
  assert.equal(overview.products[0].stock, 20);
  assert.equal(overview.finance.grossRevenue, 100000);
  assert.equal(overview.finance.escrowTotal, 88000);
  assert.equal(overview.finance.totalFees, 12000);
  assert.equal(overview.finance.grossRevenue - overview.finance.totalFees, overview.finance.escrowTotal);
  assert.equal(overview.finance.grossChangePct, 25);
  assert.equal(overview.finance.escrowMissingCount, 0);
});

test('aggregateMetrics menghitung escrowMissingCount ketika escrow tidak tersedia', () => {
  const res = aggregateMetrics({
    orders: [{ order_sn: 'NO-ESCROW', order_status: 'READY_TO_SHIP', create_time: 1700100100, total_amount: 50000, item_list: [] }],
    escrowBySn: new Map(),
  });
  assert.equal(res.finance.escrowMissingCount, 1);
  assert.equal(res.finance.grossRevenue, 50000);
  assert.equal(res.finance.escrowTotal, 50000);
});

test('buildStoreAudit menilai kesehatan toko dan mengurutkan masalah prioritas', () => {
  const unhealthy = buildStoreAudit({
    products: [
      { id: '1', name: 'A', title: 'Kaos', stock: 0, posStock: null, orders7d: 2, ordersPrevious7d: 5, hppUnit: 0 },
      { id: '2', name: 'B', title: 'Kemeja Denim Wanita', stock: 10, posStock: 4, orders7d: 0, ordersPrevious7d: 0, hppUnit: 0 },
    ],
    finance: { adSpend: 0, opexTotal: 0, escrowMissingCount: 1, adsStatus: 'Belum ada iklan' },
    orderSummary: { urgentShip: 2, toReturn: 1 },
  });
  assert.equal(unhealthy.grade, 'Kritis');
  assert.ok(unhealthy.score < 55);
  assert.ok(unhealthy.issues.some((i) => i.code === 'empty_stock'));
  assert.ok(unhealthy.issues.some((i) => i.code === 'oversell_risk'));
  assert.ok(unhealthy.issues.some((i) => i.code === 'missing_hpp'));
  assert.ok(unhealthy.issues.some((i) => i.code === 'urgent_ship'));
  assert.ok(unhealthy.issues.some((i) => i.code === 'escrow_incomplete'));
  assert.equal(unhealthy.issues[0].severity, 'Tinggi');

  const healthy = buildStoreAudit({
    products: [{ id: '1', name: 'Kemeja Denim Wanita', title: 'Kemeja Denim Wanita Oversize', stock: 15, posStock: 15, orders7d: 5, ordersPrevious7d: 4, hppUnit: 40000 }],
    finance: { adSpend: 50000, opexTotal: 25000, escrowMissingCount: 0, adsStatus: 'Sehat', roas: 5, bepRoas: 2 },
    orderSummary: { urgentShip: 0, toReturn: 0 },
  });
  assert.equal(healthy.score, 100);
  assert.equal(healthy.grade, 'Baik');
  assert.equal(healthy.issues.length, 0);
});
