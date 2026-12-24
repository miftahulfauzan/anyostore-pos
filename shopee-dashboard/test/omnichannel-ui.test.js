import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const html = readFileSync(resolve(root, 'index.html'), 'utf8');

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
