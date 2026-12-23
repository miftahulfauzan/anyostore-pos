const { readAllCss } = require('./helpers/read-css.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8');

test('owner branch picker stays above the sticky POS cart and keeps every option readable', () => {
  const component = read('app/components/BranchSwitcher.js');
  const css = readAllCss();

  assert.match(component, /branches\.map/);
  assert.match(component, /createPortal/);
  assert.match(component, /branch-switcher\$\{open \? ' is-open' : ''\}/);
  assert.match(css, /\.branch-switcher-panel\s*\{[^}]*position:\s*fixed[^}]*z-index:\s*150/s);
  assert.match(css, /\.branch-switcher-options\s*\{[^}]*overflow-y:\s*auto/s);
  assert.match(css, /\.branch-switcher-options strong\s*\{[^}]*white-space:\s*normal/s);
  assert.match(css, /\.branch-switcher-options small\s*\{[^}]*white-space:\s*normal/s);
  assert.match(css, /\.branch-switcher-backdrop\s*\{[^}]*z-index:\s*149/s);
  assert.match(css, /@media\s*\(max-width:\s*820px\)[\s\S]*?\.branch-switcher-backdrop[\s\S]*?background:\s*rgba\(15, 23, 42, \.22\)/s);
});

test('menu aksi, pemilih toko, dan riwayat notifikasi memakai popover berpanah yang sama', () => {
  const css = readAllCss();
  const components = [
    read('app/components/AppShell.js'),
    read('app/components/BranchSwitcher.js'),
    read('app/components/NotificationHistoryButton.js'),
  ];

  for (const component of components) {
    assert.match(component, /anchoredPopoverStyle/);
    assert.match(component, /createPortal/);
  }
  assert.match(css, /\.header-actions-popover::before\s*\{[^}]*--caret-x/s);
  assert.match(css, /\.branch-switcher-panel::before\s*\{[^}]*--caret-x/s);
  assert.match(css, /\.notification-history-popover::before\s*\{[^}]*--caret-x/s);
});

test('mobile dashboard period controls use the full available width', () => {
  const css = readAllCss();

  assert.match(css, /@media\s*\(max-width:\s*820px\)[\s\S]*?\.dashboard-report-toolbar\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s);
  assert.match(css, /@media\s*\(max-width:\s*820px\)[\s\S]*?\.dashboard-report-range-controls\s*\{[^}]*width:\s*100%/s);
  assert.match(css, /@media\s*\(max-width:\s*820px\)[\s\S]*?\.dashboard-report-periods\s*\{[^}]*display:\s*grid[\s\S]*?grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)[\s\S]*?width:\s*100%/s);
  assert.match(css, /@media\s*\(max-width:\s*820px\)[\s\S]*?\.dashboard-report-date-filter\s*\{[^}]*display:\s*grid[\s\S]*?width:\s*100%/s);
  assert.match(css, /@media\s*\(max-width:\s*820px\)[\s\S]*?\.dashboard-report-date-filter\s*>\s*button\s*\{[^}]*width:\s*100%/s);
  assert.match(css, /\.dashboard-report-date-filter\s*>\s*span\s*\{[^}]*display:\s*grid[^}]*min-height:\s*36px[^}]*color:\s*#475569/s);
});

test('report date separator has a dedicated centered track', () => {
  const css = readAllCss();

  assert.match(css, /\.report-period-date-fields\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+38px\s+minmax\(0,\s*1fr\)/s);
  assert.match(css, /\.report-period-date-fields\s*>\s*span\s*\{[^}]*display:\s*grid[^}]*place-items:\s*center[^}]*min-height:\s*44px[^}]*background:\s*#eef3f8[^}]*color:\s*#1e3a5f/s);
});
