const express = require('express');
const db = require('../db');
const { SALES_STATUSES_SQL } = require('../sales-status');
const { buildClosingMethods } = require('../closing-math');
const { cashFlowNet } = require('../cash-flow');
const { authenticate, authorize } = require('../auth');
const { parseOwnerBranchId } = require('../dashboard-stock-scope');

const router = express.Router();
router.use(authenticate, authorize('owner', 'manager', 'admin'));
const { money } = require('../money');
const { localDateString } = require('../local-date');

function dateRange(query) {
  const today = localDateString();
  const start = query.start || today.slice(0, 8) + '01';
  const end = query.end || today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || start > end) throw Object.assign(new Error('Rentang tanggal tidak valid'), { status: 400 });
  return { start, end };
}

function shiftBusinessDate(value, days) {
  const date = new Date(`${value}T00:00:00+07:00`);
  date.setUTCDate(date.getUTCDate() + days);
  return localDateString(date);
}

function previousDateRange(start, end) {
  const startDate = new Date(`${start}T00:00:00+07:00`);
  const endDate = new Date(`${end}T00:00:00+07:00`);
  const days = Math.floor((endDate - startDate) / 86400000) + 1;
  const previousEnd = shiftBusinessDate(start, -1);
  return {
    start: shiftBusinessDate(previousEnd, -(days - 1)),
    end: previousEnd,
  };
}

router.get('/sales', async (req, res, next) => {
  try {
    const { start, end } = dateRange(req.query);
    const branchId = req.user.role === 'owner' ? (Number(req.query.branch_id) || req.user.branch_id) : req.user.branch_id;
    const [summary] = await db.execute(`SELECT COUNT(CASE WHEN status <> 'refunded' THEN 1 END) AS transactions, COALESCE(SUM(GREATEST(grand_total - cancelled_amount - refunded_amount - COALESCE(shipping_cost, 0), 0)), 0) AS gross_sales, COALESCE(SUM(discount), 0) AS discounts FROM transactions WHERE branch_id = ? AND status IN (${SALES_STATUSES_SQL}) AND transaction_date BETWEEN ? AND ?`, [branchId, start, end]);
    const [payments] = await db.execute(`SELECT tp.payment_method, COALESCE(SUM(tp.amount - ((t.cancelled_amount + t.refunded_amount) * tp.amount / NULLIF(t.grand_total, 0))), 0) AS amount FROM transaction_payments tp JOIN transactions t ON t.id = tp.transaction_id WHERE t.branch_id = ? AND t.status IN (${SALES_STATUSES_SQL}) AND t.transaction_date BETWEEN ? AND ? GROUP BY tp.payment_method`, [branchId, start, end]);
    res.json({ success: true, data: { branch_id: branchId, start, end, ...summary[0], payments } });
  } catch (error) { next(error); }
});

// Penutupan Penjualan harian — data untuk dokumen cetak harian.
// Bentuk respons mengikuti contoh "Penutupan Penjualan":
// per metode pembayaran: sales, returns, cancellations, cash_in_out, total.
router.get('/daily-closing', async (req, res, next) => {
  try {
    // Penutupan default mengikuti hari bisnis WIB saat ini. Klien tetap dapat
    // mengirim tanggal lain untuk mencetak penutupan hari sebelumnya.
    const date = /^\d{4}-\d{2}-\d{2}$/.test(req.query.date || '') ? req.query.date : localDateString();
    const [userRows] = await db.execute('SELECT name FROM users WHERE id=?', [req.user.id]);

    async function buildClosing(branchId) {
      const [[branchRows]] = await Promise.all([
        db.execute('SELECT id, name, address, phone FROM branches WHERE id=?', [branchId]),
      ]);
      const branch = branchRows[0];
      if (!branch) return null;

      const [salesData] = await db.execute(
        `SELECT COUNT(*) AS receipt_count, COALESCE(SUM(grand_total - cancelled_amount - refunded_amount), 0) AS total_sales
         FROM transactions WHERE branch_id=? AND status IN (${SALES_STATUSES_SQL}) AND transaction_date=?`,
        [branchId, date]
      );
      const [returnsData] = await db.execute(
        `SELECT refund_method, COUNT(*) AS cnt, COALESCE(SUM(refund_amount), 0) AS refund
         FROM returns WHERE branch_id=? AND status='approved' AND DATE(CONVERT_TZ(created_at, @@session.time_zone, '+07:00'))=? GROUP BY refund_method`,
        [branchId, date]
      );
      const [payments] = await db.execute(
        `SELECT tp.payment_method,
                COALESCE(SUM(tp.amount), 0) AS sales,
                COALESCE(SUM(t.cancelled_amount * tp.amount / NULLIF(t.grand_total, 0)), 0) AS cancellations
         FROM transaction_payments tp JOIN transactions t ON t.id = tp.transaction_id
         WHERE t.branch_id=? AND t.status IN (${SALES_STATUSES_SQL}) AND t.transaction_date=?
         GROUP BY tp.payment_method ORDER BY tp.payment_method`,
        [branchId, date]
      );
      // Kas masuk/keluar hanya untuk catatan MANUAL. Refund pembatalan &
      // retur sudah dihitung via payments.cancellations / returns — kalau ikut
      // dihitung lagi di sini hasilnya minus dua kali (total kasir jadi negatif).
      const [movements] = await db.execute(
        `SELECT COALESCE(SUM(CASE WHEN cdm.type='cash_in' THEN cdm.amount ELSE -cdm.amount END), 0) AS net
         FROM cash_drawer_movements cdm JOIN cash_drawers cd ON cd.id = cdm.cash_drawer_id
         WHERE cd.branch_id=? AND DATE(CONVERT_TZ(cdm.created_at, @@session.time_zone, '+07:00'))=?
           AND (cdm.reason IS NULL OR (cdm.reason NOT LIKE 'Refund %' AND cdm.reason NOT LIKE 'Retur %'))`,
        [branchId, date]
      );
      const [expenseRows] = await db.execute(
        `SELECT COALESCE(SUM(CASE WHEN e.type='expense' THEN e.amount ELSE 0 END), 0) AS expense,
                COALESCE(SUM(CASE WHEN e.type='income' THEN e.amount ELSE 0 END), 0) AS income
         FROM expenses e WHERE e.branch_id=? AND e.status='approved' AND e.expense_date=?`,
        [branchId, date]
      );
      const [cashFinanceRows] = await db.execute(
        `SELECT COALESCE(SUM(CASE WHEN e.type='expense' THEN e.amount ELSE 0 END), 0) AS expense,
                COALESCE(SUM(CASE WHEN e.type='income' THEN e.amount ELSE 0 END), 0) AS income
         FROM expenses e
         WHERE e.branch_id=? AND e.status='approved' AND e.payment_method = 'cash' AND e.expense_date=?`,
        [branchId, date]
      );

      const returnCount = returnsData.reduce((sum, row) => sum + Number(row.cnt || 0), 0);
      const financeCashNet = cashFlowNet({
        financeIncome: Number(cashFinanceRows[0].income || 0),
        financeExpense: Number(cashFinanceRows[0].expense || 0),
      });
      const { methods, expected_total: expectedTotal } = buildClosingMethods({
        payments,
        returnsData,
        movementsNet: Number(movements[0].net || 0),
        financeCashNet,
      });

      return {
        document: 'Penutupan Penjualan',
        branch_id: branchId,
        store: branch.name,
        store_address: branch.address || '',
        date,
        receipt_count: Number(salesData[0].receipt_count),
        return_count: returnCount,
        total_sales: money(salesData[0].total_sales),
        subtotal: money(salesData[0].total_sales),
        expenses: money(Number(expenseRows[0].expense)),
        income: money(Number(expenseRows[0].income)),
        methods,
        expected_total: expectedTotal,
      };
    }

    const allBranches = req.user.role === 'owner' && req.query.branch_id === 'all';
    const branchId = req.user.role === 'owner'
      ? (allBranches ? null : (Number(req.query.branch_id) || req.user.branch_id))
      : req.user.branch_id;
    if (!allBranches) {
      const data = await buildClosing(branchId);
      if (!data) return res.status(404).json({ success: false, message: 'Toko tidak ditemukan' });
      res.json({
        success: true,
        data: {
          ...data,
          printed_at: new Date().toISOString(),
          printed_by: userRows[0]?.name || req.user.id,
        },
      });
      return;
    }

    const [branches] = await db.execute(
      'SELECT id, name, address, phone FROM branches WHERE is_active = TRUE ORDER BY id'
    );
    const reports = (await Promise.all(branches.map((branch) => buildClosing(branch.id)))).filter(Boolean);
    const numericFields = ['receipt_count', 'return_count', 'total_sales', 'subtotal', 'expenses', 'income', 'expected_total'];
    const methods = {};
    const combined = {
      document: 'Penutupan Penjualan',
      branch_id: 'all',
      store: 'Semua Toko/Gudang',
      store_address: '',
      date,
      receipt_count: 0,
      return_count: 0,
      total_sales: 0,
      subtotal: 0,
      expenses: 0,
      income: 0,
      methods,
      expected_total: 0,
    };
    for (const report of reports) {
      for (const field of numericFields) combined[field] += Number(report[field] || 0);
      for (const [method, values] of Object.entries(report.methods || {})) {
        const target = methods[method] || (methods[method] = {});
        for (const field of ['sales', 'returns', 'cancellations', 'cash_in_out', 'total']) {
          target[field] = money(Number(target[field] || 0) + Number(values[field] || 0));
        }
      }
    }
    for (const field of ['total_sales', 'subtotal', 'expenses', 'income', 'expected_total']) {
      combined[field] = money(combined[field]);
    }
    res.json({
      success: true,
      data: {
        ...combined,
        printed_at: new Date().toISOString(),
        printed_by: userRows[0]?.name || req.user.id,
      },
    });
  } catch (error) { next(error); }
});

