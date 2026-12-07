const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../db');
const { categoryIdsFromQuery, productCategoryFilter, additionalCategoriesSql, formatProductCategories } = require('../product-categories');
const { parseCatalogMinStock, readCatalogStockSettings } = require('../catalog-stock-settings');
const { CATALOG_SORT_SQL, readCatalogRules } = require('../catalog-rules');
const { findCatalogOverride, resolveDefaultGrosirBranch, resolveGrosirBranch, resolveDefaultResellerBranch } = require('../catalog-sources');
const { serializeWhatsAppCatalogCsv } = require('../whatsapp-catalog-feed');
const { money } = require('../money');
const { localDateString } = require('../local-date');
const { classifyTrafficSource } = require('../traffic-source');

const router = express.Router();

const limiterBase = {
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.ip || 'unknown',
  validate: { ip: false },
};

const voucherLimiter = rateLimit({
  ...limiterBase,
  windowMs: 10 * 60_000,
  max: 20,
  handler: (_req, res) => res.status(429).json({ success: false, message: 'Terlalu banyak percobaan voucher, coba lagi beberapa menit lagi' }),
});

const shippingLimiter = rateLimit({
  ...limiterBase,
  windowMs: 60_000,
  max: 30,
  handler: (_req, res) => res.status(429).json({ success: false, message: 'Terlalu banyak permintaan cek ongkir, coba lagi dalam 1 menit' }),
});

const visitLimiter = rateLimit({
  ...limiterBase,
  windowMs: 60_000,
  max: 60,
  handler: (_req, res) => res.status(429).json({ success: false, message: 'Terlalu banyak permintaan' }),
});

// GET /api/public/branches – list active branches for landing selector
router.get('/branches', async (req, res, next) => {
  try {
    const slug = String(req.query.slug || '').trim();
    if (slug === 'reseller') {
      const branch = await findCatalogOverride(db, 'reseller') || await resolveDefaultResellerBranch(db) || await resolveDefaultGrosirBranch(db);
      return res.json({ success: true, data: branch ? [branch] : [] });
    }
    if (slug) {
      // Landing cabang memakai slug eksplisit (mis. ?slug=reseller).
      const [matched] = await db.execute(
        'SELECT id, name, address, phone, landing_slug FROM branches WHERE is_active=TRUE AND landing_slug=? LIMIT 1',
        [slug]
      );
      return res.json({ success: true, data: matched });
    }
    const [rows] = await db.execute('SELECT id, name, address, phone, landing_slug FROM branches WHERE is_active=TRUE ORDER BY id');
    res.json({ success: true, data: rows });
  } catch (e) { next(e); }
});

