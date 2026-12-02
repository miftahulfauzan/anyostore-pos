const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const repo = path.join(root, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const middleware = read('middleware.js');
const caddy = fs.readFileSync(path.join(repo, 'deploy', 'Caddyfile'), 'utf8');
const release = fs.readFileSync(path.join(repo, 'scripts', 'deploy', 'release.sh'), 'utf8');
const catalogHeader = read('app/catalog/CatalogChrome.js');
const detail = read('app/produk/[id]/ProdukDetailClient.js');

test('reseller memakai subdomain sendiri', () => {
  assert.match(middleware, /reseller\.anyostore\.id/);
  assert.match(caddy, /reseller\.\{\$APP_DOMAIN\}/);
  // www tetap ke landing grosir.
  assert.match(caddy, /www\.\{\$APP_DOMAIN\}/);
});

test('host reseller menampilkan landing reseller di root', () => {
  assert.match(middleware, /url\.pathname = '\/reseller'/);
  assert.match(middleware, /NextResponse\.rewrite/);
});

test('panel staf di subdomain reseller dialihkan ke domain utama', () => {
  assert.match(middleware, /isStaffPath/);
  assert.match(middleware, /https:\/\/\$\{APP_HOST\}/);
  assert.match(middleware, /\/login/);
  assert.match(middleware, /\/pos/);
});

test('logo mengarah ke beranda dan tab reseller aktif mengikuti root katalog', () => {
  assert.match(catalogHeader, /href=\{active === 'home' \? '\/' : APP_ORIGIN\}/);
  assert.match(catalogHeader, /href=\{active === 'reseller' \? basePath : resellerHref\}/);
  assert.match(read('app/reseller/page.js'), /basePath="\/"/);
});

test('detail produk kembali ke katalog sesuai domain', () => {
  assert.match(detail, /catalogHref/);
  assert.match(detail, /hostname\.startsWith\('reseller\.'\)/);
  // Host grosir: katalognya ada di root host itu sendiri. Tautan kembali
  // TIDAK boleh ke /reseller karena middleware mengalihkan path itu ke
  // subdomain reseller (bug: grosir.anyostore.id/produk/1006 -> reseller).
  assert.match(detail, /hostname\.startsWith\('grosir\.'\)/);
});

test('deploy memverifikasi subdomain reseller', () => {
  assert.match(release, /verify_reseller_endpoint/);
  assert.match(release, /reseller\.\$\{domain\}/);
});
