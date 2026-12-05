const express = require('express');
const db = require('../db');
const { productCategoryFilter } = require('../product-categories');
const { authenticate, authorize } = require('../auth');
const { localDateString } = require('../local-date');
const { adjustStock } = require('../stock');
const { CHANNEL_MANAGEMENT_ROLES } = require('../permissions');
const { normalizeRackPosition } = require('../rack-position');
const { normalizeChannelValue } = require('../channel-value');

function resolveTransactionDate(raw) {
  const value = String(raw || '').trim();
  if (!value) return localDateString();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw Object.assign(new Error('Tanggal transaksi tidak valid'), { status: 400 });
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw Object.assign(new Error('Tanggal transaksi tidak valid'), { status: 400 });
  }
  return value;
}

const router = express.Router();
router.use(authenticate);
const mutationTypes = new Set(['purchase', 'adjustment', 'sale_return', 'damage', 'loss', 'gift']);
const historyMutationTypes = new Set(['sale', 'purchase', 'adjustment', 'transfer_in', 'transfer_out', 'sale_return', 'damage', 'loss', 'gift']);
// Live databases can contain legacy tables with utf8mb4_unicode_ci while
// newer tables use utf8mb4_0900_ai_ci. Normalize both operands so the report
// remains readable without requiring a blocking table-wide collation change.
const salesChannelJoin = `LEFT JOIN sales_channels sc
         ON CONVERT(sc.value USING utf8mb4) COLLATE utf8mb4_unicode_ci =
            CONVERT(LOWER(REPLACE(TRIM(sm.channel), ' ', '_')) USING utf8mb4) COLLATE utf8mb4_unicode_ci`;

async function nextBatchNumber(connection, refType, date) {
  const [rows] = await connection.execute('SELECT COUNT(DISTINCT reference_id) AS cnt FROM stock_mutations WHERE reference_type = ? AND DATE(created_at) = ?', [refType, date]);
  return `BATCH-${String(date).replaceAll('-', '')}-${String(Number(rows[0]?.cnt || 0) + 1).padStart(3, '0')}`;
}

router.get('/warehouses', async (req, res, next) => {
  try {
    const requestedBranch = Number(req.query.branch_id);
    const branchId = req.user.role === 'owner' && Number.isInteger(requestedBranch) ? requestedBranch : req.user.branch_id;
    const [warehouses] = await db.execute('SELECT id, name, description, type FROM warehouses WHERE branch_id = ? AND is_active = TRUE ORDER BY name', [branchId]);
    res.json({ success: true, data: warehouses });
  } catch (error) { next(error); }
});

// GET /api/inventory/warehouses/all — semua gudang flat lintas cabang (owner).
// Non-owner melihat gudang cabangnya sendiri.
router.get('/warehouses/all', async (req, res, next) => {
  try {
    const role = req.user.role;
    // Owner: semua gudang lintas cabang. Admin Gudang: semua gudang di cabang
    // bertipe 'gudang'. Lainnya: gudang cabangnya sendiri.
    let warehouses;
    if (role === 'owner') {
      [warehouses] = await db.execute("SELECT w.id, w.name, w.description, w.type, w.branch_id, b.name AS branch_name, b.type AS branch_type FROM warehouses w JOIN branches b ON b.id = w.branch_id WHERE w.is_active = TRUE AND b.is_active = TRUE ORDER BY b.name, (w.type = 'utama') DESC, w.name");
    } else if (role === 'gudang') {
      // Admin gudang: boleh transfer ke SEMUA toko/gudang — lihat semua cabang.
      [warehouses] = await db.execute("SELECT w.id, w.name, w.description, w.type, w.branch_id, b.name AS branch_name, b.type AS branch_type FROM warehouses w JOIN branches b ON b.id = w.branch_id WHERE w.is_active = TRUE AND b.is_active = TRUE ORDER BY b.name, (w.type = 'utama') DESC, w.name");
    } else {
      [warehouses] = await db.execute("SELECT w.id, w.name, w.description, w.type, w.branch_id, b.name AS branch_name, b.type AS branch_type FROM warehouses w JOIN branches b ON b.id = w.branch_id WHERE w.branch_id = ? AND w.is_active = TRUE ORDER BY (w.type = 'utama') DESC, w.name", [req.user.branch_id]);
    }
    res.json({ success: true, data: warehouses });
  } catch (error) { next(error); }
});

router.post('/warehouses', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  try {
    const { name, description, type } = req.body;
    if (!name?.trim()) return res.status(400).json({ success: false, message: 'Nama gudang wajib diisi' });
    const whType = ['utama', 'cadangan', 'reject'].includes(type) ? type : 'utama';
    const [result] = await db.execute('INSERT INTO warehouses (branch_id, name, description, type) VALUES (?, ?, ?, ?)', [req.user.branch_id, name.trim(), description?.trim() || null, whType]);
    res.status(201).json({ success: true, data: { id: result.insertId, name: name.trim(), type: whType } });
  } catch (error) { next(error); }
});

// Rename / ubah tipe gudang.
router.put('/warehouses/:id', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { name, description, type } = req.body;
    if (!Number.isInteger(id)) return res.status(400).json({ success: false, message: 'ID gudang tidak valid' });
    if (!name?.trim()) return res.status(400).json({ success: false, message: 'Nama gudang wajib diisi' });
    const whType = ['utama', 'cadangan', 'reject'].includes(type) ? type : 'utama';
    const [r] = await db.execute('UPDATE warehouses SET name = ?, description = ?, type = ? WHERE id = ? AND branch_id = ?', [name.trim(), description?.trim() || null, whType, id, req.user.branch_id]);
    if (!r.affectedRows) return res.status(404).json({ success: false, message: 'Gudang tidak ditemukan' });
    res.json({ success: true, data: { id, name: name.trim(), type: whType } });
  } catch (error) { next(error); }
});

// Hapus gudang. Tolak jika masih ada stok atau riwayat
// (mutasi/opname/transfer) karena itu jejak audit.
router.delete('/warehouses/:id', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ success: false, message: 'ID gudang tidak valid' });
    const [wh] = await db.execute('SELECT id, branch_id FROM warehouses WHERE id = ? AND branch_id = ?', [id, req.user.branch_id]);
    if (!wh[0]) return res.status(404).json({ success: false, message: 'Gudang tidak ditemukan' });
    const [stk] = await db.execute('SELECT COALESCE(SUM(quantity),0) AS qty, COUNT(*) AS rows FROM warehouse_stocks WHERE warehouse_id = ?', [id]);
    if (Number(stk[0].qty) > 0 || Number(stk[0].rows) > 0) return res.status(400).json({ success: false, message: 'Gudang masih memiliki stok — pindahkan dulu stoknya sebelum dihapus' });
    const [hist] = await db.execute(
      `SELECT (SELECT COUNT(*) FROM stock_mutations WHERE warehouse_id=?) +
              (SELECT COUNT(*) FROM stock_opnames WHERE warehouse_id=?) +
              (SELECT COUNT(*) FROM stock_transfers WHERE from_warehouse_id=? OR to_warehouse_id=?) AS cnt`,
      [id, id, id, id]
    );
    if (Number(hist[0].cnt) > 0) return res.status(400).json({ success: false, message: 'Gudang pernah memiliki riwayat mutasi — tidak bisa dihapus. Nonaktifkan saja.' });
    await db.execute('DELETE FROM warehouses WHERE id = ?', [id]);
    res.json({ success: true, message: 'Gudang dihapus' });
  } catch (error) { next(error); }
});