// GET /api/public/settings – store info + WA numbers (multi admin)
router.get('/settings', async (req, res, next) => {
  try {
    const branchId = Number(req.query.branch_id) || null;
    const effectiveBranchId = branchId || (await resolveGrosirBranch(db))?.id;
    if (!effectiveBranchId) return res.json({ success: true, data: { branch_id: null, store_name: 'Anyostore', whatsapp: '', whatsapp_numbers: [] } });

    const [branchRows] = await db.execute('SELECT id, name, address, phone FROM branches WHERE id=? LIMIT 1', [effectiveBranchId]);
    const [settingsRows] = await db.execute('SELECT `key`, `value` FROM store_settings WHERE branch_id=?', [effectiveBranchId]);
    const settings = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));
    const branch = branchRows[0];

    // collect multi WA: whatsapp_number, whatsapp_number_2, _3, whatsapp_numbers JSON
    let waList = [];
    try {
      if (settings.whatsapp_numbers) {
        const parsed = JSON.parse(settings.whatsapp_numbers);
        if (Array.isArray(parsed)) waList = parsed.filter(Boolean);
      }
    } catch {}
    // legacy keys
    ['whatsapp_number','whatsapp_number_2','whatsapp_number_3','whatsapp_admin_1','whatsapp_admin_2','whatsapp_admin_3'].forEach((k) => {
      if (settings[k] && !waList.includes(settings[k])) waList.push(settings[k]);
    });
    if (!waList.length) {
      const fallback = settings.store_phone || branch?.phone || '';
      if (fallback) waList = [fallback];
    }
    // dedup
    waList = [...new Set(waList.filter(Boolean))];

    res.json({
      success: true,
      data: {
        branch_id: effectiveBranchId,
        store_name: settings.store_name || branch?.name || 'Anyostore',
        store_address: settings.store_address || branch?.address || '',
        store_phone: settings.store_phone || branch?.phone || '',
        whatsapp: waList[0] || '',
        whatsapp_numbers: waList,
        receipt_header: settings.receipt_header || '',
        landing_page_size: [12, 24, 48].includes(Number(settings.landing_page_size)) ? Number(settings.landing_page_size) : 24,
        min_order_qty: Number(settings.min_order_qty ?? 4) >= 0 ? Number(settings.min_order_qty ?? 4) : 4,
        ...readCatalogStockSettings(settings),
        ...readCatalogRules(settings),
        // Tautan marketplace (opsional). Kosong = tombol tidak ditampilkan.
        marketplace_shopee_shop_id: String(settings.marketplace_shopee_shop_id || ''),
        // URL pencarian Shopee pasti dari pemilik toko (berisi {keyword}).
        marketplace_shopee_search_url: String(settings.marketplace_shopee_search_url || ''),
        marketplace_tiktok_shop_url: String(settings.marketplace_tiktok_shop_url || ''),
        marketplace_show_on_cards: String(settings.marketplace_show_on_cards || 'false'),
        ongkir_provider: settings.ongkir_provider === 'rajaongkir' ? 'rajaongkir' : 'manual',
        ongkir_couriers: (() => {
          try {
            const parsed = JSON.parse(settings.ongkir_couriers || '[]');
            return Array.isArray(parsed) && parsed.length ? parsed.map(String) : ['jne', 'jnt', 'sicepat'];
          } catch { return ['jne', 'jnt', 'sicepat']; }
        })(),
        rajaongkir_origin_label: settings.rajaongkir_origin_label || '',
        rajaongkir_ready: Boolean(settings.rajaongkir_api_key && settings.rajaongkir_origin_id),
        turnstile_site_key: String(process.env.TURNSTILE_SITE_KEY || '').trim(),
      },
    });
  } catch (e) { next(e); }
});

// GET /api/public/categories
router.get('/categories', async (_req, res, next) => {
  try {
    const [rows] = await db.execute('SELECT id, name, slug, color FROM categories WHERE is_active=TRUE ORDER BY sort_order, name');
    res.json({ success: true, data: rows });
  } catch (e) { next(e); }
});

