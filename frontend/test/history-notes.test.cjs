const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const historyPage = fs.readFileSync(
  path.resolve(__dirname, '..', 'app', 'history', 'page.js'),
  'utf8'
);

test('halaman riwayat menampilkan dan mengizinkan edit catatan untuk owner atau pembuat transaksi', () => {
  assert.match(historyPage, /history-transaction-notes/);
  assert.match(historyPage, /Catatan transaksi/);
  assert.match(historyPage, /Simpan catatan/);
  assert.match(historyPage, /\/transactions\/\$\{selected\.id\}\/notes/);
  assert.match(historyPage, /user\?\.role === 'owner' \|\| \(user\?\.id != null && Number\(selected\.user_id\) === Number\(user\.id\)\)/);
  assert.match(historyPage, /Catatan: \{t\.notes\}/);
  assert.ok(historyPage.indexOf('history-transaction-notes') > historyPage.indexOf('selected.items.map'));
});
