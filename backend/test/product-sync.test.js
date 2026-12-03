const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.DB_HOST = process.env.DB_HOST || '127.0.0.1';
process.env.DB_USER = process.env.DB_USER || 'root';
process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'secret';
process.env.DB_NAME = process.env.DB_NAME || 'pos_pakaian';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-123456';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-123456';

const {
  variantKey,
  matchTargetProduct,
  syncProductMedia,
  syncVariantsAndPhotos,
  syncSingleProduct,
} = require('../src/product-sync');

test('matchTargetProduct mencocokkan SKU lintas cabang lebih dulu lalu nama', () => {
  const targets = [
    { id: 10, name: 'Celana Jeans Lama', sku: 'B2-JNS01' },
    { id: 11, name: 'Jaket Denim', sku: null },
  ];

  const bySku = matchTargetProduct({ id: 1, name: 'Celana Jeans Baru', sku: 'JNS01' }, targets);
  assert.equal(bySku.target.id, 10);
  assert.equal(bySku.matchedBy, 'sku');

  const byName = matchTargetProduct({ id: 2, name: '  jaket   denim ', sku: '' }, targets);
  assert.equal(byName.target.id, 11);
  assert.equal(byName.matchedBy, 'name');

  const missing = matchTargetProduct({ id: 3, name: 'Rok Denim', sku: 'ROK99' }, targets);
  assert.equal(missing.target, null);
});

test('variantKey menormalisasi warna dan ukuran', () => {
  assert.equal(variantKey({ color: ' Hitam ', size: ' XL ' }), 'hitam|xl');
  assert.equal(variantKey({ color: null, size: 'L' }), '|l');
});

