const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const multer = require('multer');
const os = require('os');
const path = require('path');
const db = require('../db');
const { authenticate, authorize } = require('../auth');
const { assertValidUpload, createMediaUpload, decodeDataUpload, discardUploadedFile, normalizeUploadedMimeType, persistUploadedFile, persistUploadedPath, removeMedia, copyMediaFile } = require('../media-storage');
const { transcodeProductVideo } = require('../product-video-transcode');
const { money } = require('../money');
const { deleteCatalogProduct, productCapabilities } = require('../product-lifecycle');
const { loadProductRackLocations } = require('../product-rack-locations');
const { createProductWorkbook, parseProductWorkbook, XLSX_MIME, MAX_ROWS_PER_SHEET } = require('../product-excel');
const { validateProductWorkbook, applyProductWorkbook } = require('../product-excel-import');
const { normalizeCategoryColor } = require('../category-color');
const {
  categoryIdsFromBody, categoryIdsFromQuery, validateProductCategories, insertAdditionalCategories, replaceAdditionalCategories, removeAdditionalCategory,
  copyAdditionalCategories, productCategoryFilter, additionalCategoriesSql, formatProductCategories,
} = require('../product-categories');
const { syncProductsAfterChange } = require('../product-sync');

const router = express.Router();
router.use(authenticate);

function normalizeOptionalUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw.slice(0, 500);
  return `https://${raw}`.slice(0, 500);
}

const upload = createMediaUpload('products', {
  fileSize: 30 * 1024 * 1024,
  mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'],
});
const dataUploadOptions = {
  fileSize: 3 * 1024 * 1024,
  mimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'],
};
const MAX_PRODUCT_VIDEO_BYTES = 512 * 1024 * 1024;
const videoUpload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, callback) => callback(null, req.videoTempDirectory),
    filename: (_req, _file, callback) => callback(null, crypto.randomUUID()),
  }),
  limits: { fileSize: MAX_PRODUCT_VIDEO_BYTES, files: 1, fields: 0, parts: 1 },
  fileFilter: (_req, file, callback) => callback(null, ['video/mp4', 'video/webm', 'video/quicktime'].includes(normalizeUploadedMimeType(file))),
});
async function removeVideoTempDirectory(req) {
  const directory = req.videoTempDirectory;
  req.videoTempDirectory = null;
  if (directory) await fs.promises.rm(directory, { recursive: true, force: true }).catch(() => {});
}
async function prepareVideoTempDirectory(req, _res, next) {
  try {
    req.videoTempDirectory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'anyostore-video-'));
    await fs.promises.chmod(req.videoTempDirectory, 0o700);
    next();
  } catch (error) {
    next(error);
  }
}
function receiveProductVideo(req, res, next) {
  videoUpload.single('video')(req, res, (error) => {
    if (!error) return next();
    removeVideoTempDirectory(req).finally(() => {
      if (res.destroyed) return;
      if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ success: false, message: 'Ukuran video maksimal 512 MB.' });
        return;
      }
      if (error instanceof multer.MulterError) {
        res.status(400).json({ success: false, message: 'Unggahan video tidak valid.' });
        return;
      }
      next(error);
    });
  });
}
async function checkProductVideoTarget(req, res, next) {
  try {
    const branchId = writableBranchId(req);
    const [products] = await db.execute(
      'SELECT id FROM products WHERE id = ? AND branch_id = ? AND is_active = TRUE',
      [req.params.id, branchId],
    );
    if (!products[0]) {
      return res.status(404).json({ success: false, message: 'Produk tidak ditemukan' });
    }
    const [counts] = await db.execute(
      "SELECT COUNT(*) AS videos FROM product_photos WHERE product_id = ? AND variant_id IS NULL AND media_type = 'video'",
      [products[0].id],
    );
    if (Number(counts[0]?.videos || 0) >= 1) {
      return res.status(409).json({ success: false, message: 'Produk sudah memiliki video. Hapus video lama terlebih dahulu.' });
    }
    req.productVideoTarget = { branchId, productId: products[0].id };
    next();
  } catch (error) {
    next(error);
  }
}
const excelUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1, fields: 4 },
  fileFilter: (_req, file, callback) => {
    if (!file.originalname.toLowerCase().endsWith('.xlsx')) {
      callback(Object.assign(new Error('Unggah file .xlsx dari menu Ekspor Excel Produk.'), { status: 400 }));
      return;
    }
    callback(null, true);
  },
});
function receiveProductExcel(req, res, next) {
  excelUpload.single('file')(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ success: false, message: 'Ukuran file maksimal 8 MB.' });
    if (error instanceof multer.MulterError) return res.status(400).json({ success: false, message: 'File Excel berisi upload yang tidak valid.' });
    next(error);
  });
}

const positiveNumber = (value) => Number.isFinite(Number(value)) && Number(value) >= 0;
// Tentukan cabang yang bisa dibaca: owner = bebas; Admin Gudang = hanya cabang
// bertipe 'gudang' (dengan dukungan branch_id=all untuk semua cabang gudang);
// lainnya = cabang sendiri.
async function readableBranchId(req) {
  const requested = Number(req.query.branch_id);
  if (req.user.role === 'owner' && Number.isInteger(requested) && requested > 0) return requested;
  if (req.user.role === 'gudang') {
    if (req.query.branch_id === 'all') return 'all';
    if (Number.isInteger(requested)) {
      const [b] = await db.execute('SELECT id FROM branches WHERE id=? AND is_active=TRUE AND type=\'gudang\'', [requested]);
      return b[0] ? requested : req.user.branch_id;
    }
    return req.user.branch_id;
  }
  return req.user.branch_id;
}

// Tentukan cabang yang BISA DITULIS: owner bebas memilih via branch_id
// (dari body/query); role lain hanya cabangnya sendiri. Dipakai semua route
// tulis produk supaya owner bisa tambah/edit/hapus produk di toko/gudang
// yang sedang dipilih di aplikasi/web.
function writableBranchId(req) {
  if (req.user.role === 'owner') {
    const requested = Number(req.body.branch_id ?? req.query.branch_id);
    return Number.isInteger(requested) && requested > 0 ? requested : req.user.branch_id;
  }
  return req.user.branch_id;
}

// The existing warehouse delete grant is stored on the branch, so renaming a
// branch cannot grant or revoke access. Other cross-branch writes remain denied.
async function writableDeleteBranchId(req) {
  if (req.user.role === 'owner') return writableBranchId(req);
  const requested = Number(req.body.branch_id ?? req.query.branch_id ?? req.user.branch_id);
  if (requested === Number(req.user.branch_id)) return requested;
  if (req.user.role === 'gudang') {
    if (Number.isInteger(requested) && requested > 0) {
      const [branches] = await db.execute(
        "SELECT id FROM branches WHERE id=? AND is_active=TRUE AND type='gudang' AND warehouse_catalog_delete_enabled=TRUE",
        [requested],
      );
      if (branches[0]) return requested;
    }
  }
  throw Object.assign(new Error('Akun ini tidak memiliki izin menghapus produk pada cabang yang dipilih'), { status: 403 });
}
function normalizeWholesalePrices(input) {
  if (input == null) return [];
  if (!Array.isArray(input)) throw Object.assign(new Error('Data harga grosir tidak valid'), { status: 400 });
  const tiers = input.map((tier) => ({ min_qty: Number(tier.min_qty), max_qty: tier.max_qty === '' || tier.max_qty == null ? null : Number(tier.max_qty), price: Number(tier.price) }));
  if (tiers.some((tier) => !Number.isInteger(tier.min_qty) || tier.min_qty < 1 || (tier.max_qty != null && (!Number.isInteger(tier.max_qty) || tier.max_qty < tier.min_qty)) || !positiveNumber(tier.price))) throw Object.assign(new Error('Rentang atau harga grosir tidak valid'), { status: 400 });
  tiers.sort((a, b) => a.min_qty - b.min_qty);
  if (tiers.some((tier, index) => index > 0 && tiers[index - 1].max_qty != null && tiers[index - 1].max_qty >= tier.min_qty)) throw Object.assign(new Error('Rentang harga grosir tidak boleh bertumpuk'), { status: 400 });
  return tiers;
}
function normalizeVariants(input) {
  if (input == null) return [];
  if (!Array.isArray(input)) throw Object.assign(new Error('Data varian tidak valid'), { status: 400 });
  const variants = input.map((variant) => ({
    id: Number.isInteger(Number(variant.id)) ? Number(variant.id) : null,
    color: String(variant.color || '').trim(),
    size: String(variant.size ?? '').trim() || null,
    sku: String(variant.sku || '').trim() || null,
    barcode: String(variant.barcode || '').trim() || null,
    // Harga selalu dari produk; harga khusus varian tidak dipakai lagi.
    price: null,
  }));
  if (variants.some((variant) => (!variant.color && !variant.size))) {
    throw Object.assign(new Error('Setiap varian wajib memiliki warna atau ukuran; harga varian harus valid'), { status: 400 });
  }
  // `color` atau `size` boleh kosong selama field lainnya terisi. Simpan
  // sebagai null di database, tetapi gunakan string kosong saat membuat key
  // agar edit produk tidak crash ketika frontend mengirim null.
  const keys = variants.map((variant) => `${String(variant.color ?? '').toLowerCase()}|${String(variant.size ?? '').toLowerCase()}`);
  if (new Set(keys).size !== keys.length) throw Object.assign(new Error('Kombinasi warna dan ukuran varian tidak boleh sama'), { status: 400 });
  return variants;
}