// GET /api/public/products – active products from the default branch or branch_id
router.get('/products', async (req, res, next) => {
  try {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 24));
    const page = Math.max(1, Number(req.query.page) || 1);
    const offset = (page - 1) * limit;
    const branchId = Number(req.query.branch_id) || null;
    const minAvailableStock = parseCatalogMinStock(req.query.min_available_stock);
    const belowAvailableStock = parseCatalogMinStock(req.query.below_available_stock);
    const categoryId = Number(req.query.category_id) || null;
    const categoryIds = categoryIdsFromQuery(req.query.category_ids).slice(0, 100);
    const search = (req.query.search || '').trim();
    const order = CATALOG_SORT_SQL.get(req.query.sort) || CATALOG_SORT_SQL.get('newest');
    const effectiveBranchId = branchId || (await resolveGrosirBranch(db))?.id;

    if (!effectiveBranchId) return res.json({ success: true, data: [], total: 0, page, totalPages: 0, branch_id: null });

    const availableStockSql = `(SELECT COALESCE(SUM(GREATEST(ws.quantity-COALESCE(ws.reserved_quantity,0),0)),0)
                 FROM warehouse_stocks ws JOIN warehouses w ON w.id=ws.warehouse_id
                WHERE ws.product_id=p.id AND w.branch_id=p.branch_id AND w.is_active=TRUE AND COALESCE(w.type,'utama')<>'reject'
                  AND ws.variant_id IS NULL)`;
    let where = 'WHERE p.branch_id=? AND p.is_active=TRUE';
    const params = [effectiveBranchId];
    const categoryFilter = categoryIds.length ? categoryIds : categoryId ? [categoryId] : [];
    if (categoryFilter.length) {
      where += ` AND ${productCategoryFilter(categoryFilter, params)}`;
    }
    if (search) {
      // Escape user-provided '\', '%' and '_' so they are treated literally
      const esc = search.replace(/[\\%_]/g, (m) => '\\' + m);
      const like = `%${esc}%`;
      where += ' AND (p.name LIKE ? ESCAPE ? OR p.sku LIKE ? ESCAPE ?)';
      params.push(like, '\\', like, '\\');
    }
    if (minAvailableStock !== null) {
      where += ` AND ${availableStockSql} >= ?`;
      params.push(minAvailableStock);
    }
    if (belowAvailableStock !== null) {
      where += ` AND ${availableStockSql} < ?`;
      params.push(belowAvailableStock);
    }

    const [countRows] = await db.execute(`SELECT COUNT(*) AS total FROM products p ${where}`, params);
    const total = Number(countRows[0].total);

    const [rows] = await db.execute(
      `SELECT p.id, p.name, p.sku, p.price, p.weight_gram, p.tiktok_url, p.category_id, c.name AS category_name, c.color AS category_color, c.sort_order AS category_sort_order,
              ${additionalCategoriesSql},
              (SELECT pp.path FROM product_photos pp WHERE pp.product_id=p.id AND pp.variant_id IS NULL ORDER BY pp.is_primary DESC, pp.sort_order ASC, pp.id DESC LIMIT 1) AS photo_path,
              (SELECT GROUP_CONCAT(pp.path ORDER BY pp.is_primary DESC, pp.sort_order ASC, pp.id DESC SEPARATOR '||') FROM product_photos pp WHERE pp.product_id=p.id AND pp.variant_id IS NULL AND pp.media_type='image') AS photo_paths,
              (SELECT pp.transform FROM product_photos pp WHERE pp.product_id=p.id AND pp.variant_id IS NULL ORDER BY pp.is_primary DESC, pp.sort_order ASC, pp.id DESC LIMIT 1) AS photo_transform,
              (SELECT COUNT(*) FROM product_variants pv WHERE pv.product_id=p.id AND pv.is_active=TRUE) AS variant_count,
              (SELECT GROUP_CONCAT(DISTINCT pv.color ORDER BY pv.color SEPARATOR '|') FROM product_variants pv WHERE pv.product_id=p.id AND pv.is_active=TRUE AND pv.color IS NOT NULL AND pv.color<>'') AS variant_colors,
              (SELECT JSON_ARRAYAGG(JSON_OBJECT(
                  'color', pv.color,
                  'photo_path', (SELECT pp.path
                    FROM product_variants pv_photo
                    JOIN product_photos pp ON pp.variant_id=pv_photo.id AND pp.media_type='image'
                    WHERE pv_photo.product_id=p.id AND pv_photo.is_active=TRUE AND pv_photo.color=pv.color
                    ORDER BY pp.is_primary DESC, pp.sort_order ASC, pp.id DESC LIMIT 1)
                ))
                FROM product_variants pv
                WHERE pv.product_id=p.id AND pv.is_active=TRUE AND pv.color IS NOT NULL AND pv.color<>''
                  AND NOT EXISTS (SELECT 1 FROM product_variants pv_first
                    WHERE pv_first.product_id=pv.product_id AND pv_first.is_active=TRUE
                      AND pv_first.color=pv.color AND pv_first.id<pv.id)) AS variant_color_images,
              (SELECT COALESCE(SUM(ws.quantity),0) FROM warehouse_stocks ws JOIN warehouses w ON w.id=ws.warehouse_id WHERE ws.product_id=p.id AND w.branch_id=p.branch_id AND ws.variant_id IS NULL) AS total_stock,
              ${availableStockSql} AS available_stock
       FROM products p JOIN categories c ON c.id=p.category_id
        ${where}
        ORDER BY ${order} LIMIT ${limit} OFFSET ${offset}`,
        params
    );

    res.json({ success: true, data: rows.map(formatProductCategories), total, page, totalPages: Math.ceil(total / limit), branch_id: effectiveBranchId });
  } catch (e) {
    console.error('[public/products]', e);
    next(e);
  }
});

