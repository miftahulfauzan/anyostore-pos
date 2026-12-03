const test = require('node:test');
const assert = require('node:assert/strict');

process.env.DB_HOST ||= 'test';
process.env.DB_USER ||= 'test';
process.env.DB_PASSWORD ||= 'test';
process.env.DB_NAME ||= 'test';
process.env.JWT_SECRET ||= 'test-access-secret';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret';

const router = require('../src/routes/products');
const db = require('../src/db');

for (const [method, path, categoryFields, expected] of [
  ['post', '/', { category_ids: [3, 7, 3, 5] }, { primary: 3, extra: [7, 5] }],
  ['put', '/:id', { category_ids: [3] }, { primary: 3, extra: [] }],
  ['put', '/:id', { category_id: 3 }, { primary: 3, extra: [7] }],
]) {
  test(`${method.toUpperCase()} menyimpan kategori produk ${JSON.stringify(categoryFields)}`, async (t) => {
    let primary;
    let extra = method === 'put' ? [3, 7] : [];
    const execute = async (sql, params) => {
      if (sql.includes('FROM categories')) return [params.map((id) => ({ id }))];
      if (sql.includes('INSERT INTO products')) primary = params[1];
      if (sql.includes('UPDATE products SET category_id')) primary = params[0];
      if (sql.includes('FROM products')) return [[{ id: 42, sku: null }]];
      if (sql.includes('DELETE FROM product_additional_categories')) {
        extra = params.length === 1 ? [] : extra.filter((id) => id !== params[1]);
      }
      if (sql.includes('INSERT INTO product_additional_categories')) {
        extra.push(...params.filter((_, index) => index % 2 === 1));
      }
      return [{ insertId: 42, affectedRows: 1 }];
    };
    t.mock.method(db, 'execute', execute);
    t.mock.method(db, 'getConnection', async () => ({
      execute, beginTransaction: async () => {}, commit: async () => {}, rollback: async () => {}, release() {},
    }));
    const layer = router.stack.find(({ route }) => route?.path === path && route.methods[method]);
    const handler = layer.route.stack.at(-1).handle;
    const res = { status: () => res, json: (body) => assert.equal(body.success, true) };
    await handler({
      body: { name: 'Celana Denim', price: 90000, ...categoryFields },
      params: { id: '42' }, query: {}, user: { id: 1, branch_id: 2, role: 'owner' }, get: () => null,
    }, res, (error) => { throw error; });
    assert.deepEqual({ primary, extra }, expected);
  });
}