router.get('/overview', async (req, res, next) => {
  try {
    const { start, end } = dateRange(req.query);
    const owner = req.user.role === 'owner';
    const selectedBranchId = owner ? parseOwnerBranchId(req.query.branch_id) : Number(req.user.branch_id);
    if (owner && selectedBranchId !== null) {
      const [activeBranches] = await db.execute('SELECT id FROM branches WHERE id = ? AND is_active = TRUE LIMIT 1', [selectedBranchId]);
      if (!activeBranches.length) return res.status(404).json({ success: false, message: 'Toko tidak ditemukan atau sudah tidak aktif.' });
    }
    const scope = owner && selectedBranchId === null
      ? 'IN (SELECT id FROM branches WHERE is_active = TRUE)'
      : '= ?';
    const branchParams = owner && selectedBranchId === null ? [] : [selectedBranchId];
    const periodParams = [...branchParams, start, end];
    const comparisonPeriod = previousDateRange(start, end);
    const [[sales], [costs], [expenses], payments, products, categories, cashiers, customers, lowStock, dailySales, hourlySales, priceTiers, transactions, discountDetails, cancellations, cancellationRows, returnSummary, returns, branchComparison] = await Promise.all([
      db.execute(`SELECT COUNT(CASE WHEN status <> 'refunded' THEN 1 END) AS transactions, COALESCE(SUM(GREATEST(grand_total - cancelled_amount - refunded_amount - COALESCE(shipping_cost, 0), 0)), 0) AS revenue, COALESCE(SUM(discount), 0) AS discounts FROM transactions WHERE branch_id ${scope} AND status IN (${SALES_STATUSES_SQL}) AND transaction_date BETWEEN ? AND ?`, periodParams),
      db.execute(`SELECT COALESCE(SUM(ti.cost * (ti.quantity - ti.cancelled_qty - ti.returned_qty)), 0) AS cost_of_goods, COALESCE(SUM(ti.subtotal * (ti.quantity - ti.cancelled_qty - ti.returned_qty) / NULLIF(ti.quantity, 0) - ti.cost * (ti.quantity - ti.cancelled_qty - ti.returned_qty)), 0) AS item_profit FROM transaction_items ti JOIN transactions t ON t.id = ti.transaction_id WHERE t.branch_id ${scope} AND t.status IN (${SALES_STATUSES_SQL}) AND t.transaction_date BETWEEN ? AND ?`, periodParams),
      db.execute(`SELECT COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS amount, COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income FROM expenses WHERE branch_id ${scope} AND status = 'approved' AND expense_date BETWEEN ? AND ?`, periodParams),
      db.execute(`SELECT tp.payment_method, COUNT(DISTINCT CASE WHEN t.status <> 'refunded' THEN t.id END) AS transactions, COALESCE(SUM(tp.amount - ((t.cancelled_amount + t.refunded_amount) * tp.amount / NULLIF(t.grand_total, 0))), 0) AS amount FROM transaction_payments tp JOIN transactions t ON t.id = tp.transaction_id WHERE t.branch_id ${scope} AND t.status IN (${SALES_STATUSES_SQL}) AND t.transaction_date BETWEEN ? AND ? GROUP BY tp.payment_method ORDER BY amount DESC`, periodParams),
      db.execute(`SELECT ti.product_id, MAX(ti.product_name) AS name, ti.variant_detail, MAX(ti.product_sku) AS sku, MAX(c.name) AS category_name, COALESCE(MAX(pv.barcode), MAX(p.barcode)) AS barcode, SUM(ti.quantity - ti.cancelled_qty - ti.returned_qty) AS quantity_sold, COALESCE(SUM(ti.subtotal * (ti.quantity - ti.cancelled_qty - ti.returned_qty) / NULLIF(ti.quantity, 0) * (t.grand_total - COALESCE(t.shipping_cost, 0)) / NULLIF(t.subtotal, 0)), 0) AS revenue, COALESCE(SUM(ti.cost * (ti.quantity - ti.cancelled_qty - ti.returned_qty)), 0) AS cost_of_goods, COALESCE(SUM(ti.subtotal * (ti.quantity - ti.cancelled_qty - ti.returned_qty) / NULLIF(ti.quantity, 0) * (t.grand_total - COALESCE(t.shipping_cost, 0)) / NULLIF(t.subtotal, 0) - ti.cost * (ti.quantity - ti.cancelled_qty - ti.returned_qty)), 0) AS profit FROM transaction_items ti JOIN transactions t ON t.id = ti.transaction_id LEFT JOIN products p ON p.id = ti.product_id LEFT JOIN product_variants pv ON pv.id = ti.variant_id LEFT JOIN categories c ON c.id = p.category_id WHERE t.branch_id ${scope} AND t.status IN (${SALES_STATUSES_SQL}) AND t.transaction_date BETWEEN ? AND ? GROUP BY ti.product_id, ti.product_name, ti.product_sku, ti.variant_detail ORDER BY revenue DESC LIMIT 200`, periodParams),
      db.execute(`SELECT c.id AS category_id, c.name AS category_name, COALESCE(SUM(ti.quantity - ti.cancelled_qty - ti.returned_qty), 0) AS quantity_sold, COALESCE(SUM(ti.subtotal * (ti.quantity - ti.cancelled_qty - ti.returned_qty) / NULLIF(ti.quantity, 0) * (t.grand_total - COALESCE(t.shipping_cost, 0)) / NULLIF(t.subtotal, 0)), 0) AS revenue, COALESCE(SUM(ti.cost * (ti.quantity - ti.cancelled_qty - ti.returned_qty)), 0) AS cost_of_goods, COALESCE(SUM(ti.subtotal * (ti.quantity - ti.cancelled_qty - ti.returned_qty) / NULLIF(ti.quantity, 0) * (t.grand_total - COALESCE(t.shipping_cost, 0)) / NULLIF(t.subtotal, 0) - ti.cost * (ti.quantity - ti.cancelled_qty - ti.returned_qty)), 0) AS profit FROM transaction_items ti JOIN transactions t ON t.id = ti.transaction_id LEFT JOIN products p ON p.id = ti.product_id LEFT JOIN categories c ON c.id = p.category_id WHERE t.branch_id ${scope} AND t.status IN (${SALES_STATUSES_SQL}) AND t.transaction_date BETWEEN ? AND ? GROUP BY c.id, c.name ORDER BY revenue DESC`, periodParams),
      db.execute(`SELECT MIN(u.id) AS id, COALESCE(NULLIF(t.source_cashier, ''), u.name) AS name, MAX(u.role) AS role, CASE WHEN t.source_system = 'olsera' THEN 'olsera' ELSE NULL END AS source_system, COUNT(CASE WHEN t.status <> 'refunded' THEN 1 END) AS transactions, COALESCE(SUM(GREATEST(t.grand_total - t.cancelled_amount - t.refunded_amount - COALESCE(t.shipping_cost, 0), 0)), 0) AS revenue, COALESCE(SUM(t.discount), 0) AS discounts FROM transactions t JOIN users u ON u.id = t.user_id WHERE t.branch_id ${scope} AND t.status IN (${SALES_STATUSES_SQL}) AND t.transaction_date BETWEEN ? AND ? GROUP BY COALESCE(NULLIF(t.source_cashier, ''), u.name), CASE WHEN t.source_system = 'olsera' THEN 'olsera' ELSE NULL END ORDER BY revenue DESC`, periodParams),
      db.execute(`SELECT MIN(c.id) AS id, COALESCE(NULLIF(t.source_customer_name, ''), c.name) AS name, MAX(c.phone) AS phone, COUNT(CASE WHEN t.status <> 'refunded' THEN 1 END) AS transactions, COALESCE(SUM(GREATEST(t.grand_total - t.cancelled_amount - t.refunded_amount - COALESCE(t.shipping_cost, 0), 0)), 0) AS revenue FROM transactions t LEFT JOIN customers c ON c.id = t.customer_id WHERE t.branch_id ${scope} AND t.status IN (${SALES_STATUSES_SQL}) AND t.transaction_date BETWEEN ? AND ? AND COALESCE(NULLIF(t.source_customer_name, ''), c.name) IS NOT NULL GROUP BY COALESCE(NULLIF(t.source_customer_name, ''), c.name) ORDER BY revenue DESC LIMIT 50`, periodParams),
      db.execute(`SELECT p.id, p.name, p.sku, p.stock, p.min_stock, b.name AS branch_name FROM products p JOIN branches b ON b.id = p.branch_id WHERE p.branch_id ${scope} AND p.is_active = TRUE AND p.stock <= p.min_stock ORDER BY p.stock ASC, p.name LIMIT 100`, branchParams),
      db.execute(`SELECT DATE_FORMAT(transaction_date, '%Y-%m-%d') AS date, COUNT(CASE WHEN status <> 'refunded' THEN 1 END) AS transactions, COALESCE(SUM(GREATEST(grand_total - cancelled_amount - refunded_amount - COALESCE(shipping_cost, 0), 0)), 0) AS revenue FROM transactions WHERE branch_id ${scope} AND status IN (${SALES_STATUSES_SQL}) AND transaction_date BETWEEN ? AND ? GROUP BY transaction_date ORDER BY date`, periodParams),
      db.execute(`SELECT DATE_FORMAT(CONVERT_TZ(created_at, @@session.time_zone, '+07:00'), '%H:00') AS hour, COUNT(CASE WHEN status <> 'refunded' THEN 1 END) AS transactions, COALESCE(SUM(GREATEST(grand_total - cancelled_amount - refunded_amount - COALESCE(shipping_cost, 0), 0)), 0) AS revenue FROM transactions WHERE branch_id ${scope} AND status IN (${SALES_STATUSES_SQL}) AND transaction_date BETWEEN ? AND ? GROUP BY hour ORDER BY hour`, periodParams),
      db.execute(`SELECT t.price_tier, COUNT(DISTINCT CASE WHEN t.status <> 'refunded' THEN t.id END) AS transactions,
        COALESCE(SUM(ti.quantity - ti.cancelled_qty - ti.returned_qty), 0) AS products_sold,
        COALESCE(SUM(ti.subtotal * (ti.quantity - ti.cancelled_qty - ti.returned_qty) / NULLIF(ti.quantity, 0) * (t.grand_total - COALESCE(t.shipping_cost, 0)) / NULLIF(t.subtotal, 0)), 0) AS revenue,
        COALESCE(SUM(ti.cost * (ti.quantity - ti.cancelled_qty - ti.returned_qty)), 0) AS cost_of_goods,
        COALESCE(SUM(ti.subtotal * (ti.quantity - ti.cancelled_qty - ti.returned_qty) / NULLIF(ti.quantity, 0) * (t.grand_total - COALESCE(t.shipping_cost, 0)) / NULLIF(t.subtotal, 0) - ti.cost * (ti.quantity - ti.cancelled_qty - ti.returned_qty)), 0) AS profit
        FROM transactions t JOIN transaction_items ti ON ti.transaction_id = t.id
        WHERE t.branch_id ${scope} AND t.status IN (${SALES_STATUSES_SQL}) AND t.transaction_date BETWEEN ? AND ?
        GROUP BY t.price_tier`, periodParams),
      db.execute(`SELECT t.id, t.invoice_no, t.offline_invoice_no, t.source_system, t.grand_total, t.cancelled_amount, t.refunded_amount, COALESCE(t.shipping_cost, 0) AS shipping_cost, t.discount, t.status, t.payment_method, t.price_tier, t.created_at, DATE_FORMAT(t.transaction_date, '%Y-%m-%d') AS transaction_date, COALESCE(NULLIF(t.source_cashier, ''), u.name) AS cashier, b.name AS branch_name FROM transactions t JOIN users u ON u.id = t.user_id JOIN branches b ON b.id = t.branch_id WHERE t.branch_id ${scope} AND t.transaction_date BETWEEN ? AND ? ORDER BY t.transaction_date DESC, t.created_at DESC LIMIT 200`, periodParams),
      db.execute(`SELECT COALESCE(SUM(t.discount), 0) AS transaction_discount, COALESCE((SELECT SUM(ti.discount * (ti.quantity - ti.cancelled_qty - ti.returned_qty) / NULLIF(ti.quantity, 0)) FROM transaction_items ti JOIN transactions tx ON tx.id = ti.transaction_id WHERE tx.branch_id ${scope} AND tx.status IN (${SALES_STATUSES_SQL}) AND tx.transaction_date BETWEEN ? AND ?), 0) AS item_discount FROM transactions t WHERE t.branch_id ${scope} AND t.status IN (${SALES_STATUSES_SQL}) AND t.transaction_date BETWEEN ? AND ?`, [...periodParams, ...periodParams]),
      db.execute(`SELECT COUNT(*) AS transactions, COALESCE(SUM(cancelled_amount), 0) AS amount FROM transactions WHERE branch_id ${scope} AND transaction_date BETWEEN ? AND ? AND cancelled_amount > 0`, periodParams),
      db.execute(`SELECT t.id, t.invoice_no, t.cancelled_amount, t.cancel_reason, t.status, t.created_at, DATE_FORMAT(t.transaction_date, '%Y-%m-%d') AS transaction_date, COALESCE(NULLIF(t.source_cashier, ''), u.name) AS cashier, COALESCE(items.cancelled_qty, 0) AS cancelled_qty FROM transactions t JOIN users u ON u.id = t.user_id LEFT JOIN (SELECT ti.transaction_id, SUM(ti.cancelled_qty) AS cancelled_qty FROM transaction_items ti JOIN transactions t2 ON t2.id = ti.transaction_id WHERE t2.branch_id ${scope} AND t2.transaction_date BETWEEN ? AND ? AND t2.cancelled_amount > 0 GROUP BY ti.transaction_id) items ON items.transaction_id = t.id WHERE t.branch_id ${scope} AND t.transaction_date BETWEEN ? AND ? AND t.cancelled_amount > 0 ORDER BY t.transaction_date DESC, t.created_at DESC LIMIT 200`, [...periodParams, ...periodParams]),
      db.execute(`SELECT return_rows.status, COUNT(*) AS returns_count, COALESCE(SUM(CASE WHEN return_rows.status = 'approved' THEN return_rows.refund_amount ELSE 0 END), 0) AS refund_amount, COALESCE(SUM(return_rows.quantity_returned), 0) AS quantity_returned FROM (SELECT r.status, r.refund_amount, COALESCE(items.quantity_returned, 0) AS quantity_returned FROM returns r LEFT JOIN (SELECT ri.return_id, SUM(ri.quantity) AS quantity_returned FROM return_items ri JOIN returns r2 ON r2.id = ri.return_id WHERE r2.branch_id ${scope} AND DATE(CONVERT_TZ(r2.created_at, @@session.time_zone, '+07:00')) BETWEEN ? AND ? GROUP BY ri.return_id) items ON items.return_id = r.id WHERE r.branch_id ${scope} AND DATE(CONVERT_TZ(r.created_at, @@session.time_zone, '+07:00')) BETWEEN ? AND ? UNION ALL SELECT 'approved' AS status, -t.grand_total AS refund_amount, COALESCE(SUM(-ti.quantity), 0) AS quantity_returned FROM transactions t LEFT JOIN transaction_items ti ON ti.transaction_id = t.id WHERE t.branch_id ${scope} AND t.source_system = 'olsera' AND t.grand_total < 0 AND t.transaction_date BETWEEN ? AND ? GROUP BY t.id, t.grand_total) return_rows GROUP BY return_rows.status ORDER BY return_rows.status`, [...periodParams, ...periodParams, ...periodParams]),
      db.execute(`SELECT return_rows.id, return_rows.return_no, return_rows.refund_amount, return_rows.reason, return_rows.status, return_rows.created_at, return_rows.invoice_no, return_rows.created_by_name, return_rows.quantity_returned FROM (SELECT r.id, r.return_no, r.refund_amount, r.reason, r.status, r.created_at, t.invoice_no, u.name AS created_by_name, COALESCE(items.quantity_returned, 0) AS quantity_returned FROM returns r JOIN transactions t ON t.id = r.transaction_id JOIN users u ON u.id = r.created_by LEFT JOIN (SELECT ri.return_id, SUM(ri.quantity) AS quantity_returned FROM return_items ri JOIN returns r2 ON r2.id = ri.return_id WHERE r2.branch_id ${scope} AND DATE(CONVERT_TZ(r2.created_at, @@session.time_zone, '+07:00')) BETWEEN ? AND ? GROUP BY ri.return_id) items ON items.return_id = r.id WHERE r.branch_id ${scope} AND DATE(CONVERT_TZ(r.created_at, @@session.time_zone, '+07:00')) BETWEEN ? AND ? UNION ALL SELECT t.id, t.source_order_no AS return_no, -t.grand_total AS refund_amount, 'Retur impor Olsera' AS reason, 'approved' AS status, t.created_at, t.invoice_no, COALESCE(NULLIF(t.source_cashier, ''), u.name) AS created_by_name, COALESCE(SUM(-ti.quantity), 0) AS quantity_returned FROM transactions t JOIN users u ON u.id = t.user_id LEFT JOIN transaction_items ti ON ti.transaction_id = t.id WHERE t.branch_id ${scope} AND t.source_system = 'olsera' AND t.grand_total < 0 AND t.transaction_date BETWEEN ? AND ? GROUP BY t.id, t.source_order_no, t.invoice_no, t.grand_total, t.created_at, t.source_cashier, u.name) return_rows ORDER BY return_rows.created_at DESC LIMIT 200`, [...periodParams, ...periodParams, ...periodParams]),
      owner && selectedBranchId === null
        ? db.execute(`SELECT b.id AS branch_id, b.name AS branch_name, COALESCE(s.transactions, 0) AS transactions, COALESCE(s.revenue, 0) AS revenue, COALESCE(c.cost_of_goods, 0) AS cost_of_goods, COALESCE(f.expenses, 0) AS expenses, COALESCE(f.income, 0) AS income FROM branches b LEFT JOIN (SELECT branch_id, COUNT(CASE WHEN status <> 'refunded' THEN 1 END) AS transactions, SUM(GREATEST(grand_total - cancelled_amount - refunded_amount - COALESCE(shipping_cost, 0), 0)) AS revenue FROM transactions WHERE status IN (${SALES_STATUSES_SQL}) AND transaction_date BETWEEN ? AND ? GROUP BY branch_id) s ON s.branch_id = b.id LEFT JOIN (SELECT t.branch_id, SUM(ti.cost * (ti.quantity - ti.cancelled_qty - ti.returned_qty)) AS cost_of_goods FROM transactions t JOIN transaction_items ti ON ti.transaction_id = t.id WHERE t.status IN (${SALES_STATUSES_SQL}) AND t.transaction_date BETWEEN ? AND ? GROUP BY t.branch_id) c ON c.branch_id = b.id LEFT JOIN (SELECT branch_id, SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END) AS expenses, SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END) AS income FROM expenses WHERE status = 'approved' AND expense_date BETWEEN ? AND ? GROUP BY branch_id) f ON f.branch_id = b.id WHERE b.is_active = TRUE AND b.type = 'toko' ORDER BY revenue DESC`, [start, end, start, end, start, end])
        : Promise.resolve([[]]),
    ]);
    const [[dailyFinance], [dailyReturns], [salesSources]] = await Promise.all([
      db.execute(`SELECT DATE_FORMAT(expense_date, '%Y-%m-%d') AS date, COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expense_amount, COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income_amount FROM expenses WHERE branch_id ${scope} AND status = 'approved' AND expense_date BETWEEN ? AND ? GROUP BY expense_date ORDER BY expense_date`, periodParams),
      db.execute(`SELECT DATE_FORMAT(CONVERT_TZ(created_at, @@session.time_zone, '+07:00'), '%Y-%m-%d') AS date, COALESCE(SUM(refund_amount), 0) AS amount, COUNT(*) AS count FROM returns WHERE branch_id ${scope} AND status = 'approved' AND DATE(CONVERT_TZ(created_at, @@session.time_zone, '+07:00')) BETWEEN ? AND ? GROUP BY date ORDER BY date`, periodParams),
      db.execute(`SELECT CASE WHEN source_system = 'olsera' THEN 'Olsera' ELSE 'POS' END AS name, COUNT(CASE WHEN status <> 'refunded' THEN 1 END) AS transactions, COALESCE(SUM(GREATEST(grand_total - cancelled_amount - refunded_amount - COALESCE(shipping_cost, 0), 0)), 0) AS revenue FROM transactions WHERE branch_id ${scope} AND status IN (${SALES_STATUSES_SQL}) AND transaction_date BETWEEN ? AND ? GROUP BY CASE WHEN source_system = 'olsera' THEN 'Olsera' ELSE 'POS' END ORDER BY revenue DESC`, periodParams),
    ]);
    const dailyExpenses = dailyFinance.filter((r) => Number(r.expense_amount) > 0).map((r) => ({ date: r.date, amount: r.expense_amount }));
    const dailyIncome = dailyFinance.filter((r) => Number(r.income_amount) > 0).map((r) => ({ date: r.date, amount: r.income_amount }));
    const comparisonParams = [...branchParams, comparisonPeriod.start, comparisonPeriod.end];
    const [[comparisonSales], [comparisonCosts], [comparisonFinance], [comparisonProducts]] = await Promise.all([
      db.execute(`SELECT COUNT(CASE WHEN status <> 'refunded' THEN 1 END) AS transactions, COALESCE(SUM(GREATEST(grand_total - cancelled_amount - refunded_amount - COALESCE(shipping_cost, 0), 0)), 0) AS gross_sales FROM transactions WHERE branch_id ${scope} AND status IN (${SALES_STATUSES_SQL}) AND transaction_date BETWEEN ? AND ?`, comparisonParams),
      db.execute(`SELECT COALESCE(SUM(ti.cost * (ti.quantity - ti.cancelled_qty - ti.returned_qty)), 0) AS cost_of_goods FROM transaction_items ti JOIN transactions t ON t.id = ti.transaction_id WHERE t.branch_id ${scope} AND t.status IN (${SALES_STATUSES_SQL}) AND t.transaction_date BETWEEN ? AND ?`, comparisonParams),
      db.execute(`SELECT COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expenses, COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income FROM expenses WHERE branch_id ${scope} AND status = 'approved' AND expense_date BETWEEN ? AND ?`, comparisonParams),
      db.execute(`SELECT COALESCE(SUM(ti.quantity - ti.cancelled_qty - ti.returned_qty), 0) AS products_sold FROM transaction_items ti JOIN transactions t ON t.id = ti.transaction_id WHERE t.branch_id ${scope} AND t.status IN (${SALES_STATUSES_SQL}) AND t.transaction_date BETWEEN ? AND ?`, comparisonParams),
    ]);
    const revenue = money(Number(sales[0].revenue) + Number(expenses[0].income));
    const costOfGoods = Number(costs[0].cost_of_goods);
    const approvedExpenses = Number(expenses[0].amount);
    const income = Number(expenses[0].income);
    const grossSales = Number(sales[0].revenue);
    const grossProfit = revenue - costOfGoods;
    const profitMarginPercent = grossSales > 0 ? money(grossProfit * 100 / grossSales) : 0;
    const discounts = money(Number(discountDetails[0][0].transaction_discount) + Number(discountDetails[0][0].item_discount));
    const comparisonGrossSales = Number(comparisonSales[0]?.gross_sales || 0);
    const comparisonIncome = Number(comparisonFinance[0]?.income || 0);
    const comparisonExpenses = Number(comparisonFinance[0]?.expenses || 0);
    const comparisonRevenue = money(comparisonGrossSales + comparisonIncome);
    const comparisonCostOfGoods = Number(comparisonCosts[0]?.cost_of_goods || 0);
    const comparisonGrossProfit = comparisonRevenue - comparisonCostOfGoods;
    const comparisonNetProfit = money(comparisonRevenue - comparisonCostOfGoods - comparisonExpenses);
    const branchRows = branchComparison[0].map((row) => ({
      ...row,
      net_profit: money(Number(row.revenue) + Number(row.income) - Number(row.cost_of_goods) - Number(row.expenses)),
    }));
    const branchName = owner && selectedBranchId === null
      ? 'Semua Toko/Gudang'
      : (await db.execute('SELECT name FROM branches WHERE id=? AND is_active = TRUE', [selectedBranchId]))[0][0]?.name || '';
    const approvedReturns = returnSummary[0].filter((row) => row.status === 'approved');
    const returnCount = approvedReturns.reduce((total, row) => total + Number(row.returns_count || 0), 0);
    const refundAmount = approvedReturns.reduce((total, row) => total + Number(row.refund_amount || 0), 0);
    const productsSold = priceTiers[0].reduce((total, row) => total + Number(row.products_sold || 0), 0);
    const salesSourceTotal = salesSources.reduce((total, row) => total + Number(row.revenue || 0), 0);
    const normalizedSalesSources = salesSources.map((row) => ({
      ...row,
      share: salesSourceTotal > 0 ? money(Number(row.revenue || 0) * 100 / salesSourceTotal) : 0,
    }));
    const summary = {
      transactions: sales[0].transactions,
      revenue,
      gross_sales: grossSales,
      discounts,
      transaction_discounts: Number(discountDetails[0][0].transaction_discount),
      item_discounts: Number(discountDetails[0][0].item_discount),
      cost_of_goods: costOfGoods,
      gross_profit: grossProfit,
      profit_margin_percent: profitMarginPercent,
      expenses: approvedExpenses,
      income,
      net_profit: money(revenue - costOfGoods - approvedExpenses),
      products_sold: productsSold,
      cancelled_transactions: Number(cancellations[0][0].transactions),
      cancelled_amount: Number(cancellations[0][0].amount),
      returns: returnCount,
      return_count: returnCount,
      returned_quantity: approvedReturns.reduce((total, row) => total + Number(row.quantity_returned || 0), 0),
      refund_amount: refundAmount,
      return_amount: refundAmount,
    };
    const previousSummary = {
      transactions: Number(comparisonSales[0]?.transactions || 0),
      revenue: comparisonRevenue,
      gross_sales: comparisonGrossSales,
      cost_of_goods: comparisonCostOfGoods,
      gross_profit: comparisonGrossProfit,
      profit_margin_percent: comparisonGrossSales > 0
        ? money(comparisonGrossProfit * 100 / comparisonGrossSales)
        : 0,
      expenses: comparisonExpenses,
      income: comparisonIncome,
      net_profit: comparisonNetProfit,
      products_sold: Number(comparisonProducts[0]?.products_sold || 0),
    };
    if (!owner) {
      delete summary.profit_margin_percent;
      delete summary.net_profit;
      delete previousSummary.profit_margin_percent;
      delete previousSummary.net_profit;
    }
    res.json({ success: true, data: {
      start, end, branch_id: owner && selectedBranchId === null ? 'all' : selectedBranchId, branch_name: branchName,
      summary,
      comparison_period: comparisonPeriod,
      previous_summary: previousSummary,
      payment_methods: payments[0], products: products[0], categories: categories[0], cashiers: cashiers[0], customers: customers[0], low_stock: lowStock[0], daily_sales: dailySales[0], daily_expenses: dailyExpenses, daily_income: dailyIncome, daily_returns: dailyReturns, sales_sources: normalizedSalesSources, hourly_sales: hourlySales[0], price_tiers: priceTiers[0], transactions: transactions[0], cancellations: cancellationRows[0], return_summary: returnSummary[0], returns: returns[0], branch_comparison: branchRows
    } });
  } catch (error) { next(error); }
});

