import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  allocateStock,
  buildInventoryPayload,
  buildPosSkuIndex,
  buildTikTokIndex,
  createTikTokSyncService,
  currencyForRegion,
  deterministicUuid,
  formatPrice,
  mapPosVariantToSku,
  matchOrderLineToPos,
  matchPosProductToTikTok,
  normalizeSku,
  wibDateFromUnix,
} from '../src/tiktok-sync.js';

test('pure helpers normalize SKU, currency, price, and stock allocation', () => {
  assert.equal(normalizeSku(' k-01 '), 'K-01');
  assert.equal(currencyForRegion('ID'), 'IDR');
  assert.equal(currencyForRegion('MY'), 'MYR');
  assert.equal(formatPrice(150000.4, 'IDR'), '150000');
  assert.equal(formatPrice(19.9, 'USD'), '19.9');
  assert.equal(formatPrice(0, 'IDR'), null);
  assert.deepEqual(allocateStock(10, 3), [4, 3, 3]);
  assert.deepEqual(allocateStock(1, 3), [1, 0, 0]);
  assert.deepEqual(allocateStock(0, 2), [0, 0]);
  assert.deepEqual(allocateStock(10, 0), []);
});

test('buildInventoryPayload keeps all warehouses and puts stock on the first', () => {
  assert.deepEqual(
    buildInventoryPayload({ inventory: [{ warehouse_id: 'wh-1' }, { warehouse_id: 'wh-2' }] }, 7),
    [{ warehouse_id: 'wh-1', quantity: 7 }, { warehouse_id: 'wh-2', quantity: 0 }]
  );
  assert.deepEqual(buildInventoryPayload({}, 4), [{ quantity: 4 }]);
});

test('matchPosProductToTikTok matches by tiktok_url, product SKU, variant SKU, or title', () => {
  const tiktokProducts = [
    { id: '111', title: 'Kemeja Denim', skus: [{ id: 's1', seller_sku: 'KD-01' }] },
    { id: '222', title: 'Celana Jeans', skus: [{ id: 's2', seller_sku: 'CJ-M' }] },
    { id: '333', title: 'Jaket Keren', skus: [] },
  ];
  const index = buildTikTokIndex(tiktokProducts);
  assert.equal(matchPosProductToTikTok({ name: 'X', tiktok_url: 'https://www.tiktok.com/view/product/333' }, index).matchedBy, 'tiktok_url');
  assert.equal(matchPosProductToTikTok({ name: 'X', sku: 'KD-01' }, index).matchedBy, 'product_sku');
  assert.equal(matchPosProductToTikTok({ name: 'X', sku: 'OTHER', variants: [{ sku: 'CJ-M' }] }, index).matchedBy, 'variant_sku');
  assert.equal(matchPosProductToTikTok({ name: '  jaket   keren ', sku: '' }, index).product.id, '333');
  assert.equal(matchPosProductToTikTok({ name: 'Tidak Ada', sku: 'NOPE' }, index).product, null);
});

test('mapPosVariantToSku matches by seller_sku or color/size attributes', () => {
  const skus = [
    { id: 's-m', seller_sku: 'K-BM', sales_attributes: [{ name: 'Color', value_name: 'Blue' }, { name: 'Size', value_name: 'M' }] },
    { id: 's-l', seller_sku: 'K-BL', sales_attributes: [{ name: 'Color', value_name: 'Blue' }, { name: 'Size', value_name: 'L' }] },
  ];
  assert.equal(mapPosVariantToSku({ color: 'Blue', size: 'L', sku: 'K-BL' }, skus).id, 's-l');
  assert.equal(mapPosVariantToSku({ color: 'Blue', size: 'M', sku: '' }, skus).id, 's-m');
  assert.equal(mapPosVariantToSku({ color: 'Blue', size: 'XL', sku: '' }, skus), null);
});

