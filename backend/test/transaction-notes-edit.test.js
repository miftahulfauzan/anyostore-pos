const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DB_HOST ||= 'test-db';
process.env.DB_USER ||= 'test-user';
process.env.DB_PASSWORD ||= 'test-password';
process.env.DB_NAME ||= 'test-db';
process.env.JWT_SECRET ||= 'test-access-secret';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret';

const calls = [];
let mockTransaction = { id: 17, branch_id: 2, invoice_no: 'INV-20261205-B2-0008', user_id: 5, notes: 'Catatan lama' };

const dbPath = require.resolve('../src/db');
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    execute: async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('COUNT(*) AS total')) return [[{ total: 1 }]];
      if (sql.includes('FROM transaction_items')) return [[]];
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
        return [{ affectedRows: 1 }];
      },
    }),
  },
};

const router = require('../src/routes/transactions');
const listHandler = router.stack.find((layer) => layer.route?.path === '/' && layer.route.methods.get).route.stack.at(-1).handle;
const detailHandler = router.stack.find((layer) => layer.route?.path === '/:id' && layer.route.methods.get).route.stack.at(-1).handle;
const editNotesHandler = router.stack.find((layer) => layer.route?.path === '/:id/notes' && layer.route.methods.put).route.stack.at(-1).handle;

async function invoke(handler, req) {
  calls.length = 0;
  const response = {
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  let error;
  await handler({ ip: '127.0.0.1', get: () => 'test-agent', ...req }, response, (cause) => { error = cause; });
  return { response, error, calls: [...calls] };
}

test('GET / dan GET /:id menyertakan user_id dan notes', async () => {
  const listRes = await invoke(listHandler, { user: { id: 1, role: 'owner', branch_id: 1 }, query: {} });
  assert.equal(listRes.error, undefined);
  assert.match(listRes.calls[1].sql, /t\.notes/);
  assert.match(listRes.calls[1].sql, /t\.user_id/);

  const detailRes = await invoke(detailHandler, { user: { id: 1, role: 'owner', branch_id: 1 }, query: { branch_id: '2' }, params: { id: '17' } });
  assert.equal(detailRes.error, undefined);
  assert.match(detailRes.calls[0].sql, /t\.notes/);
  assert.match(detailRes.calls[0].sql, /t\.user_id/);
});

test('owner dapat mengubah catatan transaksi siapa pun dan mencatat log aktivitas', async () => {
  mockTransaction = { id: 17, branch_id: 2, invoice_no: 'INV-20261205-B2-0008', user_id: 5, notes: 'Catatan lama' };
  const res = await invoke(editNotesHandler, {
    user: { id: 1, role: 'owner', branch_id: 1 },
    params: { id: '17' },
    body: { branch_id: 2, notes: '  Kirim via JNE  ' },
  });
  assert.equal(res.error, undefined);
  assert.equal(res.response.body.success, true);
  assert.equal(res.response.body.data.notes, 'Kirim via JNE');
  const updateCall = res.calls.find((c) => c.sql.includes('UPDATE transactions SET notes = ?'));
  assert.deepEqual(updateCall.params, ['Kirim via JNE', '17', 2]);
  const logCall = res.calls.find((c) => c.sql.includes('INSERT INTO activity_logs'));
  assert.equal(logCall.params[1], 'transaction_notes_edit');
  assert.match(logCall.params[2], /INV-20261205-B2-0008/);
});

test('kasir dapat mengubah catatan transaksinya sendiri', async () => {
  mockTransaction = { id: 17, branch_id: 2, invoice_no: 'INV-20261205-B2-0008', user_id: 5, notes: null };
  const res = await invoke(editNotesHandler, {
    user: { id: 5, role: 'kasir', branch_id: 2 },
    params: { id: '17' },
    body: { notes: 'Titip ambil sore' },
  });
  assert.equal(res.error, undefined);
  assert.equal(res.response.body.data.notes, 'Titip ambil sore');
  const updateCall = res.calls.find((c) => c.sql.includes('UPDATE transactions SET notes = ?'));
  assert.deepEqual(updateCall.params, ['Titip ambil sore', '17', 2]);
});

test('pengguna non-owner tidak dapat mengubah catatan transaksi milik orang lain', async () => {
  mockTransaction = { id: 17, branch_id: 2, invoice_no: 'INV-20261205-B2-0008', user_id: 5, notes: 'Catatan lama' };
  for (const role of ['kasir', 'admin', 'manager']) {
    const res = await invoke(editNotesHandler, {
      user: { id: 9, role, branch_id: 2 },
      params: { id: '17' },
      body: { notes: 'Ubah paksa' },
    });
    assert.equal(res.error?.status, 403);
    assert.equal(res.calls.some((c) => c.sql.includes('UPDATE transactions')), false);
  }
});

test('catatan kosong menyimpan null dan catatan tidak berubah tidak menulis ulang', async () => {
  mockTransaction = { id: 17, branch_id: 2, invoice_no: 'INV-20261205-B2-0008', user_id: 5, notes: 'Sama' };
  const unchanged = await invoke(editNotesHandler, {
    user: { id: 5, role: 'kasir', branch_id: 2 },
    params: { id: '17' },
    body: { notes: '  Sama  ' },
  });
  assert.equal(unchanged.error, undefined);
  assert.equal(unchanged.calls.some((c) => c.sql.includes('UPDATE transactions')), false);

  const cleared = await invoke(editNotesHandler, {
    user: { id: 5, role: 'kasir', branch_id: 2 },
    params: { id: '17' },
    body: { notes: '   ' },
  });
  assert.equal(cleared.error, undefined);
  assert.equal(cleared.response.body.data.notes, null);
  const updateCall = cleared.calls.find((c) => c.sql.includes('UPDATE transactions SET notes = ?'));
  assert.deepEqual(updateCall.params, [null, '17', 2]);
});

test('validasi input dan transaksi tidak ditemukan', async () => {
  const invalidType = await invoke(editNotesHandler, {
    user: { id: 1, role: 'owner', branch_id: 1 },
    params: { id: '17' },
    body: { branch_id: 2, notes: 12345 },
  });
  assert.equal(invalidType.error?.status, 400);

  mockTransaction = null;
  const notFound = await invoke(editNotesHandler, {
    user: { id: 1, role: 'owner', branch_id: 1 },
    params: { id: '999' },
    body: { branch_id: 2, notes: 'Halo' },
  });
  assert.equal(notFound.error?.status, 404);
});