async function insertProductVariant(connection, productId, variant) {
  const [result] = await connection.execute(
    'INSERT INTO product_variants (product_id, size, color, sku, barcode, stock, price) VALUES (?, ?, ?, ?, ?, 0, NULL)',
    [productId, variant.size || null, variant.color || null, variant.sku, variant.barcode],
  );
  return result.insertId;
}

// Stores use separate product and stock records. Matching SKUs (e.g. A100 and
// B-A100) represent the same catalogue item, so a new color is copied to the
// matching store with zero stock. Quantities are never shared or transferred.
async function syncVariantColorsAcrossStores(productId, branchId, executor = db) {
  const [sourceRows] = await executor.execute(
    'SELECT id, sku FROM products WHERE id = ? AND branch_id = ? AND is_active = TRUE',
    [productId, branchId]
  );
  const source = sourceRows[0];
  if (!source?.sku?.trim()) return;

  const catalogueSku = source.sku.trim().replace(/^B\d*-/i, '');
  const [sourceVariants] = await executor.execute(
    `SELECT TRIM(color) AS color, MAX(price) AS price
     FROM product_variants
     WHERE product_id = ? AND is_active = TRUE AND TRIM(COALESCE(color, '')) <> ''
     GROUP BY TRIM(color)`,
    [source.id]
  );
  if (!sourceVariants.length) return;

  const catalogueSkuUpper = catalogueSku.toUpperCase();
  const [targetProducts] = await executor.execute(
    `SELECT id
     FROM products
     WHERE id <> ? AND is_active = TRUE
       AND (UPPER(TRIM(sku)) = ?
            OR UPPER(TRIM(sku)) = CONCAT('B-', ?)
            OR UPPER(TRIM(sku)) = CONCAT('B', branch_id, '-', ?))`,
    [source.id, catalogueSkuUpper, catalogueSkuUpper, catalogueSkuUpper]
  );

  for (const target of targetProducts) {
    const [existingVariants] = await executor.execute(
      `SELECT UPPER(TRIM(color)) AS color
       FROM product_variants
       WHERE product_id = ? AND is_active = TRUE AND TRIM(COALESCE(color, '')) <> ''`,
      [target.id]
    );
    const existingColors = new Set(existingVariants.map((variant) => variant.color));
    for (const variant of sourceVariants) {
      const color = variant.color.trim();
      if (!existingColors.has(color.toUpperCase())) {
        await executor.execute(
          'INSERT INTO product_variants (product_id, size, color, stock, price) VALUES (?, NULL, ?, 0, ?)',
          [target.id, color, null]
        );
        existingColors.add(color.toUpperCase());
      }
    }
  }
}

router.get('/categories', async (req, res, next) => {
  try {
    const [categories] = await db.execute('SELECT id, name, slug, sku_prefix, sort_order, color FROM categories WHERE is_active = TRUE ORDER BY sort_order, name');
    res.json({ success: true, data: categories });
  } catch (error) { next(error); }
});

router.post('/categories', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  try {
    const { name, slug, sku_prefix: skuPrefix, description } = req.body;
    if (!name?.trim()) return res.status(400).json({ success: false, message: 'Nama kategori wajib diisi' });
    const color = normalizeCategoryColor(req.body.color);
    const [result] = await db.execute(
      'INSERT INTO categories (name, slug, sku_prefix, description, color) VALUES (?, ?, ?, ?, ?)',
      [name.trim(), slug?.trim() || null, skuPrefix?.trim() || null, description?.trim() || null, color]
    );
    // Kategori baru ditaruh paling akhir sesuai urutannya.
    await db.execute('UPDATE categories SET sort_order = id WHERE id = ?', [result.insertId]);
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (error) { next(error); }
});

router.put('/categories/:id', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ success: false, message: 'ID tidak valid' });
    const { name, slug, sku_prefix: skuPrefix, description } = req.body;
    if (!name?.trim()) return res.status(400).json({ success: false, message: 'Nama kategori wajib diisi' });
    const [existing] = await db.execute('SELECT id FROM categories WHERE id = ?', [id]);
    if (!existing[0]) return res.status(404).json({ success: false, message: 'Kategori tidak ditemukan' });
    const fields = ['name = ?', 'slug = ?', 'sku_prefix = ?', 'description = ?'];
    const params = [name.trim(), slug?.trim() || null, skuPrefix?.trim() || null, description?.trim() || null];
    if (Object.prototype.hasOwnProperty.call(req.body, 'color')) {
      fields.push('color = ?');
      params.push(normalizeCategoryColor(req.body.color));
    }
    params.push(id);
    await db.execute(`UPDATE categories SET ${fields.join(', ')} WHERE id = ?`, params);
    res.json({ success: true });
  } catch (error) { next(error); }
});

router.delete('/categories/:id', authorize('owner'), async (req, res, next) => {
  let connection;
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ success: false, message: 'ID tidak valid' });
    connection = await db.getConnection();
    await connection.beginTransaction();
    const [existing] = await connection.execute('SELECT id FROM categories WHERE id = ? FOR UPDATE', [id]);
    if (!existing[0]) throw Object.assign(new Error('Kategori tidak ditemukan'), { status: 404 });
    const params = [];
    const filterSql = productCategoryFilter([id], params);
    const [products] = await connection.execute(
      `SELECT COUNT(*) AS cnt FROM products p WHERE p.is_active = TRUE AND ${filterSql}`,
      params,
    );
    if (Number(products[0].cnt) > 0) {
      const [sampleRows] = await connection.execute(
        `SELECT p.name, b.name AS branch_name
         FROM products p
         LEFT JOIN branches b ON b.id = p.branch_id
         WHERE p.is_active = TRUE AND ${filterSql}
         ORDER BY p.name ASC
         LIMIT 10`,
        [...params],
      );
      const names = sampleRows.map((row) => (row.branch_name ? `${row.name} (${row.branch_name})` : row.name));
      const suffix = Number(products[0].cnt) > names.length ? ', …' : '';
      throw Object.assign(
        new Error(`Kategori masih digunakan oleh ${products[0].cnt} produk: ${names.join(', ')}${suffix}. Lepas kategori ini dari produk terlebih dahulu.`),
        { status: 400 },
      );
    }
    await connection.execute('UPDATE categories SET is_active = FALSE WHERE id = ?', [id]);
    await connection.commit();
    res.json({ success: true, data: { message: 'Kategori berhasil dihapus' } });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally { connection?.release(); }
});

