const express = require('express');
const db = require('../db');
const { authenticate, authorize } = require('../auth');
const { findPromotion } = require('./promotions');
const { money } = require('../money');
const { localDateString } = require('../local-date');
const { applyPriceTier } = require('../pricing');
const { adjustStock } = require('../stock');
const { normalizePayments, persistPayments } = require('../payments');
const { transactionBranch } = require('../transaction-branch');
const { attachReceiptLines, buildReceiptStore, loadReceiptPayload, loadReceiptSettings } = require('../receipt-data');

const router = express.Router();
router.use(authenticate);

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function isDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

async function nextInvoice(connection, branchId, businessDate = localDateString()) {
  // Prefix invoice dari Pengaturan (invoice_prefix), default INV.
  const [prefixRows] = await connection.execute("SELECT `value` FROM store_settings WHERE branch_id = ? AND `key` = 'invoice_prefix' LIMIT 1", [branchId]);
  const prefix = String(prefixRows[0]?.value || 'INV').trim().toUpperCase();
  await connection.execute(
    `INSERT INTO invoice_sequences (branch_id, business_date, last_number) VALUES (?, ?, 1)
     ON DUPLICATE KEY UPDATE last_number = last_number + 1`,
    [branchId, businessDate]
  );
  const [sequence] = await connection.execute(
    'SELECT last_number FROM invoice_sequences WHERE branch_id = ? AND business_date = ? FOR UPDATE',
    [branchId, businessDate]
  );
  const number = String(sequence[0].last_number).padStart(4, '0');
  return `${prefix}-${businessDate.replaceAll('-', '')}-B${branchId}-${number}`;
}

// Reservasi nomor invoice untuk tombol "Bagikan" di POS. Nomor diambil dari
// urutan invoice yang sama dengan checkout, disimpan per client_transaction_id,
// lalu dipakai ulang saat transaksi diselesaikan sehingga nomor pada gambar
// invoice sama dengan nomor transaksi sebenarnya.
router.post('/invoice-preview', authorize('owner', 'manager', 'admin', 'kasir'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const clientTransactionId = String(req.body?.client_transaction_id || '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientTransactionId)) {
      throw httpError(400, 'client_transaction_id harus UUID');
    }
    const requestedBranch = Number(req.body?.branch_id);
    const branchId = req.user.role === 'owner' && Number.isInteger(requestedBranch) ? requestedBranch : req.user.branch_id;
    const transactionDate = req.user.role === 'owner' && req.body?.transaction_date != null ? req.body.transaction_date : localDateString();
    if (!isDateOnly(transactionDate) || transactionDate > localDateString()) throw httpError(400, 'Tanggal transaksi harus valid dan tidak boleh setelah hari ini');
    await connection.beginTransaction();
    const [branches] = await connection.execute('SELECT id FROM branches WHERE id = ? AND is_active = TRUE', [branchId]);
    if (!branches[0]) throw httpError(404, 'Toko tidak ditemukan atau sudah tidak aktif');
    const [existing] = await connection.execute('SELECT invoice_no FROM invoice_reservations WHERE client_transaction_id = ? LIMIT 1', [clientTransactionId]);
    if (existing[0]) {
      await connection.commit();
      return res.json({ success: true, data: { invoice_no: existing[0].invoice_no, client_transaction_id: clientTransactionId, reused: true } });
    }
    const invoiceNo = await nextInvoice(connection, branchId, transactionDate);
    await connection.execute(
      'INSERT INTO invoice_reservations (client_transaction_id, branch_id, invoice_no, user_id) VALUES (?, ?, ?, ?)',
      [clientTransactionId, branchId, invoiceNo, req.user.id]
    );
    await connection.commit();
    res.status(201).json({ success: true, data: { invoice_no: invoiceNo, client_transaction_id: clientTransactionId, reused: false } });
  } catch (error) { await connection.rollback(); next(error); } finally { connection.release(); }
});

// Logika harga berjenjang ada di ../pricing.js (satu sumber kebenaran).

