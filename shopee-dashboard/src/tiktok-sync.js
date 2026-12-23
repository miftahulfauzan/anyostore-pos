import crypto from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const REGION_CURRENCY = {
  ID: 'IDR',
  MY: 'MYR',
  SG: 'SGD',
  TH: 'THB',
  VN: 'VND',
  PH: 'PHP',
  US: 'USD',
  GB: 'GBP',
  JP: 'JPY',
  MX: 'MXN',
  BR: 'BRL',
  DE: 'EUR',
  FR: 'EUR',
  IT: 'EUR',
  ES: 'EUR',
  NL: 'EUR',
  BE: 'EUR',
  AT: 'EUR',
  IE: 'EUR',
  PT: 'EUR',
  PL: 'PLN',
  CZ: 'CZK',
  HU: 'HUF',
};

export function currencyForRegion(region) {
  const key = String(region || '').trim().toUpperCase();
  return REGION_CURRENCY[key] || 'IDR';
}

export function formatPrice(amount, currency = 'IDR') {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return null;
  return currency === 'IDR' || currency === 'VND' || currency === 'JPY'
    ? String(Math.round(value))
    : String(Math.round(value * 100) / 100);
}

export function normalizeSku(value) {
  return String(value || '').trim().toUpperCase();
}

export function normalizeTitle(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function extractTikTokProductIdFromUrl(value) {
  const match = String(value || '').match(/\/product\/(\d+)/) || String(value || '').match(/\/p\/(\d+)/);
  return match ? match[1] : '';
}

export function allocateStock(total, count) {
  const n = Math.max(0, Math.trunc(Number(total) || 0));
  const buckets = Math.max(0, Math.trunc(Number(count) || 0));
  if (!buckets) return [];
  const base = Math.floor(n / buckets);
  const remainder = n % buckets;
  return Array.from({ length: buckets }, (_, index) => Math.min(99999, base + (index < remainder ? 1 : 0)));
}

export function buildInventoryPayload(tiktokSku, quantity) {
  const inventory = Array.isArray(tiktokSku?.inventory) ? tiktokSku.inventory : [];
  const warehouseIds = inventory
    .map((entry) => entry?.warehouse_id || entry?.warehouseId || entry?.id)
    .filter(Boolean);
  if (warehouseIds.length) {
    return warehouseIds.map((warehouseId, index) => ({
      warehouse_id: String(warehouseId),
      quantity: index === 0 ? quantity : 0,
    }));
  }
  return [{ quantity }];
}

export function tiktokSkuAttributes(sku) {
  const attrs = Array.isArray(sku?.sales_attributes) ? sku.sales_attributes : [];
  return attrs.map((attr) => ({
    name: String(attr?.name || '').trim().toLowerCase(),
    value: String(attr?.value_name ?? attr?.value ?? attr?.valueName ?? '').trim().toLowerCase(),
  })).filter((attr) => attr.value);
}

export function mapPosVariantToSku(posVariant, tiktokSkus) {
  const candidates = Array.isArray(tiktokSkus) ? tiktokSkus : [];
  const posSku = normalizeSku(posVariant?.sku);
  const color = String(posVariant?.color || '').trim().toLowerCase();
  const size = String(posVariant?.size || '').trim().toLowerCase();
  let best = null;
  let bestScore = 0;
  let tie = false;
  for (const sku of candidates) {
    const sellerSku = normalizeSku(sku?.seller_sku ?? sku?.sellerSku);
    const attrs = tiktokSkuAttributes(sku);
    const values = new Set(attrs.map((attr) => attr.value));
    let score = 0;
    if (posSku && sellerSku && posSku === sellerSku) score += 10;
    if (attrs.length) {
      if (color) score += values.has(color) ? 3 : -100;
      if (size) score += values.has(size) ? 3 : -100;
    }
    if (score <= 0) continue;
    if (score > bestScore) {
      best = sku;
      bestScore = score;
      tie = false;
    } else if (score === bestScore) {
      tie = true;
    }
  }
  return best && !tie ? best : null;
}

export function buildTikTokIndex(tiktokProducts) {
  const byId = new Map();
  const bySku = new Map();
  const byTitle = new Map();
  for (const product of tiktokProducts || []) {
    const id = String(product?.id || '').trim();
    if (id) byId.set(id, product);
    const title = normalizeTitle(product?.title || product?.name);
    if (title) {
      const list = byTitle.get(title) || [];
      list.push(product);
      byTitle.set(title, list);
    }
    const skus = Array.isArray(product?.skus) ? product.skus : [];
    for (const sku of skus) {
      const sellerSku = normalizeSku(sku?.seller_sku ?? sku?.sellerSku);
      if (sellerSku) bySku.set(sellerSku, product);
    }
  }
  return { byId, bySku, byTitle };
}

export function matchPosProductToTikTok(posProduct, tiktokIndex) {
  const urlId = extractTikTokProductIdFromUrl(posProduct?.tiktok_url || posProduct?.tiktokUrl);
  if (urlId && tiktokIndex.byId.has(urlId)) return { product: tiktokIndex.byId.get(urlId), matchedBy: 'tiktok_url' };
  const productSku = normalizeSku(posProduct?.sku);
  if (productSku && tiktokIndex.bySku.has(productSku)) return { product: tiktokIndex.bySku.get(productSku), matchedBy: 'product_sku' };
  for (const variant of posProduct?.variants || []) {
    const variantSku = normalizeSku(variant?.sku);
    if (variantSku && tiktokIndex.bySku.has(variantSku)) return { product: tiktokIndex.bySku.get(variantSku), matchedBy: 'variant_sku' };
  }
  const name = normalizeTitle(posProduct?.name);
  if (name && tiktokIndex.byTitle.has(name)) {
    const matches = tiktokIndex.byTitle.get(name);
    if (matches.length === 1) return { product: matches[0], matchedBy: 'title' };
  }
  return { product: null, matchedBy: '' };
}

function validatePosUrl(raw) {
  let parsed;
  try { parsed = new URL(String(raw || 'https://anyostore.id').trim()); }
  catch { throw Object.assign(new Error('URL POS tidak valid.'), { status: 400 }); }
  const isLocal = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  if (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) {
    throw Object.assign(new Error('URL POS harus menggunakan HTTPS.'), { status: 400 });
  }
  return parsed.origin;
}

async function fetchJson(url, options, fetchImpl = fetch) {
  const response = await fetchImpl(url, options);
  const payload = await response.json().catch(() => ({}));
  return { response, payload };
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let index = 0;
  async function run() {
    while (index < items.length) {
      const current = index++;
      results[current] = await worker(items[current], current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

export function deterministicUuid(seed) {
  const hash = crypto.createHash('sha256').update(String(seed)).digest('hex');
  const variant = ((parseInt(hash[16], 16) & 0x3) | 0x8).toString(16);
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-${variant}${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

export function wibDateFromUnix(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) {
    return new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  }
  return new Date((value + 7 * 3600) * 1000).toISOString().slice(0, 10);
}

const PAID_ORDER_STATUSES = new Set([
  'ON_HOLD',
  'AWAITING_SHIPMENT',
  'PARTIALLY_SHIPPING',
  'AWAITING_COLLECTION',
  'IN_TRANSIT',
  'DELIVERED',
  'COMPLETED',
]);

export function buildPosSkuIndex(posProducts) {
  const bySku = new Map();
  const byTitle = new Map();
  for (const product of posProducts || []) {
    const title = normalizeTitle(product?.name);
    if (title && !byTitle.has(title)) byTitle.set(title, product);
    const productSku = normalizeSku(product?.sku);
    if (productSku) bySku.set(productSku, { product, variant: null });
    for (const variant of product?.variants || []) {
      const variantSku = normalizeSku(variant?.sku);
      if (variantSku) bySku.set(variantSku, { product, variant });
    }
  }
  return { bySku, byTitle };
}

export function matchOrderLineToPos(line, skuIndex) {
  const sku = normalizeSku(line?.seller_sku || line?.sellerSku);
  if (sku && skuIndex.bySku.has(sku)) return skuIndex.bySku.get(sku);
  const title = normalizeTitle(line?.product_name || line?.productName);
  if (title && skuIndex.byTitle.has(title)) {
    const product = skuIndex.byTitle.get(title);
    const variants = product.variants || [];
    const skuName = String(line?.sku_name || line?.skuName || '').toLowerCase();
    if (variants.length === 1) return { product, variant: variants[0] };
    if (variants.length > 1 && skuName) {
      const matched = variants.find((variant) => {
        const color = String(variant.color || '').toLowerCase();
        const size = String(variant.size || '').toLowerCase();
        return (color && skuName.includes(color)) || (size && skuName.includes(size));
      });
      if (matched) return { product, variant: matched };
    }
    return { product, variant: null };
  }
  return null;
}

export function createTikTokSyncService({ dataDir, fetchImpl = fetch, now = () => Date.now() }) {
  const filePath = join(dataDir, 'tiktok-sync.json');
  let state = null;

  async function loadState() {
    if (state) return state;
    try {
      const raw = await readFile(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      state = parsed && typeof parsed === 'object' ? parsed : { version: 1, products: {}, orders: {}, lastSyncAt: 0, lastSummary: null };
      if (!state.products || typeof state.products !== 'object') state.products = {};
      if (!state.orders || typeof state.orders !== 'object') state.orders = {};
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      state = { version: 1, products: {}, orders: {}, lastSyncAt: 0, lastSummary: null };
    }
    return state;
  }

  async function saveState(next) {
    state = next;
    const tempPath = `${filePath}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`;
    await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
    try {
      await writeFile(tempPath, JSON.stringify(next), { mode: 0o600 });
      await rename(tempPath, filePath);
    } catch (error) {
      await unlink(tempPath).catch(() => {});
      throw error;
    }
  }

  async function loginPos({ posUrl, email, password }) {
    if (!email || !password) throw Object.assign(new Error('Email/username dan password POS wajib diisi.'), { status: 400 });
    const origin = validatePosUrl(posUrl);
    const { response, payload } = await fetchJson(`${origin}/api/auth/login?mobile=1`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }, fetchImpl);
    const token = payload?.data?.accessToken;
    if (!response.ok || !token) {
      throw Object.assign(new Error(payload?.message || 'Login ke POS gagal.'), { status: 401 });
    }
    return { origin, token };
  }

  async function fetchPosProducts({ origin, token }) {
    const products = [];
    for (let page = 1; page <= 40; page++) {
      const { response, payload } = await fetchJson(`${origin}/api/products?status=active&limit=500&page=${page}`, {
        headers: { authorization: `Bearer ${token}` },
      }, fetchImpl);
      if (!response.ok || !Array.isArray(payload?.data)) {
        throw Object.assign(new Error('Gagal mengambil daftar produk dari POS.'), { status: 502 });
      }
      products.push(...payload.data);
      const totalPages = Number(payload?.pagination?.totalPages || payload?.totalPages || 1);
      if (page >= totalPages || !payload.data.length) break;
    }
    const detailed = await mapLimit(products, 8, async (product) => {
      if (Number(product?.variant_count || 0) <= 0) return { ...product, variants: [] };
      const { response, payload } = await fetchJson(`${origin}/api/products/${product.id}`, {
        headers: { authorization: `Bearer ${token}` },
      }, fetchImpl);
      if (!response.ok || !payload?.data) {
        return { ...product, variants: [], detailError: payload?.message || `HTTP ${response.status}` };
      }
      return { ...product, ...payload.data, variants: Array.isArray(payload.data.variants) ? payload.data.variants : [] };
    });
    return detailed;
  }

  async function fetchAllTikTokProducts(client) {
    const products = [];
    let pageToken = '';
    for (let page = 0; page < 50; page++) {
      const payload = await client.searchProducts({ pageSize: 100, pageToken, filters: { status: 'ALL' } });
      const list = payload?.data?.products || [];
      products.push(...list);
      pageToken = payload?.data?.next_page_token || '';
      if (!pageToken || !list.length) break;
    }
    return products;
  }

  async function fetchTikTokDetail(client, productId) {
    const payload = await client.getProduct(productId, { locale: 'id-ID' });
    return payload?.data || null;
  }

  async function buildPlan({ origin, token, client }) {
    const posProducts = await fetchPosProducts({ origin, token });
    const tiktokProducts = await fetchAllTikTokProducts(client);
    const index = buildTikTokIndex(tiktokProducts);
    const matches = await mapLimit(posProducts, 6, async (posProduct) => {
      const { product, matchedBy } = matchPosProductToTikTok(posProduct, index);
      if (!product) return { posProduct, tiktokProduct: null, matchedBy: '', detail: null, skuMap: [], error: '' };
      try {
        const detail = await fetchTikTokDetail(client, product.id);
        const tiktokSkus = Array.isArray(detail?.skus) ? detail.skus : (Array.isArray(product.skus) ? product.skus : []);
        const skuMap = (posProduct.variants || []).map((variant) => {
          const mapped = mapPosVariantToSku(variant, tiktokSkus);
          return {
            posVariantId: variant.id,
            posVariantLabel: [variant.color, variant.size].filter(Boolean).join(' / '),
            posSku: variant.sku || '',
            tiktokSkuId: mapped?.id || '',
            tiktokSellerSku: mapped?.seller_sku || '',
          };
        });
        return {
          posProduct,
          tiktokProduct: { ...product, ...(detail || {}) },
          tiktokSkus,
          matchedBy,
          detail,
          skuMap,
          error: '',
        };
      } catch (error) {
        return {
          posProduct,
          tiktokProduct: product,
          tiktokSkus: Array.isArray(product?.skus) ? product.skus : [],
          matchedBy,
          detail: null,
          skuMap: [],
          error: error.message || 'Gagal mengambil detail produk TikTok.',
        };
      }
    });
    return { posProducts, tiktokProducts, matches, generatedAt: new Date(now()).toISOString() };
  }

  function summarizePlan(plan, { includeItems = true } = {}) {
    const matched = plan.matches.filter((item) => item.tiktokProduct);
    const unmatched = plan.matches.filter((item) => !item.tiktokProduct);
    const items = matched.map((item) => ({
      posProductId: String(item.posProduct.id),
      posName: item.posProduct.name,
      posSku: item.posProduct.sku || '',
      posPrice: Number(item.posProduct.price || 0),
      posStock: Number(item.posProduct.stock || 0),
      tiktokProductId: String(item.tiktokProduct.id),
      tiktokTitle: item.tiktokProduct.title || item.tiktokProduct.name || '',
      tiktokStatus: item.tiktokProduct.status || '',
      matchedBy: item.matchedBy,
      posVariantCount: (item.posProduct.variants || []).length,
      tiktokSkuCount: (item.tiktokSkus || []).length,
      mappedVariants: (item.skuMap || []).filter((entry) => entry.tiktokSkuId).length,
      skuMap: item.skuMap || [],
      error: item.error || '',
    }));
    const unmatchedItems = unmatched.map((item) => ({
      posProductId: String(item.posProduct.id),
      posName: item.posProduct.name,
      posSku: item.posProduct.sku || '',
      posVariantCount: (item.posProduct.variants || []).length,
    }));
    return {
      scanned: plan.matches.length,
      tiktokProducts: plan.tiktokProducts.length,
      matched: matched.length,
      unmatched: unmatched.length,
      variantsMapped: items.reduce((sum, item) => sum + item.mappedVariants, 0),
      variantsTotal: items.reduce((sum, item) => sum + item.posVariantCount, 0),
      generatedAt: plan.generatedAt,
      items: includeItems ? items.slice(0, 300) : undefined,
      unmatchedItems: includeItems ? unmatchedItems.slice(0, 300) : undefined,
    };
  }

  async function preview({ posUrl, email, password, client }) {
    const { origin, token } = await loginPos({ posUrl, email, password });
    const plan = await buildPlan({ origin, token, client });
    return summarizePlan(plan);
  }

  async function sync({ posUrl, email, password, client, options = {} }) {
    const { origin, token } = await loginPos({ posUrl, email, password });
    const plan = await buildPlan({ origin, token, client });
    const syncPrice = options.price !== false;
    const syncStock = options.stock !== false;
    const currentState = await loadState();
    const nextState = {
      ...currentState,
      version: 1,
      products: { ...(currentState.products || {}) },
    };
    let priceUpdated = 0;
    let stockUpdated = 0;
    const errors = [];
    const results = [];
    const matched = plan.matches.filter((item) => item.tiktokProduct);

    for (const item of matched) {
      const posProduct = item.posProduct;
      const tiktokProduct = item.tiktokProduct;
      const tiktokSkus = Array.isArray(item.tiktokSkus) ? item.tiktokSkus : [];
      const entry = {
        posProductId: String(posProduct.id),
        posSku: posProduct.sku || '',
        posName: posProduct.name,
        tiktokProductId: String(tiktokProduct.id),
        tiktokTitle: tiktokProduct.title || tiktokProduct.name || '',
        tiktokStatus: tiktokProduct.status || '',
        matchedBy: item.matchedBy,
        skuMap: item.skuMap || [],
        lastSyncedAt: now(),
        lastPriceSyncAt: 0,
        lastStockSyncAt: 0,
        lastError: '',
      };

      if (item.error || !tiktokSkus.length) {
        const message = item.error || 'Produk TikTok tidak memiliki SKU.';
        entry.lastError = message;
        errors.push({ posProductId: entry.posProductId, posName: posProduct.name, stage: 'detail', error: message });
        nextState.products[entry.posProductId] = entry;
        results.push({ ...entry, priceSynced: false, stockSynced: false });
        continue;
      }

      const currency = tiktokSkus.find((sku) => sku?.price?.currency)?.price?.currency
        || currencyForRegion(tiktokProduct.region || item.tiktokProduct.region);

      if (syncPrice) {
        const amount = formatPrice(posProduct.price, currency);
        if (amount && tiktokProduct.status === 'ACTIVATE') {
          try {
            await client.updatePrice(tiktokProduct.id, tiktokSkus.map((sku) => ({
              id: sku.id,
              price: { amount, currency },
            })));
            priceUpdated++;
            entry.lastPriceSyncAt = now();
          } catch (error) {
            const message = error.message || 'Gagal update harga TikTok.';
            entry.lastError = message;
            errors.push({ posProductId: entry.posProductId, posName: posProduct.name, stage: 'price', error: message });
          }
        }
      }

      if (syncStock) {
        try {
          const allocations = allocateStock(posProduct.stock, tiktokSkus.length);
          await client.updateInventory(tiktokProduct.id, tiktokSkus.map((sku, index) => ({
            id: sku.id,
            inventory: buildInventoryPayload(sku, allocations[index] ?? 0),
          })));
          stockUpdated++;
          entry.lastStockSyncAt = now();
        } catch (error) {
          const message = error.message || 'Gagal update stok TikTok.';
          entry.lastError = entry.lastError ? `${entry.lastError}; ${message}` : message;
          errors.push({ posProductId: entry.posProductId, posName: posProduct.name, stage: 'stock', error: message });
        }
      }

      nextState.products[entry.posProductId] = entry;
      results.push({
        ...entry,
        priceSynced: entry.lastPriceSyncAt > 0,
        stockSynced: entry.lastStockSyncAt > 0,
      });
    }

    const summary = summarizePlan(plan, { includeItems: false });
    const lastSyncAt = now();
    nextState.lastSyncAt = lastSyncAt;
    nextState.lastSummary = {
      ...summary,
      priceUpdated,
      stockUpdated,
      errorCount: errors.length,
      errors: errors.slice(0, 100),
      lastSyncAt,
    };
    await saveState(nextState);
    return {
      ...summary,
      priceUpdated,
      stockUpdated,
      errorCount: errors.length,
      errors: errors.slice(0, 100),
      lastSyncAt,
      items: results.slice(0, 300),
    };
  }

  function parseOrderRange({ startDate, endDate }) {
    const nowSec = Math.floor(now() / 1000);
    if (/^\d{4}-\d{2}-\d{2}$/.test(startDate || '') && /^\d{4}-\d{2}-\d{2}$/.test(endDate || '')) {
      const fromSec = Math.floor(new Date(`${startDate}T00:00:00+07:00`).getTime() / 1000);
      const toSec = Math.floor(new Date(`${endDate}T00:00:00+07:00`).getTime() / 1000) + 24 * 60 * 60;
      if (Number.isFinite(fromSec) && Number.isFinite(toSec) && toSec > fromSec) return { fromSec, toSec };
    }
    const todayWib = new Date(now() + 7 * 3600_000).toISOString().slice(0, 10);
    const startOfTodaySec = Math.floor(new Date(`${todayWib}T00:00:00+07:00`).getTime() / 1000);
    return { fromSec: startOfTodaySec - 6 * 24 * 60 * 60, toSec: nowSec + 1 };
  }

  async function fetchPosWarehouses({ origin, token }) {
    const { response, payload } = await fetchJson(`${origin}/api/inventory/warehouses`, {
      headers: { authorization: `Bearer ${token}` },
    }, fetchImpl);
    if (!response.ok || !Array.isArray(payload?.data)) {
      throw Object.assign(new Error('Gagal mengambil daftar gudang POS.'), { status: 502 });
    }
    return payload.data;
  }

  function pickWarehouse(warehouses, requestedId) {
    if (requestedId != null && String(requestedId).trim() !== '') {
      const matched = warehouses.find((warehouse) => String(warehouse.id) === String(requestedId));
      if (!matched) throw Object.assign(new Error('Gudang POS yang dipilih tidak ditemukan.'), { status: 400 });
      return matched;
    }
    return warehouses.find((warehouse) => String(warehouse.type || '').toLowerCase() === 'utama') || warehouses[0] || null;
  }

  async function fetchTikTokOrders(client, { fromSec, toSec }) {
    const orderIds = [];
    let pageToken = '';
    for (let page = 0; page < 20; page++) {
      const payload = await client.searchOrders({
        pageSize: 100,
        pageToken,
        sortField: 'create_time',
        sortOrder: 'DESC',
        filters: { create_time_ge: fromSec, create_time_lt: toSec },
      });
      const list = payload?.data?.orders || [];
      for (const order of list) {
        const status = String(order?.status || order?.order_status || '').toUpperCase();
        const id = String(order?.id || order?.order_id || '');
        if (id && PAID_ORDER_STATUSES.has(status)) orderIds.push(id);
      }
      pageToken = payload?.data?.next_page_token || '';
      if (!pageToken || !list.length) break;
    }
    const uniqueIds = [...new Set(orderIds)];
    const details = [];
    for (let index = 0; index < uniqueIds.length; index += 50) {
      const batch = uniqueIds.slice(index, index + 50);
      const payload = await client.getOrderDetail(batch);
      const orders = payload?.data?.orders || [];
      details.push(...orders);
    }
    return details;
  }

  async function buildOrderPlanList({ client, posUrl, email, password, warehouseId, startDate, endDate }) {
    const { origin, token } = await loginPos({ posUrl, email, password });
    const posProducts = await fetchPosProducts({ origin, token });
    const warehouses = await fetchPosWarehouses({ origin, token });
    const warehouse = pickWarehouse(warehouses, warehouseId);
    if (!warehouse) throw Object.assign(new Error('Gudang POS tidak ditemukan.'), { status: 400 });
    const skuIndex = buildPosSkuIndex(posProducts);
    const period = parseOrderRange({ startDate, endDate });
    const orders = await fetchTikTokOrders(client, period);
    const currentState = await loadState();
    const knownOrders = currentState.orders || {};
    const plans = orders.map((order) => {
      const orderId = String(order.id || order.order_id || '');
      const status = String(order.status || order.order_status || '').toUpperCase();
      const lineItems = Array.isArray(order.line_items) ? order.line_items : [];
      const grouped = new Map();
      const unmatched = [];
      for (const line of lineItems) {
        const lineStatus = String(line.display_status || line.displayStatus || '').toUpperCase();
        if (lineStatus === 'CANCELLED') continue;
        const match = matchOrderLineToPos(line, skuIndex);
        if (!match) {
          unmatched.push({
            sellerSku: line.seller_sku || line.sellerSku || '',
            productName: line.product_name || line.productName || '',
            skuName: line.sku_name || line.skuName || '',
          });
          continue;
        }
        const key = `${match.product.id}:${match.variant?.id || ''}`;
        const quantity = Math.max(1, Math.trunc(Number(line.quantity || 1) || 1));
        const salePrice = Number(line.sale_price ?? line.salePrice ?? line.original_price ?? 0);
        const existing = grouped.get(key);
        if (existing) {
          existing.quantity += quantity;
          if (Number.isFinite(salePrice) && salePrice > 0) existing.price = salePrice;
        } else {
          grouped.set(key, {
            productId: Number(match.product.id),
            variantId: match.variant?.id ? Number(match.variant.id) : null,
            productName: match.product.name,
            productSku: match.product.sku || '',
            variantLabel: match.variant ? [match.variant.color, match.variant.size].filter(Boolean).join(' / ') : '',
            quantity,
            price: Number.isFinite(salePrice) && salePrice > 0 ? salePrice : Number(match.product.price || 0),
            posPrice: Number(match.product.price || 0),
          });
        }
      }
      const items = [...grouped.values()].map((item) => ({
        ...item,
        price: Math.round(Number(item.price) || 0),
        lineTotal: Math.round((Math.round(Number(item.price) || 0)) * item.quantity),
      }));
      const expectedTotal = items.reduce((sum, item) => sum + item.lineTotal, 0);
      const payment = order.payment || {};
      const currency = payment.currency || items[0]?.currency || 'IDR';
      const ready = items.length > 0 && unmatched.length === 0 && expectedTotal > 0;
      let reason = '';
      if (!items.length) reason = 'Tidak ada item yang bisa dicocokkan ke produk POS.';
      else if (unmatched.length) reason = `Item belum cocok: ${unmatched.map((item) => item.sellerSku || item.productName || item.skuName).join(', ')}`;
      else if (expectedTotal <= 0) reason = 'Total transaksi tidak valid.';
      return {
        orderId,
        status,
        currency,
        createTime: Number(order.create_time || order.createTime || 0),
        transactionDate: wibDateFromUnix(order.create_time || order.createTime),
        tiktokTotal: payment.total_amount || order.total_amount || '',
        expectedTotal,
        items: items.map(({ productId, variantId, productName, productSku, variantLabel, quantity, price, lineTotal }) => ({
          productId, variantId, productName, productSku, variantLabel, quantity, price, lineTotal,
        })),
        unmatched,
        ready,
        reason,
        alreadyImported: Boolean(knownOrders[orderId]?.posTransactionId),
        posTransactionId: knownOrders[orderId]?.posTransactionId || null,
        invoiceNo: knownOrders[orderId]?.invoiceNo || '',
      };
    });
    return { origin, token, warehouse, period, plans };
  }

  function summarizeOrders(plans, { includeItems = true } = {}) {
    const readyPlans = plans.filter((plan) => plan.ready);
    const skippedPlans = plans.filter((plan) => !plan.ready);
    return {
      scannedOrders: plans.length,
      ready: readyPlans.length,
      skipped: skippedPlans.length,
      alreadyImported: plans.filter((plan) => plan.alreadyImported).length,
      items: includeItems ? plans.slice(0, 200).map((plan) => ({
        orderId: plan.orderId,
        status: plan.status,
        createTime: plan.createTime,
        tiktokTotal: plan.tiktokTotal,
        expectedTotal: plan.expectedTotal,
        itemCount: plan.items.length,
        ready: plan.ready,
        reason: plan.reason,
        alreadyImported: plan.alreadyImported,
        posTransactionId: plan.posTransactionId,
        invoiceNo: plan.invoiceNo,
      })) : undefined,
    };
  }

  async function previewOrders({ posUrl, email, password, client, warehouseId, startDate, endDate }) {
    const plan = await buildOrderPlanList({ client, posUrl, email, password, warehouseId, startDate, endDate });
    return {
      period: plan.period,
      warehouse: plan.warehouse,
      ...summarizeOrders(plan.plans),
    };
  }

  async function syncOrders({ posUrl, email, password, client, warehouseId, startDate, endDate }) {
    const plan = await buildOrderPlanList({ client, posUrl, email, password, warehouseId, startDate, endDate });
    const currentState = await loadState();
    const nextState = {
      ...currentState,
      version: 1,
      products: { ...(currentState.products || {}) },
      orders: { ...(currentState.orders || {}) },
    };
    let imported = 0;
    let existing = 0;
    let failed = 0;
    const errors = [];
    const results = [];

    for (const entry of plan.plans) {
      if (!entry.ready) {
        results.push({
          orderId: entry.orderId, status: entry.status, result: 'skipped', reason: entry.reason, posTransactionId: null, invoiceNo: '',
        });
        continue;
      }
      if (entry.alreadyImported) {
        existing++;
        results.push({
          orderId: entry.orderId, status: entry.status, result: 'existing', reason: '', posTransactionId: entry.posTransactionId, invoiceNo: entry.invoiceNo,
        });
        continue;
      }
      const payloadBody = {
        warehouse_id: Number(plan.warehouse.id),
        transaction_date: entry.transactionDate,
        client_transaction_id: deterministicUuid(`tiktok-order:${entry.orderId}`),
        items: entry.items.map((item) => ({
          product_id: item.productId,
          ...(item.variantId ? { variant_id: item.variantId } : {}),
          quantity: item.quantity,
          price_override: item.price,
        })),
        discount_type: 'none',
        discount_value: 0,
        payment_method: 'transfer',
        amount_paid: entry.expectedTotal,
        notes: `TikTok Shop #${entry.orderId} · ${entry.status} · total ${entry.tiktokTotal || entry.expectedTotal} ${entry.currency}`,
        allow_negative_stock: true,
      };
      const { response, payload } = await fetchJson(`${plan.origin}/api/transactions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${plan.token}`, 'content-type': 'application/json' },
        body: JSON.stringify(payloadBody),
      }, fetchImpl);
      if (!response.ok || !payload?.success) {
        failed++;
        const message = payload?.message || `HTTP ${response.status}`;
        errors.push({ orderId: entry.orderId, error: message });
        results.push({
          orderId: entry.orderId, status: entry.status, result: 'failed', reason: message, posTransactionId: null, invoiceNo: '',
        });
        continue;
      }
      const posTransactionId = Number(payload.data?.id);
      const invoiceNo = payload.data?.invoice_no || '';
      const wasExisting = Boolean(payload.idempotent);
      if (wasExisting) existing++;
      else imported++;
      nextState.orders[entry.orderId] = {
        posTransactionId,
        invoiceNo,
        orderId: entry.orderId,
        status: entry.status,
        expectedTotal: entry.expectedTotal,
        importedAt: now(),
      };
      try {
        const detail = await fetchJson(`${plan.origin}/api/transactions/${posTransactionId}`, {
          headers: { authorization: `Bearer ${plan.token}` },
        }, fetchImpl);
        const posItems = Array.isArray(detail.payload?.data?.items) ? detail.payload.data.items : [];
        nextState.orders[entry.orderId].posItems = posItems.map((item) => ({
          transactionItemId: item.id,
          productId: item.product_id,
          variantId: item.variant_id,
          productSku: item.product_sku || '',
          quantity: item.quantity,
          price: item.price,
        }));
      } catch { /* detail item opsional */ }
      results.push({
        orderId: entry.orderId,
        status: entry.status,
        result: wasExisting ? 'existing' : 'imported',
        reason: '',
        posTransactionId,
        invoiceNo,
      });
    }

    const lastOrderSyncAt = now();
    nextState.lastOrderSyncAt = lastOrderSyncAt;
    const summary = summarizeOrders(plan.plans, { includeItems: false });
    nextState.lastOrderSummary = {
      ...summary,
      imported,
      existing,
      failed,
      errorCount: errors.length,
      errors: errors.slice(0, 100),
      lastOrderSyncAt,
    };
    await saveState(nextState);
    return {
      period: plan.period,
      warehouse: plan.warehouse,
      ...summary,
      imported,
      existing,
      failed,
      errorCount: errors.length,
      errors: errors.slice(0, 100),
      lastOrderSyncAt,
      items: results.slice(0, 200),
    };
  }

  const SUCCESS_RETURN_STATUSES = new Set([
    'RETURN_OR_REFUND_REQUEST_SUCCESS',
    'RETURN_OR_REFUND_REQUEST_COMPLETE',
  ]);

  async function fetchTikTokReturns(client, { fromSec, toSec }) {
    const returns = [];
    let pageToken = '';
    for (let page = 0; page < 20; page++) {
      const payload = await client.searchReturns({
        pageSize: 50,
        pageToken,
        sortField: 'create_time',
        sortOrder: 'DESC',
        filters: { create_time_ge: fromSec, create_time_lt: toSec },
      });
      const list = payload?.data?.return_orders || [];
      for (const item of list) {
        if (SUCCESS_RETURN_STATUSES.has(String(item?.return_status || '').toUpperCase())) returns.push(item);
      }
      pageToken = payload?.data?.next_page_token || '';
      if (!pageToken || !list.length) break;
    }
    return returns;
  }

  async function buildReturnPlanList({ client, posUrl, email, password, startDate, endDate }) {
    const { origin, token } = await loginPos({ posUrl, email, password });
    const posProducts = await fetchPosProducts({ origin, token });
    const skuIndex = buildPosSkuIndex(posProducts);
    const period = parseOrderRange({ startDate, endDate });
    const returns = await fetchTikTokReturns(client, period);
    const currentState = await loadState();
    const knownOrders = currentState.orders || {};
    const knownReturns = currentState.returns || {};
    const plans = [];

    for (const item of returns) {
      const returnId = String(item.return_id || '');
      const orderId = String(item.order_id || '');
      const status = String(item.return_status || '').toUpperCase();
      const orderEntry = knownOrders[orderId];
      const alreadyImported = Boolean(knownReturns[returnId]?.posReturnId);
      if (!orderEntry?.posTransactionId) {
        plans.push({
          returnId, orderId, status, alreadyImported,
          reason: `Order TikTok #${orderId} belum ditarik ke POS.`,
          ready: false, items: [], unmatched: [],
          posTransactionId: null, posReturnId: null, returnNo: '',
        });
        continue;
      }
      const { response, payload } = await fetchJson(`${origin}/api/transactions/${orderEntry.posTransactionId}`, {
        headers: { authorization: `Bearer ${token}` },
      }, fetchImpl);
      if (!response.ok || !payload?.data) {
        plans.push({
          returnId, orderId, status, alreadyImported,
          reason: 'Transaksi POS untuk order ini tidak ditemukan.',
          ready: false, items: [], unmatched: [],
          posTransactionId: orderEntry.posTransactionId, posReturnId: null, returnNo: '',
        });
        continue;
      }
      const posItems = Array.isArray(payload.data.items) ? payload.data.items : [];
      const lines = Array.isArray(item.return_line_items) ? item.return_line_items : [];
      const grouped = new Map();
      const unmatched = [];
      for (const line of lines) {
        const sellerSku = line.seller_sku || line.sellerSku || '';
        const match = skuIndex.bySku.get(normalizeSku(sellerSku));
        if (!match) {
          unmatched.push({ sellerSku, productName: line.product_name || '', skuName: line.sku_name || '' });
          continue;
        }
        const productSku = normalizeSku(match.product.sku);
        let candidates = posItems.filter((posItem) => normalizeSku(posItem.product_sku) === productSku);
        if (candidates.length > 1 && match.variant?.color) {
          const color = String(match.variant.color).trim().toLowerCase();
          const byColor = candidates.filter((posItem) => String(posItem.variant_detail || '').trim().toLowerCase() === color);
          if (byColor.length) candidates = byColor;
        }
        if (!candidates.length) {
          unmatched.push({ sellerSku, productName: line.product_name || '', skuName: line.sku_name || '' });
          continue;
        }
        const transactionItemId = Number(candidates[0].transaction_item_id || candidates[0].id);
        const quantity = Math.max(1, Math.trunc(Number(line.quantity || 1) || 1));
        const existing = grouped.get(transactionItemId);
        if (existing) existing.quantity += quantity;
        else grouped.set(transactionItemId, {
          transactionItemId,
          quantity,
          productName: match.product.name,
          productSku: match.product.sku || '',
          variantLabel: match.variant ? [match.variant.color, match.variant.size].filter(Boolean).join(' / ') : '',
        });
      }
      const items = [...grouped.values()];
      const ready = items.length > 0 && unmatched.length === 0;
      let reason = '';
      if (!items.length) reason = 'Tidak ada item retur yang bisa dicocokkan.';
      else if (unmatched.length) reason = `Item retur belum cocok: ${unmatched.map((entry) => entry.sellerSku || entry.productName).join(', ')}`;
      plans.push({
        returnId,
        orderId,
        status,
        alreadyImported,
        reason,
        ready,
        items,
        unmatched,
        posTransactionId: orderEntry.posTransactionId,
        posReturnId: knownReturns[returnId]?.posReturnId || null,
        returnNo: knownReturns[returnId]?.returnNo || '',
        reasonText: item.return_reason_text || item.return_reason || 'Retur TikTok',
        refundTotal: item.refund_amount?.refund_total || '',
        currency: item.refund_amount?.currency || 'IDR',
      });
    }
    return { origin, token, period, plans };
  }

  function summarizeReturns(plans, { includeItems = true } = {}) {
    return {
      scannedReturns: plans.length,
      ready: plans.filter((plan) => plan.ready).length,
      skipped: plans.filter((plan) => !plan.ready).length,
      alreadyImported: plans.filter((plan) => plan.alreadyImported).length,
      items: includeItems ? plans.slice(0, 200).map((plan) => ({
        returnId: plan.returnId,
        orderId: plan.orderId,
        status: plan.status,
        ready: plan.ready,
        reason: plan.reason,
        alreadyImported: plan.alreadyImported,
        posTransactionId: plan.posTransactionId,
        posReturnId: plan.posReturnId,
        returnNo: plan.returnNo,
        itemCount: plan.items.length,
        refundTotal: plan.refundTotal,
      })) : undefined,
    };
  }

  async function previewReturns({ posUrl, email, password, client, startDate, endDate }) {
    const plan = await buildReturnPlanList({ client, posUrl, email, password, startDate, endDate });
    return { period: plan.period, ...summarizeReturns(plan.plans) };
  }

  async function syncReturns({ posUrl, email, password, client, startDate, endDate }) {
    const plan = await buildReturnPlanList({ client, posUrl, email, password, startDate, endDate });
    const currentState = await loadState();
    const nextState = {
      ...currentState,
      version: 1,
      products: { ...(currentState.products || {}) },
      orders: { ...(currentState.orders || {}) },
      returns: { ...(currentState.returns || {}) },
    };
    let imported = 0;
    let existing = 0;
    let failed = 0;
    const errors = [];
    const results = [];

    for (const entry of plan.plans) {
      if (!entry.ready) {
        results.push({ returnId: entry.returnId, orderId: entry.orderId, result: 'skipped', reason: entry.reason, posReturnId: null, returnNo: '' });
        continue;
      }
      if (entry.alreadyImported) {
        existing++;
        results.push({ returnId: entry.returnId, orderId: entry.orderId, result: 'existing', reason: '', posReturnId: entry.posReturnId, returnNo: entry.returnNo });
        continue;
      }
      const { response, payload } = await fetchJson(`${plan.origin}/api/returns`, {
        method: 'POST',
        headers: { authorization: `Bearer ${plan.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          transaction_id: entry.posTransactionId,
          items: entry.items.map((item) => ({
            transaction_item_id: item.transactionItemId,
            quantity: item.quantity,
            reason: entry.reasonText,
          })),
          reason: `TikTok Retur #${entry.returnId} · ${entry.reasonText}`,
          refund_method: 'transfer',
          approve: true,
        }),
      }, fetchImpl);
      if (!response.ok || !payload?.success) {
        failed++;
        const message = payload?.message || `HTTP ${response.status}`;
        errors.push({ returnId: entry.returnId, error: message });
        results.push({ returnId: entry.returnId, orderId: entry.orderId, result: 'failed', reason: message, posReturnId: null, returnNo: '' });
        continue;
      }
      imported++;
      const posReturnId = Number(payload.data?.id);
      const returnNo = payload.data?.return_no || '';
      nextState.returns[entry.returnId] = {
        posReturnId,
        returnNo,
        returnId: entry.returnId,
        orderId: entry.orderId,
        posTransactionId: entry.posTransactionId,
        syncedAt: now(),
      };
      results.push({ returnId: entry.returnId, orderId: entry.orderId, result: 'imported', reason: '', posReturnId, returnNo });
    }

    const lastReturnSyncAt = now();
    nextState.lastReturnSyncAt = lastReturnSyncAt;
    const summary = summarizeReturns(plan.plans, { includeItems: false });
    nextState.lastReturnSummary = {
      ...summary,
      imported,
      existing,
      failed,
      errorCount: errors.length,
      errors: errors.slice(0, 100),
      lastReturnSyncAt,
    };
    await saveState(nextState);
    return {
      period: plan.period,
      ...summary,
      imported,
      existing,
      failed,
      errorCount: errors.length,
      errors: errors.slice(0, 100),
      lastReturnSyncAt,
      items: results.slice(0, 200),
    };
  }

  async function getStatus() {
    const current = await loadState();
    const mapped = Object.values(current.products || {});
    return {
      lastSyncAt: current.lastSyncAt || 0,
      lastSummary: current.lastSummary || null,
      mappedProducts: mapped.length,
      mappedOrders: Object.keys(current.orders || {}).length,
      lastOrderSyncAt: current.lastOrderSyncAt || 0,
      lastOrderSummary: current.lastOrderSummary || null,
      mappedReturns: Object.keys(current.returns || {}).length,
      lastReturnSyncAt: current.lastReturnSyncAt || 0,
      lastReturnSummary: current.lastReturnSummary || null,
      lastErrors: mapped
        .filter((entry) => entry.lastError)
        .slice(0, 50)
        .map((entry) => ({ posProductId: entry.posProductId, posName: entry.posName, error: entry.lastError })),
    };
  }

  return { preview, sync, previewOrders, syncOrders, previewReturns, syncReturns, getStatus };
}
