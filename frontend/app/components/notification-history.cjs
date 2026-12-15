const STORAGE_KEY = 'pos_notification_history';
const MAX_ITEMS = 30;

const PAGE_LABELS = [
  ['/pos', 'Kasir (POS)'],
  ['/history', 'Riwayat Transaksi'],
  ['/inventory/transfers', 'Transfer Stok'],
  ['/inventory/mutations', 'Mutasi Stok'],
  ['/inventory/incoming', 'Stok Masuk'],
  ['/inventory/outgoing', 'Stok Keluar'],
  ['/inventory/opname', 'Stok Opname'],
  ['/inventory/barcodes', 'Cetak Barcode'],
  ['/inventory', 'Stok Produk'],
  ['/products', 'Produk'],
  ['/customers', 'Pelanggan'],
  ['/closing', 'Closing Kasir'],
  ['/finance', 'Keuangan'],
  ['/expenses', 'Pengeluaran'],
  ['/reports', 'Laporan'],
  ['/dashboard', 'Dashboard'],
  ['/settings', 'Pengaturan'],
  ['/store-settings', 'Pengaturan Toko'],
  ['/users', 'Pengguna'],
  ['/promotions', 'Promosi'],
  ['/commissions', 'Komisi'],
  ['/profile', 'Akun Saya'],
];

function pageLabel(pathname) {
  const path = String(pathname || '');
  const hit = PAGE_LABELS.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`));
  return hit ? hit[1] : '';
}

const ACTION_LABELS = {
  POST: 'Data dibuat atau dikirim',
  PUT: 'Data diperbarui',
  PATCH: 'Data diperbarui',
  DELETE: 'Data dihapus',
};

function actionLabel(method) {
  return ACTION_LABELS[String(method || '').toUpperCase()] || '';
}

function formatWibTime(timestamp) {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

function readNotificationHistory(storage) {
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return [];
  try {
    const raw = store.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeNotificationHistory(items, storage) {
  const store = storage || (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)));
  } catch {
    // Abaikan kuota/storage yang diblokir.
  }
}

function appendNotificationHistory(entry, storage) {
  const message = String(entry?.message || '').trim();
  const type = entry?.type || 'info';
  if (!message || type === 'loading') return readNotificationHistory(storage);

  const now = Number(entry?.createdAt) || Date.now();
  const current = readNotificationHistory(storage);
  const latest = current[0];
  if (latest && latest.message === message && latest.type === type && now - latest.createdAt < 1500) {
    return current;
  }

  const next = [
    {
      id: `${now}-${Math.random().toString(36).slice(2, 7)}`,
      type,
      message,
      source: String(entry?.source || '').trim(),
      createdAt: now,
      timeLabel: formatWibTime(now),
      read: false,
    },
    ...current,
  ].slice(0, MAX_ITEMS);

  writeNotificationHistory(next, storage);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pos:notification-history-change', { detail: next }));
  }
  return next;
}

function markAllNotificationsRead(storage) {
  const current = readNotificationHistory(storage);
  if (!current.some((item) => !item.read)) return current;
  const next = current.map((item) => ({ ...item, read: true }));
  writeNotificationHistory(next, storage);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pos:notification-history-change', { detail: next }));
  }
  return next;
}

function clearNotificationHistory(storage) {
  writeNotificationHistory([], storage);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pos:notification-history-change', { detail: [] }));
  }
  return [];
}

module.exports = {
  STORAGE_KEY,
  MAX_ITEMS,
  formatWibTime,
  pageLabel,
  actionLabel,
  readNotificationHistory,
  appendNotificationHistory,
  markAllNotificationsRead,
  clearNotificationHistory,
};