router.get('/insights', async (req, res, next) => {
  try {
    const { start, end } = dateRange(req.query);
    const today = localDateString();
    const view = String(req.query.view || '');
    if (!['inventory', 'channels', 'customers', 'suppliers'].includes(view)) {
      return res.status(400).json({ success: false, message: 'Jenis laporan tidak valid.' });
    }

    const owner = req.user.role === 'owner';
    const selectedBranchId = owner ? parseOwnerBranchId(req.query.branch_id) : Number(req.user.branch_id);
    if (owner && selectedBranchId !== null) {
      const [activeBranches] = await db.execute('SELECT id FROM branches WHERE id = ? AND is_active = TRUE LIMIT 1', [selectedBranchId]);
      if (!activeBranches.length) return res.status(404).json({ success: false, message: 'Toko tidak ditemukan atau sudah tidak aktif.' });
    }
    const scope = owner && selectedBranchId === null
      ? 'IN (SELECT id FROM branches WHERE is_active = TRUE)'
      : '= ?';
    const branchParams = owner && selectedBranchId === null ? [] : [selectedBranchId];
    const branch_id = owner && selectedBranchId === null ? 'all' : selectedBranchId;
    const numeric = (value) => Number(value || 0);

    let data;
    if (view === 'inventory') {
      const thirtyDayStart = shiftBusinessDate(end, -29);
      const windowStart = thirtyDayStart < start ? thirtyDayStart : start;
      const saleableStockSql = `
        SELECT w.branch_id, ws.product_id,
               SUM(GREATEST(COALESCE(ws.quantity, 0), 0)) AS saleable_units,
               SUM(GREATEST(COALESCE(ws.reserved_quantity, 0), 0)) AS reserved_units,
               SUM(GREATEST(COALESCE(ws.quantity, 0) - COALESCE(ws.reserved_quantity, 0), 0)) AS available_units
        FROM warehouse_stocks ws JOIN warehouses w ON w.id = ws.warehouse_id
        WHERE ws.variant_id IS NULL AND w.is_active = TRUE AND COALESCE(w.type, 'utama') <> 'reject'
          AND w.branch_id ${scope}
        GROUP BY w.branch_id, ws.product_id`;
      const [[summaryRows], [slowRows], [products], [slowProducts]] = await Promise.all([
        db.execute(
          `SELECT COUNT(*) AS products,
                  COALESCE(SUM(COALESCE(stock_balance.saleable_units, 0)), 0) AS units_on_hand,
                  COALESCE(SUM(COALESCE(stock_balance.saleable_units, 0) * GREATEST(COALESCE(p.cost, 0), 0)), 0) AS stock_value,
                  COALESCE(SUM(COALESCE(stock_balance.available_units, 0)), 0) AS available_units,
                  COALESCE(SUM(COALESCE(stock_balance.reserved_units, 0)), 0) AS reserved_units,
                  COALESCE(SUM(CASE WHEN COALESCE(stock_balance.available_units, 0) <= p.min_stock THEN 1 ELSE 0 END), 0) AS low_stock_products,
                  COALESCE(SUM(CASE WHEN COALESCE(stock_balance.available_units, 0) <= 0 THEN 1 ELSE 0 END), 0) AS empty_products
           FROM products p LEFT JOIN (${saleableStockSql}) stock_balance
             ON stock_balance.branch_id = p.branch_id AND stock_balance.product_id = p.id
           WHERE p.branch_id ${scope} AND p.is_active = TRUE`,
          [...branchParams, ...branchParams]
        ),
        db.execute(
          `SELECT COUNT(*) AS slow_products,
                  COALESCE(SUM(COALESCE(stock_balance.saleable_units, 0) * GREATEST(COALESCE(p.cost, 0), 0)), 0) AS slow_stock_value
           FROM products p LEFT JOIN (
             SELECT t.branch_id, ti.product_id, MAX(t.transaction_date) AS last_sale_date
             FROM transactions t JOIN transaction_items ti ON ti.transaction_id = t.id
             WHERE t.status IN (${SALES_STATUSES_SQL}) AND GREATEST(ti.quantity - ti.cancelled_qty - ti.returned_qty, 0) > 0
               AND t.transaction_date <= ? AND t.branch_id ${scope}
             GROUP BY t.branch_id, ti.product_id
           ) last_sale ON last_sale.branch_id = p.branch_id AND last_sale.product_id = p.id
           LEFT JOIN (${saleableStockSql}) stock_balance
             ON stock_balance.branch_id = p.branch_id AND stock_balance.product_id = p.id
           WHERE p.branch_id ${scope} AND p.is_active = TRUE AND COALESCE(stock_balance.saleable_units, 0) > 0
             AND (last_sale.last_sale_date IS NULL OR last_sale.last_sale_date <= DATE_SUB(?, INTERVAL 60 DAY))`,
          [end, ...branchParams, ...branchParams, ...branchParams, end]
        ),
        db.execute(
          `SELECT p.id, p.name, p.sku, COALESCE(c.name, 'Tanpa kategori') AS category_name,
                  p.stock AS total_stock, COALESCE(stock_balance.saleable_units, 0) AS stock,
                  p.min_stock, COALESCE(p.cost, 0) AS unit_cost,
                  COALESCE(stock_balance.reserved_units, 0) AS reserved_units,
                  COALESCE(stock_balance.available_units, 0) AS available_stock,
                  COALESCE(sold.units_period, 0) AS units_sold,
                  COALESCE(sold.units_30d, 0) AS units_sold_30d,
                  COALESCE(open_po.pending_units, 0) AS incoming_units,
                  GREATEST(ROUND(COALESCE(sold.units_30d, 0) - COALESCE(stock_balance.available_units, 0) - COALESCE(open_po.pending_units, 0)), 0) AS suggested_reorder,
                  last_sale.last_sale_date,
                  DATEDIFF(?, last_sale.last_sale_date) AS days_since_last_sale
           FROM products p LEFT JOIN categories c ON c.id = p.category_id
           LEFT JOIN (
             SELECT t.branch_id, ti.product_id,
                    SUM(CASE WHEN t.transaction_date BETWEEN ? AND ? THEN GREATEST(ti.quantity - ti.cancelled_qty - ti.returned_qty, 0) ELSE 0 END) AS units_period,
                    SUM(CASE WHEN t.transaction_date BETWEEN DATE_SUB(?, INTERVAL 29 DAY) AND ? THEN GREATEST(ti.quantity - ti.cancelled_qty - ti.returned_qty, 0) ELSE 0 END) AS units_30d
             FROM transactions t JOIN transaction_items ti ON ti.transaction_id = t.id
             WHERE t.status IN (${SALES_STATUSES_SQL}) AND t.branch_id ${scope} AND t.transaction_date BETWEEN ? AND ?
             GROUP BY t.branch_id, ti.product_id
           ) sold ON sold.branch_id = p.branch_id AND sold.product_id = p.id
           LEFT JOIN (
             SELECT t.branch_id, ti.product_id, MAX(t.transaction_date) AS last_sale_date
             FROM transactions t JOIN transaction_items ti ON ti.transaction_id = t.id
             WHERE t.status IN (${SALES_STATUSES_SQL}) AND GREATEST(ti.quantity - ti.cancelled_qty - ti.returned_qty, 0) > 0
               AND t.branch_id ${scope} AND t.transaction_date <= ?
             GROUP BY t.branch_id, ti.product_id
           ) last_sale ON last_sale.branch_id = p.branch_id AND last_sale.product_id = p.id
           LEFT JOIN (
             SELECT po.branch_id, poi.product_id, SUM(GREATEST(poi.quantity - poi.received_qty, 0)) AS pending_units
             FROM purchase_orders po JOIN purchase_order_items poi ON poi.po_id = po.id
             WHERE po.status IN ('approved', 'ordered', 'received') AND po.branch_id ${scope}
             GROUP BY po.branch_id, poi.product_id
           ) open_po ON open_po.branch_id = p.branch_id AND open_po.product_id = p.id
           LEFT JOIN (${saleableStockSql}) stock_balance
             ON stock_balance.branch_id = p.branch_id AND stock_balance.product_id = p.id
           WHERE p.branch_id ${scope} AND p.is_active = TRUE
           ORDER BY suggested_reorder DESC,
             (COALESCE(stock_balance.available_units, 0) <= p.min_stock) DESC,
             units_sold DESC, p.name ASC LIMIT 200`,
          [end, start, end, end, end, ...branchParams, windowStart, end, ...branchParams, end, ...branchParams, ...branchParams, ...branchParams]
        ),
        db.execute(
          `SELECT p.id, p.name, p.sku, p.stock AS total_stock,
                  COALESCE(stock_balance.saleable_units, 0) AS stock, p.min_stock,
                  COALESCE(p.cost, 0) AS unit_cost,
                  DATE_FORMAT(last_sale.last_sale_date, '%Y-%m-%d') AS last_sale_date,
                  DATEDIFF(?, last_sale.last_sale_date) AS days_since_last_sale
           FROM products p LEFT JOIN (
             SELECT t.branch_id, ti.product_id, MAX(t.transaction_date) AS last_sale_date
             FROM transactions t JOIN transaction_items ti ON ti.transaction_id = t.id
             WHERE t.status IN (${SALES_STATUSES_SQL}) AND GREATEST(ti.quantity - ti.cancelled_qty - ti.returned_qty, 0) > 0
               AND t.transaction_date <= ? AND t.branch_id ${scope}
             GROUP BY t.branch_id, ti.product_id
           ) last_sale ON last_sale.branch_id = p.branch_id AND last_sale.product_id = p.id
           LEFT JOIN (${saleableStockSql}) stock_balance
             ON stock_balance.branch_id = p.branch_id AND stock_balance.product_id = p.id
           WHERE p.branch_id ${scope} AND p.is_active = TRUE AND COALESCE(stock_balance.saleable_units, 0) > 0
             AND (last_sale.last_sale_date IS NULL OR DATEDIFF(?, last_sale.last_sale_date) >= 60)
           ORDER BY days_since_last_sale DESC, stock_balance.saleable_units DESC, p.name ASC LIMIT 200`,
          [end, end, ...branchParams, ...branchParams, ...branchParams, end]
        ),
      ]);
      data = {
        summary: {
          products: numeric(summaryRows[0].products),
          units_on_hand: numeric(summaryRows[0].units_on_hand),
          available_units: numeric(summaryRows[0].available_units),
          reserved_units: numeric(summaryRows[0].reserved_units),
          stock_value: numeric(summaryRows[0].stock_value),
          low_stock_products: numeric(summaryRows[0].low_stock_products),
          empty_products: numeric(summaryRows[0].empty_products),
          slow_products: numeric(slowRows[0].slow_products),
          slow_stock_value: numeric(slowRows[0].slow_stock_value),
        },
        products: products.map((row) => ({
          ...row,
          total_stock: numeric(row.total_stock),
          stock: numeric(row.stock),
          min_stock: numeric(row.min_stock),
          unit_cost: numeric(row.unit_cost),
          reserved_units: numeric(row.reserved_units),
          available_stock: numeric(row.available_stock),
          units_sold: numeric(row.units_sold),
          units_sold_30d: numeric(row.units_sold_30d),
          incoming_units: numeric(row.incoming_units),
          suggested_reorder: numeric(row.suggested_reorder),
          days_since_last_sale: row.days_since_last_sale == null ? null : numeric(row.days_since_last_sale),
        })),
        slow_products: slowProducts.map((row) => ({
          ...row,
          total_stock: numeric(row.total_stock),
          stock: numeric(row.stock),
          min_stock: numeric(row.min_stock),
          unit_cost: numeric(row.unit_cost),
          days_since_last_sale: row.days_since_last_sale == null ? null : numeric(row.days_since_last_sale),
        })),
        note: 'Nilai stok memakai biaya produk saat ini dan jumlah barang di gudang aktif non-reject. Stok tersedia mengurangi cadangan reseller. Saran restok memakai penjualan 30 hari sampai akhir periode dikurangi stok tersedia dan PO terbuka; angka ini merupakan perkiraan.'
      };
    } else if (view === 'channels') {
      const [channels] = await db.execute(
        `SELECT COALESCE(NULLIF(TRIM(sc.name), ''), NULLIF(TRIM(sm.channel), ''), 'Lainnya') AS channel_name,
                COUNT(DISTINCT COALESCE(NULLIF(sm.batch_number, ''), CONCAT('mutation-', sm.id))) AS batches,
                COUNT(DISTINCT sm.product_id) AS products,
                COALESCE(SUM(ABS(sm.qty)), 0) AS units
         FROM stock_mutations sm LEFT JOIN sales_channels sc
           ON CONVERT(LOWER(REPLACE(TRIM(sm.channel), ' ', '_')) USING utf8mb4) COLLATE utf8mb4_unicode_ci = sc.value
         WHERE sm.branch_id ${scope} AND sm.type = 'adjustment' AND sm.reference_type = 'manual_outgoing' AND sm.qty < 0
           AND DATE(CONVERT_TZ(sm.created_at, @@session.time_zone, '+07:00')) BETWEEN ? AND ?
         GROUP BY channel_name ORDER BY units DESC, channel_name ASC`,
        [...branchParams, start, end]
      );
      data = {
        summary: {
          channels: channels.length,
          units: channels.reduce((sum, row) => sum + numeric(row.units), 0),
          batches: channels.reduce((sum, row) => sum + numeric(row.batches), 0),
        },
        channels: channels.map((row) => ({ ...row, batches: numeric(row.batches), products: numeric(row.products), units: numeric(row.units) })),
        note: 'Laporan ini menghitung jumlah barang keluar yang dicatat lewat mutasi stok per kanal. Nilai omzet dan laba tidak tersedia untuk catatan tersebut.'
      };
    } else if (view === 'customers') {
      const [customerRows] = await db.execute(
        `WITH customer_stats AS (
           SELECT t.customer_id, MIN(t.transaction_date) AS first_purchase,
                  MAX(t.transaction_date) AS last_purchase,
                  SUM(CASE WHEN t.transaction_date BETWEEN ? AND ? THEN 1 ELSE 0 END) AS period_transactions,
                  SUM(CASE WHEN t.transaction_date BETWEEN ? AND ? THEN GREATEST(t.grand_total - t.cancelled_amount - t.refunded_amount - COALESCE(t.shipping_cost, 0), 0) ELSE 0 END) AS period_revenue,
                  SUM(CASE WHEN t.transaction_date < ? THEN 1 ELSE 0 END) AS prior_transactions
           FROM transactions t
           WHERE t.customer_id IS NOT NULL AND t.status IN (${SALES_STATUSES_SQL}) AND t.transaction_date <= ? AND t.branch_id ${scope}
           GROUP BY t.customer_id
         )
         SELECT c.id AS customer_id, c.name, c.phone, s.period_transactions AS transactions,
                s.period_revenue AS revenue, s.first_purchase, s.last_purchase,
                s.prior_transactions,
                CASE WHEN s.first_purchase BETWEEN ? AND ? THEN 1 ELSE 0 END AS is_new,
                CASE WHEN s.period_transactions = 0 AND s.last_purchase < DATE_SUB(?, INTERVAL 90 DAY) THEN 1 ELSE 0 END AS is_lapsed
         FROM customer_stats s JOIN customers c ON c.id = s.customer_id`,
        [start, end, start, end, start, end, ...branchParams, start, end, end]
      );
      let activeCustomers = 0;
      let newCustomers = 0;
      let repeatCustomers = 0;
      let lapsedCustomers = 0;
      let customerRevenue = 0;
      const activeList = [];
      for (const row of customerRows) {
        const periodTx = numeric(row.transactions);
        if (periodTx > 0) {
          activeCustomers += 1;
          if (numeric(row.is_new)) newCustomers += 1;
          if (numeric(row.prior_transactions) > 0) repeatCustomers += 1;
          customerRevenue += numeric(row.revenue);
          activeList.push({
            customer_id: row.customer_id,
            name: row.name,
            phone: row.phone,
            transactions: periodTx,
            revenue: numeric(row.revenue),
            first_purchase: row.first_purchase,
            last_purchase: row.last_purchase,
            is_new: Boolean(row.is_new),
          });
        } else if (numeric(row.is_lapsed)) {
          lapsedCustomers += 1;
        }
      }
      activeList.sort((a, b) => (b.revenue - a.revenue) || (b.transactions - a.transactions) || String(a.name || '').localeCompare(String(b.name || '')));
      data = {
        summary: {
          active_customers: activeCustomers,
          new_customers: newCustomers,
          repeat_customers: repeatCustomers,
          lapsed_customers: lapsedCustomers,
          customer_revenue: customerRevenue,
        },
        customers: activeList.slice(0, 100),
        note: 'Pelanggan baru dihitung dari transaksi valid pertama dalam cakupan toko. Pelanggan tanpa ID tidak masuk ke hitungan pelanggan berulang.'
      };
    } else {
      const openStatuses = "'pending_approval','approved','ordered','received'";
      const orderWhere = `((po.order_date BETWEEN ? AND ?) OR (po.expected_date < ? AND po.status IN (${openStatuses}) AND COALESCE(items.pending_units, 0) > 0)) AND po.status NOT IN ('draft','cancelled') AND po.branch_id ${scope}`;
      const [summaryRows] = await db.execute(
        `SELECT COUNT(DISTINCT po.id) AS orders,
                COUNT(DISTINCT CASE WHEN po.status IN (${openStatuses}) AND COALESCE(items.pending_units, 0) > 0 THEN po.id END) AS open_orders,
                COUNT(DISTINCT CASE WHEN po.expected_date < ? AND po.status IN (${openStatuses}) AND COALESCE(items.pending_units, 0) > 0 THEN po.id END) AS overdue_orders,
                COALESCE(SUM(po.total_amount), 0) AS order_value,
                COALESCE(SUM(items.pending_value), 0) AS pending_value,
                AVG(CASE WHEN po.received_at IS NOT NULL THEN DATEDIFF(DATE(po.received_at), po.order_date) END) AS avg_first_receipt_days
         FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id
         LEFT JOIN (SELECT po_id, SUM(GREATEST(quantity - received_qty, 0)) AS pending_units,
                           SUM(GREATEST(quantity - received_qty, 0) * unit_cost) AS pending_value
                    FROM purchase_order_items GROUP BY po_id) items ON items.po_id = po.id
         WHERE ${orderWhere}`,
        [today, start, end, today, ...branchParams]
      );
      const [suppliers] = await db.execute(
        `SELECT s.id AS supplier_id, s.name AS supplier_name, COUNT(DISTINCT po.id) AS orders,
                COALESCE(SUM(po.total_amount), 0) AS order_value,
                COALESCE(SUM(items.pending_units), 0) AS pending_units,
                COALESCE(SUM(items.pending_value), 0) AS pending_value,
                COUNT(DISTINCT CASE WHEN po.expected_date < ? AND po.status IN (${openStatuses}) AND COALESCE(items.pending_units, 0) > 0 THEN po.id END) AS overdue_orders,
                AVG(CASE WHEN po.received_at IS NOT NULL THEN DATEDIFF(DATE(po.received_at), po.order_date) END) AS avg_first_receipt_days
         FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id
         LEFT JOIN (SELECT po_id, SUM(GREATEST(quantity - received_qty, 0)) AS pending_units,
                           SUM(GREATEST(quantity - received_qty, 0) * unit_cost) AS pending_value
                    FROM purchase_order_items GROUP BY po_id) items ON items.po_id = po.id
         WHERE ${orderWhere}
         GROUP BY s.id, s.name ORDER BY overdue_orders DESC, pending_value DESC, order_value DESC LIMIT 100`,
        [today, start, end, today, ...branchParams]
      );
      const [orders] = await db.execute(
        `SELECT po.id, po.po_number, s.name AS supplier_name, po.order_date, po.expected_date, po.received_at,
                po.status, po.total_amount,
                COALESCE(items.ordered_units, 0) AS ordered_units,
                COALESCE(items.received_units, 0) AS received_units,
                COALESCE(items.pending_units, 0) AS pending_units,
                COALESCE(items.pending_value, 0) AS pending_value,
                DATEDIFF(DATE(po.received_at), po.order_date) AS first_receipt_days,
                CASE WHEN po.expected_date < ? AND po.status IN (${openStatuses}) AND COALESCE(items.pending_units, 0) > 0 THEN TRUE ELSE FALSE END AS overdue
         FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id
         LEFT JOIN (SELECT po_id, SUM(quantity) AS ordered_units, SUM(received_qty) AS received_units,
                           SUM(GREATEST(quantity - received_qty, 0)) AS pending_units,
                           SUM(GREATEST(quantity - received_qty, 0) * unit_cost) AS pending_value
                    FROM purchase_order_items GROUP BY po_id) items ON items.po_id = po.id
         WHERE ${orderWhere}
         ORDER BY overdue DESC, po.expected_date ASC, po.order_date DESC LIMIT 200`,
        [today, start, end, today, ...branchParams]
      );
      data = {
        summary: {
          orders: numeric(summaryRows[0].orders),
          open_orders: numeric(summaryRows[0].open_orders),
          overdue_orders: numeric(summaryRows[0].overdue_orders),
          order_value: numeric(summaryRows[0].order_value),
          pending_value: numeric(summaryRows[0].pending_value),
          avg_first_receipt_days: summaryRows[0].avg_first_receipt_days == null ? null : numeric(summaryRows[0].avg_first_receipt_days),
        },
        suppliers: suppliers.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, key === 'supplier_name' ? value : numeric(value)]))),
        orders: orders.map((row) => ({
          ...row,
          total_amount: numeric(row.total_amount),
          ordered_units: numeric(row.ordered_units),
          received_units: numeric(row.received_units),
          pending_units: numeric(row.pending_units),
          pending_value: numeric(row.pending_value),
          first_receipt_days: row.first_receipt_days == null ? null : numeric(row.first_receipt_days),
          overdue: Boolean(row.overdue),
        })),
        note: 'Daftar memuat PO dalam rentang dan PO yang masih terbuka serta sudah lewat tanggal perkiraan. Lama penerimaan dihitung sampai penerimaan pertama yang tercatat.'
      };
    }

    res.json({ success: true, data: { view, start, end, branch_id, ...data } });
  } catch (error) { next(error); }
});

