const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DB_HOST ||= 'test-db';
process.env.DB_USER ||= 'test-user';
process.env.DB_PASSWORD ||= 'test-password';
process.env.DB_NAME ||= 'test-db';
process.env.JWT_SECRET ||= 'test-access-secret';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret';

const calls = [];
let mockTransaction = {
  id: 21,
  branch_id: 2,
  invoice_no: 'INV-20261210-B2-0007',
  grand_total: 670000,
  payment_method: 'qris',
  amount_paid: 670000,
  change: 0,
  status: 'completed',
};
let mockPayments = [{ payment_method: 'qris', amount: 670000, reference: null }];

const dbPath = require.resolve('../src/db');
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    execute: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('FROM transaction_items')) return [[]];
      if (sql.includes('FROM transaction_payments')) return [mockPayments];
      return [mockTransaction ? [mockTransaction] : []];
    },
    getConnection: async () => ({
      beginTransaction: async () => { calls.push({ sql: 'BEGIN' }); },
      commit: async () => { calls.push({ sql: 'COMMIT' }); },
      rollback: async () => { calls.push({ sql: 'ROLLBACK' }); },
      release: () => {},
      execute: async (sql, params) => {
        calls.push({ sql, params });
        if (sql.includes('FOR UPDATE')) return [mockTransaction ? [mockTransaction] : []];
        if (sql.includes('FROM transaction_payments')) return [mockPayments];
        return [{ affectedRows: 1 }];
      },
    }),
  },
};

const router = require('../src/routes/transactions');
const detailLayer = router.stack.find((layer) => layer.route?.path === '/:id' && layer.route.methods.get);
const detailHandler = detailLayer.route.stack.at(-1).handle;
const editPaymentLayer = router.stack.find((layer) => layer.route?.path === '/:id/payment-method' && layer.route.methods.put);

async function invoke(layerOrHandler, req) {
  calls.length = 0;
  const response = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let error;
  const stack = layerOrHandler.route ? layerOrHandler.route.stack.map((s) => s.handle) : [layerOrHandler];
  const fullReq = { ip: '127.0.0.1', get: () => 'test-agent', ...req };
  let idx = 0;
  async function next(cause) {
    if (cause) { error = cause; return; }
    const fn = stack[idx++];
    if (!fn) return;
    await fn(fullReq, response, next);
  }
  await next();
  return { response, error, calls: [...calls] };
}

test('GET /:id menyertakan daftar payments dari transaction_payments', async () => {
  mockPayments = [
    { payment_method: 'cash', amount: 200000, reference: null },
    { payment_method: 'qris', amount: 470000, reference: null },
  ];
  const res = await invoke(detailHandler, {
    user: { id: 1, role: 'owner', branch_id: 1 },
    query: { branch_id: '2' },
    params: { id: '21' },
  });
  assert.equal(res.error, undefined);
  assert.equal(res.response.body.success, true);
  assert.equal(res.response.body.data.payments.length, 2);
});

test('hanya owner yang diizinkan mengubah metode pembayaran', async () => {
  for (const role of ['kasir', 'admin', 'manager']) {
    const res = await invoke(editPaymentLayer, {
      user: { id: 9, role, branch_id: 2 },
      params: { id: '21' },
      body: { payment_method: 'transfer' },
    });
    assert.equal(res.response.statusCode, 403);
    assert.equal(res.calls.some((c) => c.sql.includes('UPDATE transactions')), false);
  }
});

test('owner dapat mengubah metode pembayaran tunggal dan mencatat log aktivitas', async () => {
  mockTransaction = {
    id: 21,
    branch_id: 2,
    invoice_no: 'INV-20261210-B2-0007',
    grand_total: 670000,
    payment_method: 'qris',
    amount_paid: 670000,
    change: 0,
    status: 'completed',
  };
  mockPayments = [{ payment_method: 'qris', amount: 670000, reference: null }];

  const res = await invoke(editPaymentLayer, {
    user: { id: 1, role: 'owner', branch_id: 1 },
    params: { id: '21' },
    body: { branch_id: 2, payment_method: 'transfer' },
  });

  assert.equal(res.error, undefined);
  assert.equal(res.response.body.success, true);
  assert.equal(res.response.body.data.payment_method, 'transfer');
  assert.equal(res.response.body.data.amount_paid, 670000);

  const deleteCall = res.calls.find((c) => c.sql.includes('DELETE FROM transaction_payments'));
  assert.deepEqual(deleteCall.params, ['21']);
  const insertPaymentCall = res.calls.find((c) => c.sql.includes('INSERT INTO transaction_payments'));
  assert.deepEqual(insertPaymentCall.params, ['21', 'transfer', 670000, null]);
  const updateTxCall = res.calls.find((c) => c.sql.includes('UPDATE transactions SET payment_method = ?'));
  assert.deepEqual(updateTxCall.params, ['transfer', 670000, 0, '21']);
  const logCall = res.calls.find((c) => c.sql.includes('INSERT INTO activity_logs'));
  assert.equal(logCall.params[1], 'transaction_payment_method_edit');
  assert.match(logCall.params[2], /INV-20261210-B2-0007/);
});

test('owner dapat mengubah ke pembayaran gabungan (split) dengan total sesuai grand_total', async () => {
  mockTransaction = {
    id: 21,
    branch_id: 2,
    invoice_no: 'INV-20261210-B2-0007',
    grand_total: 670000,
    payment_method: 'cash',
    amount_paid: 670000,
    change: 0,
    status: 'completed',
  };
  mockPayments = [{ payment_method: 'cash', amount: 670000, reference: null }];

  const res = await invoke(editPaymentLayer, {
    user: { id: 1, role: 'owner', branch_id: 1 },
    params: { id: '21' },
    body: {
      branch_id: 2,
      payments: [
        { payment_method: 'cash', amount: 200000 },
        { payment_method: 'qris', amount: 470000 },
      ],
    },
  });

  assert.equal(res.error, undefined);
  assert.equal(res.response.body.data.payment_method, 'split');
  assert.equal(res.response.body.data.payments.length, 2);
});

test('menolak ubah metode pembayaran jika transaksi sudah batal atau retur penuh', async () => {
  for (const status of ['cancelled', 'refunded']) {
    mockTransaction = {
      id: 21,
      branch_id: 2,
      invoice_no: 'INV-20261210-B2-0007',
      grand_total: 670000,
      payment_method: 'qris',
      amount_paid: 670000,
      change: 0,
      status,
    };
    const res = await invoke(editPaymentLayer, {
      user: { id: 1, role: 'owner', branch_id: 1 },
      params: { id: '21' },
      body: { branch_id: 2, payment_method: 'cash' },
    });
    assert.equal(res.error?.status, 400);
    assert.equal(res.calls.some((c) => c.sql.includes('UPDATE transactions')), false);
  }
});
