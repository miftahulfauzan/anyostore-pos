import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const html = readFileSync(resolve(root, 'index.html'), 'utf8');
const appSource = readFileSync(resolve(root, 'src/app.js'), 'utf8');
const omnichannelSource = readFileSync(resolve(root, 'src/omnichannel.js'), 'utf8');

test('dashboard does not ship demo catalog or demo labels', () => {
  for (const forbidden of ['Kaos Oversize Basic', 'Kemeja Linen Santai', 'Vest Rajut Casual', 'keywordData', 'Mode demo', 'Data demo']) {
    assert.equal(html.includes(forbidden), false, `dummy text masih ada di index.html: ${forbidden}`);
    assert.equal(appSource.includes(forbidden), false, `dummy text masih ada di app.js: ${forbidden}`);
  }
});

test('omnichannel shell preserves every feature view and navigation target', () => {
  const views = ['omnichannel', 'overview', 'tasks', 'finance', 'orders', 'inbox', 'promos', 'ads', 'health', 'affiliate', 'video', 'products', 'titles', 'tiktok'];
  for (const view of views) {
    assert.ok(html.includes(`data-view="${view}"`), `nav item hilang: ${view}`);
    assert.ok(html.includes(`data-views="${view}"`) || html.includes(`data-views="overview ${view}"`) || html.includes(` ${view}`), `section view hilang: ${view}`);
  }
  assert.ok(html.includes('data-views="overview finance"'));
  assert.ok(html.includes('id="omnichannel"'));
  assert.ok(html.includes('src="./src/omnichannel.js"'));
  assert.ok(html.includes('id="channel-status-strip"'));
});

test('omnichannel shell exposes filter, loading, error, and empty-state controls', () => {
  const ids = ['omni-error', 'omni-error-text', 'omni-retry-button', 'omni-refresh-button', 'omni-empty', 'omni-order-filter', 'omni-health-count', 'omni-empty-connect-shopee', 'omni-empty-connect-tiktok'];
  for (const id of ids) assert.ok(html.includes(`id="${id}"`), `elemen UX hilang: #${id}`);
  assert.ok(html.includes('data-omni-order-filter="all"'));
  assert.ok(html.includes('data-omni-order-filter="shopee"'));
  assert.ok(html.includes('data-omni-order-filter="tiktok"'));
  assert.ok(omnichannelSource.includes('renderErrorBanner'));
  assert.ok(omnichannelSource.includes('setOmniBusy'));
  assert.ok(omnichannelSource.includes('buildHealthItems'));
  assert.ok(omnichannelSource.includes('status-pill'));
});

test('omnichannel shell keeps critical controls and modal ids intact', () => {
  const ids = [
    'login-screen', 'login-form', 'dashboard-shell', 'sidebar', 'global-search', 'shop-select',
    'connect-button', 'refresh-button', 'export-pdf-button', 'date-from', 'date-to', 'apply-date-button',
    'task-nav-badge', 'chat-nav-badge', 'orders-table-body', 'product-table-body', 'chat-conv-list',
    'chat-thread-body', 'finance-chart', 'ads-campaign-table', 'tiktok-pos-panel', 'pos-sync-modal',
    'password-modal', 'weekly-report-modal', 'backup-modal', 'audit-modal',
  ];
  for (const id of ids) assert.ok(html.includes(`id="${id}"`), `elemen hilang: #${id}`);
  assert.ok(html.includes('id="theme-toggle-button"'));
  assert.ok(html.includes('id="logout-button"'));
});