// Preview harga: dipakai POS supaya harga yang tampil = harga yang akan
// tersimpan saat checkout. Menjalankan logika tier/promo yang sama persis.
router.post('/preview', authorize('owner', 'manager', 'admin', 'kasir'), async (req, res, next) => {
  try {
    const { customer_id: customerId = null, items, promo_code: promoCode, discount_type: discountType = 'none', discount_value: discountValue = 0 } = req.body;
    const requestedBranch = Number(req.body.branch_id);
    const branchId = req.user.role === 'owner' && Number.isInteger(requestedBranch) ? requestedBranch : req.user.branch_id;
    if (!Array.isArray(items) || !items.length || !['none', 'percentage', 'nominal'].includes(discountType)) {
      return res.status(400).json({ success: false, message: 'Data preview tidak valid' });
    }
    const productIds = [...new Set(items.map((item) => Number(item.product_id)))];
    if (productIds.some((id) => !Number.isInteger(id))) return res.status(400).json({ success: false, message: 'Produk tidak valid' });
    const placeholders = productIds.map(() => '?').join(',');
    const [products] = await db.execute(
      `SELECT id, name, sku, price, cost, stock FROM products WHERE branch_id = ? AND is_active = TRUE AND id IN (${placeholders})`,
      [branchId, ...productIds]
    );
    if (products.length !== productIds.length) return res.status(400).json({ success: false, message: 'Satu atau lebih produk tidak ditemukan' });
    const productById = new Map(products.map((product) => [product.id, product]));

    let customerTier = 'reguler';
    let customerName;
    if (customerId) {
      const [customers] = await db.execute('SELECT id, name, price_tier FROM customers WHERE id = ? AND branch_id = ? LIMIT 1', [customerId, branchId]);
      if (!customers[0]) return res.status(400).json({ success: false, message: 'Pelanggan tidak ditemukan' });
      customerTier = customers[0].price_tier || 'reguler';
      customerName = customers[0].name;
    }

    const lines = [];
    let subtotal = 0;
    const variantIds = [...new Set(items.map((item) => (item.variant_id ? Number(item.variant_id) : null)).filter(Boolean))];
    const variantByKey = new Map();
    if (variantIds.length) {
      const vPh = variantIds.map(() => '?').join(',');
      const [variants] = await db.query(`SELECT id, product_id, color FROM product_variants WHERE id IN (${vPh}) AND is_active = TRUE`, variantIds);
      for (const v of variants) variantByKey.set(`${v.product_id}:${v.id}`, v);
    }
    for (const input of items) {
      const productId = Number(input.product_id);
      const quantity = Number(input.quantity);
      const variantId = input.variant_id ? Number(input.variant_id) : null;
      const itemDiscount = money(input.discount || 0);
      if (!Number.isInteger(quantity) || quantity <= 0 || itemDiscount < 0) return res.status(400).json({ success: false, message: 'Jumlah atau diskon item tidak valid' });
      const product = productById.get(productId);
      let variant = null;
      if (variantId) {
        // Varian = pembeda gambar/keterangan; harga & stok selalu dari produk.
        variant = variantByKey.get(`${productId}:${variantId}`) || null;
        if (!variant) return res.status(400).json({ success: false, message: 'Varian tidak ditemukan' });
      }
      const basePrice = money(product.price);
      let price = basePrice;
      let priceOverride = 0;
      if (input.price_override != null && input.price_override !== '') {
        const overrideValue = Number(input.price_override);
        if (!Number.isFinite(overrideValue) || overrideValue < 0) return res.status(400).json({ success: false, message: 'Harga ubah manual tidak valid' });
        price = money(overrideValue);
        priceOverride = 1;
      }
      const lineSubtotal = money(price * quantity - itemDiscount);
      if (lineSubtotal < 0) return res.status(400).json({ success: false, message: 'Diskon item melebihi subtotal' });
      subtotal = money(subtotal + lineSubtotal);
      lines.push({ productId, variantId, variant, quantity, itemDiscount, lineSubtotal, price, priceOverride, basePrice });
    }

    const tierLines = lines.filter((line) => !line.priceOverride);
    const priceTier = await applyPriceTier(db, branchId, tierLines, customerTier);
    subtotal = money(lines.reduce((sum, line) => sum + line.lineSubtotal, 0));

    let requestedDiscount = money(discountValue);
    if (requestedDiscount < 0) return res.status(400).json({ success: false, message: 'Diskon transaksi tidak valid' });
    let effectiveDiscountType = discountType;
    let discount = discountType === 'percentage' ? money(subtotal * requestedDiscount / 100) : discountType === 'nominal' ? requestedDiscount : 0;
    let promo = null;
    if (promoCode?.trim()) {
      const previewPcs = (Array.isArray(items) ? items : []).reduce((total, item) => total + (Number(item.quantity) || 0), 0);
      const promotion = await findPromotion(db, branchId, promoCode, subtotal, previewPcs);
      promo = promotion.promo;
      discount = promotion.discount;
      requestedDiscount = Number(promo.discount_value);
      effectiveDiscountType = promo.discount_type;
    }
    if (discount > subtotal) return res.status(400).json({ success: false, message: 'Diskon transaksi melebihi subtotal' });
    const grandTotal = money(subtotal - discount);

    let receipt;
    if (req.body.receipt_preview === true) {
      const today = localDateString();
      const date = req.user.role === 'owner' ? req.body.transaction_date ?? today : today;
      if (!isDateOnly(date) || date > today) throw httpError(400, 'Tanggal transaksi harus valid dan tidak boleh setelah hari ini');
      const [branches] = await db.execute(
        'SELECT name AS store_name, address AS store_address, phone AS store_phone, email AS store_email, npwp AS store_tax_id FROM branches WHERE id = ? AND is_active = TRUE',
        [branchId]
      );
      if (!branches[0]) throw httpError(404, 'Toko tidak ditemukan atau sudah tidak aktif');
      const [[cashiers], settings] = await Promise.all([
        db.execute('SELECT name FROM users WHERE id = ?', [req.user.id]),
        loadReceiptSettings(db, branchId),
      ]);
      const store = buildReceiptStore(branches[0], settings);
      const layout = attachReceiptLines({
        preview: true,
        store,
        transaction_date: date,
        cashier: cashiers[0]?.name,
        customer_name: customerName,
        items: lines.map((line) => ({ name: productById.get(line.productId).name, quantity: line.quantity, price: line.price, subtotal: line.lineSubtotal })),
        subtotal,
        discount,
        grand_total: grandTotal,
        notes: typeof req.body.notes === 'string' ? req.body.notes : '',
      });
      receipt = {
        lines: layout.lines,
        receipt_meta: layout.receipt_meta,
        printer_size: store.printer_size,
        logo: String(store.receipt_show_logo ?? store.show_logo).toLowerCase() === 'false'
          || String(store.receipt_show_logo ?? store.show_logo) === '0' ? null : store.invoice_logo || store.store_logo,
      };
    }

    res.json({
      success: true,
      data: {
        lines: lines.map((line) => ({ product_id: line.productId, variant_id: line.variantId, quantity: line.quantity, price: line.price, line_subtotal: line.lineSubtotal })),
        subtotal,
        price_tier: priceTier,
        discount_type: effectiveDiscountType,
        discount,
        grand_total: grandTotal,
        promo: promo ? { id: promo.id, code: promo.code, name: promo.name, discount } : null,
        ...(receipt ? { receipt } : {}),
      },
    });
  } catch (error) { next(error); }
});