// Simpan urutan kategori (drag & drop): body { order: [id, id, ...] }.
router.patch('/categories/reorder', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  try {
    const order = Array.isArray(req.body.order) ? req.body.order.map((id) => Number(id)) : [];
    if (!order.length) return res.status(400).json({ success: false, message: 'Urutan kategori tidak valid' });
    if (order.some((id) => !Number.isInteger(id) || id < 1) || new Set(order).size !== order.length) {
      return res.status(400).json({ success: false, message: 'Urutan kategori tidak valid' });
    }
    const [activeCategories] = await db.execute('SELECT id FROM categories WHERE is_active = TRUE ORDER BY sort_order, name');
    const activeIds = activeCategories.map((category) => Number(category.id));
    if (order.length !== activeIds.length || order.some((id) => !activeIds.includes(id))) {
      return res.status(400).json({ success: false, message: 'Urutan kategori harus memuat semua kategori aktif' });
    }
    for (let index = 0; index < order.length; index += 1) {
      await db.execute('UPDATE categories SET sort_order = ? WHERE id = ?', [index, order[index]]);
    }
    res.json({ success: true });
  } catch (error) { next(error); }
});

function productExcelBranchId(req) {
  const requested = req.user.role === 'owner'
    ? Number(req.body?.branch_id ?? req.query.branch_id)
    : Number(req.user.branch_id);
  if (!Number.isInteger(requested) || requested < 1) {
    throw Object.assign(new Error('Pilih satu cabang sebelum mengunduh atau mengimpor Excel.'), { status: 400 });
  }
  return requested;
}

async function assertProductExcelBranch(executor, branchId) {
  const [rows] = await executor.execute('SELECT id, is_active FROM branches WHERE id = ?', [branchId]);
  if (!rows[0] || Number(rows[0].is_active) !== 1) throw Object.assign(new Error('Cabang tidak ditemukan atau sudah nonaktif.'), { status: 404 });
}

function productExcelPreview(plan) {
  return {
    valid: plan.valid,
    counts: plan.counts,
    error_count: plan.errors.length,
    errors: plan.errors,
    changed_count: plan.changedRows.length,
    changed_rows: plan.changedRows.slice(0, 200),
  };
}

router.get('/excel/export', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  try {
    const branchId = productExcelBranchId(req);
    await assertProductExcelBranch(db, branchId);
    const [[productCount]] = await db.execute('SELECT COUNT(*) AS total FROM products WHERE branch_id = ?', [branchId]);
    const [[variantCount]] = await db.execute('SELECT COUNT(*) AS total FROM product_variants pv JOIN products p ON p.id = pv.product_id WHERE p.branch_id = ?', [branchId]);
    const [[wholesaleCount]] = await db.execute('SELECT COUNT(*) AS total FROM wholesale_prices wp JOIN products p ON p.id = wp.product_id WHERE p.branch_id = ?', [branchId]);
    if ([productCount, variantCount, wholesaleCount].some((count) => Number(count.total) > MAX_ROWS_PER_SHEET)) {
      return res.status(400).json({ success: false, message: `File maksimal ${MAX_ROWS_PER_SHEET} baris per sheet. Pilih cabang dengan katalog lebih kecil.` });
    }

    const [products] = await db.execute(
      `SELECT p.id, p.branch_id, p.category_id, p.name, p.description, p.sku, p.barcode, p.price, p.cost, p.min_stock, p.gender, p.is_active, c.name AS category_name
       FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE p.branch_id = ? ORDER BY p.id`,
      [branchId],
    );
    const productIds = products.map((product) => Number(product.id));
    let variants = [];
    let wholesale = [];
    if (productIds.length) {
      const placeholders = productIds.map(() => '?').join(',');
      [variants] = await db.execute(
        `SELECT pv.id, pv.product_id, pv.color, pv.size, pv.sku, pv.barcode, pv.price, pv.is_active
         FROM product_variants pv WHERE pv.product_id IN (${placeholders}) ORDER BY pv.product_id, pv.id`,
        productIds,
      );
      [wholesale] = await db.execute(
        `SELECT wp.id, wp.product_id, wp.variant_id, wp.min_qty, wp.max_qty, wp.price, wp.is_active
         FROM wholesale_prices wp WHERE wp.product_id IN (${placeholders}) ORDER BY wp.product_id, wp.variant_id, wp.min_qty, wp.id`,
        productIds,
      );
    }
    const [categories] = await db.execute('SELECT id, name FROM categories ORDER BY name');
    const workbook = await createProductWorkbook({ products, variants, wholesale, categories });
    const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
    res.set({
      'Content-Type': XLSX_MIME,
      'Content-Disposition': `attachment; filename="anyostore-produk-cabang-${branchId}.xlsx"`,
      'Content-Length': String(bytes.length),
      'Cache-Control': 'no-store',
    });
    res.send(bytes);
  } catch (error) { next(error); }
});

router.post('/excel/preview', authorize('owner', 'manager', 'admin', 'gudang'), receiveProductExcel, async (req, res, next) => {
  try {
    if (!req.file?.buffer) return res.status(400).json({ success: false, message: 'Pilih file Excel .xlsx terlebih dulu.' });
    const branchId = productExcelBranchId(req);
    await assertProductExcelBranch(db, branchId);
    const data = await parseProductWorkbook(req.file.buffer);
    const plan = await validateProductWorkbook({ data, branchId, executor: db });
    res.json({ success: true, data: productExcelPreview(plan) });
  } catch (error) { next(error); }
});

router.post('/excel/apply', authorize('owner', 'manager', 'admin', 'gudang'), receiveProductExcel, async (req, res, next) => {
  const connection = await db.getConnection();
  let transactionOpen = false;
  try {
    if (!req.file?.buffer) return res.status(400).json({ success: false, message: 'Pilih file Excel .xlsx terlebih dulu.' });
    const branchId = productExcelBranchId(req);
    await assertProductExcelBranch(connection, branchId);
    await connection.beginTransaction();
    transactionOpen = true;
    const data = await parseProductWorkbook(req.file.buffer);
    const plan = await validateProductWorkbook({ data, branchId, executor: connection, lockRows: true });
    if (!plan.valid) {
      await connection.rollback();
      transactionOpen = false;
      return res.status(422).json({ success: false, message: 'File berubah atau memiliki error. Tidak ada perubahan yang diterapkan.', data: productExcelPreview(plan) });
    }
    const result = await applyProductWorkbook({
      connection,
      plan,
      branchId,
      user: { id: req.user.id, ip: req.ip, userAgent: req.get('user-agent') || null },
      syncVariantColors: syncVariantColorsAcrossStores,
    });
    await connection.commit();
    transactionOpen = false;
    res.json({ success: true, data: { ...result, counts: plan.counts } });
  } catch (error) {
    if (transactionOpen) await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ success: false, message: 'SKU produk atau varian bentrok dengan data yang baru disimpan. Unduh ulang file lalu coba lagi.' });
    next(error);
  } finally {
    connection.release();
  }
});

// Versi produk per cabang — untuk cek perubahan ringan (tanpa unduh ulang daftar & gambar).
router.get('/version', async (req, res, next) => {
  try {
    const branchId = await readableBranchId(req);
    let rows;
    if (branchId === 'all') {
      [rows] = await db.execute(
        "SELECT MAX(updated_at) AS updated_at, COUNT(*) AS count FROM products WHERE is_active = TRUE AND branch_id IN (SELECT id FROM branches WHERE type = 'gudang' AND is_active = TRUE)"
      );
    } else {
      [rows] = await db.execute(
        'SELECT MAX(updated_at) AS updated_at, COUNT(*) AS count FROM products WHERE branch_id = ? AND is_active = TRUE',
        [branchId]
      );
    }
    res.json({ success: true, data: { updated_at: rows[0].updated_at, count: Number(rows[0].count) } });
  } catch (e) { next(e); }
});