// GET /api/public/whatsapp-catalog.csv – full live product feed for Meta.
router.get('/whatsapp-catalog.csv', async (_req, res, next) => {
  try {
    const effectiveBranchId = (await resolveDefaultGrosirBranch(db))?.id;

    if (!effectiveBranchId) return res.status(503).type('text/plain').send('WhatsApp catalog feed is unavailable: default branch not found.');

    const [rows] = await db.execute(
      `SELECT p.id, p.name, p.description, p.price, c.name AS category_name,
              (SELECT COALESCE(SUM(GREATEST(ws.quantity-COALESCE(ws.reserved_quantity,0),0)),0)
                 FROM warehouse_stocks ws JOIN warehouses w ON w.id=ws.warehouse_id
                WHERE ws.product_id=p.id AND w.branch_id=p.branch_id AND w.is_active=TRUE AND COALESCE(w.type,'utama')<>'reject'
                  AND ws.variant_id IS NULL) AS available_stock,
              (SELECT GROUP_CONCAT(pp.path ORDER BY pp.is_primary DESC, pp.sort_order ASC, pp.id DESC SEPARATOR '||')
                 FROM product_photos pp
                WHERE pp.product_id=p.id AND pp.variant_id IS NULL AND pp.media_type='image') AS photo_paths
         FROM products p JOIN categories c ON c.id=p.category_id
        WHERE p.branch_id=? AND p.is_active=TRUE
        ORDER BY p.id ASC`,
      [effectiveBranchId]
    );

    if (!rows.length) return res.status(503).type('text/plain').send('WhatsApp catalog feed is unavailable: no active products were found.');

    const csv = serializeWhatsAppCatalogCsv(rows);
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Cache-Control', 'no-store');
    res.send(csv);
  } catch (error) {
    next(error);
  }
});

// GET /api/public/products/:id – detail with gallery (include variant photos as fallback)
router.get('/products/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ success: false, message: 'ID tidak valid' });
    const branchId = Number(req.query.branch_id) || null;

    let sql = `SELECT p.id, p.branch_id, p.name, p.description, p.sku, p.price, p.weight_gram, p.tiktok_url, p.category_id, c.name AS category_name, c.color AS category_color, c.sort_order AS category_sort_order, b.name AS branch_name,
                      ${additionalCategoriesSql},
                      (SELECT COALESCE(SUM(GREATEST(ws.quantity-COALESCE(ws.reserved_quantity,0),0)),0)
                         FROM warehouse_stocks ws JOIN warehouses w ON w.id=ws.warehouse_id
                        WHERE ws.product_id=p.id AND w.branch_id=p.branch_id AND w.is_active=TRUE AND COALESCE(w.type,'utama')<>'reject'
                          AND ws.variant_id IS NULL) AS available_stock
               FROM products p JOIN categories c ON c.id=p.category_id JOIN branches b ON b.id=p.branch_id
               WHERE p.id=? AND p.is_active=TRUE`;
    const params = [id];
    if (branchId) { sql += ' AND p.branch_id=?'; params.push(branchId); }

    const [rows] = await db.execute(sql, params);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Produk tidak ditemukan' });

    const [media] = await db.execute(
      `SELECT id, path, media_type, is_primary, sort_order, \`transform\` FROM product_photos WHERE product_id=? AND variant_id IS NULL ORDER BY is_primary DESC, sort_order ASC, id DESC`,
      [id]
    );
    // Varian hanya pembeda gambar: stoknya mengikuti stok produk, bukan baris
    // warehouse_stocks per varian.
    const [variantRows] = await db.execute(`SELECT pv.id, pv.color, pv.size, pv.price,
      (SELECT path FROM product_photos WHERE variant_id=pv.id ORDER BY sort_order LIMIT 1) AS photo_path,
      (SELECT transform FROM product_photos WHERE variant_id=pv.id ORDER BY sort_order LIMIT 1) AS photo_transform
      FROM product_variants pv WHERE pv.product_id=? AND pv.is_active=TRUE ORDER BY pv.color`, [id]);
    const variants = variantRows.map((variant) => ({
      ...variant,
      price: null,
      available_stock: Number(rows[0].available_stock || 0),
    }));

    const colors = [...new Set(variants.map(v => v.color).filter(Boolean))];

    res.json({ success: true, data: { ...formatProductCategories(rows[0]), media, variants, colors } });
  } catch (e) { next(e); }
});


