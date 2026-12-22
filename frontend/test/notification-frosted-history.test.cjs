const { readAllCss } = require('./helpers/read-css.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const frontendDir = path.join(__dirname, '..');
const {
  MAX_ITEMS,
  readNotificationHistory,
  appendNotificationHistory,
  markAllNotificationsRead,
  clearNotificationHistory,
} = require(path.join(frontendDir, 'app/components/notification-history.cjs'));

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('notification history stores non-loading items, deduplicates, caps at MAX_ITEMS, marks read, and clears', () => {
  const storage = makeMemoryStorage();

  appendNotificationHistory({ type: 'loading', message: 'Memproses...', createdAt: 1000 }, storage);
  assert.equal(readNotificationHistory(storage).length, 0);

  appendNotificationHistory({ type: 'success', message: 'Produk diperbarui.', createdAt: 2000 }, storage);
  appendNotificationHistory({ type: 'success', message: 'Produk diperbarui.', createdAt: 2500 }, storage);
  assert.equal(readNotificationHistory(storage).length, 1);

  appendNotificationHistory({ type: 'error', message: 'Koneksi terputus.', createdAt: 5000 }, storage);
  const list = readNotificationHistory(storage);
  assert.equal(list.length, 2);
  assert.equal(list[0].type, 'error');
  assert.equal(list[0].read, false);

  const readList = markAllNotificationsRead(storage);
  assert.ok(readList.every((item) => item.read === true));

  for (let i = 0; i < MAX_ITEMS + 5; i += 1) {
    appendNotificationHistory({ type: 'info', message: `Info #${i}`, createdAt: 10000 + i * 2000 }, storage);
  }
  assert.equal(readNotificationHistory(storage).length, MAX_ITEMS);

  clearNotificationHistory(storage);
  assert.equal(readNotificationHistory(storage).length, 0);
});

test('NotificationCenter uses Soft Bulat 3A style and AppShell mounts NotificationHistoryButton', () => {
  const css = readAllCss();
  const shell = fs.readFileSync(path.join(frontendDir, 'app/components/AppShell.js'), 'utf8');
  const center = fs.readFileSync(path.join(frontendDir, 'app/components/NotificationCenter.js'), 'utf8');

  assert.match(css, /\.notification-popup[\s\S]*border-radius:\s*16px/);
  assert.match(css, /\.notification-popup\.success[\s\S]*background:\s*#ecfdf5/);
  assert.match(css, /\.notification-popup\.error[\s\S]*background:\s*#fff1f2/);
  assert.match(css, /@keyframes glassPilEnter/);
  assert.match(center, /notification-title/);
  assert.match(center, /appendNotificationHistory/);
  assert.match(shell, /<NotificationHistoryButton \/>/);
});