router.get('/', async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(500, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;
    const branchId = await readableBranchId(req);
    const params = [];
    const statusFilter = String(req.query.status || 'active').toLowerCase();
    let where = statusFilter === 'inactive'
      ? 'WHERE p.is_active = FALSE'
      : statusFilter === 'all'
        ? 'WHERE 1=1'
        : 'WHERE p.is_active = TRUE';
    if (branchId === 'all') {
      where += ' AND p.branch_id IN (SELECT id FROM branches WHERE type = \'gudang\' AND is_active = TRUE)';
    } else {
      where += ' AND p.branch_id = ?';
      params.push(branchId);
    }
    if (req.query.search?.trim()) {
      where += ' AND (p.name LIKE ? OR p.sku LIKE ? OR p.barcode LIKE ?)';
      const term = `%${req.query.search.trim()}%`;
      params.push(term, term, term);
    }
    const categoryIds = categoryIdsFromQuery(req.query.category_ids);
    const categoryFilter = categoryIds.length ? categoryIds : categoryIdsFromQuery(req.query.category);
    if (categoryFilter.length) where += ` AND ${productCategoryFilter(categoryFilter, params)}`;
    const sortMap = {
      name: 'p.name ASC',
      name_desc: 'p.name DESC',
      newest: 'p.created_at DESC',
      oldest: 'p.created_at ASC',
      price_asc: 'p.price ASC',
      price_desc: 'p.price DESC',
      stock_asc: 'p.stock ASC',
      stock_desc: 'p.stock DESC',
    };
    const orderBy = sortMap[req.query.sort] || sortMap.name;
    const includeWholesale = req.query.include_wholesale === '1';
    const wholesaleSelect = includeWholesale ? `,
              (SELECT JSON_ARRAYAGG(JSON_OBJECT('min_qty', wp.min_qty, 'max_qty', wp.max_qty, 'price', wp.price))
               FROM wholesale_prices wp WHERE wp.product_id = p.id AND wp.is_active = TRUE) AS wholesale_prices` : '';
    const [rows] = await db.execute(
      `SELECT p.id, p.branch_id, p.name, p.sku, p.barcode, p.price, p.cost, p.stock, p.min_stock, p.gender, p.tiktok_url, p.category_id, p.is_active,
              b.type AS branch_type, b.is_active AS branch_active, b.warehouse_catalog_delete_enabled,
              c.name AS category_name, c.color AS category_color, c.sort_order AS category_sort_order,
              ${additionalCategoriesSql},
               (SELECT pp.path FROM product_photos pp WHERE pp.product_id = p.id AND pp.variant_id IS NULL AND pp.media_type = 'image' ORDER BY pp.is_primary DESC, pp.sort_order ASC, pp.id DESC LIMIT 1) AS photo_path,
               (SELECT pp.\`transform\` FROM product_photos pp WHERE pp.product_id = p.id AND pp.variant_id IS NULL AND pp.media_type = 'image' ORDER BY pp.is_primary DESC, pp.sort_order ASC, pp.id DESC LIMIT 1) AS photo_transform,
              (SELECT COUNT(*) FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = TRUE) AS variant_count,
              (SELECT GROUP_CONCAT(DISTINCT pv.color ORDER BY pv.color SEPARATOR '|') FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = TRUE AND pv.color IS NOT NULL AND pv.color <> '') AS variant_colors${wholesaleSelect}
       FROM products p JOIN categories c ON c.id = p.category_id JOIN branches b ON b.id=p.branch_id
       ${where} ORDER BY ${orderBy}, p.id LIMIT ${limit} OFFSET ${offset}`, params
    );
    const rackLocationsByProduct = req.query.include_rack_locations === '1'
      ? await loadProductRackLocations(db, rows)
      : new Map();
    for (const row of rows) {
      row.capabilities = productCapabilities(req.user, row);
      row.rack_locations = rackLocationsByProduct.get(Number(row.id)) || [];
      delete row.warehouse_catalog_delete_enabled;
    }
    if (includeWholesale) {
      for (const row of rows) {
        if (typeof row.wholesale_prices === 'string') row.wholesale_prices = JSON.parse(row.wholesale_prices);
        if (!Array.isArray(row.wholesale_prices)) row.wholesale_prices = [];
      }
    }
    const [counts] = await db.execute(`SELECT COUNT(*) AS total FROM products p ${where}`, params);
    res.json({ success: true, data: rows.map(formatProductCategories), total: counts[0].total, page, totalPages: Math.ceil(counts[0].total / limit) });
  } catch (error) { next(error); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const branchId = await readableBranchId(req);
    // Sentinel 'all' (role gudang) hanya mencakup cabang bertipe gudang,
    // sama seperti route daftar; jangan sampai menjadi OR 1=1.
    const scopeClause = branchId === 'all'
      ? " AND p.branch_id IN (SELECT id FROM branches WHERE type = 'gudang' AND is_active = TRUE)"
      : ' AND p.branch_id = ?';
    const [rows] = await db.execute(
      `SELECT p.id, p.branch_id, p.name, p.description, p.category_id, p.sku, p.barcode, p.price, p.cost, p.stock, p.min_stock, p.gender, p.weight_gram, p.tiktok_url,
              c.name AS category_name, c.color AS category_color, c.sort_order AS category_sort_order,
              ${additionalCategoriesSql},
               (SELECT pp.path FROM product_photos pp WHERE pp.product_id = p.id AND pp.variant_id IS NULL AND pp.media_type = 'image' ORDER BY pp.is_primary DESC, pp.sort_order ASC, pp.id DESC LIMIT 1) AS photo_path,
               (SELECT pp.\`transform\` FROM product_photos pp WHERE pp.product_id = p.id AND pp.variant_id IS NULL AND pp.media_type = 'image' ORDER BY pp.is_primary DESC, pp.sort_order ASC, pp.id DESC LIMIT 1) AS photo_transform
        FROM products p JOIN categories c ON c.id = p.category_id
        WHERE p.id = ? AND p.is_active = TRUE${scopeClause}`,
      branchId === 'all' ? [req.params.id] : [req.params.id, branchId]
    );
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Produk tidak ditemukan' });
    const [wholesalePrices] = await db.execute('SELECT id, min_qty, max_qty, price FROM wholesale_prices WHERE product_id = ? AND is_active = TRUE ORDER BY min_qty', [rows[0].id]);
    const [media] = await db.execute('SELECT id, variant_id, path, media_type, is_primary, sort_order, `transform` FROM product_photos WHERE product_id = ? AND variant_id IS NULL ORDER BY media_type, is_primary DESC, sort_order, id', [rows[0].id]);
    const [variants] = await db.execute(`SELECT pv.id, pv.color, pv.size, pv.sku, pv.barcode, pv.price, pv.stock,
      (SELECT pp.path FROM product_photos pp WHERE pp.variant_id = pv.id AND pp.media_type = 'image' ORDER BY pp.sort_order, pp.id DESC LIMIT 1) AS photo_path
      FROM product_variants pv WHERE pv.product_id = ? AND pv.is_active = TRUE ORDER BY pv.color, pv.size, pv.id`, [rows[0].id]);
    res.json({ success: true, data: { ...formatProductCategories(rows[0]), wholesale_prices: wholesalePrices, media, variants } });
  } catch (error) { next(error); }
});

