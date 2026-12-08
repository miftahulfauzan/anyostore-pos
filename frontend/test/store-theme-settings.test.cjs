const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { THEME_OPTIONS, THEME_IDS } = require('../app/lib/themes.cjs');

const readFrontend = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const readBackend = (rel) => fs.readFileSync(path.join(__dirname, '..', '..', 'backend', rel), 'utf8');

test('tema punya tab sendiri di Setelan Toko dan tidak lagi di tab Struk & printer', () => {
  const page = readFrontend('app/store-settings/page.js');
  assert.match(page, /\{\s*key:\s*'tema',\s*label:\s*'Tema & tampilan'\s*\}/);
  assert.match(page, /tab === 'tema'/);
  assert.match(page, /theme-picker-grid/);

  const strukBlock = page.match(/tab === 'struk'[\s\S]*?tab === 'template'/);
  assert.ok(strukBlock, 'blok tab struk harus ditemukan');
  assert.doesNotMatch(strukBlock[0], /Tema tampilan/);
  assert.doesNotMatch(page, /function saveReceipt\(\)[\s\S]{0,300}?theme:\s*form\.theme/);
});

test('setiap pilihan tema mengubah warna tombol (--action-bg) dan sidebar toko di mode terang & gelap', () => {
  const css = readFrontend('app/globals.css');
  assert.ok(THEME_OPTIONS.length >= 6, 'harus tersedia beragam pilihan tema');

  for (const id of THEME_IDS) {
    assert.match(css, new RegExp(`html\\[data-theme="${id}"\\]\\s*\\{[^}]*--action-bg:`));
    assert.match(css, new RegExp(`html\\.dark\\[data-theme="${id}"\\]\\s*\\{[^}]*--action-bg:`));
    assert.match(css, new RegExp(`html\\[data-theme="${id}"\\] \\.sidebar:not\\(\\.sidebar-warehouse\\)`));
    assert.match(css, new RegExp(`html\\.dark\\[data-theme="${id}"\\] \\.sidebar:not\\(\\.sidebar-warehouse\\)`));
  }
});

test('app-state, AppStateProvider, dan backend menerima semua tema yang tersedia', () => {
  const appState = readFrontend('app/components/app-state.cjs');
  const provider = readFrontend('app/components/AppStateProvider.js');
  const backendSettings = readBackend('src/routes/settings.js');

  for (const id of THEME_IDS) {
    assert.match(appState, new RegExp(`'${id}'`));
    assert.match(provider, new RegExp(`'${id}'`));
    assert.match(backendSettings, new RegExp(`'${id}'`));
  }
});
