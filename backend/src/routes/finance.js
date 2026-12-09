const crypto = require('crypto');
const express = require('express');
const db = require('../db');
const { SALES_STATUSES_SQL } = require('../sales-status');
const { authenticate, authorize } = require('../auth');
const router = express.Router();
router.use(authenticate);
const fail = (s, m) => Object.assign(new Error(m), { status: s });
const { money } = require('../money');
const { localDateString, localMonthStartString } = require('../local-date');
const { parseOwnerBranchId } = require('../dashboard-stock-scope');

async function branchScope(req, requested, column = 'branch_id') {
  if (req.user.role !== 'owner') return { sql: `${column} = ?`, params: [req.user.branch_id] };
  const branchId = parseOwnerBranchId(requested);
  if (branchId === null) return { sql: `${column} IN (SELECT id FROM branches WHERE is_active = TRUE)`, params: [] };
  const [branches] = await db.execute('SELECT id FROM branches WHERE id = ? AND is_active = TRUE LIMIT 1', [branchId]);
  if (!branches.length) throw fail(404, 'Toko tidak ditemukan atau sudah tidak aktif.');
  return { sql: `${column} = ?`, params: [branchId] };
}

async function writableBranchId(req, requested) {
  if (req.user.role !== 'owner') return req.user.branch_id;
  const branchId = requested == null || requested === '' ? Number(req.user.branch_id) : parseOwnerBranchId(requested);
  if (branchId === null) throw fail(400, 'Pilih satu toko sebelum menyimpan data.');
  const [branches] = await db.execute('SELECT id FROM branches WHERE id = ? AND is_active = TRUE LIMIT 1', [branchId]);
  if (!branches.length) throw fail(404, 'Toko tidak ditemukan atau sudah tidak aktif.');
  return branchId;
}

router.get('/expense-categories', async (req, res, next) => {
  try {
    const [r] = await db.execute('SELECT id, name, account_code, type FROM expense_categories WHERE is_active=TRUE ORDER BY type, name');
    res.json({ success: true, data: r });
  } catch (e) { next(e); }
});

router.post('/expense-categories', authorize('owner', 'manager', 'admin'), async (req, res, next) => {
  try {
    if (!req.body.name?.trim()) throw fail(400, 'Nama kategori wajib diisi');
    const type = req.body.type === 'income' ? 'income' : 'expense';
    const [r] = await db.execute('INSERT INTO expense_categories (name, account_code, type, description) VALUES (?,?,?,?)', [req.body.name.trim(), req.body.account_code?.trim() || null, type, req.body.description?.trim() || null]);
    res.status(201).json({ success: true, data: { id: r.insertId, type } });
  } catch (e) { next(e); }
});