router.post('/:id/photo', authorize('owner', 'manager', 'admin', 'gudang'), upload.single('photo'), async (req, res, next) => {
  try {
    if (!req.file || !req.file.mimetype.startsWith('image/')) {
      await discardUploadedFile(req.file);
      return res.status(400).json({ success: false, message: 'Pilih gambar JPG, PNG, atau WebP (maks. 30 MB)' });
    }
    const branchId = writableBranchId(req);
    await assertValidUpload(req.file);
    const [products] = await db.execute('SELECT id FROM products WHERE id = ? AND branch_id = ?', [req.params.id, branchId]);
    if (!products[0]) {
      await discardUploadedFile(req.file);
      return res.status(404).json({ success: false, message: 'Produk tidak ditemukan' });
    }
    const [existing] = await db.execute(`SELECT COUNT(*) AS total FROM product_photos WHERE product_id = ? AND variant_id IS NULL AND media_type = 'image'`, [products[0].id]);
    if (existing[0].total >= 10) {
      await discardUploadedFile(req.file);
      return res.status(400).json({ success: false, message: 'Maksimal 10 foto produk' });
    }
    const publicPath = await persistUploadedFile(req.file, 'products');
    await db.execute('UPDATE product_photos SET is_primary = FALSE WHERE product_id = ? AND variant_id IS NULL AND media_type = \'image\'', [products[0].id]);
    const [result] = await db.execute(
      'INSERT INTO product_photos (product_id, filename, path, media_type, is_primary, sort_order) VALUES (?, ?, ?, \'image\', TRUE, 0)',
      [products[0].id, req.file.filename, publicPath]
    );
    await syncProductsAfterChange({ sourceProductId: products[0].id, sourceBranchId: branchId, scope: 'media' });
    res.status(201).json({ success: true, data: { id: result.insertId, path: publicPath } });
  } catch (error) {
    await discardUploadedFile(req.file);
    next(error);
  }
});

router.post('/:id/media', authorize('owner', 'manager', 'admin', 'gudang'), upload.array('media', 11), async (req, res, next) => {
  try {
    const files = req.files || [];
    if (!files.length) return res.status(400).json({ success: false, message: 'Pilih foto atau video untuk diunggah' });
    const branchId = writableBranchId(req);
    for (const file of files) await assertValidUpload(file);
    const [products] = await db.execute('SELECT id FROM products WHERE id = ? AND branch_id = ?', [req.params.id, branchId]);
    if (!products[0]) {
      for (const file of files) await discardUploadedFile(file);
      return res.status(404).json({ success: false, message: 'Produk tidak ditemukan' });
    }
    const imageFiles = files.filter((file) => file.mimetype.startsWith('image/'));
    const videoFiles = files.filter((file) => file.mimetype.startsWith('video/'));
    if (videoFiles.length > 1) throw Object.assign(new Error('Unggah maksimal 1 video dalam satu produk'), { status: 400 });
    const [counts] = await db.execute(`SELECT SUM(media_type = 'image') AS images, SUM(media_type = 'video') AS videos FROM product_photos WHERE product_id = ? AND variant_id IS NULL`, [products[0].id]);
    if (Number(counts[0].images || 0) + imageFiles.length > 10 || Number(counts[0].videos || 0) + videoFiles.length > 1) throw Object.assign(new Error('Produk maksimal memiliki 10 foto dan 1 video'), { status: 400 });
    let imageOrder = Number(counts[0].images || 0);
    for (const file of files) {
      const mediaType = file.mimetype.startsWith('video/') ? 'video' : 'image';
      const publicPath = await persistUploadedFile(file, 'products');
      const isPrimary = mediaType === 'image' && Number(counts[0].images || 0) === 0 ? 1 : 0;
      if (mediaType === 'image') imageOrder += 1;
      await db.execute('INSERT INTO product_photos (product_id, filename, path, media_type, is_primary, sort_order) VALUES (?, ?, ?, ?, ?, ?)', [products[0].id, file.filename, publicPath, mediaType, isPrimary, mediaType === 'image' ? imageOrder : 0]);
    }
    await syncProductsAfterChange({ sourceProductId: products[0].id, sourceBranchId: branchId, scope: 'media' });
    res.status(201).json({ success: true });
  } catch (error) {
    for (const file of req.files || []) await discardUploadedFile(file);
    next(error);
  }
});

router.post('/:id/media-data', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  try {
    const file = decodeDataUpload(req.body, dataUploadOptions);
    const branchId = writableBranchId(req);
    const [products] = await db.execute('SELECT id FROM products WHERE id = ? AND branch_id = ?', [req.params.id, branchId]);
    if (!products[0]) {
      return res.status(404).json({ success: false, message: 'Produk tidak ditemukan' });
    }
    const mediaType = file.mimetype.startsWith('video/') ? 'video' : 'image';
    const [counts] = await db.execute(`SELECT SUM(media_type = 'image') AS images, SUM(media_type = 'video') AS videos FROM product_photos WHERE product_id = ? AND variant_id IS NULL`, [products[0].id]);
    if ((mediaType === 'image' && Number(counts[0].images || 0) >= 10) || (mediaType === 'video' && Number(counts[0].videos || 0) >= 1)) {
      return res.status(400).json({ success: false, message: 'Produk maksimal memiliki 10 foto dan 1 video' });
    }
    const publicPath = await persistUploadedFile(file, 'products');
    const isPrimary = mediaType === 'image' ? 1 : 0;
    const sortOrder = mediaType === 'image' ? Number(counts[0].images || 0) + 1 : 0;
    if (isPrimary) await db.execute('UPDATE product_photos SET is_primary = FALSE WHERE product_id = ? AND variant_id IS NULL AND media_type = \'image\'', [products[0].id]);
    const [result] = await db.execute('INSERT INTO product_photos (product_id, filename, path, media_type, is_primary, sort_order) VALUES (?, ?, ?, ?, ?, ?)', [products[0].id, file.filename, publicPath, mediaType, isPrimary, sortOrder]);
    await syncProductsAfterChange({ sourceProductId: products[0].id, sourceBranchId: branchId, scope: 'media' });
    res.status(201).json({ success: true, data: { id: result.insertId, path: publicPath, media_type: mediaType } });
  } catch (error) { next(error); }
});

router.post(
  '/:id/video',
  authorize('owner', 'manager', 'admin', 'gudang'),
  checkProductVideoTarget,
  prepareVideoTempDirectory,
  receiveProductVideo,
  async (req, res, next) => {
    let connection;
    let transactionStarted = false;
    let publicPath = null;
    try {
      if (!req.file) return res.status(400).json({ success: false, message: 'Pilih video MP4, WebM, atau MOV.' });
      await assertValidUpload(req.file);
      const outputPath = path.join(req.videoTempDirectory, crypto.randomUUID() + '.mp4');
      const transcode = await transcodeProductVideo(req.file.path, outputPath, {
        forceTranscode: req.file.mimetype === 'video/quicktime',
      });

      connection = await db.getConnection();
      await connection.beginTransaction();
      transactionStarted = true;
      const { branchId, productId } = req.productVideoTarget;
      const [products] = await connection.execute(
        'SELECT id FROM products WHERE id = ? AND branch_id = ? AND is_active = TRUE FOR UPDATE',
        [productId, branchId],
      );
      if (!products[0]) throw Object.assign(new Error('Produk tidak ditemukan'), { status: 404 });
      const [counts] = await connection.execute(
        "SELECT COUNT(*) AS videos FROM product_photos WHERE product_id = ? AND variant_id IS NULL AND media_type = 'video'",
        [productId],
      );
      if (Number(counts[0]?.videos || 0) >= 1) {
        throw Object.assign(new Error('Produk sudah memiliki video. Hapus video lama terlebih dahulu.'), { status: 409 });
      }

      publicPath = await persistUploadedPath(
        transcode.path,
        'products',
        transcode.useOriginal ? req.file.mimetype : 'video/mp4',
      );
      const filename = path.basename(publicPath);
      const [result] = await connection.execute(
        "INSERT INTO product_photos (product_id, filename, path, media_type, is_primary, sort_order) VALUES (?, ?, ?, 'video', FALSE, 0)",
        [productId, filename, publicPath],
      );
      await connection.commit();
      transactionStarted = false;
      await removeVideoTempDirectory(req);
      await syncProductsAfterChange({ sourceProductId: productId, sourceBranchId: branchId, scope: 'media' });
      res.status(201).json({ success: true, data: { id: result.insertId, path: publicPath, media_type: 'video', size_bytes: transcode.size } });
    } catch (error) {
      if (transactionStarted) await connection.rollback().catch(() => {});
      if (publicPath) await removeMedia(publicPath).catch(() => {});
      next(error);
    } finally {
      if (connection) connection.release();
      await removeVideoTempDirectory(req);
    }
  },
);