test('deterministicUuid is stable and valid for POS client_transaction_id', () => {
  const first = deterministicUuid('tiktok-order:123');
  const second = deterministicUuid('tiktok-order:123');
  assert.equal(first, second);
  assert.match(first, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(first, deterministicUuid('tiktok-order:124'));
  assert.equal(wibDateFromUnix(1700000000), '2023-11-15');
});

test('matchOrderLineToPos matches variant SKU then product title', () => {
  const products = [{
    id: 1, name: 'Kemeja', sku: 'K-01', price: 150000,
    variants: [
      { id: 11, color: 'Blue', size: 'M', sku: 'K-01-BM' },
      { id: 12, color: 'Blue', size: 'L', sku: 'K-01-BL' },
    ],
  }];
  const index = buildPosSkuIndex(products);
  assert.equal(matchOrderLineToPos({ seller_sku: 'K-01-BL' }, index).variant.id, 12);
  assert.equal(matchOrderLineToPos({ seller_sku: 'UNKNOWN', product_name: 'Kemeja', sku_name: 'Blue, M' }, index).variant.id, 11);
  assert.equal(matchOrderLineToPos({ seller_sku: 'UNKNOWN', product_name: 'Lain' }, index), null);
});

test('createTikTokSyncService previews and syncs paid TikTok orders into POS transactions', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tiktok-orders-'));
  const posCalls = [];
  const mockFetch = async (url, init = {}) => {
    const textUrl = String(url);
    posCalls.push({ url: textUrl, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    if (textUrl.includes('/api/auth/login?mobile=1')) {
      return new Response(JSON.stringify({ success: true, data: { accessToken: 'pos-token' } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (textUrl.includes('/api/products?status=active')) {
      return new Response(JSON.stringify({
        success: true,
        data: [{ id: 1, name: 'Kemeja', sku: 'K-01', price: 150000, stock: 10, variant_count: 2 }],
        pagination: { totalPages: 1 },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (textUrl.endsWith('/api/products/1')) {
      return new Response(JSON.stringify({
        success: true,
        data: {
          id: 1, name: 'Kemeja', sku: 'K-01', price: 150000, stock: 10,
          variants: [
            { id: 11, color: 'Blue', size: 'M', sku: 'K-01-BM' },
            { id: 12, color: 'Blue', size: 'L', sku: 'K-01-BL' },
          ],
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (textUrl.endsWith('/api/inventory/warehouses')) {
      return new Response(JSON.stringify({ success: true, data: [{ id: 5, name: 'Gudang Utama', type: 'utama' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (textUrl.endsWith('/api/transactions')) {
      return new Response(JSON.stringify({ success: true, data: { id: 900, invoice_no: 'INV-900' } }), { status: 201, headers: { 'content-type': 'application/json' } });
    }
    if (textUrl.endsWith('/api/transactions/900')) {
      return new Response(JSON.stringify({ success: true, data: { id: 900, items: [{ id: 77, product_id: 1, variant_id: 11, product_sku: 'K-01', variant_detail: 'Blue', quantity: 2, price: 140000 }] } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (textUrl.endsWith('/api/returns')) {
      return new Response(JSON.stringify({ success: true, data: { id: 501, return_no: 'RET-501' } }), { status: 201, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ message: 'unexpected' }), { status: 500 });
  };

  const client = {
    async searchOrders() {
      return { data: { orders: [{ id: 'tt-order-1', status: 'COMPLETED' }, { id: 'tt-order-2', status: 'UNPAID' }] } };
    },
    async getOrderDetail() {
      return {
        data: {
          orders: [{
            id: 'tt-order-1',
            status: 'COMPLETED',
            create_time: 1700000000,
            payment: { currency: 'IDR', total_amount: '280000' },
            line_items: [
              { id: 'l1', seller_sku: 'K-01-BM', product_name: 'Kemeja', sku_name: 'Blue, M', sale_price: '140000', display_status: 'COMPLETED' },
              { id: 'l2', seller_sku: 'K-01-BM', product_name: 'Kemeja', sku_name: 'Blue, M', sale_price: '140000', display_status: 'COMPLETED' },
            ],
          }],
        },
      };
    },
    async searchReturns() {
      return {
        data: {
          return_orders: [{
            return_id: 'ret-1',
            order_id: 'tt-order-1',
            return_status: 'RETURN_OR_REFUND_REQUEST_COMPLETE',
            return_reason_text: 'Barang rusak',
            refund_amount: { currency: 'IDR', refund_total: '140000' },
            return_line_items: [{ seller_sku: 'K-01-BM', product_name: 'Kemeja', sku_name: 'Blue, M' }],
          }],
        },
      };
    },
  };

  const service = createTikTokSyncService({ dataDir: dir, fetchImpl: mockFetch, now: () => 1700000000000 });
  try {
    const preview = await service.previewOrders({ posUrl: 'https://anyostore.id', email: 'owner', password: 'secret', client });
    assert.equal(preview.scannedOrders, 1);
    assert.equal(preview.ready, 1);
    assert.equal(preview.skipped, 0);
    assert.equal(preview.items[0].orderId, 'tt-order-1');
    assert.equal(preview.items[0].itemCount, 1);
    assert.equal(preview.items[0].expectedTotal, 280000);
    assert.equal(preview.warehouse.id, 5);

    const result = await service.syncOrders({ posUrl: 'https://anyostore.id', email: 'owner', password: 'secret', client });
    assert.equal(result.scannedOrders, 1);
    assert.equal(result.imported, 1);
    assert.equal(result.existing, 0);
    assert.equal(result.failed, 0);
    const createCall = posCalls.find((call) => call.url.endsWith('/api/transactions') && call.method === 'POST');
    assert.equal(createCall.body.warehouse_id, 5);
    assert.equal(createCall.body.transaction_date, '2023-11-15');
    assert.equal(createCall.body.payment_method, 'transfer');
    assert.equal(createCall.body.amount_paid, 280000);
    assert.equal(createCall.body.client_transaction_id, deterministicUuid('tiktok-order:tt-order-1'));
    assert.deepEqual(createCall.body.items, [{ product_id: 1, variant_id: 11, quantity: 2, price_override: 140000 }]);
    assert.match(createCall.body.notes, /tt-order-1/);

    const again = await service.syncOrders({ posUrl: 'https://anyostore.id', email: 'owner', password: 'secret', client });
    assert.equal(again.imported, 0);
    assert.equal(again.existing, 1);

    const status = await service.getStatus();
    assert.equal(status.mappedOrders, 1);
    assert.equal(status.lastOrderSyncAt, 1700000000000);

    const returnPreview = await service.previewReturns({ posUrl: 'https://anyostore.id', email: 'owner', password: 'secret', client });
    assert.equal(returnPreview.scannedReturns, 1);
    assert.equal(returnPreview.ready, 1);
    assert.equal(returnPreview.items[0].returnId, 'ret-1');

    const returnResult = await service.syncReturns({ posUrl: 'https://anyostore.id', email: 'owner', password: 'secret', client });
    assert.equal(returnResult.imported, 1);
    assert.equal(returnResult.failed, 0);
    const returnCall = posCalls.find((call) => call.url.endsWith('/api/returns') && call.method === 'POST');
    assert.equal(returnCall.body.transaction_id, 900);
    assert.equal(returnCall.body.refund_method, 'transfer');
    assert.equal(returnCall.body.approve, true);
    assert.deepEqual(returnCall.body.items, [{ transaction_item_id: 77, quantity: 1, reason: 'Barang rusak' }]);
    assert.match(returnCall.body.reason, /TikTok Retur #ret-1/);

    const returnAgain = await service.syncReturns({ posUrl: 'https://anyostore.id', email: 'owner', password: 'secret', client });
    assert.equal(returnAgain.imported, 0);
    assert.equal(returnAgain.existing, 1);
    const statusAfterReturns = await service.getStatus();
    assert.equal(statusAfterReturns.mappedReturns, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('createTikTokSyncService previews and syncs POS price/stock to TikTok SKUs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tiktok-sync-'));
  const calls = [];
  const mockFetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
    if (String(url).includes('/api/auth/login?mobile=1')) {
      return new Response(JSON.stringify({ success: true, data: { accessToken: 'pos-token' } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (String(url).includes('/api/products?status=active')) {
      return new Response(JSON.stringify({
        success: true,
        data: [{ id: 1, name: 'Kemeja', sku: 'K-01', price: 150000, stock: 10, variant_count: 2 }],
        pagination: { totalPages: 1 },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (String(url).endsWith('/api/products/1')) {
      return new Response(JSON.stringify({
        success: true,
        data: {
          id: 1, name: 'Kemeja', sku: 'K-01', price: 150000, stock: 10,
          variants: [
            { id: 11, color: 'Blue', size: 'M', sku: 'K-01-BM' },
            { id: 12, color: 'Blue', size: 'L', sku: 'K-01-BL' },
          ],
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ message: 'unexpected' }), { status: 500 });
  };

  const tiktokCalls = [];
  const client = {
    async searchProducts() {
      return {
        data: {
          products: [{
            id: 'tt-1',
            title: 'Kemeja',
            status: 'ACTIVATE',
            skus: [
              { id: 'tsku-1', seller_sku: 'K-01-BM' },
              { id: 'tsku-2', seller_sku: 'K-01-BL' },
            ],
          }],
        },
      };
    },
    async getProduct() {
      return {
        data: {
          id: 'tt-1',
          title: 'Kemeja',
          status: 'ACTIVATE',
          skus: [
            { id: 'tsku-1', seller_sku: 'K-01-BM', price: { currency: 'IDR' }, inventory: [{ warehouse_id: 'wh-1', quantity: 2 }], sales_attributes: [{ name: 'Color', value_name: 'Blue' }, { name: 'Size', value_name: 'M' }] },
            { id: 'tsku-2', seller_sku: 'K-01-BL', price: { currency: 'IDR' }, inventory: [{ warehouse_id: 'wh-1', quantity: 2 }], sales_attributes: [{ name: 'Color', value_name: 'Blue' }, { name: 'Size', value_name: 'L' }] },
          ],
        },
      };
    },
    async updatePrice(productId, skus) {
      tiktokCalls.push({ type: 'price', productId, skus });
      return { code: 0, data: {} };
    },
    async updateInventory(productId, skus) {
      tiktokCalls.push({ type: 'stock', productId, skus });
      return { code: 0, data: {} };
    },
  };

  const service = createTikTokSyncService({ dataDir: dir, fetchImpl: mockFetch, now: () => 1700000000000 });
  try {
    const preview = await service.preview({ posUrl: 'https://anyostore.id', email: 'owner', password: 'secret', client });
    assert.equal(preview.scanned, 1);
    assert.equal(preview.matched, 1);
    assert.equal(preview.unmatched, 0);
    assert.equal(preview.variantsMapped, 2);
    assert.equal(preview.variantsTotal, 2);
    assert.equal(preview.items[0].matchedBy, 'variant_sku');

    const result = await service.sync({ posUrl: 'https://anyostore.id', email: 'owner', password: 'secret', client, options: { price: true, stock: true } });
    assert.equal(result.matched, 1);
    assert.equal(result.priceUpdated, 1);
    assert.equal(result.stockUpdated, 1);
    assert.equal(result.errorCount, 0);
    assert.equal(result.lastSyncAt, 1700000000000);

    const priceCall = tiktokCalls.find((call) => call.type === 'price');
    assert.deepEqual(priceCall.skus, [
      { id: 'tsku-1', price: { amount: '150000', currency: 'IDR' } },
      { id: 'tsku-2', price: { amount: '150000', currency: 'IDR' } },
    ]);
    const stockCall = tiktokCalls.find((call) => call.type === 'stock');
    assert.deepEqual(stockCall.skus, [
      { id: 'tsku-1', inventory: [{ warehouse_id: 'wh-1', quantity: 5 }] },
      { id: 'tsku-2', inventory: [{ warehouse_id: 'wh-1', quantity: 5 }] },
    ]);

    const status = await service.getStatus();
    assert.equal(status.mappedProducts, 1);
    assert.equal(status.lastSummary.matched, 1);
    assert.equal(status.lastSummary.priceUpdated, 1);
    assert.equal(status.lastSummary.stockUpdated, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
