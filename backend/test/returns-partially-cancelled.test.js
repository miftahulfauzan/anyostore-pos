const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DB_HOST ||= 'test-db';
process.env.DB_USER ||= 'test-user';
process.env.DB_PASSWORD ||= 'test-password';
process.env.DB_NAME ||= 'test-db';
process.env.JWT_SECRET ||= 'test-access-secret';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret';

test('transaksi partially_cancelled dapat diretur dan menjadi refunded saat sisa item habis', async () => {
  const executed = [];
  const connection = {
    beginTransaction: async () => {},
    commit: async () => {},
    rollback: async () => {},
    release: () => {},
    execute: async (sql, params = []) => {
      executed.push({ sql, params });
      if (sql.includes('FROM transactions WHERE id = ? AND branch_id = ?')) {
        return [[{ id: 10, customer_id: null, source_system: null }], []];
      }
      if (sql.includes('SELECT subtotal, grand_total')) {
        return [[{ subtotal: '200000', grand_total: '200000', shipping_cost: '0' }], []];
      }
      if (sql.includes('FROM transaction_items WHERE id = ? AND transaction_id = ?')) {
        return [[{ id: 55, product_id: 7, variant_id: null, quantity: 2, cancelled_qty: 1, price: '100000', discount: '0', subtotal: '200000' }], []];
      }
      if (sql.includes('FROM return_items ri') && sql.includes("r.status IN ('pending', 'approved')")) {
        return [[{ quantity: '0' }], []];
      }
      if (sql.startsWith('INSERT INTO returns ')) return [{ insertId: 99 }, []];
      if (sql.startsWith('INSERT INTO return_items ')) return [{ insertId: 1 }, []];
      if (sql.startsWith('INSERT INTO activity_logs ')) return [{ insertId: 1 }, []];
      if (sql.includes('SELECT id, return_no, transaction_id, refund_amount, refund_method FROM returns')) {
        return [[{ id: 99, return_no: 'RET-1', transaction_id: 10, refund_amount: '100000', refund_method: 'qris' }], []];
      }
      if (sql.includes("FROM warehouses WHERE branch_id=? AND is_active=TRUE AND type='utama'")) {
        return [[{ id: 3 }], []];
      }
      if (sql.includes('SELECT id, transaction_item_id, product_id, variant_id, quantity FROM return_items')) {
        return [[{ id: 1, transaction_item_id: 55, product_id: 7, variant_id: null, quantity: 1 }], []];
      }
      if (sql.includes('SELECT id, quantity, COALESCE(cancelled_qty, 0) AS cancelled_qty FROM transaction_items WHERE id = ?')) {
        return [[{ id: 55, quantity: 2, cancelled_qty: 1 }], []];
      }
      if (sql.includes('FROM return_items ri') && sql.includes('r.id <> ?')) {
        return [[{ quantity: '0' }], []];
      }
      if (sql.includes('FROM stock_mutations WHERE reference_type=?')) {
        return [[{ warehouse_id: 3 }], []];
      }
      if (sql.includes('FROM warehouse_stocks WHERE warehouse_id = ?')) {
        return [[{ id: 8, quantity: 5, revision: 1 }], []];
      }
      if (sql.includes('SELECT id, quantity, COALESCE(cancelled_qty, 0) AS cancelled_qty FROM transaction_items WHERE transaction_id = ?')) {
        return [[{ id: 55, quantity: 2, cancelled_qty: 1 }], []];
      }
      if (sql.includes('GROUP BY ri.transaction_item_id')) {
        return [[{ transaction_item_id: 55, qty: '1' }], []];
      }
      return [{ affectedRows: 1 }, []];
    },
  };

  const dbPath = require.resolve('../src/db');
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { getConnection: async () => connection, execute: async () => [[], []] },
  };
  const routePath = require.resolve('../src/routes/returns');
  delete require.cache[routePath];
  const router = require('../src/routes/returns');
  const postLayer = router.stack.find((item) => item.route?.path === '/' && item.route.methods.post);
  const handler = postLayer.route.stack.at(-1).handle;

  let statusCode = 200;
  let body;
  await handler(
    {
      user: { id: 1, role: 'kasir', branch_id: 1 },
      ip: '127.0.0.1',
      get: () => 'test-agent',
      body: {
        transaction_id: 10,
        refund_method: 'qris',
        items: [{ transaction_item_id: 55, quantity: 1 }],
      },
    },
    {
      status(code) { statusCode = code; return this; },
      json(payload) { body = payload; return this; },
    },
    (error) => { throw error; },
  );

  assert.equal(statusCode, 201);
  assert.equal(body.success, true);
  const txLock = executed.find((entry) => entry.sql.includes("status IN ('completed','partially_refunded','partially_cancelled')"));
  assert.ok(txLock, 'POST /returns harus mengizinkan transaksi partially_cancelled');
  const refundedUpdate = executed.find((entry) => entry.sql.includes("UPDATE transactions SET status='refunded'"));
  assert.ok(refundedUpdate, 'transaksi harus menjadi refunded saat returned + cancelled_qty == quantity');
});