router.get('/', async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const offset = (page - 1) * limit;
    const dateFrom = req.query.date_from || req.query.start || null;
    const dateTo = req.query.date_to || req.query.end || null;
    const search = (req.query.search || '').trim();
    const status = (req.query.status || '').trim();
    const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

    const branchId = transactionBranch(req.user, req.query.branch_id, { allowAll: true });
    let where = branchId === null ? 'WHERE 1=1' : 'WHERE t.branch_id = ?';
    const params = branchId === null ? [] : [branchId];

    if (isDate(dateFrom)) { where += ' AND t.transaction_date >= ?'; params.push(dateFrom); }
    if (isDate(dateTo)) { where += ' AND t.transaction_date <= ?'; params.push(dateTo); }
    if (status && ['completed','cancelled','partially_cancelled','partially_refunded','refunded'].includes(status)) { where += ' AND t.status = ?'; params.push(status); }
    if (search) {
      where += ' AND (t.invoice_no LIKE ? OR t.offline_invoice_no LIKE ? OR t.source_order_no LIKE ? OR COALESCE(NULLIF(t.source_cashier, \'\'), u.name) LIKE ? OR COALESCE(NULLIF(t.source_customer_name, \'\'), c.name) LIKE ? OR t.grand_total LIKE ?)';
      const like = `%${search}%`;
      params.push(like, like, like, like, like, like);
    }

    const [countRows] = await db.execute(`SELECT COUNT(*) AS total FROM transactions t JOIN users u ON u.id=t.user_id LEFT JOIN customers c ON c.id=t.customer_id ${where}`, params);
    const total = Number(countRows[0].total || 0);

    const [rows] = await db.execute(
      `SELECT t.id, t.branch_id, t.user_id, t.invoice_no, t.offline_invoice_no, t.source_system, t.source_order_no, t.grand_total, t.payment_method, t.status, t.price_tier, t.cancelled_amount, t.refunded_amount, t.notes, t.created_at, DATE_FORMAT(t.transaction_date, '%Y-%m-%d') AS transaction_date, COALESCE(NULLIF(t.source_cashier, ''), u.name) AS cashier, COALESCE(NULLIF(t.source_customer_name, ''), c.name) AS customer, c.price_tier AS customer_tier
       FROM transactions t JOIN users u ON u.id = t.user_id LEFT JOIN customers c ON c.id = t.customer_id
       ${where} ORDER BY t.transaction_date DESC, t.created_at DESC LIMIT ${limit} OFFSET ${offset}`,
      params
    );
    res.json({ success: true, data: rows, page, total, totalPages: Math.ceil(total / limit) });
  } catch (error) { next(error); }
});

router.post('/hold', authorize('owner', 'manager', 'admin', 'kasir'), async (req, res, next) => {
  let clientHoldId = null;
  try {
    const { customer_id: customerId = null, items, subtotal = 0, discount_type: discountType = 'none', discount_value: discountValue = 0, notes } = req.body;
    clientHoldId = req.body.client_hold_id == null ? null : String(req.body.client_hold_id).trim();
    const requestedPendingId = req.body.pending_transaction_id == null ? null : Number(req.body.pending_transaction_id);
    const requestedBranch = Number(req.body.branch_id);
    const branchId = req.user.role === 'owner' && Number.isInteger(requestedBranch) ? requestedBranch : req.user.branch_id;
    if (!Array.isArray(items) || !items.length || !['none', 'percentage', 'nominal'].includes(discountType)) return res.status(400).json({ success: false, message: 'Data hold tidak valid' });
    if (requestedPendingId != null && (!Number.isSafeInteger(requestedPendingId) || requestedPendingId <= 0)) return res.status(400).json({ success: false, message: 'pending_transaction_id tidak valid' });
    if (clientHoldId && !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(clientHoldId)) return res.status(400).json({ success: false, message: 'client_hold_id tidak valid' });
    if (requestedPendingId != null) {
      const [existing] = await db.execute(
        'SELECT id FROM pending_transactions WHERE id = ? AND branch_id = ? LIMIT 1',
        [requestedPendingId, branchId]
      );
      if (!existing[0]) return res.status(404).json({ success: false, message: 'Draft tidak ditemukan' });
      await db.execute(
        'UPDATE pending_transactions SET user_id = ?, customer_id = ?, items_json = ?, subtotal = ?, discount_type = ?, discount_value = ?, notes = ?, client_hold_id = COALESCE(client_hold_id, ?), held_at = CURRENT_TIMESTAMP, resumed_at = NULL WHERE id = ? AND branch_id = ?',
        [req.user.id, customerId, JSON.stringify(items), money(subtotal), discountType, money(discountValue), notes?.trim() || null, clientHoldId, requestedPendingId, branchId]
      );
      return res.json({ success: true, data: { id: requestedPendingId }, updated: true });
    }
    if (clientHoldId) {
      const [existing] = await db.execute(
        'SELECT id FROM pending_transactions WHERE client_hold_id = ? AND branch_id = ? LIMIT 1',
        [clientHoldId, branchId]
      );
      if (existing[0]) {
        // Refresh the same draft instead of inserting a second row. This also
        // makes a retry after a temporary lifecycle/network race safe.
        await db.execute(
          'UPDATE pending_transactions SET user_id = ?, customer_id = ?, items_json = ?, subtotal = ?, discount_type = ?, discount_value = ?, notes = ?, held_at = CURRENT_TIMESTAMP, resumed_at = NULL WHERE id = ? AND branch_id = ?',
          [req.user.id, customerId, JSON.stringify(items), money(subtotal), discountType, money(discountValue), notes?.trim() || null, existing[0].id, branchId]
        );
        return res.json({ success: true, data: { id: existing[0].id }, idempotent: true });
      }
    }
    const [result] = await db.execute(
      'INSERT INTO pending_transactions (branch_id, user_id, customer_id, items_json, subtotal, discount_type, discount_value, notes, client_hold_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [branchId, req.user.id, customerId, JSON.stringify(items), money(subtotal), discountType, money(discountValue), notes?.trim() || null, clientHoldId || null]
    );
    res.status(201).json({ success: true, data: { id: result.insertId } });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY' && clientHoldId) {
      try {
        const requestedBranch = Number(req.body.branch_id);
        const branchId = req.user.role === 'owner' && Number.isInteger(requestedBranch) ? requestedBranch : req.user.branch_id;
        const [existing] = await db.execute(
          'SELECT id FROM pending_transactions WHERE client_hold_id = ? AND branch_id = ? LIMIT 1',
          [clientHoldId, branchId]
        );
        if (existing[0]) return res.json({ success: true, data: { id: existing[0].id }, idempotent: true });
      } catch (lookupError) {
        return next(lookupError);
      }
    }
    next(error);
  }
});