router.get('/expenses', async (req, res, next) => {
  try {
    const type = req.query.type === 'income' ? 'income' : 'expense';
    const scope = await branchScope(req, req.query.branch_id, 'e.branch_id');
    const where = [scope.sql, 'e.type = ?'];
    const params = [...scope.params, type];
    const dateFrom = String(req.query.date_from || '').trim();
    const dateTo = String(req.query.date_to || '').trim();
    const datePattern = /^\d{4}-\d{2}-\d{2}$/;
    if (dateFrom && !datePattern.test(dateFrom)) throw fail(400, 'Tanggal mulai tidak valid');
    if (dateTo && !datePattern.test(dateTo)) throw fail(400, 'Tanggal akhir tidak valid');
    if (dateFrom && dateTo && dateFrom > dateTo) throw fail(400, 'Rentang tanggal tidak valid');
    if (dateFrom) { where.push('e.expense_date >= ?'); params.push(dateFrom); }
    if (dateTo) { where.push('e.expense_date <= ?'); params.push(dateTo); }

    const categoryId = Number(req.query.category_id);
    if (req.query.category_id != null && (!Number.isInteger(categoryId) || categoryId <= 0)) {
      throw fail(400, 'Kategori tidak valid');
    }
    if (Number.isInteger(categoryId) && categoryId > 0) {
      where.push('e.category_id = ?');
      params.push(categoryId);
    }

    const paymentMethod = String(req.query.payment_method || '').trim();
    if (paymentMethod && !['cash', 'transfer', 'debit'].includes(paymentMethod)) {
      throw fail(400, 'Metode pembayaran tidak valid');
    }
    if (paymentMethod) { where.push('e.payment_method = ?'); params.push(paymentMethod); }

    const search = String(req.query.search || '').trim().slice(0, 100);
    if (search) {
      const term = `%${search}%`;
      where.push('(e.name LIKE ? OR e.notes LIKE ? OR c.name LIKE ?)');
      params.push(term, term, term);
    }

    const hasPagination = req.query.page != null || req.query.limit != null;
    const rawLimit = Number.parseInt(req.query.limit, 10);
    const limit = Math.min(100, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : (hasPagination ? 20 : 100)));
    const rawPage = Number.parseInt(req.query.page, 10);
    const page = Math.max(1, Number.isFinite(rawPage) ? rawPage : 1);
    const offset = (page - 1) * limit;
    const from = 'FROM expenses e JOIN expense_categories c ON c.id = e.category_id JOIN branches b ON b.id = e.branch_id';
    const filterSql = where.join(' AND ');
    const [[countRow]] = await db.execute(`SELECT COUNT(*) AS total ${from} WHERE ${filterSql}`, params);
    const [r] = await db.execute(
      `SELECT e.id, e.name, e.amount, e.type, e.payment_method, e.expense_date, e.notes, e.status, c.name AS category, c.type AS category_type, b.name AS branch_name
       ${from}
       WHERE ${filterSql} ORDER BY e.expense_date DESC, e.id DESC LIMIT ${limit} OFFSET ${offset}`,
      params
    );
    const total = Number(countRow?.total || 0);
    const data = r.map((row) => ({
      ...row,
      expense_date: row.expense_date instanceof Date ? localDateString(row.expense_date) : row.expense_date,
    }));
    res.json({ success: true, data, page, limit, total, totalPages: Math.ceil(total / limit) });
  } catch (e) { next(e); }
});

router.post('/expenses', authorize('owner', 'manager', 'admin', 'kasir'), async (req, res, next) => {
  try {
    const { category_id: categoryId, name, amount: raw, payment_method: method = 'cash', expense_date: date, notes, type = 'expense' } = req.body;
    const amount = money(raw);
    const entryType = type === 'income' ? 'income' : 'expense';
    if (!Number.isFinite(amount) || amount <= 0 || !['cash', 'transfer', 'debit'].includes(method) || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) {
      throw fail(400, 'Data pengeluaran/pemasukan tidak valid');
    }
    const branchId = await writableBranchId(req, req.body.branch_id);
    // Kategori boleh tidak dikirim (mis. input offline dari HP): pakai kategori
    // pertama sejenis, atau buat kategori 'Umum' kalau belum ada.
    let catId = Number.isInteger(Number(categoryId)) && Number(categoryId) > 0 ? Number(categoryId) : null;
    if (catId == null) {
      const [cats] = await db.execute(
        'SELECT id FROM expense_categories WHERE type = ? ORDER BY id ASC LIMIT 1',
        [entryType]
      );
      catId = cats[0]?.id ?? null;
      if (catId == null) {
        const [ins] = await db.execute(
          "INSERT INTO expense_categories (name, type, description) VALUES ('Umum', ?, 'Kategori otomatis untuk input offline')",
          [entryType]
        );
        catId = ins.insertId;
      }
    }
    // Tanpa persetujuan: langsung approved supaya langsung masuk laporan/penutupan.
    const [r] = await db.execute(
      "INSERT INTO expenses (branch_id, category_id, name, amount, type, payment_method, expense_date, notes, user_id, status, approved_at) VALUES (?,?,?,?,?,?,?,?,?, 'approved', NOW())",
      [branchId, catId, String(name || '').trim(), amount, entryType, method, date, notes?.trim() || null, req.user.id]
    );
    res.status(201).json({ success: true, data: { id: r.insertId, status: 'approved', type: entryType } });
  } catch (e) { next(e); }
});

