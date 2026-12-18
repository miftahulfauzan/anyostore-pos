const { readAllCss } = require('./helpers/read-css.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { THEME_OPTIONS, THEME_IDS, ALL_THEME_IDS } = require('../app/lib/themes.cjs');
const { readBrandAppearance, applyBrandAppearance } = require('../app/components/app-state.cjs');

const readFrontend = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const readBackend = (rel) => fs.readFileSync(path.join(__dirname, '..', '..', 'backend', rel), 'utf8');

test('tema punya tab sendiri di Setelan Toko, opsi sidebar gradasi/solid, dan tema kustom', () => {
  const page = readFrontend('app/store-settings/page.js') + '\n' + readFrontend('app/store-settings/constants.js') + '\n' + readFrontend('app/store-settings/ThemePickerTab.js');
  assert.match(page, /\{\s*key:\s*'tema',\s*label:\s*'Tema & tampilan'\s*\}/);
  assert.match(page, /tab === 'tema'/);
  assert.match(page, /theme-picker-grid/);
  assert.match(page, /theme-sidebar-style-switch/);
  assert.match(page, /theme_custom_button/);
  assert.match(page, /theme_custom_sidebar_top/);
  assert.match(page, /theme_custom_sidebar_bottom/);

  const strukBlock = page.match(/tab === 'struk'[\s\S]*?tab === 'template'/);
  assert.ok(strukBlock, 'blok tab struk harus ditemukan');
  assert.doesNotMatch(strukBlock[0], /Tema tampilan/);
  assert.doesNotMatch(page, /function saveReceipt\(\)[\s\S]{0,300}?theme:\s*form\.theme/);
});

test('setiap pilihan tema (14 preset + custom) mengubah tombol dan sidebar gradasi/solid', () => {
  const css = readAllCss();
  assert.ok(THEME_OPTIONS.length >= 14, 'harus tersedia minimal 14 pilihan tema preset');

  for (const id of ALL_THEME_IDS) {
    assert.match(css, new RegExp(`html\\[data-theme="${id}"\\]\\s*\\{[^}]*--action-bg:`));
    assert.match(css, new RegExp(`html\\.dark\\[data-theme="${id}"\\]\\s*\\{[^}]*--action-bg:`));
    assert.match(css, new RegExp(`html\\[data-theme="${id}"\\] \\.sidebar:not\\(\\.sidebar-warehouse\\)`));
  }
  for (const id of THEME_IDS) {
    assert.match(css, new RegExp(`html\\.dark\\[data-theme="${id}"\\] \\.sidebar:not\\(\\.sidebar-warehouse\\)`));
  }
  assert.match(css, /html\[data-theme\]\[data-sidebar-style="solid"\] \.sidebar:not\(\.sidebar-warehouse\)/);
  assert.match(css, /html\[data-theme="custom"\]\[data-sidebar-style="solid"\] \.sidebar:not\(\.sidebar-warehouse\)/);
});

test('app-state, AppStateProvider, dan backend menerima semua tema dan kunci kustomisasi', () => {
  const appState = readFrontend('app/components/app-state.cjs');
  const provider = readFrontend('app/components/AppStateProvider.js');
  const backendSettings = readBackend('src/routes/settings.js');

  for (const id of ALL_THEME_IDS) {
    assert.match(appState, new RegExp(`'${id}'`));
    assert.match(provider, new RegExp(`'${id}'`));
    assert.match(backendSettings, new RegExp(`'${id}'`));
  }
  for (const key of ['theme_sidebar_style', 'theme_font_scale', 'theme_custom_button', 'theme_custom_sidebar_top', 'theme_custom_sidebar_bottom']) {
    assert.match(backendSettings, new RegExp(`'${key}'`));
  }

  const storage = {
    getItem: (key) => ({
      pos_brand_sidebar_style: 'solid',
      pos_brand_font_scale: '115',
      pos_brand_custom: JSON.stringify({ button: '#AA1122', sidebarTop: '#112233', sidebarBottom: '#001122' }),
    })[key],
  };
  const appearance = readBrandAppearance(storage);
  assert.deepEqual(appearance, {
    sidebarStyle: 'solid',
    fontScale: 115,
    custom: { button: '#aa1122', sidebarTop: '#112233', sidebarBottom: '#001122' },
  });
  const props = {};
  const element = {
    dataset: {},
    style: {
      setProperty(k, v) { props[k] = v; },
      removeProperty(k) { delete props[k]; },
    },
  };
  applyBrandAppearance(appearance, element);
  assert.equal(element.dataset.sidebarStyle, 'solid');
  assert.equal(props['--custom-action-bg'], '#aa1122');
  assert.equal(props['--custom-sidebar-top'], '#112233');
  assert.equal(props['--custom-sidebar-bottom'], '#001122');
});