router.get('/pending', async (req, res, next) => {
  try {
    const requestedBranch = Number(req.query.branch_id);
    const branchId = req.user.role === 'owner' && Number.isInteger(requestedBranch) ? requestedBranch : req.user.branch_id;
    const [rows] = await db.execute('SELECT id, client_hold_id, customer_id, items_json, subtotal, discount_type, discount_value, notes, held_at FROM pending_transactions WHERE branch_id = ? ORDER BY held_at DESC, id DESC LIMIT 100', [branchId]);
    res.json({ success: true, data: rows.map((row) => ({ ...row, items: typeof row.items_json === 'string' ? JSON.parse(row.items_json) : row.items_json })) });
  } catch (error) { next(error); }
});

router.delete('/pending/:id', authorize('owner', 'manager', 'admin', 'kasir'), async (req, res, next) => {
  try {
    const requestedBranch = Number(req.query.branch_id ?? req.body?.branch_id);
    const branchId = req.user.role === 'owner' && Number.isInteger(requestedBranch) ? requestedBranch : req.user.branch_id;
    const [result] = await db.execute(
      'DELETE FROM pending_transactions WHERE id = ? AND branch_id = ?',
      [req.params.id, branchId]
    );
    if (!result.affectedRows) return res.status(404).json({ success: false, message: 'Transaksi hold tidak ditemukan' });
    res.json({ success: true, data: { id: Number(req.params.id) } });
  } catch (error) { next(error); }
});

router.post('/pending/:id/resume', authorize('owner', 'manager', 'admin', 'kasir'), async (req, res, next) => {
  try {
    // Android sends the selected branch in the JSON body. Keep query support
    // for web clients and older builds.
    const requestedBranch = Number(req.query.branch_id ?? req.body?.branch_id);
    const branchId = req.user.role === 'owner' && Number.isInteger(requestedBranch) ? requestedBranch : req.user.branch_id;
    const [rows] = await db.execute('SELECT id, client_hold_id, customer_id, items_json, subtotal, discount_type, discount_value, notes FROM pending_transactions WHERE id = ? AND branch_id = ?', [req.params.id, branchId]);
    if (!rows[0]) return res.status(404).json({ success: false, message: 'Transaksi hold tidak ditemukan' });
    res.json({ success: true, data: { ...rows[0], items: typeof rows[0].items_json === 'string' ? JSON.parse(rows[0].items_json) : rows[0].items_json } });
  } catch (error) { next(error); }
});

