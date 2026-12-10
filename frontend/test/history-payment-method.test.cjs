const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const historyPage = fs.readFileSync(
  path.resolve(__dirname, '..', 'app', 'history', 'page.js'),
  'utf8'
);

test('halaman riwayat menyediakan fitur ubah metode pembayaran khusus owner dan detail transaksi rapi', () => {
  assert.match(historyPage, /history-payment-method/);
  assert.match(historyPage, /Simpan metode/);
  assert.match(historyPage, /\/transactions\/\$\{selected\.id\}\/payment-method/);
  assert.match(historyPage, /canEditPaymentMethod/);
  assert.doesNotMatch(historyPage, /Buat retur…/);
  assert.doesNotMatch(historyPage, /Batalkan transaksi…/);
  assert.match(historyPage, /history-secondary-actions/);
  assert.match(historyPage, /history-items-list/);
  assert.match(historyPage, /history-list-item/);
  assert.doesNotMatch(historyPage, /#eff6ff/i);
});
