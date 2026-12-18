const { readAllCss } = require('./helpers/read-css.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, 'app', file), 'utf8');

test('PWA global ergonomics prevent double-tap zoom, overscroll bounce, and iOS input auto-zoom', () => {
  const css = readAllCss();
  assert.match(css, /html\s*\{\s*overscroll-behavior-y:\s*none;\s*\}/);
  assert.match(css, /body\s*\{\s*overflow-x:\s*clip;\s*\}/);
  assert.match(css, /touch-action:\s*manipulation/);
  assert.match(css, /font-size:\s*max\(16px,\s*var\(--fs-md,\s*13px\)\)/);
});

test('standalone pages respect iOS safe-area insets and responsive tables', () => {
  const css = readAllCss();
  const closing = read('operations/closing/[id]/page.js');
  const resellerUi = read('reseller/ui.js');
  const linkBio = read('components/LinkBioPage.js');

  assert.match(css, /\.closing-print\s*\{[^}]*env\(safe-area-inset-top/s);
  assert.match(css, /\.receipt\s*\{[^}]*env\(safe-area-inset-top/s);
  assert.match(closing, /className="closing-print-table-wrap"/);
  assert.match(resellerUi, /100dvh/);
  assert.match(resellerUi, /env\(safe-area-inset-top/);
  assert.match(resellerUi, /fontSize:\s*16/);
  assert.match(linkBio, /100dvh/);
  assert.match(linkBio, /env\(safe-area-inset-top/);
});

test('branch-compare, commissions, profile, and mutation-report stack cleanly on mobile PWA', () => {
  const css = readAllCss();
  const branchCompare = read('settings/branch-compare/page.js');
  const commissions = read('commissions/page.js');
  const profile = read('profile/page.js');
  const mutationReport = read('inventory/mutation-report/page.js');

  assert.match(css, /\.branch-compare-table\s+td::before\s*\{[^}]*content:\s*attr\(data-label\)/s);
  assert.match(branchCompare, /data-label="Setelan"/);
  assert.match(commissions, /className="commissions-rules-grid"/);
  assert.doesNotMatch(profile, /repeat\(5,\s*1fr\)/);
  assert.match(profile, /repeat\(auto-fit,\s*minmax\(140px,\s*1fr\)\)/);
  assert.doesNotMatch(mutationReport, /label style=\{\{\s*minWidth:\s*150\s*\}\}/);
});
