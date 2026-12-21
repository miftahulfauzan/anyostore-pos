const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { readAllCss } = require('./helpers/read-css.cjs');

const root = new URL('../', `file://${__dirname}/`);
const appShell = fs.readFileSync(new URL('app/components/AppShell.js', root), 'utf8');
const ptr = fs.readFileSync(new URL('app/components/PullToRefresh.js', root), 'utf8');
const ptrCss = fs.readFileSync(new URL('app/components/pull-to-refresh.css', root), 'utf8');
const css = readAllCss();

test('AppShell menyediakan tombol refresh header dan PullToRefresh dengan guard unsaved work', () => {
  assert.match(appShell, /className=\{`header-refresh-button/);
  assert.match(appShell, /<PullToRefresh\b/);
  assert.match(appShell, /const refreshPage = useCallback\(/);
  assert.match(appShell, /hasUnsavedWork\(\) && !window\.confirm\(/);
  assert.match(appShell, /window\.location\.reload\(\)/);
  assert.match(appShell, /disabled=\{mobileNavOpen \|\| actionsOpen \|\| logoutOpen\}/);
});

test('PullToRefresh hanya aktif di puncak halaman dan aman terhadap gestur lain', () => {
  assert.match(ptr, /window\.scrollY > 0/);
  assert.match(ptr, /\[role="dialog"\]/);
  assert.match(ptr, /Math\.abs\(dx\) > Math\.abs\(dy\)/);
  assert.match(ptr, /touchcancel/);
  assert.match(ptr, /if \(result === false\)/);
  assert.match(ptrCss, /will-change:\s*transform,\s*opacity/);
  assert.match(ptrCss, /@media print[\s\S]*?display:\s*none\s*!important/);
});

test('tombol refresh header seragam 44px di desktop dan ikut sheet di layar sempit', () => {
  assert.match(css, /\.header-actions\s*>\s*\.header-refresh-button\s*\{[^}]*width:\s*44px;[^}]*height:\s*44px;/s);
  assert.match(css, /\.header-actions\.has-menu\s*>\s*\.header-refresh-button\s*\{\s*display:\s*none\s*!important;/s);
});