// GET /api/public/shipping-rates – tarif ongkir manual per cabang (landing).
router.get('/shipping-rates', async (req, res, next) => {
  try {
    const branchId = Number(req.query.branch_id) || null;
    if (!branchId) return res.json({ success: true, data: [] });
    const [rows] = await db.execute(
      'SELECT area, cost, cost_per_kg FROM shipping_rates WHERE branch_id=? AND is_active=1 ORDER BY area',
      [branchId]
    );
    res.json({ success: true, data: rows });
  } catch (e) { next(e); }
});

// POST /api/public/voucher – validasi kode promo/voucher untuk landing.
// Tidak memakai lock (bukan transaksi) dan tidak menaikkan usage_count karena
// pemakaian tercatat saat admin memproses pesanan.
router.post('/voucher', voucherLimiter, async (req, res, next) => {
  try {
    const branchId = Number(req.body?.branch_id) || null;
    const code = String(req.body?.code || '').trim();
    const subtotal = Number(req.body?.subtotal) || 0;
    const pcs = Number(req.body?.pcs) || 0;
    if (!branchId || !code) return res.status(400).json({ success: false, message: 'Kode voucher dan cabang wajib diisi' });
    const [rows] = await db.execute(
      `SELECT id, code, name, discount_type, discount_value, min_purchase, max_discount
         FROM promotions
        WHERE branch_id=? AND UPPER(code)=UPPER(?) AND is_active=TRUE
          AND (starts_at IS NULL OR starts_at<=NOW()) AND (ends_at IS NULL OR ends_at>=NOW())
        LIMIT 1`,
      [branchId, code]
    );
    const promo = rows[0];
    if (!promo) return res.status(404).json({ success: false, message: 'Kode voucher tidak berlaku' });
    if (subtotal < Number(promo.min_purchase)) {
      return res.status(400).json({ success: false, message: `Belanja minimum Rp${Number(promo.min_purchase).toLocaleString('id-ID')} belum terpenuhi` });
    }
    let discount;
    if (promo.discount_type === 'per_pcs') {
      discount = Number(promo.discount_value) * Math.max(0, pcs);
    } else if (promo.discount_type === 'percentage') {
      discount = subtotal * Number(promo.discount_value) / 100;
    } else {
      discount = Number(promo.discount_value);
    }
    if (promo.max_discount !== null) discount = Math.min(discount, Number(promo.max_discount));
    discount = Math.min(money(discount), subtotal);
    res.json({
      success: true,
      data: {
        code: promo.code,
        name: promo.name,
        discount,
        discount_type: promo.discount_type,
        discount_value: Number(promo.discount_value),
        pcs,
      },
    });
  } catch (e) { next(e); }
});


const RAJAONGKIR_BASE = 'https://rajaongkir.komerce.id/api/v1';

async function branchOngkirConfig(branchId) {
  if (!branchId) return null;
  const [rows] = await db.execute(
    "SELECT `key`, `value` FROM store_settings WHERE branch_id=? AND `key` IN ('rajaongkir_api_key','rajaongkir_origin_id','rajaongkir_origin_label','ongkir_couriers','ongkir_provider')",
    [branchId]
  );
  const map = Object.fromEntries(rows.map((row) => [row.key, row.value]));
  if (!map.rajaongkir_api_key) return null;
  let couriers = ['jne', 'jnt', 'sicepat'];
  try {
    const parsed = JSON.parse(map.ongkir_couriers || '[]');
    if (Array.isArray(parsed) && parsed.length) couriers = parsed.map(String);
  } catch { /* pakai default */ }
  return {
    apiKey: map.rajaongkir_api_key,
    originId: map.rajaongkir_origin_id || '',
    originLabel: map.rajaongkir_origin_label || '',
    provider: map.ongkir_provider === 'rajaongkir' ? 'rajaongkir' : 'manual',
    couriers,
  };
}

