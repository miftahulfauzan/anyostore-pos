const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const reseller = read('app/reseller/page.js');
const landing = read('app/LandingClient.js');
const sitemap = read('app/sitemap.js');

test('halaman /reseller memakai sumber katalog reseller', () => {
  assert.match(reseller, /import LandingClient from '\.\.\/LandingClient';/);
  assert.match(reseller, /<LandingClient branchSlug="reseller" wholesaleCopy=\{false\} orderMode="reseller"(?:\s+initialData=\{initialData\})?\s*\/>/);
  assert.match(landing, /wholesaleCopy \? 'Katalog Grosir' : 'Katalog Reseller'/);
  // Canonical absolut ke subdomain reseller (katalog punya URL sendiri).
  assert.match(reseller, /canonical: 'https:\/\/reseller\.anyostore\.id'/);
  assert.match(sitemap, /RESELLER_ORIGIN/);
});

test('landing cabang mengirim branch_id ke API publik', () => {
  assert.match(landing, /export default function LandingPage\(\{ branchMatch = '', branchSlug = ''/);
  assert.match(landing, /public\/branches/);
  assert.match(landing, /public\/branches\?slug=\$\{encodeURIComponent\(branchSlug\)\}/);
  assert.match(landing, /: `\$\{api\}\/public\/branches`/);
  // Nama cabang diprioritaskan sebelum alamat (alamat BASIK juga memuat "Blok B").
  assert.match(landing, /const match = list\.find\(byName\) \|\| list\.find/);
  assert.match(landing, /if \(branchSlug\) \{\s*setBranchId\(list\[0\]\?\.id \?\? null\);/s);
  // settings, produk, dan detail produk membawa branch_id.
  assert.match(landing, /settingsBranchQuery = selectedBranchId \? `\?branch_id=\$\{selectedBranchId\}` : ''/);
  assert.match(landing, /public\/settings\$\{settingsBranchQuery\}/);
  assert.match(landing, /branchId \? \{ branch_id: String\(branchId\) \} : \{\}/);
  assert.match(landing, /public\/products\/\$\{product\.id\}\$\{branchQuery \? `\?\$\{branchQuery\}` : ''\}/);
  assert.match(landing, /public\/products\/\$\{productId\}\$\{branchQuery \? `\?\$\{branchQuery\}` : ''\}/);
  // Menunggu cabang ditemukan sebelum memuat katalog.
  assert.match(landing, /if \(!branchReady\) return;/);
});