router.get('/mutations', async (req, res, next) => {
  try {
    const requestedBranch = req.query.branch_id;
    const isOwner = req.user.role === 'owner';
    const branchId = isOwner && Number.isInteger(Number(requestedBranch))
      ? Number(requestedBranch)
      : req.user.branch_id;
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(200, Math.max(10, Number.parseInt(req.query.limit, 10) || 50));
    const offset = (page - 1) * limit;
    const params = [];
    let where = 'WHERE 1=1';
    if (!(isOwner && String(requestedBranch) === 'all')) {
      where += ' AND sm.branch_id = ?';
      params.push(branchId);
    }

    if (req.query.product_id && Number.isInteger(Number(req.query.product_id))) {
      where += ' AND sm.product_id = ?';
      params.push(Number(req.query.product_id));
    }
    if (req.query.type && historyMutationTypes.has(req.query.type)) {
      where += ' AND sm.type = ?';
      params.push(req.query.type);
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.date_from || '')) {
      where += ' AND sm.created_at >= ?';
      params.push(req.query.date_from + ' 00:00:00');
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(req.query.date_to || '')) {
      where += ' AND sm.created_at <= ?';
      params.push(req.query.date_to + ' 23:59:59');
    }

    const selectSql =
      'SELECT sm.id, sm.type, sm.reference_type, sm.reference_id, sm.channel, sm.qty, sm.stock_before, sm.stock_after, sm.notes, sm.created_at, ' +
      'p.name AS product_name, p.sku AS product_sku, pv.color AS variant_color, ' +
      'w.name AS warehouse_name, u.name AS user_name, b.name AS branch_name ' +
      'FROM stock_mutations sm ' +
      'JOIN products p ON p.id = sm.product_id ' +
      'JOIN branches b ON b.id = sm.branch_id ' +
      'LEFT JOIN product_variants pv ON pv.id = sm.variant_id ' +
      'LEFT JOIN warehouses w ON w.id = sm.warehouse_id ' +
      'LEFT JOIN users u ON u.id = sm.user_id ' +
      where + ` ORDER BY sm.created_at DESC, sm.id DESC LIMIT ${limit} OFFSET ${offset}`;
    const [rows] = await db.execute(selectSql, params);
    const [counts] = await db.execute('SELECT COUNT(*) AS total FROM stock_mutations sm ' + where, params);
    res.json({ success: true, data: rows, total: counts[0].total, page, totalPages: Math.ceil(counts[0].total / limit) });
  } catch (error) { next(error); }
});

router.get('/barcode-items', async (req, res, next) => {
  try {
    const requestedBranch = Number(req.query.branch_id);
    const branchId = req.user.role === 'owner' && Number.isInteger(requestedBranch) ? requestedBranch : req.user.branch_id;
    const term = String(req.query.search || '').trim();
    const params = [branchId];
    let where = 'WHERE p.branch_id = ? AND p.is_active = TRUE';
    if (term) {
      where += ' AND (p.name LIKE ? OR p.sku LIKE ? OR p.barcode LIKE ? OR pv.sku LIKE ? OR pv.barcode LIKE ? OR pv.color LIKE ?)';
      const like = '%' + term + '%';
      params.push(like, like, like, like, like, like);
    }
    const sql =
      'SELECT p.id AS product_id, p.name, p.sku AS product_sku, p.barcode AS product_barcode, p.price, ' +
      'pv.id AS variant_id, pv.color AS variant_color, pv.sku AS variant_sku, pv.barcode AS variant_barcode, ' +
      'COALESCE(NULLIF(pv.barcode, \'\'), NULLIF(pv.sku, \'\'), NULLIF(p.barcode, \'\'), NULLIF(p.sku, \'\')) AS barcode_value ' +
      'FROM products p LEFT JOIN product_variants pv ON pv.product_id = p.id AND pv.is_active = TRUE ' +
      where + ' ORDER BY p.name, pv.color, pv.id LIMIT 500';
    const [rows] = await db.execute(sql, params);
    res.json({ success: true, data: rows.filter((row) => row.barcode_value) });
  } catch (error) { next(error); }
});

router.get('/stock', async (req, res, next) => {
  try {
    const warehouseId = Number(req.query.warehouse_id);
    if (!Number.isInteger(warehouseId)) return res.status(400).json({ success: false, message: 'warehouse_id wajib diisi' });
    const requestedBranch = Number(req.query.branch_id);
    // Owner dan admin gudang boleh melihat stok gudang cabang lain yang
    // terlihat di dropdown (warehouses/all). Role lain tetap cabang sendiri.
    const branchId = ['owner', 'gudang'].includes(req.user.role) && Number.isInteger(requestedBranch) ? requestedBranch : req.user.branch_id;
    // Stok hanya di baris produk (variant_id NULL). Varian = pembeda gambar,
    // jadi satu produk = satu baris walau punya banyak warna.
    const [rows] = await db.execute(
      `SELECT ws.product_id, NULL AS variant_id, ws.quantity, ws.reserved_quantity, ws.rack_position,
              CAST(ws.revision AS CHAR) AS stock_revision, p.name, p.sku, p.min_stock,
              (SELECT pp.path FROM product_photos pp WHERE pp.product_id = p.id AND pp.media_type = 'image' ORDER BY (pp.variant_id IS NULL) DESC, pp.is_primary DESC, pp.sort_order ASC, pp.id DESC LIMIT 1) AS photo_path,
              NULL AS variant_color, NULL AS variant_size
       FROM warehouse_stocks ws
       JOIN warehouses w ON w.id = ws.warehouse_id
       JOIN products p ON p.id = ws.product_id AND p.branch_id = w.branch_id AND p.is_active = TRUE
       WHERE ws.warehouse_id = ? AND w.branch_id = ? AND ws.variant_id IS NULL
       UNION ALL
       SELECT p.id AS product_id, NULL AS variant_id, 0 AS quantity, 0 AS reserved_quantity, NULL AS rack_position,
              CAST(0 AS CHAR) AS stock_revision, p.name, p.sku, p.min_stock,
              (SELECT pp.path FROM product_photos pp WHERE pp.product_id = p.id AND pp.media_type = 'image' ORDER BY (pp.variant_id IS NULL) DESC, pp.is_primary DESC, pp.sort_order ASC, pp.id DESC LIMIT 1) AS photo_path,
              NULL AS variant_color, NULL AS variant_size
       FROM products p
       WHERE p.branch_id = ? AND p.is_active = TRUE
         AND NOT EXISTS (SELECT 1 FROM warehouse_stocks ws2 WHERE ws2.warehouse_id = ? AND ws2.product_id = p.id AND ws2.variant_id IS NULL)
       ORDER BY name`,
      [warehouseId, branchId, branchId, warehouseId]
    );
    // BIGINT revision harus dikirim sebagai string agar frontend tidak
    // membulatkan nilainya saat melewati batas aman Number JavaScript.
    res.json({
      success: true,
      data: rows.map((row) => ({
        ...row,
        stock_revision: row.stock_revision == null ? null : String(row.stock_revision),
      })),
      branch_id: branchId,
    });
  } catch (error) { next(error); }
});

// GET /api/inventory/stock-by-category — total stok per kategori (dashboard Ringkasan)
router.get('/stock-by-category', authorize('owner', 'manager', 'admin', 'gudang', 'kasir'), async (req, res, next) => {
  try {
    let branchId = req.user.branch_id;
    const showAll = req.user.role === 'owner' && req.query.branch_id === 'all';
    if (!showAll && req.user.role === 'owner' && Number.isInteger(Number(req.query.branch_id))) branchId = Number(req.query.branch_id);
    const [rows] = showAll
      ? await db.execute(
          `SELECT c.name, COALESCE(SUM(p.stock), 0) AS total
           FROM categories c JOIN products p ON p.category_id = c.id
           WHERE p.is_active = TRUE
           GROUP BY c.id, c.name ORDER BY total DESC LIMIT 8`
        )
      : await db.execute(
          `SELECT c.name, COALESCE(SUM(p.stock), 0) AS total
           FROM categories c JOIN products p ON p.category_id = c.id
           WHERE p.branch_id = ? AND p.is_active = TRUE
           GROUP BY c.id, c.name ORDER BY total DESC LIMIT 8`,
          [branchId]
        );
    res.json({ success: true, data: rows.map((r) => ({ name: r.name, total: Number(r.total) })) });
  } catch (e) { next(e); }
});