router.post('/', authorize('owner', 'manager', 'admin', 'kasir'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const { warehouse_id: warehouseId, customer_id: customerId = null, items, discount_type: discountType = 'none', discount_value: discountValue = 0, promo_code: promoCode, notes, client_transaction_id: clientTransactionId = null, pending_transaction_id: pendingTransactionIdRaw = null, offline: isOffline = false, offline_invoice_no: offlineInvoiceNo = null } = req.body;
    const requestedBranch = Number(req.body.branch_id);
    const branchId = req.user.role === 'owner' && Number.isInteger(requestedBranch) ? requestedBranch : req.user.branch_id;
    const pendingTransactionId = pendingTransactionIdRaw == null ? null : Number(pendingTransactionIdRaw);
    const transactionDate = req.user.role === 'owner' && req.body.transaction_date != null ? req.body.transaction_date : localDateString();
    if (!isDateOnly(transactionDate) || transactionDate > localDateString()) throw httpError(400, 'Tanggal transaksi harus valid dan tidak boleh setelah hari ini');
    if (!Number.isInteger(Number(warehouseId)) || !Array.isArray(items) || !items.length || !['none', 'percentage', 'nominal'].includes(discountType)) {
      throw httpError(400, 'Data transaksi tidak valid');
    }
    if (clientTransactionId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(clientTransactionId)) {
      throw httpError(400, 'client_transaction_id harus UUID');
    }
    if (pendingTransactionIdRaw != null && (!Number.isSafeInteger(pendingTransactionId) || pendingTransactionId <= 0)) {
      throw httpError(400, 'pending_transaction_id tidak valid');
    }
    await connection.beginTransaction();
    const [branches] = await connection.execute('SELECT id FROM branches WHERE id = ? AND is_active = TRUE', [branchId]);
    if (!branches[0]) throw httpError(404, 'Toko tidak ditemukan atau sudah tidak aktif');
    if (clientTransactionId) {
      const [existing] = await connection.execute('SELECT id, invoice_no, grand_total, status FROM transactions WHERE client_transaction_id = ? LIMIT 1', [clientTransactionId]);
      if (existing[0]) {
        if (pendingTransactionId != null) await connection.execute('DELETE FROM pending_transactions WHERE id = ? AND branch_id = ?', [pendingTransactionId, branchId]);
        await connection.commit();
        return res.json({ success: true, data: existing[0], idempotent: true });
      }
    }
    const [warehouses] = await connection.execute('SELECT id FROM warehouses WHERE id = ? AND branch_id = ? AND is_active = TRUE FOR UPDATE', [warehouseId, branchId]);
    if (!warehouses[0]) throw httpError(404, 'Gudang tidak ditemukan');
    let customerTier = 'reguler';
    if (customerId) {
      const [customers] = await connection.execute('SELECT id, price_tier FROM customers WHERE id = ? AND branch_id = ? LIMIT 1', [customerId, branchId]);
      if (!customers[0]) throw httpError(404, 'Pelanggan tidak ditemukan');
      customerTier = customers[0].price_tier || 'reguler';
    }
    const productIds = [...new Set(items.map((item) => Number(item.product_id)))].sort((a, b) => a - b);
    if (productIds.some((id) => !Number.isInteger(id))) throw httpError(400, 'Produk tidak valid');
    const placeholders = productIds.map(() => '?').join(',');
    const [products] = await connection.query(`SELECT id, name, sku, price, cost, stock FROM products WHERE branch_id = ? AND is_active = TRUE AND id IN (${placeholders}) ORDER BY id ASC FOR UPDATE`, [branchId, ...productIds]);
    if (products.length !== productIds.length) throw httpError(400, 'Satu atau lebih produk tidak ditemukan');
    const productById = new Map(products.map((product) => [product.id, product]));
    const [balanceRows] = await connection.query(
      `SELECT id, product_id, quantity FROM warehouse_stocks WHERE warehouse_id = ? AND product_id IN (${placeholders}) AND variant_id IS NULL FOR UPDATE`,
      [warehouseId, ...productIds]
    );
    const balanceByProductId = new Map(balanceRows.map((b) => [b.product_id, Number(b.quantity || 0)]));
    const variantIds = [...new Set(items.map((item) => (item.variant_id ? Number(item.variant_id) : null)).filter(Boolean))].sort((a, b) => a - b);
    const variantByKey = new Map();
    if (variantIds.length) {
      const vPh = variantIds.map(() => '?').join(',');
      const [variants] = await connection.query(`SELECT id, product_id, color FROM product_variants WHERE id IN (${vPh}) AND is_active = TRUE ORDER BY id ASC FOR UPDATE`, variantIds);
      for (const v of variants) variantByKey.set(`${v.product_id}:${v.id}`, v);
    }
    const lines = [];
    // Akumulasi qty per (produk, varian) dalam 1 transaksi supaya cek stok
    // tidak kelewat bila item sama dikirim dua baris (cegah oversell).
    const reserved = new Map();
    // Aturan toko: boleh/tidak menjual melebihi stok. Default boleh (perilaku
    // lama), owner dapat mematikannya di Setelan Toko.
    const [negativeSetting] = await connection.execute(
      "SELECT `value` FROM store_settings WHERE branch_id = ? AND `key` = 'allow_negative_stock' LIMIT 1",
      [branchId]
    );
    const storeAllowsNegative = String(negativeSetting[0]?.value ?? 'true').toLowerCase() !== 'false';
    let subtotal = 0;
    for (const input of items) {
      const productId = Number(input.product_id);
      const quantity = Number(input.quantity);
      const variantId = input.variant_id ? Number(input.variant_id) : null;
      const itemDiscount = money(input.discount || 0);
      if (!Number.isInteger(quantity) || quantity <= 0 || itemDiscount < 0) throw httpError(400, 'Jumlah atau diskon item tidak valid');
      const product = productById.get(productId);
      // Stok kurang/0 TETAP boleh dijual, tapi hanya jika klien mengirim
      // allow_negative_stock=true (setelah konfirmasi "Lanjutkan" di POS).
      // Mode offline tetap boleh (stok disesuaikan saat sinkronisasi) supaya
      // transaksi yang sudah terjadi di HP tidak tertolak.
      const allowNegative = isOffline
          ? true
          : req.body.allow_negative_stock === true && storeAllowsNegative;
      // Stok dihitung per produk (varian tidak menyimpan stok).
      const stockKey = String(productId);
      const alreadyReserved = reserved.get(stockKey) || 0;
      const available = balanceByProductId.get(productId) || 0;
      if (!allowNegative && available - alreadyReserved < quantity) {
        throw httpError(400, storeAllowsNegative
            ? `Stok ${product.name} tidak mencukupi (tersedia ${available - alreadyReserved})`
            : `Stok ${product.name} tidak mencukupi (tersedia ${available - alreadyReserved}). Toko ini tidak mengizinkan transaksi melebihi stok.`);
      }
      let variant = null;
      if (variantId) {
        // Varian hanya keterangan (warna) & foto; stok dan harga dari produk.
        variant = variantByKey.get(`${productId}:${variantId}`) || null;
        if (!variant) throw httpError(400, 'Varian tidak ditemukan');
      }
      reserved.set(stockKey, alreadyReserved + quantity);
      const basePrice = money(product.price);
      // Ubah harga manual di keranjang (admin/kasir). Tanpa batas bawah, dicatat untuk audit.
      let price = basePrice;
      let priceOverride = 0;
      let originalPrice = null;
      let overriddenBy = null;
      if (isOffline) {
        // Mode offline: harga mengikuti yang dikirim HP.
        const clientPrice = Number(input.price != null && input.price !== '' ? input.price : input.price_override);
        if (!Number.isFinite(clientPrice) || clientPrice < 0) throw httpError(400, 'Harga item offline tidak valid');
        originalPrice = basePrice;
        price = money(clientPrice);
        priceOverride = 1;
        overriddenBy = req.user.id;
      } else if (input.price_override != null && input.price_override !== '') {
        const overrideValue = Number(input.price_override);
        if (!Number.isFinite(overrideValue) || overrideValue < 0) throw httpError(400, 'Harga ubah manual tidak valid');
        originalPrice = basePrice;
        price = money(overrideValue);
        priceOverride = 1;
        overriddenBy = req.user.id;
      }
      const lineSubtotal = money(price * quantity - itemDiscount);
      if (lineSubtotal < 0) throw httpError(400, 'Diskon item melebihi subtotal');
      subtotal = money(subtotal + lineSubtotal);
      lines.push({ product, productId, variantId, variant, quantity, itemDiscount, lineSubtotal, price, basePrice, priceOverride, originalPrice, overriddenBy });
    }
    const tierLines = lines.filter((line) => !line.priceOverride);
    const priceTier = isOffline ? 'retail' : await applyPriceTier(connection, branchId, tierLines, customerTier);
    let requestedDiscount;
    let effectiveDiscountType = discountType;
    let discount;
    let promo = null;
    if (isOffline) {
      // Mode offline: subtotal/diskon/total ikut yang dikirim HP.
      subtotal = money(Number(req.body.subtotal) || 0);
      discount = money(Number(req.body.discount) || 0);
      requestedDiscount = discount;
      if (subtotal < 0 || discount < 0 || discount > subtotal) throw httpError(400, 'Total transaksi offline tidak valid');
      const sumLines = money(lines.reduce((sum, line) => sum + line.lineSubtotal, 0));
      if (Math.abs(sumLines - subtotal) > 1) throw httpError(400, 'Subtotal item tidak cocok dengan total');
      effectiveDiscountType = discount > 0 ? 'nominal' : 'none';
    } else {
      subtotal = money(lines.reduce((sum, line) => sum + line.lineSubtotal, 0));
      requestedDiscount = money(discountValue);
      if (requestedDiscount < 0) throw httpError(400, 'Diskon transaksi tidak valid');
      discount = discountType === 'percentage' ? money(subtotal * requestedDiscount / 100) : discountType === 'nominal' ? requestedDiscount : 0;
      if (promoCode?.trim()) { const promotion = await findPromotion(connection, branchId, promoCode, subtotal, lines.reduce((total, line) => total + Number(line.quantity || 0), 0)); promo = promotion.promo; discount = promotion.discount; requestedDiscount = Number(promo.discount_value); effectiveDiscountType = promo.discount_type; }
      if (discount > subtotal) throw httpError(400, 'Diskon transaksi melebihi subtotal');
    }
    const grandTotal = money(subtotal - discount);
    const payment = normalizePayments(req.body, grandTotal);
    // Nomor invoice yang sudah direservasi lewat tombol Bagikan dipakai ulang
    // supaya gambar invoice yang dikirim ke pembeli tetap valid.
    let invoiceNo = null;
    if (clientTransactionId) {
      const [reserved] = await connection.execute(
        'SELECT invoice_no, used_at FROM invoice_reservations WHERE client_transaction_id = ? LIMIT 1 FOR UPDATE',
        [clientTransactionId]
      );
      if (reserved[0] && !reserved[0].used_at) {
        invoiceNo = reserved[0].invoice_no;
        await connection.execute('UPDATE invoice_reservations SET used_at = NOW() WHERE client_transaction_id = ?', [clientTransactionId]);
      }
    }
    if (!invoiceNo) invoiceNo = await nextInvoice(connection, branchId, transactionDate);
    const [transactionResult] = await connection.execute(
      `INSERT INTO transactions (branch_id, transaction_date, invoice_no, offline_invoice_no, client_transaction_id, user_id, customer_id, subtotal, discount_type, discount_value, discount, grand_total, payment_method, amount_paid, \`change\`, notes, price_tier)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [branchId, transactionDate, invoiceNo, offlineInvoiceNo?.trim() || null, clientTransactionId, req.user.id, customerId, subtotal, effectiveDiscountType, requestedDiscount, discount, grandTotal, payment.method, payment.paid, payment.change, [notes?.trim(), promo ? `Promo ${promo.code}` : null].filter(Boolean).join(' · ') || null, priceTier]
    );
    if (promo) await connection.execute('UPDATE promotions SET usage_count=usage_count+1 WHERE id=?', [promo.id]);
    for (const line of lines) {
      await connection.execute(
        `INSERT INTO transaction_items (transaction_id, product_id, variant_id, product_name, product_sku, variant_detail, quantity, price, original_price, price_override, overridden_by, discount, subtotal, cost)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [transactionResult.insertId, line.productId, line.variantId, line.product.name, line.product.sku, line.variant?.color || null, line.quantity, line.price, line.originalPrice, line.priceOverride, line.overriddenBy, line.itemDiscount, line.lineSubtotal, line.product.cost]
      );
      await adjustStock(connection, {
        branchId,
        warehouseId,
        productId: line.productId,
        variantId: line.variantId,
        delta: -line.quantity,
        userId: req.user.id,
        type: 'sale',
        referenceType: 'transaction',
        referenceId: transactionResult.insertId,
      });
    }
    await persistPayments(connection, transactionResult.insertId, payment);
    await connection.execute('INSERT INTO activity_logs (user_id, action, description, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)', [req.user.id, 'transaction_create', `Invoice ${invoiceNo}`, req.ip, req.get('user-agent') || null]);
    if (pendingTransactionId != null) {
      await connection.execute('DELETE FROM pending_transactions WHERE id = ? AND branch_id = ?', [pendingTransactionId, branchId]);
    }
    await connection.commit();
    // Struk ikut dikirim supaya tombol cetak otomatis tidak perlu request
    // tambahan dan hasilnya pasti berasal dari aturan server yang sama.
    let receipt = null;
    try {
      receipt = await loadReceiptPayload(db, transactionResult.insertId);
    } catch (error) {
      console.error('Gagal menyiapkan baris struk:', error);
    }
    res.status(201).json({
      success: true,
      data: {
        id: transactionResult.insertId,
        invoice_no: invoiceNo,
        grand_total: grandTotal,
        amount_paid: payment.paid,
        change: payment.change,
        price_tier: priceTier,
        ...(receipt ? { receipt } : {}),
      },
    });
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY' && req.body.client_transaction_id) return res.status(409).json({ success: false, message: 'Transaksi sedang diproses, ulangi permintaan' });
    next(error);
  } finally { connection.release(); }
});