// PATCH /api/products/:id/media/:mediaId/image-data — ganti file foto yang sudah ada
// dengan hasil crop (JPEG 1200x1200 (1:1) dari modal "Atur Foto"). Transform lama direset
// karena crop sudah "dipanggang" ke dalam file.
router.patch('/:id/media/:mediaId/image-data', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  try {
    const branchId = writableBranchId(req);
    const file = decodeDataUpload(req.body, { ...dataUploadOptions, mimeTypes: ['image/jpeg', 'image/png', 'image/webp'] });
    const [rows] = await db.execute(
      `SELECT pp.id, pp.path FROM product_photos pp JOIN products p ON p.id = pp.product_id
       WHERE pp.id = ? AND pp.product_id = ? AND pp.variant_id IS NULL AND pp.media_type = 'image' AND p.branch_id = ?`,
      [req.params.mediaId, req.params.id, branchId]
    );
    const media = rows[0];
    if (!media) {
      await discardUploadedFile(file);
      return res.status(404).json({ success: false, message: 'Foto produk tidak ditemukan' });
    }
    const publicPath = await persistUploadedFile(file, 'products');
    try {
      await db.execute('UPDATE product_photos SET path = ?, filename = ?, `transform` = NULL WHERE id = ?', [publicPath, file.filename, media.id]);
    } catch (error) {
      await removeMedia(publicPath);
      throw error;
    }
    // Hapus file lama hanya jika tidak dipakai media lain (clone cabang memakai path yang sama).
    const [ref] = await db.execute('SELECT COUNT(*) AS cnt FROM product_photos WHERE path = ?', [media.path]);
    if (Number(ref[0].cnt) === 0) await removeMedia(media.path);
    await syncProductsAfterChange({ sourceProductId: Number(req.params.id), sourceBranchId: branchId, scope: 'media' });
    res.json({ success: true, data: { id: media.id, path: publicPath } });
  } catch (error) { next(error); }
});

router.delete('/:id/media/:mediaId', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  try {
    const branchId = writableBranchId(req);
    const [rows] = await db.execute(
      `SELECT pp.id, pp.path, pp.media_type, pp.is_primary
       FROM product_photos pp JOIN products p ON p.id = pp.product_id
       WHERE pp.id = ? AND pp.product_id = ? AND pp.variant_id IS NULL AND p.branch_id = ?`,
      [req.params.mediaId, req.params.id, branchId]
    );
    const media = rows[0];
    if (!media) return res.status(404).json({ success: false, message: 'Media produk tidak ditemukan' });
    await db.execute('DELETE FROM product_photos WHERE id = ?', [media.id]);
    // Guard: only unlink the file if no other product_photos row still references it
    // (branch clone reuses the same path, so a shared file must not be deleted early).
    const [ref] = await db.execute('SELECT COUNT(*) AS cnt FROM product_photos WHERE path = ?', [media.path]);
    if (Number(ref[0].cnt) === 0) await removeMedia(media.path);
    if (media.media_type === 'image' && media.is_primary) {
      await db.execute(`UPDATE product_photos SET is_primary = TRUE WHERE id = (
        SELECT id FROM (SELECT id FROM product_photos WHERE product_id = ? AND variant_id IS NULL AND media_type = 'image' ORDER BY sort_order, id LIMIT 1) AS next_photo
      )`, [req.params.id]);
    }
    await syncProductsAfterChange({ sourceProductId: Number(req.params.id), sourceBranchId: branchId, scope: 'media', allowEmptyMedia: true });
    res.json({ success: true });
  } catch (error) { next(error); }
});

// Simpan urutan foto produk (drag & drop). Body: { order: [mediaId, ...] } — index 0 = foto utama.
router.patch('/:id/media/reorder', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  try {
    const branchId = writableBranchId(req);
    const order = Array.isArray(req.body.order) ? req.body.order.map((id) => Number(id)).filter(Number.isInteger) : [];
    if (!order.length) return res.status(400).json({ success: false, message: 'Urutan media tidak valid' });
    const [owned] = await db.execute(
      `SELECT pp.id FROM product_photos pp JOIN products p ON p.id = pp.product_id
       WHERE pp.product_id = ? AND pp.variant_id IS NULL AND pp.media_type = 'image' AND p.branch_id = ?`,
      [req.params.id, branchId]
    );
    const ownedIds = new Set(owned.map((row) => row.id));
    if (order.some((id) => !ownedIds.has(id))) return res.status(400).json({ success: false, message: 'Ada media yang bukan milik produk ini' });
    for (let index = 0; index < order.length; index += 1) {
      await db.execute('UPDATE product_photos SET sort_order = ?, is_primary = ? WHERE id = ?', [index, index === 0, order[index]]);
    }
    await syncProductsAfterChange({ sourceProductId: Number(req.params.id), sourceBranchId: branchId, scope: 'media' });
    res.json({ success: true });
  } catch (error) { next(error); }
});

router.post('/:id/variants/:variantId/photo', authorize('owner', 'manager', 'admin', 'gudang'), upload.single('media'), async (req, res, next) => {
  try {
    const branchId = writableBranchId(req);
    if (!req.file || !req.file.mimetype.startsWith('image/')) {
      await discardUploadedFile(req.file);
      return res.status(400).json({ success: false, message: 'Foto varian harus JPG, PNG, atau WebP' });
    }
    await assertValidUpload(req.file);
    const [variants] = await db.execute('SELECT pv.id FROM product_variants pv JOIN products p ON p.id = pv.product_id WHERE pv.id = ? AND pv.product_id = ? AND p.branch_id = ?', [req.params.variantId, req.params.id, branchId]);
    if (!variants[0]) {
      await discardUploadedFile(req.file);
      return res.status(404).json({ success: false, message: 'Varian produk tidak ditemukan' });
    }
    const [previous] = await db.execute('SELECT path FROM product_photos WHERE variant_id = ?', [variants[0].id]);
    await db.execute('DELETE FROM product_photos WHERE variant_id = ?', [variants[0].id]);
    const publicPath = await persistUploadedFile(req.file, 'products');
    await db.execute('INSERT INTO product_photos (product_id, variant_id, filename, path, media_type, is_primary, sort_order) VALUES (?, ?, ?, ?, \'image\', FALSE, 0)', [req.params.id, variants[0].id, req.file.filename, publicPath]);
    // Jangan hapus file yang masih dipakai baris product_photos lain (foto
    // bisa dipakai bersama oleh baris lama/yatim).
    for (const item of previous) {
      const [ref] = await db.execute('SELECT COUNT(*) AS cnt FROM product_photos WHERE path = ?', [item.path]);
      if (Number(ref[0]?.cnt || 0) === 0) await removeMedia(item.path);
    }
    await syncProductsAfterChange({ sourceProductId: Number(req.params.id), sourceBranchId: branchId, scope: 'variant_photo' });
    res.status(201).json({ success: true, data: { path: publicPath } });
  } catch (error) { next(error); }
});

