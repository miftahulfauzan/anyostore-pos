const { readAllCss } = require('./helpers/read-css.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const appDir = path.join(__dirname, '..', 'app');
const page = fs.readFileSync(path.join(appDir, 'users', 'page.js'), 'utf8');
const css = fs.readFileSync(path.join(appDir, 'users', 'users.css'), 'utf8');

test('users page avoids stretching product-grid/product-list and uses single-panel layout', () => {
  assert.doesNotMatch(page, /className="[^"]*\bproduct-grid\b/);
  assert.doesNotMatch(page, /className="[^"]*\bproduct-list\b/);
  assert.match(page, /className="users-page"/);
  assert.match(page, /className="panel users-panel"/);
});

test('users page supports branch selection, search, status filter, loading, error retry, and modals', () => {
  assert.match(page, /users-branch-field/);
  assert.match(page, /users-search-field/);
  assert.match(page, /users-status-tabs/);
  assert.match(page, /Memuat daftar pegawai/);
  assert.match(page, /Coba lagi/);
  assert.match(page, /users-inline-add/);
  assert.match(page, /Tambah Pengguna/);
  assert.match(page, /Edit Pengguna/);
  assert.match(page, /Ganti Password:/);
  assert.match(page, /users-sheet-backdrop/);
});

test('globals.css defines desktop, mobile, and dark-mode rules for users page', () => {
  assert.match(css, /\.users-panel\s*\{/);
  assert.match(css, /\.users-row\s*\{/);
  assert.match(css, /@media\s*\(max-width:\s*760px\)[\s\S]*?\.users-row\s*\{/);
  assert.match(css, /@media\s*\(max-width:\s*820px\)[\s\S]*?\.app-main \.users-inline-add\s*\{/);
  assert.match(css, /\.dark \.users-role-badge\.role-owner/);
  assert.match(css, /\.dark \.users-sheet/);
});