// GET /api/inventory/top-products-out — top produk keluar per rentang (dashboard)
router.get('/top-products-out', authorize('owner', 'manager', 'admin', 'gudang', 'kasir'), async (req, res, next) => {
  try {
    let branchId = req.user.branch_id;
    const showAll = req.user.role === 'owner' && req.query.branch_id === 'all';
    if (!showAll && req.user.role === 'owner' && Number.isInteger(Number(req.query.branch_id))) branchId = Number(req.query.branch_id);
    const today = localDateString();
    const start = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.start || '')) ? String(req.query.start) : today;
    const end = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.end || '')) ? String(req.query.end) : today;
    const [rows] = showAll
      ? await db.execute(
          `SELECT p.name, p.sku, COALESCE(SUM(ABS(sm.qty)), 0) AS total
           FROM stock_mutations sm JOIN products p ON p.id = sm.product_id
           WHERE sm.qty < 0 AND DATE(sm.created_at) BETWEEN ? AND ?
           GROUP BY sm.product_id, p.name, p.sku ORDER BY total DESC LIMIT 6`,
          [start, end]
        )
      : await db.execute(
          `SELECT p.name, p.sku, COALESCE(SUM(ABS(sm.qty)), 0) AS total
           FROM stock_mutations sm JOIN products p ON p.id = sm.product_id
           WHERE sm.branch_id = ? AND sm.qty < 0 AND DATE(sm.created_at) BETWEEN ? AND ?
           GROUP BY sm.product_id, p.name, p.sku ORDER BY total DESC LIMIT 6`,
          [branchId, start, end]
        );
    res.json({ success: true, data: rows.map((r) => ({ name: r.name, sku: r.sku, total: Number(r.total) })) });
  } catch (e) { next(e); }
});

// GET /api/inventory/mutations-summary — total & harian MASUK/KELUAR untuk
// dashboard Ringkasan (tanpa limit paginasi). Owner: branch_id=all / N.
router.get('/mutations-summary', authorize('owner', 'manager', 'admin', 'gudang', 'kasir'), async (req, res, next) => {
  try {
    const requested = req.query.branch_id;
    const isOwner = req.user.role === 'owner';
    const showAll = isOwner && String(requested) === 'all';
    const branchId = !showAll && isOwner && Number.isInteger(Number(requested))
      ? Number(requested)
      : req.user.branch_id;
    const start = /^\d{4}-\d{2}-\d{2}$/.test(req.query.start || '') ? req.query.start : null;
    const end = /^\d{4}-\d{2}-\d{2}$/.test(req.query.end || '') ? req.query.end : null;

    let where = 'WHERE 1=1';
    const params = [];
    if (!showAll) { where += ' AND sm.branch_id = ?'; params.push(branchId); }
    if (start) { where += ' AND DATE(sm.created_at) >= ?'; params.push(start); }
    if (end) { where += ' AND DATE(sm.created_at) <= ?'; params.push(end); }

    const [rows] = await db.execute(
      `SELECT DATE_FORMAT(DATE(sm.created_at), '%Y-%m-%d') AS date,
              COALESCE(SUM(CASE WHEN sm.qty > 0 THEN sm.qty ELSE 0 END), 0) AS total_in,
              COALESCE(SUM(CASE WHEN sm.qty < 0 THEN -sm.qty ELSE 0 END), 0) AS total_out
       FROM stock_mutations sm ${where}
       GROUP BY DATE_FORMAT(DATE(sm.created_at), '%Y-%m-%d') ORDER BY date`,
      params
    );
    let totalIn = 0;
    let totalOut = 0;
    const daily = rows.map((r) => {
      const tin = Number(r.total_in || 0);
      const tout = Number(r.total_out || 0);
      totalIn += tin;
      totalOut += tout;
      return { date: r.date, in: tin, out: tout };
    });
    res.json({ success: true, data: { total_in: totalIn, total_out: totalOut, daily } });
  } catch (e) { next(e); }
});

// GET /api/inventory/stock-total — total stock per product across all warehouses
// Owner: ?branch_id=N for one branch, ?branch_id=all for all branches (default = own branch)
router.get('/stock-total', async (req, res, next) => {
  try {
    const isOwner = req.user.role === 'owner';
    const isGudang = req.user.role === 'gudang';
    const showAll = (isOwner || isGudang) && req.query.branch_id === 'all';
    const branchId = showAll ? null : ((isOwner || isGudang) ? (Number(req.query.branch_id) || req.user.branch_id) : req.user.branch_id);
    const search = (req.query.search || '').trim();
    const categoryId = Number(req.query.category_id) || null;
    const requestedWarehouse = Number(req.query.warehouse_id);
    let warehouseId = null;
    if (Number.isInteger(requestedWarehouse)) {
      const [warehouseRows] = await db.execute(
        'SELECT id, branch_id FROM warehouses WHERE id = ? AND is_active = TRUE',
        [requestedWarehouse]
      );
      if (!warehouseRows[0] || (!showAll && warehouseRows[0].branch_id !== branchId)) {
        return res.status(400).json({ success: false, message: 'Gudang tidak valid untuk lokasi yang dipilih' });
      }
      warehouseId = requestedWarehouse;
    }

    let where = 'WHERE p.is_active = TRUE';
    const params = warehouseId == null ? [] : [warehouseId];
    if (!showAll) { where += ' AND p.branch_id = ?'; params.push(branchId); }
    if (search) { where += ' AND (p.name LIKE ? OR p.sku LIKE ?)'; const s = `%${search}%`; params.push(s, s); }
    if (categoryId) where += ` AND ${productCategoryFilter([categoryId], params)}`;

    const [rows] = await db.execute(
      `SELECT p.id, p.branch_id, p.name, p.sku, p.stock AS product_stock, p.min_stock, c.name AS category_name, b.name AS branch_name,
              (SELECT pp.path FROM product_photos pp
               WHERE pp.product_id = p.id AND pp.media_type = 'image'
               ORDER BY (pp.variant_id IS NULL) DESC, pp.is_primary DESC, pp.sort_order ASC, pp.id DESC LIMIT 1) AS photo_path,
              COALESCE(SUM(ws.quantity), 0) AS total_stock,
              COALESCE(SUM(ws.reserved_quantity), 0) AS reserved,
              (SELECT COUNT(*) FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = TRUE) AS variant_count,
              (SELECT GROUP_CONCAT(DISTINCT pv.color SEPARATOR '|') FROM product_variants pv WHERE pv.product_id = p.id AND pv.is_active = TRUE AND pv.color IS NOT NULL AND pv.color <> '') AS colors
       FROM products p
       JOIN branches b ON b.id = p.branch_id
       LEFT JOIN categories c ON c.id = p.category_id
       LEFT JOIN warehouse_stocks ws ON ws.product_id = p.id AND ws.variant_id IS NULL${warehouseId == null ? '' : ' AND ws.warehouse_id = ?'}
       ${where}
       GROUP BY p.id, p.branch_id, p.name, p.sku, p.stock, p.min_stock, c.name, b.name
       ORDER BY b.name, p.name ASC`,
      params
    );

    // Summary
    const totalProducts = rows.length;
    const totalStock = rows.reduce((sum, r) => sum + Number(r.total_stock || 0), 0);
    const lowStock = rows.filter((r) => Number(r.total_stock) <= Number(r.min_stock)).length;
    const outOfStock = rows.filter((r) => Number(r.total_stock) === 0).length;
    const totalBranches = showAll ? [...new Set(rows.map((r) => r.branch_name))].length : 1;

    res.json({
      success: true,
      data: {
        summary: { total_products: totalProducts, total_stock: totalStock, low_stock: lowStock, out_of_stock: outOfStock, total_branches: totalBranches },
        products: rows,
        branch_mode: showAll ? 'all' : 'single',
      },
    });
  } catch (error) { next(error); }
});