router.get('/:id', async (req, res, next) => {
  try {
    const branchId = transactionBranch(req.user, req.query.branch_id);
    const [transactions] = await db.execute("SELECT t.id, t.branch_id, t.user_id, t.invoice_no, t.offline_invoice_no, t.source_system, t.source_order_no, t.grand_total, t.amount_paid, t.`change`, t.cancelled_amount, t.refunded_amount, t.cancel_reason, t.payment_method, t.status, t.price_tier, t.subtotal, t.discount, t.notes, t.created_at, DATE_FORMAT(t.transaction_date, '%Y-%m-%d') AS transaction_date, COALESCE(NULLIF(t.source_cashier, ''), u.name) AS cashier, t.source_customer_name FROM transactions t LEFT JOIN users u ON u.id = t.user_id WHERE t.id = ? AND t.branch_id = ?", [req.params.id, branchId]);
    if (!transactions[0]) return res.status(404).json({ success: false, message: 'Transaksi tidak ditemukan' });
    const [items] = await db.execute('SELECT id AS transaction_item_id, product_name, product_sku, variant_detail, quantity, cancelled_qty, returned_qty, cancel_reason, price, original_price, price_override, discount, subtotal FROM transaction_items WHERE transaction_id = ?', [req.params.id]);
    const [payments] = await db.execute('SELECT payment_method, amount, reference FROM transaction_payments WHERE transaction_id = ? ORDER BY id', [req.params.id]);
    res.json({ success: true, data: { ...transactions[0], items, payments } });
  } catch (error) { next(error); }
});