function formatVisitDate(value) {
  if (value instanceof Date) return localDateString(value);
  return String(value || '').slice(0, 10);
}

// GET /api/reports/catalog-visits — statistik kunjungan katalog grosir & reseller
router.get('/catalog-visits', async (req, res, next) => {
  try {
    const { start, end } = dateRange(req.query);
    const today = localDateString();
    const [[dailyRows], [allTimeRows], [todayRows], [topGrosir], [topReseller], [trafficRows]] = await Promise.all([
      db.execute(
        'SELECT site, visit_date, views FROM catalog_visit_daily WHERE visit_date BETWEEN ? AND ? ORDER BY visit_date ASC',
        [start, end]
      ),
      db.execute('SELECT site, COALESCE(SUM(views), 0) AS total FROM catalog_visit_daily GROUP BY site'),
      db.execute('SELECT site, COALESCE(SUM(views), 0) AS total FROM catalog_visit_daily WHERE visit_date = ? GROUP BY site', [today]),
      db.execute('SELECT product_id, product_name, views, last_viewed_at FROM catalog_product_views WHERE site = ? ORDER BY views DESC, last_viewed_at DESC LIMIT 15', ['grosir']),
      db.execute('SELECT product_id, product_name, views, last_viewed_at FROM catalog_product_views WHERE site = ? ORDER BY views DESC, last_viewed_at DESC LIMIT 15', ['reseller']),
      db.execute(
        `SELECT site, source, medium, COALESCE(SUM(views), 0) AS views
         FROM catalog_traffic_sources
         WHERE visit_date BETWEEN ? AND ?
         GROUP BY site, source, medium
         ORDER BY views DESC, source ASC`,
        [start, end]
      ),
    ]);

    const byDate = new Map();
    for (const row of dailyRows) {
      const date = formatVisitDate(row.visit_date);
      if (!byDate.has(date)) byDate.set(date, { date, grosir: 0, reseller: 0 });
      const entry = byDate.get(date);
      if (row.site === 'grosir') entry.grosir += Number(row.views || 0);
      if (row.site === 'reseller') entry.reseller += Number(row.views || 0);
    }

    const daily = [];
    let cursor = start;
    let guard = 0;
    while (cursor <= end && guard < 366) {
      const entry = byDate.get(cursor) || { date: cursor, grosir: 0, reseller: 0 };
      daily.push({ ...entry, total: entry.grosir + entry.reseller });
      cursor = shiftBusinessDate(cursor, 1);
      guard += 1;
    }

    const periodGrosir = daily.reduce((s, d) => s + d.grosir, 0);
    const periodReseller = daily.reduce((s, d) => s + d.reseller, 0);
    const toSiteTotals = (rows) => {
      const map = { grosir: 0, reseller: 0 };
      for (const r of rows) {
        if (r.site === 'grosir' || r.site === 'reseller') map[r.site] = Number(r.total || 0);
      }
      return { ...map, total: map.grosir + map.reseller };
    };
    const mapProducts = (rows) => rows.map((r) => ({
      product_id: Number(r.product_id),
      product_name: r.product_name || `Produk #${r.product_id}`,
      views: Number(r.views || 0),
      last_viewed_at: r.last_viewed_at,
    }));

    const trafficSources = { grosir: [], reseller: [] };
    for (const r of trafficRows || []) {
      const target = r.site === 'reseller' ? trafficSources.reseller : (r.site === 'grosir' ? trafficSources.grosir : null);
      if (target) {
        target.push({
          source: r.source || 'Direct / Langsung',
          medium: r.medium || 'direct',
          views: Number(r.views || 0),
        });
      }
    }

    res.json({
      success: true,
      data: {
        start,
        end,
        today,
        period: { grosir: periodGrosir, reseller: periodReseller, total: periodGrosir + periodReseller },
        today_totals: toSiteTotals(todayRows),
        all_time: toSiteTotals(allTimeRows),
        daily,
        top_products: {
          grosir: mapProducts(topGrosir),
          reseller: mapProducts(topReseller),
        },
        traffic_sources: trafficSources,
      },
    });
  } catch (error) { next(error); }
});

// POST /api/reports/catalog-visits/reset — reset statistik kunjungan (owner saja)
router.post('/catalog-visits/reset', authorize('owner'), async (req, res, next) => {
  try {
    const site = String(req.body?.site || 'all').trim().toLowerCase();
    if (site === 'grosir' || site === 'reseller') {
      await Promise.all([
        db.execute('DELETE FROM catalog_visit_daily WHERE site = ?', [site]),
        db.execute('DELETE FROM catalog_product_views WHERE site = ?', [site]),
        db.execute('DELETE FROM catalog_traffic_sources WHERE site = ?', [site]),
      ]);
    } else {
      await Promise.all([
        db.execute('DELETE FROM catalog_visit_daily'),
        db.execute('DELETE FROM catalog_product_views'),
        db.execute('DELETE FROM catalog_traffic_sources'),
      ]);
    }
    res.json({ success: true, message: 'Statistik kunjungan berhasil direset' });
  } catch (error) { next(error); }
});

module.exports = router;