// GET /api/inventory/stock-by-warehouse — stok per gudang lintas cabang (owner: ?branch_id=all atau tanpa filter)
router.get('/stock-by-warehouse', async (req, res, next) => {
  try {
    const isOwner = req.user.role === 'owner';
    const isGudang = req.user.role === 'gudang';
    const showAll = (isOwner || isGudang) && (req.query.branch_id === 'all' || !req.query.branch_id);
    const branchId = (isOwner || isGudang) && Number.isInteger(Number(req.query.branch_id)) ? Number(req.query.branch_id) : req.user.branch_id;
    const search = (req.query.search || '').trim();
    const categoryId = Number(req.query.category_id) || null;
    const paginated = req.query.limit !== undefined;
    const limit = Number(req.query.limit);
    const offset = Number(req.query.offset ?? 0);
    if (paginated && (!Number.isInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0 || offset > 1000000)) {
      return res.status(400).json({ success: false, message: 'Parameter halaman stok tidak valid.' });
    }

    let where = 'WHERE p.is_active = TRUE';
    const params = [];
    if (!showAll) { where += ' AND p.branch_id = ?'; params.push(branchId); }
    if (search) { where += ' AND (p.name LIKE ? OR p.sku LIKE ?)'; const s = `%${search}%`; params.push(s, s); }
    if (categoryId) where += ` AND ${productCategoryFilter([categoryId], params)}`;

    const stockJoins = `FROM products p
       JOIN branches b ON b.id = p.branch_id
       LEFT JOIN warehouses w ON w.branch_id = p.branch_id AND w.is_active = TRUE
       LEFT JOIN warehouse_stocks ws ON ws.product_id = p.id AND ws.warehouse_id = w.id AND ws.variant_id IS NULL`;
    let rows;
    let summary;
    let pagination;
    if (paginated) {
      const summaryQuery = offset === 0
        ? db.execute(
          `WITH filtered_stock AS (
             SELECT p.id AS product_id, p.min_stock, w.branch_id, b.name AS branch_name, COALESCE(ws.quantity, 0) AS quantity
             ${stockJoins}
             ${where}
           ), product_totals AS (
             SELECT product_id, min_stock, SUM(quantity) AS total_stock
             FROM filtered_stock
             GROUP BY product_id, min_stock
           )
           SELECT COUNT(*) AS total_products,
                  COALESCE(SUM(total_stock), 0) AS total_stock,
                  COALESCE(SUM(total_stock > 0 AND total_stock <= min_stock), 0) AS low_stock,
                  COALESCE(SUM(total_stock <= 0), 0) AS out_of_stock,
                  COALESCE((SELECT COUNT(DISTINCT branch_name) FROM filtered_stock), 0) AS total_branches
           FROM product_totals`,
          params
        )
        : Promise.resolve([[], []]);
      const pageQuery = db.execute(
        `WITH page_products AS (
           SELECT p.id, p.name
           ${stockJoins}
           ${where}
           GROUP BY p.id, p.name
           ORDER BY p.name, p.id
           LIMIT ? OFFSET ?
         ), display_products AS (
           SELECT id FROM page_products ORDER BY name, id LIMIT ?
         ), page_info AS (
           SELECT COUNT(*) > ? AS has_more FROM page_products
         )
         SELECT b.name AS branch_name, w.id AS warehouse_id, w.name AS warehouse_name,
                p.id AS product_id, p.name AS product_name, p.sku,
                (SELECT pp.path FROM product_photos pp
                 WHERE pp.product_id = p.id AND pp.media_type = 'image'
                 ORDER BY (pp.variant_id IS NULL) DESC, pp.is_primary DESC, pp.sort_order ASC, pp.id DESC LIMIT 1) AS photo_path,
                pv.id AS variant_id, pv.color AS variant_color,
                COALESCE(ws.quantity, 0) AS quantity, COALESCE(ws.reserved_quantity, 0) AS reserved, ws.rack_position,
                p.min_stock, page_info.has_more AS page_has_more
         ${stockJoins}
         LEFT JOIN product_variants pv ON pv.id = ws.variant_id
         JOIN display_products page ON page.id = p.id
         CROSS JOIN page_info
         ${where}
         ORDER BY b.name, w.name, p.name, pv.color`,
        [...params, limit + 1, offset, limit, limit, ...params]
      );
      const [summaryResult, pageResult] = await Promise.all([summaryQuery, pageQuery]);
      const summaryRow = summaryResult[0][0];
      const resultRows = pageResult[0];
      const hasMore = Number(resultRows[0]?.page_has_more || 0) === 1;
      rows = resultRows.map(({ page_has_more, ...row }) => row);
      if (summaryRow) {
        summary = Object.fromEntries(Object.entries(summaryRow).map(([key, value]) => [key, Number(value || 0)]));
      }
      pagination = { limit, offset, total: summary?.total_products ?? null, has_more: hasMore };
    } else {
      [rows] = await db.execute(
        `SELECT b.name AS branch_name, w.id AS warehouse_id, w.name AS warehouse_name,
                p.id AS product_id, p.name AS product_name, p.sku,
                (SELECT pp.path FROM product_photos pp
                 WHERE pp.product_id = p.id AND pp.media_type = 'image'
                 ORDER BY (pp.variant_id IS NULL) DESC, pp.is_primary DESC, pp.sort_order ASC, pp.id DESC LIMIT 1) AS photo_path,
                pv.id AS variant_id, pv.color AS variant_color,
                COALESCE(ws.quantity, 0) AS quantity, COALESCE(ws.reserved_quantity, 0) AS reserved, ws.rack_position,
                p.min_stock
         ${stockJoins}
         LEFT JOIN product_variants pv ON pv.id = ws.variant_id
         ${where}
         ORDER BY b.name, w.name, p.name, pv.color`,
        params
      );
    }

    res.json({ success: true, data: rows, branch_mode: showAll ? 'all' : 'single', ...(paginated ? { summary, pagination } : {}) });
  } catch (error) { next(error); }
});

// PUT /api/inventory/stock-location — simpan lokasi rak per produk/varian
// pada gudang tertentu. Mengizinkan baris stok quantity=0 agar lokasi bisa
// disiapkan sebelum barang masuk.
router.put('/stock-location', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  const connection = await db.getConnection();
  let transactionStarted = false;
  try {
    const warehouseId = Number(req.body.warehouse_id);
    const productId = Number(req.body.product_id);
    // Varian tidak menyimpan stok/lokasi: posisi rak selalu di baris produk.
    // Nilai variant_id dari klien lama diterima tetapi diabaikan.
    const variantId = null;
    if (!Number.isInteger(warehouseId) || !Number.isInteger(productId)) {
      return res.status(400).json({ success: false, message: 'Gudang, produk, atau varian tidak valid' });
    }
    const rackPosition = normalizeRackPosition(req.body.rack_position);

    await connection.beginTransaction();
    transactionStarted = true;
    const [warehouses] = await connection.execute(
      'SELECT id, branch_id FROM warehouses WHERE id = ? AND is_active = TRUE FOR UPDATE',
      [warehouseId]
    );
    const warehouse = warehouses[0];
    if (!warehouse) throw Object.assign(new Error('Gudang tidak ditemukan'), { status: 404 });
    if (!['owner', 'gudang'].includes(req.user.role) && Number(warehouse.branch_id) !== Number(req.user.branch_id)) {
      throw Object.assign(new Error('Anda tidak memiliki akses ke gudang ini'), { status: 403 });
    }

    const [products] = await connection.execute(
      'SELECT id, branch_id FROM products WHERE id = ? AND is_active = TRUE FOR UPDATE',
      [productId]
    );
    const product = products[0];
    if (!product || Number(product.branch_id) !== Number(warehouse.branch_id)) {
      throw Object.assign(new Error('Produk tidak ditemukan di cabang gudang tersebut'), { status: 404 });
    }
    const [balances] = await connection.execute(
      'SELECT id FROM warehouse_stocks WHERE warehouse_id = ? AND product_id = ? AND variant_id IS NULL FOR UPDATE',
      [warehouseId, productId]
    );
    if (balances[0]) {
      await connection.execute('UPDATE warehouse_stocks SET rack_position = ? WHERE id = ?', [rackPosition, balances[0].id]);
    } else {
      await connection.execute(
        'INSERT INTO warehouse_stocks (warehouse_id, product_id, variant_id, quantity, reserved_quantity, rack_position) VALUES (?, ?, ?, 0, 0, ?)',
        [warehouseId, productId, variantId, rackPosition]
      );
    }
    await connection.commit();
    transactionStarted = false;
    res.json({ success: true, data: { warehouse_id: warehouseId, product_id: productId, variant_id: variantId, rack_position: rackPosition } });
  } catch (error) {
    if (transactionStarted) await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
});