router.put('/:id/date', authorize('owner'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const { transaction_date: transactionDate } = req.body;
    if (!isDateOnly(transactionDate) || transactionDate > localDateString()) throw httpError(400, 'Tanggal transaksi harus valid dan tidak boleh setelah hari ini');
    const branchId = transactionBranch(req.user, req.body.branch_id);
    await connection.beginTransaction();
    const [transactions] = await connection.execute(
      "SELECT invoice_no, DATE_FORMAT(transaction_date, '%Y-%m-%d') AS transaction_date FROM transactions WHERE id = ? AND branch_id = ? FOR UPDATE",
      [req.params.id, branchId]
    );
    if (!transactions[0]) throw httpError(404, 'Transaksi tidak ditemukan');
    const previousDate = transactions[0].transaction_date;
    if (previousDate !== transactionDate) {
      await connection.execute('UPDATE transactions SET transaction_date = ? WHERE id = ? AND branch_id = ?', [transactionDate, req.params.id, branchId]);
      await connection.execute(
        'INSERT INTO activity_logs (user_id, action, description, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)',
        [req.user.id, 'transaction_date_edit', `Invoice ${transactions[0].invoice_no}: tanggal transaksi ${previousDate} menjadi ${transactionDate}`, req.ip, req.get('user-agent') || null]
      );
    }
    await connection.commit();
    res.json({ success: true, data: { transaction_date: transactionDate } });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

router.put('/:id/notes', async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const rawNotes = req.body?.notes;
    if (rawNotes !== undefined && rawNotes !== null && typeof rawNotes !== 'string') {
      throw httpError(400, 'Catatan harus berupa teks');
    }
    const nextNotes = typeof rawNotes === 'string' ? rawNotes.trim() || null : null;
    if (nextNotes && nextNotes.length > 2000) {
      throw httpError(400, 'Catatan maksimal 2000 karakter');
    }
    const branchId = transactionBranch(req.user, req.body?.branch_id ?? req.query?.branch_id);
    await connection.beginTransaction();
    const [transactions] = await connection.execute(
      'SELECT id, invoice_no, user_id, notes FROM transactions WHERE id = ? AND branch_id = ? FOR UPDATE',
      [req.params.id, branchId]
    );
    if (!transactions[0]) throw httpError(404, 'Transaksi tidak ditemukan');

    const isOwner = req.user.role === 'owner';
    const isOwnTransaction = Number(transactions[0].user_id) === Number(req.user.id);
    if (!isOwner && !isOwnTransaction) {
      throw httpError(403, 'Hanya owner atau pembuat transaksi yang dapat mengubah catatan');
    }

    const previousNotes = transactions[0].notes ? String(transactions[0].notes).trim() : null;
    if (previousNotes !== nextNotes) {
      await connection.execute('UPDATE transactions SET notes = ? WHERE id = ? AND branch_id = ?', [nextNotes, req.params.id, branchId]);
      const summarize = (text) => (text ? (text.length > 80 ? `${text.slice(0, 77)}...` : text) : '(kosong)');
      await connection.execute(
        'INSERT INTO activity_logs (user_id, action, description, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)',
        [req.user.id, 'transaction_notes_edit', `Invoice ${transactions[0].invoice_no}: catatan "${summarize(previousNotes)}" menjadi "${summarize(nextNotes)}"`, req.ip, req.get('user-agent') || null]
      );
    }
    await connection.commit();
    res.json({ success: true, data: { notes: nextNotes } });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

router.put('/:id/payment-method', authorize('owner'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const branchId = transactionBranch(req.user, req.body?.branch_id ?? req.query?.branch_id);
    await connection.beginTransaction();
    const [transactions] = await connection.execute(
      'SELECT id, invoice_no, grand_total, payment_method, amount_paid, `change`, status FROM transactions WHERE id = ? AND branch_id = ? FOR UPDATE',
      [req.params.id, branchId]
    );
    if (!transactions[0]) throw httpError(404, 'Transaksi tidak ditemukan');
    const tx = transactions[0];
    if (['cancelled', 'refunded'].includes(tx.status)) {
      throw httpError(400, 'Metode pembayaran transaksi yang sudah dibatalkan atau diretur penuh tidak dapat diubah');
    }

    const grandTotal = money(tx.grand_total);
    const body = { ...(req.body || {}) };
    if (!Array.isArray(body.payments) && body.amount_paid == null) {
      body.amount_paid = grandTotal;
    }
    const summary = normalizePayments(body, grandTotal);

    const [existingPayments] = await connection.execute(
      'SELECT payment_method, amount, reference FROM transaction_payments WHERE transaction_id = ? ORDER BY id',
      [req.params.id]
    );
    const serializePayments = (list, fallbackMethod, total) => {
      if (Array.isArray(list) && list.length) {
        return list.map((p) => `${p.payment_method}:${money(p.amount)}`).join('+');
      }
      return `${fallbackMethod || '-'}:${money(total)}`;
    };
    const prevSummary = serializePayments(existingPayments, tx.payment_method, grandTotal);
    const nextSummary = serializePayments(summary.payments, summary.method, grandTotal);
    const prevPaid = money(tx.amount_paid);

    if (prevSummary !== nextSummary || tx.payment_method !== summary.method || prevPaid !== summary.paid) {
      await persistPayments(connection, req.params.id, summary);
      await connection.execute(
        'INSERT INTO activity_logs (user_id, action, description, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)',
        [req.user.id, 'transaction_payment_method_edit', `Invoice ${tx.invoice_no}: metode pembayaran ${prevSummary} menjadi ${nextSummary}`, req.ip, req.get('user-agent') || null]
      );
    }

    await connection.commit();
    res.json({
      success: true,
      data: {
        payment_method: summary.method,
        amount_paid: summary.paid,
        change: summary.change,
        payments: summary.payments,
      },
    });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

// Partial / full cancellation of transaction items.
router.put('/:id/cancel', authorize('owner', 'manager', 'admin'), async (req, res, next) => {
  const connection = await db.getConnection();
  try {
    const { items: cancelItems, reason } = req.body;
    if (!Array.isArray(cancelItems) || !cancelItems.length) throw httpError(400, 'Item yang dibatalkan wajib diisi');
    await connection.beginTransaction();
    const branchId = transactionBranch(req.user, req.body.branch_id);
    const [transactions] = await connection.execute('SELECT * FROM transactions WHERE id = ? AND branch_id = ? FOR UPDATE', [req.params.id, branchId]);
    if (!transactions[0]) throw httpError(404, 'Transaksi tidak ditemukan');
    if (transactions[0].source_system === 'olsera') throw httpError(400, 'Transaksi impor Olsera tidak dapat dibatalkan melalui POS.');
    if (transactions[0].status === 'cancelled') throw httpError(400, 'Transaksi sudah dibatalkan seluruhnya');

    // Refund harus proporsional terhadap yang benar-benar dibayar. Diskon tingkat
    // transaksi (persen/nominal/promo) dicatat di transactions.discount, sehingga
    // refund per-item dihitung dari nilai item lalu dikali rasio grand_total/subtotal.
    const txSubtotal = Number(transactions[0].subtotal || 0);
    const txGrandTotal = Math.max(0, Number(transactions[0].grand_total || 0) - Number(transactions[0].shipping_cost || 0));
    const paidRatio = txSubtotal > 0 ? txGrandTotal / txSubtotal : 1;

    let totalRefund = 0;
    for (const input of cancelItems) {
      const itemId = Number(input.transaction_item_id);
      const cancelQty = Number(input.qty);
      const itemReason = String(input.reason || reason || '').trim();
      if (!Number.isInteger(itemId) || !Number.isInteger(cancelQty) || cancelQty <= 0) throw httpError(400, 'Data pembatalan item tidak valid');

      const [items] = await connection.execute('SELECT * FROM transaction_items WHERE id = ? AND transaction_id = ? FOR UPDATE', [itemId, transactions[0].id]);
      if (!items[0]) throw httpError(404, 'Item transaksi tidak ditemukan');
      const item = items[0];
      const remaining =
          Number(item.quantity) - Number(item.cancelled_qty) - Number(item.returned_qty || 0);
      if (cancelQty > remaining) throw httpError(400, `Qty batal melebihi sisa item ${item.product_name}`);

      // Cari gudang asal penjualan dari stock_mutations.
      const [mutations] = await connection.execute(
        'SELECT warehouse_id, stock_before, stock_after FROM stock_mutations WHERE reference_type = ? AND reference_id = ? AND product_id = ? AND variant_id <=> ? ORDER BY id DESC LIMIT 1',
        ['transaction', transactions[0].id, item.product_id, item.variant_id]
      );
      const warehouseId = mutations[0]?.warehouse_id;
      if (!warehouseId) throw httpError(400, `Gudang asal item ${item.product_name} tidak ditemukan`);

      // Hitung refund: nilai item (qty * harga - proporsi diskon item) * rasio pembayaran.
      const itemValue = money(cancelQty * item.price - (item.discount / item.quantity) * cancelQty);
      const itemRefund = money(itemValue * paidRatio);
      totalRefund = money(totalRefund + itemRefund);

      // Restore stok (satu jalur penulisan stok).
      await adjustStock(connection, {
        branchId: transactions[0].branch_id,
        warehouseId,
        productId: item.product_id,
        variantId: item.variant_id,
        delta: cancelQty,
        userId: req.user.id,
        type: 'sale_return',
        referenceType: 'transaction',
        referenceId: transactions[0].id,
      });

      // Update item.
      const newCancelledQty = item.cancelled_qty + cancelQty;
      await connection.execute(
        "UPDATE transaction_items SET cancelled_qty = ?, cancel_reason = COALESCE(NULLIF(?, ''), cancel_reason) WHERE id = ?",
        [newCancelledQty, itemReason || '', item.id]
      );
    }

    // Update status transaksi.
    const [remainingItems] = await connection.execute(
      'SELECT SUM(GREATEST(quantity - cancelled_qty - COALESCE(returned_qty, 0), 0)) AS remaining_qty FROM transaction_items WHERE transaction_id = ?',
      [transactions[0].id]
    );
    const remainingQty = Number(remainingItems[0].remaining_qty) || 0;
    const newStatus = remainingQty === 0 ? 'cancelled' : 'partially_cancelled';
    const newCancelledAmount = money(Number(transactions[0].cancelled_amount || 0) + totalRefund);
    const cancelReason = String(reason || '').trim();
    await connection.execute(
      'UPDATE transactions SET status = ?, cancelled_amount = ?, cancel_reason = ? WHERE id = ?',
      [newStatus, newCancelledAmount, cancelReason || null, transactions[0].id]
    );

    // Pencatatan refund tunai ke laci kas: petugas yang memproses cancel harus
    // punya laci terbuka. Porsi cash dihitung proporsional dari metode bayar
    // asli (cash_paid / grand_total) supaya expected cash berkurang sesuai.
    if (totalRefund > 0) {
      const [drawers] = await connection.execute('SELECT id FROM cash_drawers WHERE branch_id = ? AND user_id = ? AND status = \'open\' FOR UPDATE', [transactions[0].branch_id, req.user.id]);
      if (drawers[0]) {
        const [payments] = await connection.execute('SELECT payment_method, COALESCE(SUM(amount), 0) AS amount FROM transaction_payments WHERE transaction_id = ? GROUP BY payment_method', [transactions[0].id]);
        const cashPaid = Number(payments.find((payment) => payment.payment_method === 'cash')?.amount || 0);
        const txGrandTotal = Number(transactions[0].grand_total || 0);
        const cashRefund = txGrandTotal > 0 ? money(totalRefund * cashPaid / txGrandTotal) : 0;
        if (cashRefund > 0) {
          await connection.execute('INSERT INTO cash_drawer_movements (cash_drawer_id, user_id, type, amount, reason) VALUES (?, ?, ?, ?, ?)', [drawers[0].id, req.user.id, 'cash_out', cashRefund, `Refund ${transactions[0].invoice_no}`]);
        }
      }
    }

    await connection.execute('INSERT INTO activity_logs (user_id, action, description, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)', [req.user.id, 'transaction_cancel', `Invoice ${transactions[0].invoice_no} - refund ${totalRefund}`, req.ip, req.get('user-agent') || null]);
    await connection.commit();
    res.json({ success: true, data: { id: transactions[0].id, status: newStatus, cancelled_amount: newCancelledAmount, refund: totalRefund } });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally { connection.release(); }
});

module.exports = router;