router.put('/expenses/:id/approve', authorize('owner', 'manager', 'admin'), async (req, res, next) => {
  const c = await db.getConnection();
  try {
    const scope = await branchScope(req, req.query.branch_id, 'e.branch_id');
    await c.beginTransaction();
    const [r] = await c.execute(`SELECT e.*, c.account_code, c.type AS category_type FROM expenses e JOIN expense_categories c ON c.id = e.category_id WHERE e.id = ? AND ${scope.sql} AND e.status = 'pending' FOR UPDATE`, [req.params.id, ...scope.params]);
    const ex = r[0];
    if (!ex) throw fail(404, 'Pengeluaran/pemasukan pending tidak ditemukan');
    const isIncome = ex.type === 'income';
    const [accounts] = await c.execute('SELECT id, code FROM chart_of_accounts WHERE code IN (?, ?)', [ex.account_code, ex.payment_method === 'cash' ? '1-1000' : '1-1100']);
    if (accounts.length !== 2) throw fail(400, 'Akun COA belum dikonfigurasi');
    const byCode = new Map(accounts.map((a) => [a.code, a.id]));
    const no = `JRN-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const [j] = await c.execute(
      'INSERT INTO journal_entries (branch_id, journal_no, journal_date, reference_type, reference_id, description, total_debit, total_credit, is_posted, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, TRUE, ?)',
      [ex.branch_id, no, ex.expense_date, ex.type, ex.id, ex.name, ex.amount, ex.amount, req.user.id]
    );
    // Pengeluaran: debit beban, kredit kas/bank. Pemasukan: debit kas/bank, kredit pendapatan.
    if (isIncome) {
      await c.execute('INSERT INTO journal_entry_items (journal_id, account_id, debit, credit) VALUES (?, ?, ?, 0), (?, ?, 0, ?)', [j.insertId, byCode.get(ex.payment_method === 'cash' ? '1-1000' : '1-1100'), ex.amount, j.insertId, byCode.get(ex.account_code), ex.amount]);
    } else {
      await c.execute('INSERT INTO journal_entry_items (journal_id, account_id, debit, credit) VALUES (?, ?, ?, 0), (?, ?, 0, ?)', [j.insertId, byCode.get(ex.account_code), ex.amount, j.insertId, byCode.get(ex.payment_method === 'cash' ? '1-1000' : '1-1100'), ex.amount]);
    }
    await c.execute("UPDATE expenses SET status = 'approved', approved_by = ?, approved_at = NOW() WHERE id = ?", [req.user.id, ex.id]);
    await c.commit();
    res.json({ success: true, data: { id: ex.id, journal_no: no, type: ex.type } });
  } catch (e) {
    await c.rollback();
    next(e);
  } finally {
    c.release();
  }
});

// Edit pengeluaran/pemasukan (tanpa perlu persetujuan).
router.put('/expenses/:id', authorize('owner', 'manager', 'admin'), async (req, res, next) => {
  try {
    const { category_id: categoryId, name, amount: raw, payment_method: method = 'cash', expense_date: date, notes, type = 'expense' } = req.body;
    const amount = money(raw);
    const entryType = type === 'income' ? 'income' : 'expense';
    if (!Number.isFinite(amount) || amount <= 0 || !['cash', 'transfer', 'debit'].includes(method) || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) {
      throw fail(400, 'Data pengeluaran/pemasukan tidak valid');
    }
    const safeCategoryId = Number.isInteger(Number(categoryId)) && Number(categoryId) > 0 ? Number(categoryId) : null;
    const scope = await branchScope(req, req.query.branch_id ?? req.body.branch_id, 'branch_id');
    const [r] = await db.execute(
      `UPDATE expenses SET category_id=COALESCE(?, category_id), name=?, amount=?, type=?, payment_method=?, expense_date=?, notes=?, status='approved', approved_at=NOW() WHERE id=? AND ${scope.sql}`,
      [safeCategoryId, String(name || '').trim(), amount, entryType, method, date, notes?.trim() || null, req.params.id, ...scope.params]
    );
    if (!r.affectedRows) throw fail(404, 'Pengeluaran/pemasukan tidak ditemukan');
    res.json({ success: true, data: { id: Number(req.params.id), status: 'approved' } });
  } catch (e) { next(e); }
});

// Hapus pengeluaran/pemasukan.
router.delete('/expenses/:id', authorize('owner', 'manager', 'admin'), async (req, res, next) => {
  try {
    const scope = await branchScope(req, req.query.branch_id, 'branch_id');
    const [r] = await db.execute(`DELETE FROM expenses WHERE id=? AND ${scope.sql}`, [req.params.id, ...scope.params]);
    if (!r.affectedRows) throw fail(404, 'Pengeluaran/pemasukan tidak ditemukan');
    res.json({ success: true, data: { id: Number(req.params.id) } });
  } catch (e) { next(e); }
});

router.post('/journals', authorize('owner', 'manager', 'admin'), async (req, res, next) => {
  const c = await db.getConnection();
  try {
    const { journal_date: date, description, items } = req.body;
    if (!date || !Array.isArray(items) || items.length < 2) throw fail(400, 'Jurnal tidak valid');
    const debit = money(items.reduce((s, i) => s + Number(i.debit || 0), 0));
    const credit = money(items.reduce((s, i) => s + Number(i.credit || 0), 0));
    if (debit <= 0 || debit !== credit || items.some((i) => !Number.isInteger(Number(i.account_id)) || Number(i.account_id) <= 0 || Number(i.debit || 0) < 0 || Number(i.credit || 0) < 0)) throw fail(400, 'Debit dan kredit harus seimbang');
    await c.beginTransaction();
    const no = `JRN-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const [j] = await c.execute('INSERT INTO journal_entries (branch_id, journal_no, journal_date, description, total_debit, total_credit, is_posted, created_by) VALUES (?,?,?,?,?,?,TRUE,?)', [req.user.branch_id, no, date, description?.trim() || null, debit, credit, req.user.id]);
    for (const i of items) await c.execute('INSERT INTO journal_entry_items (journal_id, account_id, debit, credit) VALUES (?,?,?,?)', [j.insertId, Number(i.account_id), money(i.debit || 0), money(i.credit || 0)]);
    await c.commit();
    res.status(201).json({ success: true, data: { id: j.insertId, journal_no: no } });
  } catch (e) {
    await c.rollback();
    next(e);
  } finally {
    c.release();
  }
});