test('syncProductMedia menyalin foto, video, dan transform lalu menghapus baris target lama', async () => {
  const executed = [];
  let nextPhotoId = 100;
  const connection = {
    async execute(sql, params) {
      executed.push({ sql, params });
      if (sql.includes('FROM product_photos') && params[0] === 1) {
        return [[
          { filename: 'a.jpg', path: '/uploads/products/a.jpg', media_type: 'image', is_primary: 1, sort_order: 0, transform: '1.2,5,-5' },
          { filename: 'v.mp4', path: '/uploads/products/v.mp4', media_type: 'video', is_primary: 0, sort_order: 0, transform: null },
        ]];
      }
      if (sql.includes('FROM product_photos') && params[0] === 2) {
        return [[
          { id: 55, path: '/uploads/products/old.jpg' },
        ]];
      }
      if (sql.startsWith('INSERT INTO product_photos')) {
        nextPhotoId += 1;
        return [{ insertId: nextPhotoId }];
      }
      if (sql.startsWith('DELETE FROM product_photos')) {
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  let copyIndex = 0;
  const result = await syncProductMedia({
    connection,
    sourceProductId: 1,
    targetProductId: 2,
    copyFile: async (src) => {
      copyIndex += 1;
      return `${src}.copy${copyIndex}`;
    },
  });

  assert.equal(result.copied, 2);
  assert.deepEqual(result.oldPaths, ['/uploads/products/old.jpg']);
  assert.deepEqual(result.newPaths, ['/uploads/products/a.jpg.copy1', '/uploads/products/v.mp4.copy2']);
  const inserts = executed.filter((q) => q.sql.startsWith('INSERT INTO product_photos'));
  assert.equal(inserts.length, 2);
  assert.equal(inserts[0].params[7], '1.2,5,-5');
  assert.equal(inserts[1].params[4], 'video');
});

test('syncVariantsAndPhotos menambah varian baru, menonaktifkan yang hilang, dan menyalin foto varian', async () => {
  const executed = [];
  let nextId = 500;
  const connection = {
    async execute(sql, params) {
      executed.push({ sql, params });
      if (sql.includes('FROM product_variants WHERE product_id = ? AND is_active = TRUE')) {
        return [[
          { id: 10, size: 'L', color: 'Biru', sku: 'V1', barcode: '111' },
          { id: 11, size: 'XL', color: 'Hitam', sku: 'V2', barcode: '222' },
        ]];
      }
      if (sql.includes('FROM product_variants WHERE product_id = ? ORDER BY')) {
        return [[
          { id: 20, size: 'l', color: 'biru', sku: null, barcode: null, stock: 0, is_active: 1 },
          { id: 21, size: 'M', color: 'Abu', sku: null, barcode: null, stock: 0, is_active: 1 },
        ]];
      }
      if (sql.startsWith('UPDATE product_variants SET size = ?')) {
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith('INSERT INTO product_variants')) {
        nextId += 1;
        return [{ insertId: nextId }];
      }
      if (sql.includes('FROM product_photos') && params[0] === 1 && params[1] === 10) {
        return [[{ filename: 'biru.jpg', path: '/uploads/products/biru.jpg', media_type: 'image', is_primary: 0, sort_order: 0, transform: null }]];
      }
      if (sql.includes('FROM product_photos') && params[0] === 1 && params[1] === 11) {
        return [[]];
      }
      if (sql.includes('FROM product_photos') && params[0] === 2) {
        return [[]];
      }
      if (sql.startsWith('INSERT INTO product_photos')) {
        return [{ insertId: 901 }];
      }
      if (sql.startsWith('UPDATE product_variants SET is_active = FALSE')) {
        return [{ affectedRows: 1 }];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const result = await syncVariantsAndPhotos({
    connection,
    sourceProductId: 1,
    targetProductId: 2,
    syncMedia: true,
    copyFile: async (src) => `${src}.copied`,
  });

  assert.equal(result.variantsSynced, 2);
  assert.equal(result.filesCopied, 1);
  assert.ok(executed.some((q) => q.sql.startsWith('INSERT INTO product_variants') && q.params[2] === 'Hitam'));
  assert.ok(executed.some((q) => q.sql.startsWith('UPDATE product_variants SET is_active = FALSE') && q.params[0] === 21));
});

test('syncSingleProduct tidak menyentuh stok dan menghormati opsi sync_price=false', async () => {
  const executed = [];
  const connection = {
    async execute(sql, params) {
      executed.push({ sql, params });
      if (sql.startsWith('UPDATE products')) return [{ affectedRows: 1 }];
      if (sql.startsWith('DELETE FROM product_additional_categories')) return [{ affectedRows: 0 }];
      if (sql.startsWith('INSERT INTO product_additional_categories')) return [{ affectedRows: 0 }];
      if (sql.includes('FROM product_photos')) return [[]];
      if (sql.includes('FROM product_variants')) return [[]];
      throw new Error(`Unexpected SQL: ${sql}`);
    },
  };

  const res = await syncSingleProduct({
    connection,
    sourceProduct: {
      id: 1,
      category_id: 3,
      name: 'Celana Highwaist',
      description: 'Denim stretch',
      sku: 'HW01',
      price: 150000,
      cost: 90000,
      min_stock: 5,
      gender: 'female',
      weight_gram: 400,
    },
    targetBranchId: 2,
    targetProducts: [{ id: 99, name: 'Celana Highwaist', sku: 'B2-HW01' }],
    options: { sync_media: true, sync_variants: true, sync_info: true, sync_price: false, sync_create: true },
  });

  assert.equal(res.status, 'updated');
  assert.equal(res.targetProductId, 99);
  assert.equal(executed.some((q) => /\bstock\s*=/.test(q.sql) || q.sql.includes('warehouse_stocks')), false);
  assert.equal(executed.some((q) => q.sql.includes('SET price =')), false);
});

test('route backend dan UI admin terpasang lengkap', () => {
  const productsRoute = fs.readFileSync(path.join(__dirname, '../src/routes/products.js'), 'utf8');
  const settingsRoute = fs.readFileSync(path.join(__dirname, '../src/routes/settings.js'), 'utf8');
  const storeSettingsPage = fs.readFileSync(path.join(__dirname, '../../frontend/app/store-settings/page.js'), 'utf8');

  assert.match(productsRoute, /syncProductsAfterChange/);
  assert.match(settingsRoute, /\/product-sync/);
  assert.match(settingsRoute, /\/product-sync\/run/);
  assert.match(storeSettingsPage, /sinkronisasi/);
  assert.match(storeSettingsPage, /Samakan Sekarang/);
});