// GET /api/inventory/channels — saluran penjualan (Keperluan/saluran)
router.get('/channels', async (req, res, next) => {
  try {
    const [rows] = await db.execute('SELECT id, value, name, is_active FROM sales_channels ORDER BY sort_order, id');
    res.json({ success: true, data: rows });
  } catch (error) { next(error); }
});

// POST /api/inventory/channels — tambah saluran
router.post('/channels', authorize(...CHANNEL_MANAGEMENT_ROLES), async (req, res, next) => {
  try {
    const { value, name } = req.body;
    const displayName = typeof name === 'string' ? name.trim() : '';
    // Older Android builds sent only `name`; keep that request compatible and
    // derive the internal value on the server instead of rejecting it.
    const val = normalizeChannelValue(value, displayName);
    if (!val || !displayName) return res.status(400).json({ success: false, message: 'Nama saluran wajib diisi' });
    const [exists] = await db.execute('SELECT id FROM sales_channels WHERE value=?', [val]);
    if (exists[0]) return res.status(400).json({ success: false, message: 'Nilai saluran sudah ada' });
    const [r] = await db.execute('INSERT INTO sales_channels (value, name, sort_order) VALUES (?,?,?)', [val, displayName, 99]);
    res.status(201).json({ success: true, data: { id: r.insertId, value: val, name: displayName } });
  } catch (error) { next(error); }
});

// PUT /api/inventory/channels/:id — edit saluran (nama / aktif)
router.put('/channels/:id', authorize(...CHANNEL_MANAGEMENT_ROLES), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const { name, is_active: isActive } = req.body;
    if (!Number.isInteger(id)) return res.status(400).json({ success: false, message: 'ID tidak valid' });
    if (name == null && isActive == null) return res.status(400).json({ success: false, message: 'Tidak ada perubahan' });
    if (name != null && !name?.trim()) return res.status(400).json({ success: false, message: 'Nama wajib diisi' });
    const sets = [];
    const values = [];
    if (name != null) { sets.push('name = ?'); values.push(name.trim()); }
    if (isActive != null) { sets.push('is_active = ?'); values.push(isActive ? 1 : 0); }
    values.push(id);
    const [r] = await db.execute(`UPDATE sales_channels SET ${sets.join(', ')} WHERE id = ?`, values);
    if (!r.affectedRows) return res.status(404).json({ success: false, message: 'Saluran tidak ditemukan' });
    res.json({ success: true });
  } catch (error) { next(error); }
});

// DELETE /api/inventory/channels/:id — hapus saluran
router.delete('/channels/:id', authorize(...CHANNEL_MANAGEMENT_ROLES), async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) return res.status(400).json({ success: false, message: 'ID tidak valid' });
    const [r] = await db.execute('DELETE FROM sales_channels WHERE id = ?', [id]);
    if (!r.affectedRows) return res.status(404).json({ success: false, message: 'Saluran tidak ditemukan' });
    res.json({ success: true });
  } catch (error) { next(error); }
});