// PATCH /api/products/:id/media/:mediaId/transform — save zoom/pan adjustment
router.patch('/:id/media/:mediaId/transform', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  try {
    const branchId = writableBranchId(req);
    const { transform } = req.body;
    if (transform !== null && (typeof transform !== 'string' || !/^-?\d+(\.\d+)?,-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(transform))) {
      return res.status(400).json({ success: false, message: 'Format transform tidak valid (scale,x,y)' });
    }
    const [rows] = await db.execute(
      'SELECT pp.id FROM product_photos pp JOIN products p ON p.id = pp.product_id WHERE pp.id = ? AND pp.product_id = ? AND p.branch_id = ?',
      [req.params.mediaId, req.params.id, branchId]
    );
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Media tidak ditemukan' });
    await db.execute('UPDATE product_photos SET `transform` = ? WHERE id = ?', [transform, req.params.mediaId]);
    await syncProductsAfterChange({ sourceProductId: Number(req.params.id), sourceBranchId: branchId, scope: 'media' });
    res.json({ success: true });
  } catch (error) { next(error); }
});

router.post('/:id/variants/:variantId/photo-data', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  try {
    const branchId = writableBranchId(req);
    const file = decodeDataUpload(req.body, { ...dataUploadOptions, mimeTypes: ['image/jpeg', 'image/png', 'image/webp'] });
    const [variants] = await db.execute('SELECT pv.id FROM product_variants pv JOIN products p ON p.id = pv.product_id WHERE pv.id = ? AND pv.product_id = ? AND p.branch_id = ?', [req.params.variantId, req.params.id, branchId]);
    if (!variants[0]) return res.status(404).json({ success: false, message: 'Varian produk tidak ditemukan' });
    const [previous] = await db.execute('SELECT path FROM product_photos WHERE variant_id = ?', [variants[0].id]);
    const publicPath = await persistUploadedFile(file, 'products');
    await db.execute('DELETE FROM product_photos WHERE variant_id = ?', [variants[0].id]);
    await db.execute('INSERT INTO product_photos (product_id, variant_id, filename, path, media_type, is_primary, sort_order) VALUES (?, ?, ?, ?, \'image\', FALSE, 0)', [req.params.id, variants[0].id, file.filename, publicPath]);
    // Jangan hapus file yang masih dipakai baris product_photos lain (foto
    // bisa dipakai bersama oleh baris lama/yatim).
    for (const item of previous) {
      const [ref] = await db.execute('SELECT COUNT(*) AS cnt FROM product_photos WHERE path = ?', [item.path]);
      if (Number(ref[0]?.cnt || 0) === 0) await removeMedia(item.path);
    }
    await syncProductsAfterChange({ sourceProductId: Number(req.params.id), sourceBranchId: branchId, scope: 'variant_photo' });
    res.status(201).json({ success: true, data: { path: publicPath } });
  } catch (error) { next(error); }
});