// GET /api/public/shipping/destinations?branch_id=&q=  (proxy pencarian kecamatan)
router.get('/shipping/destinations', shippingLimiter, async (req, res, next) => {
  try {
    const branchId = Number(req.query.branch_id) || null;
    const query = String(req.query.q || '').trim();
    if (!query || query.length < 3) return res.json({ success: true, data: [] });
    const config = await branchOngkirConfig(branchId);
    if (!config) return res.status(400).json({ success: false, message: 'Ongkir otomatis belum diatur untuk toko ini' });
    const url = `${RAJAONGKIR_BASE}/destination/domestic-destination?search=${encodeURIComponent(query)}&limit=8&offset=0`;
    const response = await fetch(url, { headers: { key: config.apiKey } });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.meta?.status !== 'success') {
      return res.status(502).json({ success: false, message: body?.meta?.message || 'Gagal mencari kecamatan' });
    }
    res.json({ success: true, data: Array.isArray(body.data) ? body.data : [] });
  } catch (e) { next(e); }
});

// POST /api/public/shipping/cost – hitung tarif ekspedisi untuk berat keranjang.
router.post('/shipping/cost', shippingLimiter, async (req, res, next) => {
  try {
    const branchId = Number(req.body?.branch_id) || null;
    const destination = String(req.body?.destination || '').trim();
    const weight = Math.max(1, Math.round(Number(req.body?.weight) || 0));
    if (!destination) return res.status(400).json({ success: false, message: 'Tujuan pengiriman wajib dipilih' });
    const config = await branchOngkirConfig(branchId);
    if (!config) return res.status(400).json({ success: false, message: 'Ongkir otomatis belum diatur untuk toko ini' });
    if (!config.originId) return res.status(400).json({ success: false, message: 'Kota asal pengiriman belum diatur' });
    const params = new URLSearchParams({
      origin: String(config.originId),
      destination,
      weight: String(weight),
      courier: config.couriers.join(':'),
      price: 'lowest',
    });
    const response = await fetch(`${RAJAONGKIR_BASE}/calculate/domestic-cost`, {
      method: 'POST',
      headers: { key: config.apiKey, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.meta?.status !== 'success') {
      return res.status(502).json({ success: false, message: body?.meta?.message || 'Gagal menghitung ongkir' });
    }
    const options = (Array.isArray(body.data) ? body.data : [])
      .map((row) => ({
        courier: String(row.code || ''),
        courier_name: String(row.name || ''),
        service: String(row.service || ''),
        description: String(row.description || ''),
        cost: Number(row.cost || 0),
        etd: String(row.etd || ''),
      }))
      .filter((row) => row.cost > 0)
      .sort((a, b) => a.cost - b.cost)
      .slice(0, 12);
    res.json({ success: true, data: { weight, options } });
  } catch (e) { next(e); }
});

// POST /api/public/visits – catat kunjungan harian katalog grosir / reseller.
router.post('/visits', visitLimiter, async (req, res, next) => {
  try {
    const site = String(req.body?.site || '').trim().toLowerCase();
    if (site !== 'grosir' && site !== 'reseller') {
      return res.status(400).json({ success: false, message: 'Parameter site harus grosir atau reseller' });
    }
    const visitDate = localDateString();
    const traffic = classifyTrafficSource({
      referrer: req.body?.referrer,
      utmSource: req.body?.utm_source,
      utmMedium: req.body?.utm_medium,
      currentHost: typeof req.get === 'function' ? req.get('host') : '',
    });
    await Promise.all([
      db.execute(
        `INSERT INTO catalog_visit_daily (site, visit_date, views)
         VALUES (?, ?, 1)
         ON DUPLICATE KEY UPDATE views = views + 1`,
        [site, visitDate]
      ),
      db.execute(
        `INSERT INTO catalog_traffic_sources (site, visit_date, source, medium, referrer_host, views)
         VALUES (?, ?, ?, ?, ?, 1)
         ON DUPLICATE KEY UPDATE views = views + 1`,
        [site, visitDate, traffic.source, traffic.medium, traffic.referrer_host]
      ),
    ]);
    const productId = Number(req.body?.product_id);
    if (Number.isInteger(productId) && productId > 0) {
      const productName = String(req.body?.product_name || '').trim().slice(0, 255);
      await db.execute(
        `INSERT INTO catalog_product_views (site, product_id, product_name, views, last_viewed_at)
         VALUES (?, ?, ?, 1, NOW())
         ON DUPLICATE KEY UPDATE views = views + 1,
           product_name = IF(VALUES(product_name) <> '', VALUES(product_name), product_name),
           last_viewed_at = NOW()`,
        [site, productId, productName]
      );
    }
    res.json({ success: true });
  } catch (e) { next(e); }
});

module.exports = router;