// GET /api/inventory/mutation-report — rekap riwayat barang masuk/keluar (per batch)
// type: in | out (default in). Filter: start, end, description, limit/offset.
router.get('/mutation-report', authorize('owner','manager','admin','gudang'), async (req,res,next)=>{
  try{
    const type = req.query.type === 'out' ? 'out' : 'in';
    const refTypes = type === 'out'
      ? ['manual_outgoing', 'legacy_stock_out']
      : ['manual_incoming', 'legacy_stock_in'];
    // Visibilitas cabang: owner = semua (atau branch_id pilihan); admin gudang
    // = semua cabang siapa pun yang input (atau branch_id pilihan) karena dia
    // bertanggung jawab atas stok gudang; kasir/manager/admin = cabang sendiri.
    const requestedBranch = Number(req.query.branch_id);
    let branchId;
    if (req.user.role === 'owner') {
      branchId = Number.isInteger(requestedBranch) ? requestedBranch : null;
    } else if (req.user.role === 'gudang') {
      if (Number.isInteger(requestedBranch)) {
        const [b] = await db.execute('SELECT id FROM branches WHERE id=? AND is_active=TRUE', [requestedBranch]);
        branchId = b[0] ? requestedBranch : null;
      } else {
        branchId = null;
      }
    } else {
      branchId = req.user.branch_id;
    }
    const start = /^\d{4}-\d{2}-\d{2}$/.test(req.query.start||'') ? req.query.start : null;
    const end = /^\d{4}-\d{2}-\d{2}$/.test(req.query.end||'') ? req.query.end : null;
    const desc = (req.query.description||'').trim();
    const limit = Math.min(500, Math.max(10, Number.parseInt(req.query.limit,10)||50));
    const offset = Math.max(0, Number.parseInt(req.query.offset,10)||0);

    let where = "WHERE sm.reference_type IN (?, ?) AND sm.reference_id IS NOT NULL";
    const params = [...refTypes];
    if (branchId) { where += ' AND sm.branch_id = ?'; params.push(branchId); }
    if (start) { where += ' AND DATE(sm.created_at) >= ?'; params.push(start); }
    if (end) { where += ' AND DATE(sm.created_at) <= ?'; params.push(end); }
    if (desc) { where += ' AND sm.notes LIKE ?'; params.push('%'+desc+'%'); }

    // Mutasi manual memakai reference_id sebagai batch. Histori lama diimpor
    // per produk, sehingga semua baris dengan nomor IN-/OUT- yang sama harus
    // digabung kembali menjadi satu transaksi seperti laporan sumber.
    const batchExpression = `(CASE
      WHEN sm.reference_type IN ('legacy_stock_in', 'legacy_stock_out')
        AND NULLIF(TRIM(sm.batch_number), '') IS NOT NULL
      THEN CONCAT(sm.reference_type, ':number:', sm.batch_number)
      ELSE CONCAT(sm.reference_type, ':reference:', sm.reference_id)
    END)`;

    const [rows] = await db.execute(
      `SELECT ${batchExpression} AS batch_key,
              MIN(sm.reference_id) AS batch_id,
              MIN(sm.reference_type) AS reference_type,
              MIN(sm.created_at) AS created_at,
              MIN(w.name) AS warehouse_name,
              MIN(u.name) AS admin_name,
              MIN(CASE
                WHEN sm.reference_type IN ('legacy_stock_in', 'legacy_stock_out')
                THEN NULLIF(TRIM(SUBSTRING_INDEX(COALESCE(sm.notes, ''), ' | Import histori dari project lama', 1)), '')
                ELSE COALESCE(sm.notes, '')
              END) AS description,
              MIN(sm.channel) AS channel,
              COALESCE(MAX(NULLIF(TRIM(sc.name), '')), MAX(NULLIF(TRIM(sm.channel), ''))) AS channel_name,
              MIN(sm.batch_number) AS batch_number,
              COUNT(DISTINCT sm.product_id) AS product_count,
              SUM(ABS(sm.qty)) AS total_qty
       FROM stock_mutations sm
       JOIN warehouses w ON w.id = sm.warehouse_id
       JOIN users u ON u.id = sm.user_id
       ${salesChannelJoin}
       ${where}
      GROUP BY ${batchExpression}
      -- Batch di tanggal yang sama punya created_at sama (00:00 tanggal
      -- transaksi), jadi urutan kedua memakai reference_id (timestamp buat)
      -- supaya batch terbaru selalu di atas.
      ORDER BY created_at DESC, batch_key DESC
       LIMIT ${limit} OFFSET ${offset}`,
      params
    );

    // Ambil detail produk per batch (nama + qty). SKU tetap tersedia di
    // database untuk identifikasi, tetapi laporan pengguna menampilkan nama.
    const batchKeys = rows.map((r) => r.batch_key);
    let productsByBatch = {};
    if (batchKeys.length) {
      const ph = batchKeys.map(()=>'?').join(',');
      const [items] = await db.execute(
        `SELECT ${batchExpression} AS batch_key, p.name AS name, p.sku AS code,
                (SELECT pp.path FROM product_photos pp
                 WHERE pp.product_id = p.id AND pp.media_type = 'image'
                 ORDER BY (pp.variant_id IS NULL) DESC, pp.is_primary DESC, pp.sort_order ASC, pp.id DESC LIMIT 1) AS photo_path,
                SUM(ABS(sm.qty)) AS qty
         FROM stock_mutations sm JOIN products p ON p.id = sm.product_id
         WHERE sm.reference_type IN (?, ?) AND ${batchExpression} IN (${ph})
         GROUP BY ${batchExpression}, p.id, p.name, p.sku ORDER BY p.name, p.sku`,
        [...refTypes, ...batchKeys]
      );
      for (const it of items) {
        if (!productsByBatch[it.batch_key]) productsByBatch[it.batch_key] = [];
        productsByBatch[it.batch_key].push({ name: it.name, code: it.code, photo_path: it.photo_path, qty: Number(it.qty) });
      }
    }

    const data = rows.map(r => ({
      id: r.reference_type.startsWith('legacy_') ? r.batch_key : r.batch_id,
      date: localDateString(r.created_at),
      number: r.reference_type.startsWith('legacy_') && r.batch_number
        ? r.batch_number
        : (type==='out'?'OUT':'IN') + '-' + localDateString(r.created_at).replace(/-/g, '') + new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(r.created_at)).replace(/:/g, ''),
      batch: r.batch_number || null,
      warehouse: r.warehouse_name,
      products: productsByBatch[r.batch_key] || [],
      total_qty: Number(r.total_qty),
      product_count: Number(r.product_count),
      description: type === 'out' ? (r.channel || r.description || '') : (r.description || ''),
      channel: r.channel || null,
      destination: type === 'out' ? (r.channel_name || r.channel || r.description || null) : null,
      admin: r.admin_name,
      deletable: !r.reference_type.startsWith('legacy_')
    }));

    // Summary: product count & total qty keseluruhan (tanpa pagination)
    let summary = { product_count: 0, total_qty: 0 };
    const [sumRows] = await db.execute(
      `SELECT COUNT(DISTINCT sm.product_id) AS product_count, COALESCE(SUM(ABS(sm.qty)),0) AS total_qty
       FROM stock_mutations sm
       ${where}`,
      params
    );
    summary = { product_count: Number(sumRows[0].product_count), total_qty: Number(sumRows[0].total_qty) };

    // Histori lama menyimpan tujuan/keterangan di awal notes, lalu importer
    // menambahkan penanda sumber dan admin setelahnya. Ringkas berdasarkan
    // nilai yang benar-benar ada di database, tanpa membuat data contoh.
    const importedLabel = "NULLIF(TRIM(SUBSTRING_INDEX(sm.notes, ' | Import histori dari project lama', 1)), '')";
    const labelExpression = type === 'out'
      ? `COALESCE(NULLIF(TRIM(sc.name), ''), NULLIF(TRIM(sm.channel), ''), NULLIF(${importedLabel}, '-'), 'Lainnya')`
      : `COALESCE(NULLIF(${importedLabel}, '-'), 'Lainnya')`;
    const [breakdownRows] = await db.execute(
      `SELECT ${labelExpression} AS label, COALESCE(SUM(ABS(sm.qty)), 0) AS total_qty
       FROM stock_mutations sm
           ${salesChannelJoin}
       ${where}
       GROUP BY ${labelExpression}
       ORDER BY total_qty DESC, label ASC`,
      params
    );
    const breakdown = breakdownRows.map((row) => ({ label: row.label, total_qty: Number(row.total_qty) }));

    const [dailyRows] = await db.execute(
      `SELECT DATE(sm.created_at) AS movement_date, COALESCE(SUM(ABS(sm.qty)), 0) AS total_qty
       FROM stock_mutations sm
       ${where}
       GROUP BY DATE(sm.created_at)
       ORDER BY movement_date ASC`,
      params
    );
    const daily = dailyRows.map((row) => ({
      date: row.movement_date instanceof Date ? localDateString(row.movement_date) : String(row.movement_date).slice(0, 10),
      total_qty: Number(row.total_qty),
    }));

    const [topProductRows] = await db.execute(
      `SELECT sm.product_id, MIN(p.name) AS product_name, MIN(p.sku) AS sku,
              COALESCE(SUM(ABS(sm.qty)), 0) AS total_qty
       FROM stock_mutations sm
       JOIN products p ON p.id = sm.product_id
       ${where}
       GROUP BY sm.product_id
       ORDER BY total_qty DESC, product_name ASC, sm.product_id ASC
       LIMIT 3`,
      params
    );
    const top_products = topProductRows.map((row) => ({
      product_id: Number(row.product_id),
      name: row.product_name,
      sku: row.sku,
      total_qty: Number(row.total_qty),
    }));

    res.json({ success:true, data: data, summary, breakdown, daily, top_products, type, total: data.length });
  }catch(e){ next(e); }
});

// DELETE /api/inventory/mutation-report/:type/:batchId — hapus batch + balikin stok.
// Wajib scope cabang: user non-owner hanya boleh hapus batch tokonya sendiri
// (cegah hapus/restock batch cabang lain via ID). Pakai adjustStock supaya
// warehouse_stocks/products/product_variants tetap sinkron (satu jalur stok).
router.delete('/mutation-report/:type/:batchId', authorize('owner','manager','admin','gudang'), async (req,res,next)=>{
  const conn = await db.getConnection();
  let transactionStarted = false;
  try{
    const batchId = Number(req.params.batchId);
    const type = req.params.type === 'out' ? 'out' : 'in';
    const refType = type === 'out' ? 'manual_outgoing' : 'manual_incoming';
    if (!Number.isInteger(batchId)) return res.status(400).json({success:false,message:'ID batch tidak valid'});
    await conn.beginTransaction();
    transactionStarted = true;
    const [legacyRows] = await conn.execute(
      `SELECT id FROM stock_mutations WHERE reference_type=? AND reference_id=? LIMIT 1`,
      [type === 'out' ? 'legacy_stock_out' : 'legacy_stock_in', req.params.batchId]
    );
    if (legacyRows[0]) throw Object.assign(new Error('Histori import tidak dapat dihapus dari laporan ini'), { status: 400 });
    const [rows] = await conn.execute(
      'SELECT id, branch_id, warehouse_id, product_id, variant_id, qty FROM stock_mutations WHERE reference_type=? AND reference_id=?',
      [refType, batchId]
    );
    if (!rows.length) { await conn.rollback(); return res.status(404).json({success:false,message:'Batch tidak ditemukan'}); }
    // Non-owner hanya boleh menghapus batch di cabangnya sendiri.
    if (req.user.role !== 'owner' && rows.some((r) => r.branch_id !== req.user.branch_id)) {
      await conn.rollback();
      return res.status(403).json({success:false,message:'Batch bukan milik toko Anda'});
    }
    for (const r of rows) {
      // Negasi qty membalikkan mutasi masuk (+) maupun keluar (-).
      await adjustStock(conn, {
        branchId: r.branch_id,
        warehouseId: r.warehouse_id,
        productId: r.product_id,
        variantId: r.variant_id,
        delta: -Number(r.qty),
        userId: req.user.id,
        type: 'adjustment',
        referenceType: 'mutation_delete',
        referenceId: r.id,
        notes: `Hapus batch ${refType} #${batchId}`,
      });
      await conn.execute('DELETE FROM stock_mutations WHERE id=?', [r.id]);
    }
    await conn.commit();
    transactionStarted = false;
    res.json({success:true,message:'Batch dihapus dan stok dikembalikan.'});
  }catch(e){
    if (transactionStarted) await conn.rollback();
    next(e);
  }finally{conn.release();}
});

