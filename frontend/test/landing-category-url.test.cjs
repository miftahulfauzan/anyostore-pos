const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const landing = fs.readFileSync(path.join(__dirname, '..', 'app', 'LandingClient.js'), 'utf8');

test('katalog menyinkronkan filter kategori ke query URL ?kategori=...', () => {
  assert.match(landing, /function categoryParamSlug\(/);
  assert.match(landing, /function matchCategoryKey\(/);
  assert.match(landing, /url\.searchParams\.set\('kategori', categoryParamSlug\(nextCat\)\)/);
  assert.match(landing, /url\.searchParams\.delete\('kategori'\)/);
  assert.match(landing, /window\.history\.replaceState\(null, '', nextHref\)/);
  assert.match(landing, /params\.get\('kategori'\) \|\| params\.get\('category'\)/);
});