router.get('/profit-loss', authorize('owner', 'manager', 'admin'), async (req, res, next) => {
  try {
    const start = req.query.start || localMonthStartString();
    const end = req.query.end || localDateString();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) {
      throw fail(400, 'Rentang tanggal tidak valid');
    }
    const salesScope = await branchScope(req, req.query.branch_id, 'branch_id');
    const costScope = await branchScope(req, req.query.branch_id, 't.branch_id');
    const expenseScope = await branchScope(req, req.query.branch_id, 'branch_id');
    // Definisi penjualan disamakan dengan laporan lain: transaksi completed +
    // partially_cancelled, dan omset dikurangi cancelled_amount.
    const [sales] = await db.execute(`SELECT COUNT(*) AS transactions, COALESCE(SUM(GREATEST(grand_total - cancelled_amount - refunded_amount - COALESCE(shipping_cost, 0), 0)),0) AS amount FROM transactions WHERE ${salesScope.sql} AND status IN (${SALES_STATUSES_SQL}) AND transaction_date BETWEEN ? AND ?`, [...salesScope.params, start, end]);
    const [costs] = await db.execute(`SELECT COALESCE(SUM(ti.cost * (ti.quantity - ti.cancelled_qty - ti.returned_qty)), 0) AS amount FROM transaction_items ti JOIN transactions t ON t.id = ti.transaction_id WHERE ${costScope.sql} AND t.status IN (${SALES_STATUSES_SQL}) AND t.transaction_date BETWEEN ? AND ?`, [...costScope.params, start, end]);
    const [expenses] = await db.execute(`SELECT COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS amount, COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income FROM expenses WHERE ${expenseScope.sql} AND status = 'approved' AND expense_date BETWEEN ? AND ?`, [...expenseScope.params, start, end]);
    const revenue = money(Number(sales[0].amount) + Number(expenses[0].income));
    const costOfGoods = money(Number(costs[0].amount));
    const approvedExpenses = money(Number(expenses[0].amount));
    const data = {
      start,
      end,
      revenue,
      cost_of_goods: costOfGoods,
      expenses: approvedExpenses,
      income: Number(expenses[0].income),
      gross_profit: money(revenue - costOfGoods),
    };
    if (req.user.role === 'owner') {
      data.net_profit = money(revenue - costOfGoods - approvedExpenses);
    }
    res.json({ success: true, data });
  } catch (e) { next(e); }
});

module.exports = router;
