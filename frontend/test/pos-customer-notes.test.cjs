const { readAllCss } = require('./helpers/read-css.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, 'app', file), 'utf8');
const pos = read('pos/page.js');
const css = readAllCss();
const invoice = read('lib/invoice-image.js');

test('POS menyediakan pemilih pelanggan di sheet Opsi transaksi', () => {
  assert.match(pos, /className="pos-customer-row"/);
  assert.match(pos, /pos-customer-add/);
  assert.match(pos, /Umum \(tanpa pelanggan\)/);
  assert.doesNotMatch(pos, /pos-cart-customer/);
  assert.match(pos, /className="pos-options-sheet pos-cart-options"/);
  assert.match(pos, /className="cart-lines-header"[^>]*><span>Nama<\/span><span>Qty<\/span><span>Total<\/span>/);
});

test('tombol Opsi juga bisa dibuka di desktop', () => {
  assert.match(css, /\.cart-actions-toggle\s*\{[^}]*display:\s*inline-grid/s);
  assert.doesNotMatch(css, /\.cart-back-button,\n\.cart-actions-toggle\s*\{\s*display:\s*none/s);
});

test('catatan ikut dikirim ke invoice share dan digambar', () => {
  assert.match(pos, /notes: notes\.trim\(\)/);
  assert.match(invoice, /payload\.notes/);
  assert.match(invoice, /drawSpacedText\(ctx, 'CATATAN'/);
  assert.match(invoice, /slice\(0, 4\)/);
});

test('catatan dan diskon berada di dalam sheet Opsi transaksi seperti APK', () => {
  const sheetStart = pos.indexOf('className="pos-options-sheet pos-cart-options"');
  const notesPos = pos.indexOf('id="pos-transaction-notes"');
  const discountPos = pos.indexOf('id="pos-manual-discount"');
  assert.ok(sheetStart > 0 && notesPos > sheetStart && discountPos > sheetStart);
});