export const TABS = [
  { key: 'identitas', label: 'Identitas & kontak' },
  { key: 'tema', label: 'Tema & tampilan' },
  { key: 'landing', label: 'Landing & aturan' },
  { key: 'penjualan', label: 'Penjualan & stok' },
  { key: 'struk', label: 'Struk & printer' },
  { key: 'template', label: 'Template struk' },
  { key: 'ongkir', label: 'Ongkir' },
  { key: 'pajak', label: 'Pajak & harga' },
  { key: 'notifikasi', label: 'Notifikasi' },
  { key: 'sinkronisasi', label: 'Sinkronisasi produk' },
  { key: 'administrasi', label: 'Administrasi' },
];

export const SETTINGS_GROUPS = [
  { label: 'Toko', keys: ['identitas', 'tema', 'landing'] },
  { label: 'Operasional', keys: ['penjualan', 'struk', 'template'] },
  { label: 'Layanan & administrasi', keys: ['ongkir', 'pajak', 'notifikasi', 'sinkronisasi', 'administrasi'] },
];

export const TEMPLATE_TOGGLES = [
  ['receipt_show_logo', 'Logo'],
  ['receipt_show_address', 'Alamat'],
  ['receipt_show_wa', 'Nomor WA'],
  ['receipt_show_npwp', 'NPWP'],
  ['receipt_show_cashier', 'Kasir'],
  ['receipt_show_customer', 'Pelanggan'],
  ['receipt_show_payment', 'Metode bayar'],
  ['receipt_show_paid', 'Dibayar'],
  ['receipt_show_change', 'Kembalian'],
];

export const TEMPLATE_TEXTS = [
  ['receipt_title_info', 'Judul informasi', 'INFORMASI TRANSAKSI'],
  ['receipt_title_products', 'Judul produk', 'PRODUK'],
  ['receipt_label_invoice', 'Label invoice', 'Invoice'],
  ['receipt_label_date', 'Label tanggal', 'Tanggal'],
  ['receipt_label_cashier', 'Label kasir', 'Kasir'],
  ['receipt_label_customer', 'Label pelanggan', 'Pelanggan'],
  ['receipt_label_subtotal', 'Label subtotal', 'Subtotal'],
  ['receipt_label_discount', 'Label diskon', 'Diskon'],
  ['receipt_label_total', 'Label total', 'Total'],
  ['receipt_label_paid', 'Label dibayar', 'Dibayar'],
  ['receipt_label_change', 'Label kembalian', 'Kembalian'],
];

export const BOOL = [['true', 'Ya'], ['false', 'Tidak']];
export const CATALOG_SORTS = [['newest', 'Terbaru'], ['price_asc', 'Harga Termurah'], ['price_desc', 'Harga Termahal'], ['name', 'Nama A-Z']];
export const emptyBankAccount = () => ({ bank: '', number: '', holder: '' });

// Daftar kurir disimpan sebagai JSON string; terima juga input "jne,jnt".
export function parseCouriers(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.map(String).map((item) => item.trim()).filter(Boolean);
  } catch { /* bukan JSON, lanjut pecah per koma */ }
  return raw.replaceAll('[', '').replaceAll(']', '').replaceAll('"', '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