router.post('/', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  let connection;
  try {
    const { name, sku, barcode, price, cost = 0, min_stock: minStock = 5, gender = 'unisex', description, weight_gram: weightGram = 0, tiktok_url: tiktokUrl, wholesale_prices: wholesalePrices, variants: inputVariants } = req.body;
    const normalizedTiktokUrl = normalizeOptionalUrl(tiktokUrl);
    const categoryIds = categoryIdsFromBody(req.body);
    if (!name?.trim() || !categoryIds || !positiveNumber(price) || !positiveNumber(cost) || !positiveNumber(minStock)) {
      return res.status(400).json({ success: false, message: 'Nama, kategori, harga, biaya, dan stok minimum tidak valid' });
    }
    if (!['male', 'female', 'unisex', 'kids'].includes(gender)) return res.status(400).json({ success: false, message: 'Gender tidak valid' });
    const branchId = writableBranchId(req);
    const [categoryId, ...additionalIds] = categoryIds;
    const tiers = normalizeWholesalePrices(wholesalePrices);
    const variants = normalizeVariants(inputVariants);
    connection = await db.getConnection();
    await connection.beginTransaction();
    await validateProductCategories(connection, categoryIds);
    const [result] = await connection.execute(
      `INSERT INTO products (branch_id, category_id, name, description, sku, barcode, price, cost, min_stock, gender, weight_gram, tiktok_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [branchId, categoryId, name.trim(), description?.trim() || null, sku?.trim() || null, barcode?.trim() || null, Number(price), Number(cost), Number(minStock), gender, Math.max(0, Number(weightGram) || 0), normalizedTiktokUrl]
    );
    await insertAdditionalCategories(connection, result.insertId, additionalIds);
    for (const tier of tiers) await connection.execute('INSERT INTO wholesale_prices (product_id, min_qty, max_qty, price) VALUES (?, ?, ?, ?)', [result.insertId, tier.min_qty, tier.max_qty, tier.price]);
    const variantIds = [];
    for (const variant of variants) variantIds.push(await insertProductVariant(connection, result.insertId, variant));
    await syncVariantColorsAcrossStores(result.insertId, branchId, connection);
    await connection.commit();
    await syncProductsAfterChange({ sourceProductId: result.insertId, sourceBranchId: branchId, scope: 'create' });
    res.status(201).json({ success: true, data: { id: result.insertId, variant_ids: variantIds } });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally { connection?.release(); }
});

// Salin produk ke cabang yang sama: nama + " (Salinan)", SKU baru unik, barcode
// dikosongkan, varian + harga grosir + foto (file disalin) ikut; stok 0.
router.post('/:id/copy', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const productId = Number(req.params.id);
    if (!Number.isInteger(productId)) return res.status(400).json({ success: false, message: 'ID produk tidak valid' });
    const branchId = writableBranchId(req);
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      'SELECT id, category_id, name, description, sku, barcode, price, cost, min_stock, gender, tiktok_url FROM products WHERE id = ? AND branch_id = ? AND is_active = TRUE FOR UPDATE',
      [productId, branchId]
    );
    if (!rows[0]) throw Object.assign(new Error('Produk tidak ditemukan'), { status: 404 });
    const p = rows[0];

    // SKU unik: <sku>-C, -C2, dst. Kalau tanpa SKU, biarkan null.
    const base = (p.sku || '').trim();
    let newSku = base ? `${base}-C` : null;
    let suffix = 2;
    while (newSku) {
      const [dup] = await connection.execute('SELECT id FROM products WHERE sku = ? LIMIT 1', [newSku]);
      if (!dup[0]) break;
      newSku = `${base}-C${suffix}`.slice(0, 50);
      suffix += 1;
    }

    const [ins] = await connection.execute(
      `INSERT INTO products (branch_id, category_id, name, description, sku, barcode, price, cost, stock, min_stock, gender, tiktok_url, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, TRUE)`,
      [branchId, p.category_id, `${p.name} (Salinan)`, p.description, newSku, null, p.price, p.cost || 0, p.min_stock, p.gender, p.tiktok_url || null]
    );
    const newId = ins.insertId;
    await copyAdditionalCategories(connection, productId, newId);

    const [variants] = await connection.execute('SELECT id, size, color, sku, barcode, stock, price FROM product_variants WHERE product_id = ? AND is_active = TRUE', [productId]);
    const variantMap = new Map();
    for (const v of variants) {
      const [vr] = await connection.execute(
        'INSERT INTO product_variants (product_id, size, color, sku, barcode, stock, price, is_active) VALUES (?,?,?,?,?,0,?,TRUE)',
        [newId, v.size || null, v.color || null, null, null, v.price]
      );
      variantMap.set(v.id, vr.insertId);
    }

    const [wholesale] = await connection.execute('SELECT min_qty, max_qty, price, variant_id FROM wholesale_prices WHERE product_id = ? AND is_active = TRUE', [productId]);
    for (const w of wholesale) {
      const mappedVariantId = w.variant_id != null ? (variantMap.get(w.variant_id) || null) : null;
      await connection.execute('INSERT INTO wholesale_prices (product_id, variant_id, min_qty, max_qty, price) VALUES (?,?,?,?,?)', [newId, mappedVariantId, w.min_qty, w.max_qty, w.price]);
    }

    const [photos] = await connection.execute('SELECT filename, path, media_type, is_primary, sort_order, variant_id, transform FROM product_photos WHERE product_id = ?', [productId]);
    for (const ph of photos) {
      const newPath = await copyMediaFile(ph.path, 'products');
      await connection.execute(
        'INSERT INTO product_photos (product_id, filename, path, media_type, is_primary, sort_order, variant_id, transform) VALUES (?,?,?,?,?,?,?,?)',
        [newId, ph.filename, newPath, ph.media_type, ph.is_primary, ph.sort_order, ph.variant_id != null ? (variantMap.get(ph.variant_id) || null) : null, ph.transform]
      );
    }

    await connection.execute('INSERT INTO activity_logs (user_id, action, description, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)', [req.user.id, 'product_create', `Salin produk ${p.name} -> ${p.name} (Salinan)`, req.ip, req.get('user-agent') || null]);
    await connection.commit();
    res.status(201).json({ success: true, data: { id: newId, sku: newSku } });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

router.put('/:id', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  let connection;
  try {
    const { name, sku, barcode, price, cost = 0, min_stock: minStock = 5, gender = 'unisex', description, weight_gram: weightGram = 0, tiktok_url: tiktokUrl, wholesale_prices: wholesalePrices, variants: inputVariants } = req.body;
    const normalizedTiktokUrl = normalizeOptionalUrl(tiktokUrl);
    const categoryIds = categoryIdsFromBody(req.body);
    if (!name?.trim() || !categoryIds || !positiveNumber(price) || !positiveNumber(cost) || !positiveNumber(minStock)) return res.status(400).json({ success: false, message: 'Nama, kategori, harga, biaya, dan stok minimum tidak valid' });
    if (!['male', 'female', 'unisex', 'kids'].includes(gender)) return res.status(400).json({ success: false, message: 'Target pengguna tidak valid' });
    const branchId = writableBranchId(req);
    const [categoryId, ...additionalIds] = categoryIds;
    const tiers = normalizeWholesalePrices(wholesalePrices);
    const variants = normalizeVariants(inputVariants);
    connection = await db.getConnection();
    await connection.beginTransaction();
    await validateProductCategories(connection, categoryIds);
    // Data produk sebelum update, dipakai untuk log perubahan harga.
    const [oldProducts] = await connection.execute(
      'SELECT id, name, price, sku FROM products WHERE id = ? AND branch_id = ? FOR UPDATE',
      [req.params.id, branchId]
    );
    if (!oldProducts[0]) throw Object.assign(new Error('Produk tidak ditemukan'), { status: 404 });
    await connection.execute(
      `UPDATE products SET category_id = ?, name = ?, description = ?, sku = ?, barcode = ?, price = ?, cost = ?, min_stock = ?, gender = ?, weight_gram = ?, tiktok_url = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = ? AND branch_id = ?`,
      [Number(categoryId), name.trim(), description?.trim() || null, sku?.trim() || null, barcode?.trim() || null, Number(price), Number(cost), Number(minStock), gender, Math.max(0, Number(weightGram) || 0), normalizedTiktokUrl, req.params.id, branchId]
    );
    if (req.body.category_ids === undefined) {
      await removeAdditionalCategory(connection, req.params.id, categoryId);
    } else {
      await replaceAdditionalCategories(connection, req.params.id, additionalIds);
    }
    await connection.execute('UPDATE wholesale_prices SET is_active = FALSE WHERE product_id = ?', [req.params.id]);
    for (const tier of tiers) await connection.execute('INSERT INTO wholesale_prices (product_id, min_qty, max_qty, price) VALUES (?, ?, ?, ?)', [req.params.id, tier.min_qty, tier.max_qty, tier.price]);
    const keptIds = variants.filter((variant) => variant.id).map((variant) => variant.id);
    if (keptIds.length) {
      const placeholders = keptIds.map(() => '?').join(',');
      await connection.execute(`UPDATE product_variants SET is_active = FALSE WHERE product_id = ? AND id NOT IN (${placeholders}) AND stock = 0`, [req.params.id, ...keptIds]);
    } else {
      await connection.execute('UPDATE product_variants SET is_active = FALSE WHERE product_id = ? AND stock = 0', [req.params.id]);
    }
    const variantIds = [];
    for (const variant of variants) {
      if (variant.id) {
        const [updated] = await connection.execute('UPDATE product_variants SET size = ?, color = ?, sku = ?, barcode = ?, price = NULL, is_active = TRUE WHERE id = ? AND product_id = ?', [variant.size || null, variant.color || null, variant.sku, variant.barcode, variant.id, req.params.id]);
        if (!updated.affectedRows) throw Object.assign(new Error('Varian produk tidak ditemukan'), { status: 404 });
        variantIds.push(variant.id);
      } else {
        variantIds.push(await insertProductVariant(connection, req.params.id, variant));
      }
    }
    await syncVariantColorsAcrossStores(Number(req.params.id), branchId, connection);
    const oldProduct = oldProducts[0];
    const priceChanged = oldProduct && Number(oldProduct.price) !== Number(price);
    const desc = oldProduct
      ? `Produk ${oldProduct.name}${priceChanged ? `: harga ${money(oldProduct.price)} -> ${money(Number(price))}` : ' diperbarui'}`
      : `Produk ${name.trim()} diperbarui`;
    await connection.execute('INSERT INTO activity_logs (user_id, action, description, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)', [req.user.id, priceChanged ? 'product_price_update' : 'product_update', desc, req.ip, req.get('user-agent') || null]);
    await connection.commit();
    await syncProductsAfterChange({ sourceProductId: Number(req.params.id), sourceBranchId: branchId, scope: 'update' });
    res.json({ success: true, data: { id: Number(req.params.id), variant_ids: variantIds } });
  } catch (error) {
    if (connection) await connection.rollback();
    next(error);
  } finally { connection?.release(); }
});

// Each product is deleted/archived in one transaction; history is never erased.
router.post('/bulk-delete', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  try {
    const rawIds = req.body.ids;
    if (!Array.isArray(rawIds) || !rawIds.length || rawIds.length > 200
        || rawIds.some((id) => !Number.isSafeInteger(Number(id)) || Number(id) <= 0)) {
      return res.status(400).json({ success: false, message: 'Pilih 1–200 ID produk yang valid.' });
    }
    const ids = [...new Set(rawIds.map(Number))];
    const branchId = await writableDeleteBranchId(req);
    let hard = 0;
    let soft = 0;
    const failures = [];
    for (const id of ids) {
      try {
        const result = await deleteCatalogProduct({ pool: db, id, branchId, removeMedia });
        if (result.soft) soft += 1;
        else hard += 1;
      } catch (error) {
        const status = Number(error.status) || 500;
        failures.push({ id, status, message: status < 500 ? error.message : 'Gagal memproses produk. Silakan coba lagi.' });
        if (status >= 500) console.error('[product-delete]', { id, code: error.code || error.name });
      }
    }
    const parts = [];
    if (hard) parts.push(`${hard} dihapus permanen`);
    if (soft) parts.push(`${soft} dinonaktifkan (riwayat tetap tersimpan)`);
    if (failures.length) parts.push(`${failures.length} gagal: ${failures[0].message}`);
    const message = parts.join('; ');
    const success = hard + soft > 0;
    res.status(success ? (failures.length ? 207 : 200) : 409).json({
      success, message,
      data: { deleted: hard, deactivated: soft, failed: failures.map((failure) => failure.id), failures, message },
    });
  } catch (error) { next(error); }
});

router.delete('/:id', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ success: false, message: 'ID tidak valid' });
    const branchId = await writableDeleteBranchId(req);
    const data = await deleteCatalogProduct({ pool: db, id, branchId, removeMedia });
    res.json({ success: true, data });
  } catch (error) { next(error); }
});
router.normalizeVariants = normalizeVariants;
router.writableDeleteBranchId = writableDeleteBranchId;
router.writableBranchId = writableBranchId;
module.exports = router;