router.post('/mutations', authorize('owner', 'manager', 'admin', 'gudang'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const { warehouse_id: warehouseId, product_id: productId, variant_id: variantId = null, qty, type, notes } = req.body;
    const quantity = Number(qty);
    if (!Number.isInteger(Number(warehouseId)) || !Number.isInteger(Number(productId)) || (variantId != null && (!Number.isSafeInteger(Number(variantId)) || Number(variantId) <= 0)) || !Number.isInteger(quantity) || quantity === 0 || !mutationTypes.has(type)) {
      return res.status(400).json({ success: false, message: 'Data mutasi tidak valid' });
    }
    await connection.beginTransaction();
    const [warehouses] = await connection.execute('SELECT id FROM warehouses WHERE id = ? AND branch_id = ? AND is_active = TRUE FOR UPDATE', [warehouseId, req.user.branch_id]);
    const [products] = await connection.execute('SELECT id, stock FROM products WHERE id = ? AND branch_id = ? AND is_active = TRUE FOR UPDATE', [productId, req.user.branch_id]);
    if (!warehouses[0] || !products[0]) throw Object.assign(new Error('Gudang atau produk tidak ditemukan'), { status: 404 });
    if (variantId != null) {
      const [variants] = await connection.execute('SELECT id FROM product_variants WHERE id = ? AND product_id = ? AND is_active = TRUE FOR UPDATE', [variantId, productId]);
      if (!variants[0]) throw Object.assign(new Error('Varian tidak sesuai produk'), { status: 400 });
    }
    const [balances] = await connection.execute('SELECT id, quantity FROM warehouse_stocks WHERE warehouse_id = ? AND product_id = ? AND variant_id IS NULL FOR UPDATE', [warehouseId, productId]);
    const before = balances[0]?.quantity || 0;
    const after = before + quantity;
    if (after < 0) throw Object.assign(new Error('Stok gudang tidak mencukupi'), { status: 400 });
    const branchStock = products[0].stock + quantity;
    if (branchStock < 0) throw Object.assign(new Error('Stok cabang tidak mencukupi'), { status: 400 });
    const { mutationId } = await adjustStock(connection, {
      branchId: req.user.branch_id,
      warehouseId,
      productId,
      variantId,
      delta: quantity,
      userId: req.user.id,
      type,
      notes: notes?.trim() || null,
    });
    await connection.execute('INSERT INTO activity_logs (user_id, action, description, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)', [req.user.id, 'stock_mutation', `${type}: product ${productId}, qty ${quantity}`, req.ip, req.get('user-agent') || null]);
    await connection.commit();
    res.status(201).json({ success: true, data: { id: mutationId, stock_before: before, stock_after: after } });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

router.get('/incoming/targets', authorize('owner','manager','admin','gudang'), async (req,res,next)=>{try{let rows;if(['owner','gudang'].includes(req.user.role)){[rows]=await db.execute('SELECT id,name,type FROM branches WHERE is_active=TRUE ORDER BY name');}else{[rows]=await db.execute('SELECT id,name,type FROM branches WHERE id=? AND is_active=TRUE',[req.user.branch_id]);}res.json({success:true,data:rows});}catch(e){next(e);}});
// Katalog untuk UI stok: satu stok per produk dan gudang. Variasi produk
// hanya untuk media, jadi picker tidak perlu mengambil saldo per varian.
router.get('/incoming/products', authorize('owner','manager','admin','gudang'), async (req,res,next)=>{try{
  let requested=Number(req.query.branch_id),branchId=req.user.branch_id;
  if(req.user.role==='owner'&&Number.isInteger(requested)){branchId=requested;}
  else if(req.user.role==='gudang'&&Number.isInteger(requested)){const[b]=await db.execute('SELECT id FROM branches WHERE id=? AND is_active=TRUE',[requested]);if(b[0])branchId=requested;}
  const warehouseId=Number(req.query.warehouse_id)||null;
  const[rows]=await db.execute(
        `SELECT p.id,p.name,p.sku,p.cost,
                (SELECT pp.path FROM product_photos pp WHERE pp.product_id=p.id AND pp.variant_id IS NULL AND pp.media_type='image' ORDER BY pp.is_primary DESC, pp.sort_order ASC, pp.id DESC LIMIT 1) AS photo_path,
                ws.rack_position,
                COALESCE(ws.quantity, 0) AS stock
         FROM products p
         LEFT JOIN warehouse_stocks ws ON ws.product_id=p.id AND ws.warehouse_id=? AND ws.variant_key=0
         WHERE p.branch_id=? AND p.is_active=TRUE
         ORDER BY p.name,p.id`,
        [warehouseId, branchId]
  );
  let variants=[];
  if(warehouseId){
    [variants]=await db.execute(
          `SELECT pv.product_id,pv.id,pv.color,NULL AS rack_position,0 AS stock
           FROM product_variants pv JOIN products p ON p.id=pv.product_id
           WHERE p.branch_id=? AND p.is_active=TRUE AND pv.is_active=TRUE ORDER BY pv.color,pv.id`,
          [branchId]
    );
  }
  const byVariant={};
  for(const v of variants){if(!byVariant[v.product_id])byVariant[v.product_id]=[];byVariant[v.product_id].push({id:v.id,color:v.color,rack_position:v.rack_position||null,stock:Number(v.stock||0)});}
  const products=rows.map((r)=>({id:r.id,name:r.name,sku:r.sku,cost:r.cost,photo_path:r.photo_path,rack_position:r.rack_position||null,stock:Number(r.stock||0),variants:byVariant[r.id]||[]}));
  res.json({success:true,data:products});
}catch(e){next(e);}});
router.post('/incoming', authorize('owner', 'gudang'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const requestedBranch=Number(req.body.branch_id), branchId=(req.user.role==='owner'||req.user.role==='gudang')&&Number.isInteger(requestedBranch)?requestedBranch:req.user.branch_id, items=req.body.items;
    if(!Array.isArray(items)||!items.length) return res.status(400).json({success:false,message:'Tambahkan minimal satu produk masuk'});
    if(req.user.role==='gudang'&&Number.isInteger(requestedBranch)){const[gb]=await connection.execute('SELECT id FROM branches WHERE id=? AND is_active=TRUE',[requestedBranch]);if(!gb[0])return res.status(403).json({success:false,message:'Cabang tujuan tidak aktif atau tidak ditemukan'});}
    const transactionDate = resolveTransactionDate(req.body.transaction_date);
    await connection.beginTransaction();
    const batchRef = Date.now() * 1000 + Math.floor(Math.random() * 1000);
    let warehouseId = Number(req.body.warehouse_id);
    if (Number.isInteger(warehouseId)) {
      const [w]=await connection.execute('SELECT id FROM warehouses WHERE id=? AND branch_id=? AND is_active=TRUE FOR UPDATE',[warehouseId,branchId]);
      if(!w[0]) throw Object.assign(new Error('Gudang tidak ditemukan di toko tujuan'),{status:404});
    } else {
      let [w]=await connection.execute("SELECT id FROM warehouses WHERE branch_id=? AND is_active=TRUE AND type='utama' ORDER BY id LIMIT 1 FOR UPDATE",[branchId]);
      if(!w[0]){[w]=await connection.execute('SELECT id FROM warehouses WHERE branch_id=? AND is_active=TRUE ORDER BY id LIMIT 1 FOR UPDATE',[branchId]);}
      if(!w[0]) throw Object.assign(new Error('Gudang aktif toko tujuan tidak ditemukan'),{status:404});
      warehouseId = w[0].id;
    }
    const batchNumber = String(req.body.batch_number||'').trim() || await nextBatchNumber(connection,'manual_incoming',transactionDate);
    for(const input of items){const productId=Number(input.product_id),variantId=input.variant_id?Number(input.variant_id):null,quantity=Number(input.quantity),cost=input.cost===''||input.cost===undefined?null:Number(input.cost);if(!Number.isInteger(productId)||!Number.isInteger(quantity)||quantity<=0||(cost!==null&&(!Number.isFinite(cost)||cost<0)))throw Object.assign(new Error('Data item produk masuk tidak valid'),{status:400});const[products]=await connection.execute('SELECT id,name FROM products WHERE id=? AND branch_id=? AND is_active=TRUE FOR UPDATE',[productId,branchId]);if(!products[0])throw Object.assign(new Error('Produk tidak ditemukan di katalog toko tujuan — pilih produk dari daftar toko tersebut'),{status:404});/* Varian tidak wajib: stok disimpan di produk. */if(variantId){const[variants]=await connection.execute('SELECT id FROM product_variants WHERE id=? AND product_id=? AND is_active=TRUE FOR UPDATE',[variantId,productId]);if(!variants[0])throw Object.assign(new Error('Varian warna tidak ditemukan'),{status:404});}await adjustStock(connection,{branchId,warehouseId,productId,variantId,delta:quantity,userId:req.user.id,type:'purchase',referenceType:'manual_incoming',referenceId:batchRef,batchNumber,createdAt:transactionDate,notes:req.body.notes?.trim()||null});await connection.execute('UPDATE products SET cost=COALESCE(?,cost) WHERE id=?',[cost,productId]);}
    await connection.execute('INSERT INTO activity_logs (user_id,action,description,ip_address,user_agent) VALUES (?,?,?,?,?)',[req.user.id,'incoming_stock','Produk masuk '+items.length+' item ke toko '+branchId+' ('+batchNumber+')',req.ip,req.get('user-agent')||null]);await connection.commit();res.status(201).json({success:true,data:{items:items.length,branch_id:branchId,warehouse_id:warehouseId,batch_number:batchNumber}});
  }catch(error){await connection.rollback();next(error);}finally{connection.release();}
});
router.post('/outgoing', authorize('owner','gudang'), async (req,res,next)=>{
  const connection=await db.getConnection();
  try{const requestedBranch=Number(req.body.branch_id),branchId=(req.user.role==='owner'||req.user.role==='gudang')&&Number.isInteger(requestedBranch)?requestedBranch:req.user.branch_id,items=req.body.items,channel=(req.body.channel||'').trim()||'toko';if(!Array.isArray(items)||!items.length)return res.status(400).json({success:false,message:'Tambahkan minimal satu produk keluar'});if(req.user.role==='gudang'&&Number.isInteger(requestedBranch)){const[gb]=await connection.execute('SELECT id FROM branches WHERE id=? AND is_active=TRUE',[requestedBranch]);if(!gb[0])return res.status(403).json({success:false,message:'Cabang tujuan tidak aktif atau tidak ditemukan'});}const transactionDate = resolveTransactionDate(req.body.transaction_date);await connection.beginTransaction();{const chVal=String(channel||'').trim().toLowerCase().replace(/\s+/g,'_');if(chVal){await connection.execute('INSERT IGNORE INTO sales_channels (value, name, sort_order) VALUES (?,?,99)',[chVal,String(channel||'').trim()]);}}const batchRef = Date.now() * 1000 + Math.floor(Math.random() * 1000);let warehouseId = Number(req.body.warehouse_id);if (Number.isInteger(warehouseId)) {const [w]=await connection.execute('SELECT id FROM warehouses WHERE id=? AND branch_id=? AND is_active=TRUE FOR UPDATE',[warehouseId,branchId]);if(!w[0]) throw Object.assign(new Error('Gudang tidak ditemukan di toko asal'),{status:404});} else {let [w]=await connection.execute("SELECT id FROM warehouses WHERE branch_id=? AND is_active=TRUE AND type='utama' ORDER BY id LIMIT 1 FOR UPDATE",[branchId]);if(!w[0]){[w]=await connection.execute('SELECT id FROM warehouses WHERE branch_id=? AND is_active=TRUE ORDER BY id LIMIT 1 FOR UPDATE',[branchId]);}if(!w[0])throw Object.assign(new Error('Gudang aktif toko tidak ditemukan'),{status:404});warehouseId = w[0].id;}const batchNumber = String(req.body.batch_number||'').trim() || await nextBatchNumber(connection,'manual_outgoing',transactionDate);for(const input of items){const productId=Number(input.product_id),variantId=input.variant_id?Number(input.variant_id):null,quantity=Number(input.quantity);if(!Number.isInteger(productId)||!Number.isInteger(quantity)||quantity<=0)throw Object.assign(new Error('Data item produk keluar tidak valid'),{status:400});const[products]=await connection.execute('SELECT id,name,stock FROM products WHERE id=? AND branch_id=? AND is_active=TRUE FOR UPDATE',[productId,branchId]);if(!products[0])throw Object.assign(new Error('Produk tidak ditemukan di toko asal'),{status:404});/* Varian tidak wajib: stok disimpan di produk. */if(variantId){const[variants]=await connection.execute('SELECT id,stock FROM product_variants WHERE id=? AND product_id=? AND is_active=TRUE FOR UPDATE',[variantId,productId]);if(!variants[0])throw Object.assign(new Error('Varian warna tidak ditemukan'),{status:404});}const[stockBalances]=await connection.execute('SELECT id,quantity FROM warehouse_stocks WHERE warehouse_id=? AND product_id=? AND variant_id IS NULL FOR UPDATE',[warehouseId,productId]);if(Number(stockBalances[0]?.quantity||0)-quantity<0)throw Object.assign(new Error('Stok produk tidak mencukupi'),{status:400});await adjustStock(connection,{branchId,warehouseId,productId,variantId,delta:-quantity,userId:req.user.id,type:'adjustment',referenceType:'manual_outgoing',referenceId:batchRef,batchNumber,createdAt:transactionDate,channel,notes:req.body.notes?.trim()||null});}await connection.execute('INSERT INTO activity_logs (user_id,action,description,ip_address,user_agent) VALUES (?,?,?,?,?)',[req.user.id,'outgoing_stock','Produk keluar '+items.length+' item dari toko '+branchId+' ('+channel+')',req.ip,req.get('user-agent')||null]);await connection.commit();res.status(201).json({success:true,data:{items:items.length,branch_id:branchId,warehouse_id:warehouseId,batch_number:batchNumber,channel}});}catch(error){await connection.rollback();next(error);}finally{connection.release();}
});

module.exports = router;
