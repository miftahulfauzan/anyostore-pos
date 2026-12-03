const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DB_HOST = 'test';
process.env.DB_USER = 'test';
process.env.DB_PASSWORD = 'test';
process.env.DB_NAME = 'test';
process.env.JWT_SECRET = 'test-access-secret';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret';

const productsRouter = require('../src/routes/products');
const db = require('../src/db');

test('normalizeVariants menerima color null ketika size terisi', () => {
  const variants = productsRouter.normalizeVariants([
    { id: 10, color: null, size: 'L', price: null },
  ]);

  assert.deepEqual(variants, [{
    id: 10,
    color: '',
    size: 'L',
    sku: null,
    barcode: null,
    price: null,
  }]);
});

test('normalizeVariants tetap menolak kombinasi kosong', () => {
  assert.throws(
    () => productsRouter.normalizeVariants([{ color: null, size: null }]),
    /wajib memiliki warna atau ukuran/
  );
});

for (const [method, path, existingId] of [['post', '/', null], ['put', '/:id', 80]]) {
  test(`${method.toUpperCase()} produk mengembalikan ID varian sesuai urutan kirim`, async (t) => {
    const route = productsRouter.stack.find((layer) => layer.route?.path === path && layer.route.methods[method]);
    const handler = route.route.stack.at(-1).handle;
    const inserted = [];
    t.mock.method(db, 'execute', async (sql, values) => {
      if (sql.includes('FROM categories')) return [[{ id: 1 }]];
      if (sql.includes('FROM products')) return [[{ id: 42, sku: null }]];
      if (sql.includes('INSERT INTO products')) return [{ insertId: 42 }];
      if (sql.includes('INSERT INTO product_variants')) {
        inserted.push(values[2]);
        return [{ insertId: values[2] === 'Navy' ? 35 : 80 }];
      }
      return [{ affectedRows: 1 }];
    });
    t.mock.method(db, 'getConnection', async () => ({
      execute: db.execute, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {},
    }));
    let response;
    const res = { status: () => res, json: (body) => { response = body; } };
    await handler({
      body: { name: 'Celana', category_id: 1, price: 90000, variants: [{ id: existingId, color: 'Putih' }, { color: ' Navy ' }] },
      params: { id: '42' }, query: {}, user: { id: 1, branch_id: 2, role: 'owner' }, get: () => null,
    }, res, (error) => { throw error; });
    assert.deepEqual(response.data, { id: 42, variant_ids: [80, 35] });
    assert.deepEqual(inserted, existingId ? ['Navy'] : ['Putih', 'Navy']);
  });
}

test('admin gudang dapat menghapus produk pada cabang Riject Perbaikan yang dipilih', async () => {
  const originalExecute = db.execute;
  db.execute = async (sql, params) => {
    assert.match(sql, /type='gudang'/);
    assert.match(sql, /warehouse_catalog_delete_enabled=TRUE/);
    assert.deepEqual(params, [7]);
    return [[{ id: 7 }], []];
  };
  try {
    const branchId = await productsRouter.writableDeleteBranchId({
      user: { role: 'gudang', branch_id: 3 },
      body: {},
      query: { branch_id: '7' },
    });
    assert.equal(branchId, 7);
  } finally {
    db.execute = originalExecute;
  }
});

test('admin gudang tidak dapat menghapus produk pada cabang gudang lain melalui branch_id', async () => {
  const originalExecute = db.execute;
  db.execute = async (sql) => {
    assert.match(sql, /warehouse_catalog_delete_enabled=TRUE/);
    return [[], []];
  };
  try {
    await assert.rejects(productsRouter.writableDeleteBranchId({
      user: { role: 'gudang', branch_id: 3 },
      body: {},
      query: { branch_id: '2' },
    }), { status: 403 });
  } finally {
    db.execute = originalExecute;
  }
});

test('aksi tambah/edit produk admin gudang tetap memakai cabang akunnya', () => {
  const branchId = productsRouter.writableBranchId({
    user: { role: 'gudang', branch_id: 3 },
    body: { branch_id: 7 },
    query: {},
  });
  assert.equal(branchId, 3);
});
