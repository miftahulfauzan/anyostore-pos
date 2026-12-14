'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Plus, RefreshCcw } from 'lucide-react';
import AppShell from '../components/AppShell';
import { applyBrandAppearance } from '../components/app-state.cjs';
import { useAppSession } from '../components/AppStateProvider';
import SafeImage from '../components/SafeImage';
import { localDateString } from '../lib/local-date';
import { RECEIPT_SAMPLE, isOn, receiptPreviewRows } from '../lib/receipt-template';
import { DEFAULT_CUSTOM_THEME, THEME_OPTIONS, normalizeSidebarStyle, sanitizeHexColor } from '../lib/themes.cjs';

function normalizeFontScale(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 100;
  return Math.min(125, Math.max(85, Math.round(parsed / 5) * 5));
}

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
const headers = () => ({ 'Content-Type': 'application/json' });
const mediaUrl = (path) => {
  if (!path) return '';
  if (/^https?:/i.test(path)) return path;
  return path.startsWith('/') ? path : `/${path}`;
};

const TABS = [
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

const SETTINGS_GROUPS = [
  { label: 'Toko', keys: ['identitas', 'tema', 'landing'] },
  { label: 'Operasional', keys: ['penjualan', 'struk', 'template'] },
  { label: 'Layanan & administrasi', keys: ['ongkir', 'pajak', 'notifikasi', 'sinkronisasi', 'administrasi'] },
];

const TEMPLATE_TOGGLES = [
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

const TEMPLATE_TEXTS = [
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

const BOOL = [['true', 'Ya'], ['false', 'Tidak']];
const CATALOG_SORTS = [['newest', 'Terbaru'], ['price_asc', 'Harga Termurah'], ['price_desc', 'Harga Termahal'], ['name', 'Nama A-Z']];
const emptyBankAccount = () => ({ bank: '', number: '', holder: '' });

// Daftar kurir disimpan sebagai JSON string; terima juga input "jne,jnt".
function parseCouriers(value) {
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

export default function StoreSettingsPage() {
  const { user } = useAppSession();
  const isOwner = user?.role === 'owner';
  const [tab, setTab] = useState('identitas');
  const [stores, setStores] = useState([]);
  const [branch, setBranch] = useState('');
  const [settingsBranch, setSettingsBranch] = useState('');
  const [form, setForm] = useState({});
  const [catalogSources, setCatalogSources] = useState(null);
  const [catalogSourceError, setCatalogSourceError] = useState('');
  const [grosirBanks, setGrosirBanks] = useState([]);
  const [waList, setWaList] = useState(['', '', '']);
  const [rates, setRates] = useState([]);
  const [rateForm, setRateForm] = useState({ area: '', cost: '', cost_per_kg: '' });
  const [originQuery, setOriginQuery] = useState('');
  const [originResults, setOriginResults] = useState([]);
  const [originLoading, setOriginLoading] = useState(false);
  const [newBranch, setNewBranch] = useState({ name: '', address: '', phone: '', email: '', source_branch_id: '', price_multiplier: '1', clone_photos: true });
  const [syncRules, setSyncRules] = useState([]);
  const [syncLoading, setSyncLoading] = useState(false);
  const [syncRunningId, setSyncRunningId] = useState('');
  const [syncSavingId, setSyncSavingId] = useState('');
  const [syncSummary, setSyncSummary] = useState('');
  const [newSyncRule, setNewSyncRule] = useState({
    source_branch_id: '',
    target_branch_id: '',
    is_enabled: true,
    sync_media: true,
    sync_variants: true,
    sync_info: true,
    sync_price: false,
    sync_create: true,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState('');
  const [message, setMessage] = useState('');
  const [previewZoom, setPreviewZoom] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef(null);
  const settingsRequest = useRef(0);

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const loadBranches = useCallback(async () => {
    const response = await fetch(api + '/settings/branches', { headers: headers() });
    const body = await response.json();
    if (!response.ok) throw new Error(body.message || 'Gagal memuat cabang');
    const list = Array.isArray(body.data) ? body.data : [];
    setStores(list);
    return list;
  }, []);

  const loadSettings = useCallback(async (branchId) => {
    const request = ++settingsRequest.current;
    setLoading(true);
    setError('');
    try {
      const response = await fetch(api + '/settings' + (branchId ? `?branch_id=${branchId}` : ''), { headers: headers() });
      const body = await response.json();
      if (request !== settingsRequest.current) return;
      if (!response.ok) throw new Error(body.message || 'Gagal memuat setelan toko');
      const data = body.data || {};
      const next = {};
      for (const [key, value] of Object.entries(data)) {
        if (key === 'whatsapp_numbers' || key === 'rapidapi_key_set' || key === 'grosir_bank_accounts') continue;
        next[key] = value == null ? '' : String(value);
      }
      setForm(next);
      setGrosirBanks(Array.isArray(data.grosir_bank_accounts) ? data.grosir_bank_accounts : []);
      setSettingsBranch(branchId);
      let numbers = [];
      if (Array.isArray(data.whatsapp_numbers)) numbers = data.whatsapp_numbers.map(String).filter(Boolean);
      else if (typeof data.whatsapp_numbers === 'string') {
        try {
          const parsed = JSON.parse(data.whatsapp_numbers);
          if (Array.isArray(parsed)) numbers = parsed.map(String).filter(Boolean);
        } catch { /* pakai kolom tunggal */ }
      }
      if (!numbers.length) {
        numbers = [data.whatsapp_number, data.whatsapp_number_2, data.whatsapp_number_3]
          .map((value) => String(value || '').trim()).filter(Boolean);
      }
      setWaList([numbers[0] || '', numbers[1] || '', numbers[2] || '']);
      const rateResponse = await fetch(`${api}/settings/shipping-rates?branch_id=${branchId}`, { headers: headers() });
      const rateBody = await rateResponse.json();
      if (request === settingsRequest.current) setRates(rateResponse.ok ? (rateBody.data || []) : []);
    } catch (loadError) {
      if (request === settingsRequest.current) setError(loadError.message);
    } finally {
      if (request === settingsRequest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const list = await loadBranches();
        if (!active) return;
        const initial = list[0] ? String(list[0].id) : '';
        setBranch(initial);
        if (initial) await loadSettings(initial);
      } catch (loadError) {
        if (active) {
          setError(loadError.message);
          setLoading(false);
        }
      }
    })();
    return () => { active = false; };
  }, [loadBranches, loadSettings]);

  useEffect(() => {
    if (!isOwner || tab !== 'landing') return;
    const controller = new AbortController();
    fetch(`${api}/settings/catalog-sources`, { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.message || 'Gagal memuat sumber katalog');
        if (!controller.signal.aborted) {
          setCatalogSourceError('');
          setCatalogSources(body.data);
        }
      })
      .catch((cause) => { if (!controller.signal.aborted) setCatalogSourceError(cause.message); });
    return () => controller.abort();
  }, [isOwner, tab]);

  const loadSyncRules = useCallback(async () => {
    setSyncLoading(true);
    try {
      const response = await fetch(`${api}/settings/product-sync`, { headers: headers() });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Gagal memuat aturan sinkronisasi');
      setSyncRules(Array.isArray(body.data) ? body.data : []);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setSyncLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOwner || tab !== 'sinkronisasi') return;
    loadSyncRules();
  }, [isOwner, tab, loadSyncRules]);

  async function changeBranch(value) {
    setBranch(value);
    setMessage('');
    await loadSettings(value);
  }

  async function save(payload, note = 'Setelan toko tersimpan.') {
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const body = { branch_id: Number(branch), ...payload };
      const response = await fetch(api + '/settings', {
        method: 'PUT',
        headers: headers(),
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Gagal menyimpan setelan');
      setMessage(note);
      await loadSettings(branch);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  function saveIdentity() {
    save({
      store_name: form.store_name ?? '',
      store_address: form.store_address ?? '',
      store_phone: form.store_phone ?? '',
      store_email: form.store_email ?? '',
      store_tax_id: form.store_tax_id ?? '',
      show_logo: form.show_logo || 'true',
    });
  }

  function saveWhatsapp() {
    const clean = waList.map((value) => String(value).trim()).filter(Boolean);
    save({
      whatsapp_number: clean[0] || '',
      whatsapp_number_2: clean[1] || '',
      whatsapp_number_3: clean[2] || '',
      whatsapp_numbers: JSON.stringify(clean),
    }, 'Nomor WhatsApp tersimpan.');
  }

  async function saveCatalogSources(event) {
    event.preventDefault();
    setSaving(true);
    setCatalogSourceError('');
    setMessage('');
    try {
      const response = await fetch(`${api}/settings/catalog-sources`, {
        method: 'PUT', headers: headers(),
        body: JSON.stringify({ grosir: Number(catalogSources.grosir) || null, reseller: Number(catalogSources.reseller) || null }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Gagal menyimpan sumber katalog');
      setCatalogSources(body.data);
      setMessage('Sumber katalog tersimpan.');
    } catch (cause) {
      setCatalogSourceError(cause.message);
    } finally { setSaving(false); }
  }

  function updateSyncRuleField(ruleId, field, value) {
    setSyncRules((current) => current.map((item) => (item.id === ruleId ? { ...item, [field]: value } : item)));
  }

  async function saveSyncRule(rule) {
    setSyncSavingId(String(rule.id));
    setError('');
    setMessage('');
    try {
      const response = await fetch(`${api}/settings/product-sync`, {
        method: 'PUT',
        headers: headers(),
        body: JSON.stringify({
          source_branch_id: Number(rule.source_branch_id),
          target_branch_id: Number(rule.target_branch_id),
          is_enabled: Boolean(rule.is_enabled),
          sync_media: Boolean(rule.sync_media),
          sync_variants: Boolean(rule.sync_variants),
          sync_info: Boolean(rule.sync_info),
          sync_price: Boolean(rule.sync_price),
          sync_create: Boolean(rule.sync_create),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Gagal menyimpan aturan sinkronisasi');
      setSyncRules((current) => current.map((item) => (item.id === rule.id ? body.data : item)));
      setMessage(`Aturan sinkronisasi ${rule.source_branch_name} → ${rule.target_branch_name} tersimpan.`);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSyncSavingId('');
    }
  }

  async function runSyncRule(rule) {
    setSyncRunningId(String(rule.id));
    setError('');
    setMessage('');
    setSyncSummary('');
    try {
      const response = await fetch(`${api}/settings/product-sync/run`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({
          rule_id: rule.id,
          sync_media: Boolean(rule.sync_media),
          sync_variants: Boolean(rule.sync_variants),
          sync_info: Boolean(rule.sync_info),
          sync_price: Boolean(rule.sync_price),
          sync_create: Boolean(rule.sync_create),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Gagal menyamakan produk');
      const d = body.data || {};
      const parts = [
        `${d.updated || 0} produk diperbarui`,
        `${d.created || 0} produk baru dibuat`,
        `${d.files_copied || 0} file foto/video disalin`,
        `${d.variants_synced || 0} varian disamakan`,
      ];
      if (d.skipped_no_target) parts.push(`${d.skipped_no_target} dilewati (belum ada di target)`);
      if (Array.isArray(d.errors) && d.errors.length) parts.push(`${d.errors.length} batch gagal`);
      setSyncSummary(`Hasil sinkronisasi ${rule.source_branch_name} → ${rule.target_branch_name}: ${parts.join(', ')}.`);
      await loadSyncRules();
    } catch (runError) {
      setError(runError.message);
    } finally {
      setSyncRunningId('');
    }
  }

  async function deleteSyncRule(rule) {
    if (!confirm(`Hapus aturan sinkronisasi ${rule.source_branch_name} → ${rule.target_branch_name}?`)) return;
    setSyncSavingId(String(rule.id));
    setError('');
    setMessage('');
    try {
      const response = await fetch(`${api}/settings/product-sync/${rule.id}`, { method: 'DELETE', headers: headers() });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Gagal menghapus aturan');
      setSyncRules((current) => current.filter((item) => item.id !== rule.id));
      setMessage('Aturan sinkronisasi dihapus.');
    } catch (delError) {
      setError(delError.message);
    } finally {
      setSyncSavingId('');
    }
  }

  async function createSyncRule(event) {
    event.preventDefault();
    setSyncSavingId('new');
    setError('');
    setMessage('');
    try {
      const response = await fetch(`${api}/settings/product-sync`, {
        method: 'PUT',
        headers: headers(),
        body: JSON.stringify({
          source_branch_id: Number(newSyncRule.source_branch_id),
          target_branch_id: Number(newSyncRule.target_branch_id),
          is_enabled: Boolean(newSyncRule.is_enabled),
          sync_media: Boolean(newSyncRule.sync_media),
          sync_variants: Boolean(newSyncRule.sync_variants),
          sync_info: Boolean(newSyncRule.sync_info),
          sync_price: Boolean(newSyncRule.sync_price),
          sync_create: Boolean(newSyncRule.sync_create),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Gagal menambah aturan sinkronisasi');
      await loadSyncRules();
      setNewSyncRule({
        source_branch_id: '',
        target_branch_id: '',
        is_enabled: true,
        sync_media: true,
        sync_variants: true,
        sync_info: true,
        sync_price: false,
        sync_create: true,
      });
      setMessage('Aturan sinkronisasi ditambahkan.');
    } catch (createError) {
      setError(createError.message);
    } finally {
      setSyncSavingId('');
    }
  }

  function saveLanding() {
    save({
      landing_page_size: form.landing_page_size || '24',
      min_order_qty: form.min_order_qty || '0',
      ...(form.catalog_min_stock_default !== 'true' ? { catalog_min_available_stock: Number(catalogMinStock) } : {}),
      catalog_low_stock_mode: form.catalog_low_stock_mode || 'hide',
      catalog_default_sort: form.catalog_default_sort || 'newest',
      grosir_bank_accounts: grosirBanks,
      reseller_min_order_qty: Number(form.reseller_min_order_qty ?? 1),
      reseller_reservation_hours: Number(form.reseller_reservation_hours ?? 72),
      home_catalog_product_limit: Number(form.home_catalog_product_limit ?? 4),
      home_catalog_prioritize_photos: form.home_catalog_prioritize_photos !== 'false',
      // Tautan marketplace: pembeli diarahkan ke pencarian di dalam toko Shopee
      // (kata kunci = nama produk) dan ke profil TikTok toko.
      marketplace_shopee_shop_id: String(form.marketplace_shopee_shop_id || '').replace(/[^0-9]/g, ''),
      marketplace_shopee_search_url: String(form.marketplace_shopee_search_url || '').trim(),
      marketplace_tiktok_shop_url: form.marketplace_tiktok_shop_url || '',
      marketplace_show_on_cards: form.marketplace_show_on_cards || 'false',
    }, 'Aturan landing tersimpan.');
  }

  function currentCustomTheme(nextForm = form) {
    return {
      button: sanitizeHexColor(nextForm.theme_custom_button, DEFAULT_CUSTOM_THEME.button),
      sidebarTop: sanitizeHexColor(nextForm.theme_custom_sidebar_top, DEFAULT_CUSTOM_THEME.sidebarTop),
      sidebarBottom: sanitizeHexColor(nextForm.theme_custom_sidebar_bottom, DEFAULT_CUSTOM_THEME.sidebarBottom),
    };
  }

  function previewAppearance(nextForm) {
    if (typeof document === 'undefined') return;
    const themeId = nextForm.theme || 'blue';
    const sidebarStyle = normalizeSidebarStyle(nextForm.theme_sidebar_style);
    const fontScale = normalizeFontScale(nextForm.theme_font_scale);
    document.documentElement.dataset.theme = themeId;
    applyBrandAppearance({ sidebarStyle, fontScale, custom: currentCustomTheme(nextForm) }, document.documentElement);
  }

  function selectThemePreview(themeId) {
    const nextForm = { ...form, theme: themeId };
    set('theme', themeId);
    previewAppearance(nextForm);
  }

  function selectSidebarStylePreview(style) {
    const normalized = normalizeSidebarStyle(style);
    const nextForm = { ...form, theme_sidebar_style: normalized };
    set('theme_sidebar_style', normalized);
    previewAppearance(nextForm);
  }

  function selectFontScalePreview(scale) {
    const normalized = normalizeFontScale(scale);
    const nextForm = { ...form, theme_font_scale: String(normalized) };
    set('theme_font_scale', String(normalized));
    previewAppearance(nextForm);
  }

  function updateCustomColor(field, value) {
    const nextForm = { ...form, theme: 'custom', [field]: value };
    setForm(nextForm);
    previewAppearance(nextForm);
  }

  function copyPresetToCustom(presetId) {
    const preset = THEME_OPTIONS.find((item) => item.id === presetId) || THEME_OPTIONS[0];
    const nextForm = {
      ...form,
      theme: 'custom',
      theme_custom_button: preset.button,
      theme_custom_sidebar_top: preset.sidebarTop,
      theme_custom_sidebar_bottom: preset.sidebarBottom,
    };
    setForm(nextForm);
    previewAppearance(nextForm);
  }

  async function saveTheme() {
    const theme = form.theme || 'blue';
    const sidebarStyle = normalizeSidebarStyle(form.theme_sidebar_style);
    const fontScale = normalizeFontScale(form.theme_font_scale);
    const custom = currentCustomTheme();
    const label = theme === 'custom' ? 'Kustom' : (THEME_OPTIONS.find((item) => item.id === theme)?.label || theme);
    await save({
      theme,
      theme_sidebar_style: sidebarStyle,
      theme_font_scale: String(fontScale),
      theme_custom_button: custom.button,
      theme_custom_sidebar_top: custom.sidebarTop,
      theme_custom_sidebar_bottom: custom.sidebarBottom,
    }, `Tema ${label} (${sidebarStyle === 'solid' ? 'Solid' : 'Gradasi'}, font ${fontScale}%) tersimpan untuk ${store.name || 'toko ini'}.`);
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = theme;
      applyBrandAppearance({ sidebarStyle, fontScale, custom }, document.documentElement);
      try {
        localStorage.setItem('pos_brand_theme', theme);
        localStorage.setItem('pos_brand_sidebar_style', sidebarStyle);
        localStorage.setItem('pos_brand_font_scale', String(fontScale));
        localStorage.setItem('pos_brand_custom', JSON.stringify(custom));
      } catch { /* Storage is optional. */ }
    }
  }

  function saveReceipt() {
    save({
      printer_size: form.printer_size || '80',
      invoice_prefix: form.invoice_prefix || 'INV',
      order_prefix: form.order_prefix || 'PO',
      auto_print: form.auto_print || 'false',
      show_cashier: form.show_cashier || 'true',
      show_barcode: form.show_barcode || 'false',
      show_qr: form.show_qr || 'false',
    }, 'Setelan struk & printer tersimpan.');
  }

  function saveTemplate() {
    const payload = {};
    for (const [key] of TEMPLATE_TOGGLES) payload[key] = isOn(form[key]) ? 'true' : 'false';
    for (const [key] of TEMPLATE_TEXTS) payload[key] = form[key] ?? '';
    payload.receipt_header = form.receipt_header ?? '';
    payload.receipt_closing = form.receipt_closing ?? '';
    payload.receipt_footer = form.receipt_footer ?? '';
    payload.receipt_note = form.receipt_note ?? '';
    payload.receipt_separator = form.receipt_separator || 'dash';
    payload.receipt_font = form.receipt_font || 'b';
    payload.receipt_margin = form.receipt_margin ?? '';
    save(payload, 'Template struk tersimpan. Aplikasi Android akan memakai setelan ini saat mencetak.');
  }

  function saveOngkir(event) {
    event?.preventDefault();
    save({
      ongkir_provider: form.ongkir_provider === 'rajaongkir' ? 'rajaongkir' : 'manual',
      rajaongkir_api_key: form.rajaongkir_api_key ?? '',
      rajaongkir_origin_id: form.rajaongkir_origin_id ?? '',
      rajaongkir_origin_label: form.rajaongkir_origin_label ?? '',
      ongkir_couriers: JSON.stringify(parseCouriers(form.ongkir_couriers)),
    }, 'Setelan ongkir tersimpan.');
  }

  function saveTax() {
    save({
      tax_rate: form.tax_rate ?? '',
      prices_include_tax: form.prices_include_tax || 'false',
    }, 'Setelan pajak & harga tersimpan.');
  }

  function saveNotification() {
    save({
      low_stock_alert: form.low_stock_alert || 'false',
      low_stock_email: form.low_stock_email ?? '',
      daily_email_enabled: form.daily_email_enabled || 'false',
      daily_email_to: form.daily_email_to ?? '',
      daily_email_from: form.daily_email_from ?? '',
      daily_email_time: form.daily_email_time || '07:00',
      daily_email_api_key: form.daily_email_api_key ?? '',
    }, 'Setelan notifikasi tersimpan.');
  }

  async function uploadLogo(file, key) {
    if (!file) return;
    setUploading(key);
    setError('');
    try {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Gagal membaca file'));
        reader.readAsDataURL(file);
      });
      const response = await fetch(`${api}/settings/logo-data?branch_id=${branch}`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ content_type: file.type, filename: file.name, data_url: dataUrl, key }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Gagal mengunggah logo');
      setMessage(key === 'invoice_logo' ? 'Logo kepala invoice tersimpan.' : 'Logo toko tersimpan.');
      await loadSettings(branch);
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
      setUploading('');
    }
  }

  async function deleteLogo(key) {
    try {
      const response = await fetch(`${api}/settings/logo?branch_id=${branch}&key=${key}`, { method: 'DELETE', headers: headers() });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Gagal menghapus logo');
      setMessage('Logo dihapus.');
      await loadSettings(branch);
    } catch (deleteError) {
      setError(deleteError.message);
    }
  }

  async function searchOrigin() {
    const query = originQuery.trim();
    if (query.length < 3) return;
    setOriginLoading(true);
    try {
      const response = await fetch(`${api}/public/shipping/destinations?branch_id=${branch}&q=${encodeURIComponent(query)}`);
      const body = await response.json();
      setOriginResults(Array.isArray(body.data) ? body.data : []);
    } catch {
      setOriginResults([]);
    } finally {
      setOriginLoading(false);
    }
  }

  async function saveRate(event) {
    event.preventDefault();
    if (saving) return;
    setError('');
    setSaving(true);
    try {
      const response = await fetch(api + '/settings/shipping-rates', {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ ...rateForm, branch_id: Number(branch) }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Gagal menyimpan tarif');
      setRateForm({ area: '', cost: '', cost_per_kg: '' });
      setMessage('Tarif ongkir tersimpan.');
      await loadSettings(branch);
    } catch (rateError) {
      setError(rateError.message);
    } finally {
      setSaving(false);
    }
  }

  async function removeRate(id) {
    if (saving) return;
    setSaving(true);
    try {
      const response = await fetch(`${api}/settings/shipping-rates/${id}?branch_id=${branch}`, { method: 'DELETE', headers: headers() });
      if (response.ok) await loadSettings(branch);
    } finally {
      setSaving(false);
    }
  }

  async function changeType(type) {
    const response = await fetch(`${api}/settings/branches/${branch}/type`, {
      method: 'PUT', headers: headers(), body: JSON.stringify({ type }),
    });
    if (response.ok) {
      setMessage('Tipe cabang diperbarui.');
      await loadBranches();
      await loadSettings(branch);
    }
  }

  async function toggleSemiGrosir(enabled) {
    const response = await fetch(`${api}/settings/branches/${branch}/pricing`, {
      method: 'PUT', headers: headers(), body: JSON.stringify({ semi_grosir_enabled: enabled }),
    });
    if (response.ok) {
      setMessage('Aturan semi grosir diperbarui.');
      await loadBranches();
    }
  }

  async function createBranch(event) {
    event.preventDefault();
    if (saving) return;
    setError('');
    setSaving(true);
    try {
      const response = await fetch(api + '/settings/branches', {
        method: 'POST', headers: headers(),
        body: JSON.stringify({ ...newBranch, price_multiplier: Number(newBranch.price_multiplier) || 1 }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Gagal menambah toko');
      setMessage(`Toko ${newBranch.name} dibuat.`);
      setNewBranch({ name: '', address: '', phone: '', email: '', source_branch_id: '', price_multiplier: '1', clone_photos: true });
      const list = await loadBranches();
      if (list.length) await changeBranch(String(list[list.length - 1].id));
    } catch (createError) {
      setError(createError.message);
    } finally {
      setSaving(false);
    }
  }

  async function downloadBackup() {
    setError('');
    try {
      const response = await fetch(api + '/backup', { headers: headers() });
      if (!response.ok) throw new Error('Gagal membuat backup');
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `anyostore-backup-${localDateString()}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setMessage('Backup diunduh.');
    } catch (backupError) {
      setError(backupError.message);
    }
  }

  const store = stores.find((item) => String(item.id) === String(branch)) || {};
  const isResellerSource = catalogSources?.reseller != null && catalogSources.reseller !== ''
    ? Number(catalogSources.reseller) === Number(branch)
    : form.landing_slug === 'reseller';
  const defaultMinStock = isResellerSource ? '1' : '4';
  const catalogMinStock = form.catalog_min_stock_default === 'true' ? defaultMinStock : form.catalog_min_available_stock ?? defaultMinStock;
  const couriers = useMemo(() => parseCouriers(form.ongkir_couriers), [form.ongkir_couriers]);

  // Pratinjau struk disusun server (POST /api/printer/preview) supaya sama
  // persis dengan hasil cetak thermal Android dan halaman resi web.
  const [receiptLayout, setReceiptLayout] = useState({ width: 64, margin: 4, lines: [] });
  const preview = useMemo(
    () => receiptPreviewRows(receiptLayout, receiptLayout.lines || []).join('\n'),
    [receiptLayout],
  );
  const grid = receiptLayout;

  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(api + '/printer/preview', {
          method: 'POST',
          headers: headers(),
          body: JSON.stringify({ store: form, sample: RECEIPT_SAMPLE }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.message || 'Pratinjau gagal dibuat');
        if (active) setReceiptLayout(body.data);
      } catch (_) {
        // Pratinjau gagal tidak boleh menghalangi penyimpanan setelan.
      }
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [form]);

  return (
    <AppShell title="Setelan Toko" eyebrow="Pengaturan">
      <div className="store-settings-page">
      <section className="panel landing-settings-head">
        <div>
          <h2>Semua aturan toko di satu tempat</h2>
          <p className="muted">Pilih toko, lalu atur identitas, aturan landing, struk, ongkir, pajak, dan notifikasi. Aplikasi Android hanya membaca setelan ini.</p>
        </div>
        <div className="landing-settings-actions">
          {isOwner && stores.length > 0 && (
            <label>Toko
              <select value={branch} disabled={saving} onChange={(event) => changeBranch(event.target.value)}>
                {stores.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
          <button type="button" className="secondary" onClick={() => loadSettings(branch)} disabled={loading}><RefreshCcw aria-hidden="true" size={15} />Muat ulang</button>
        </div>
      </section>

      <section className="panel store-settings-section-nav" aria-label="Navigasi setelan toko">
        <div className="store-settings-section-copy">
          <h2>Pengaturan toko</h2>
          <p className="muted">Pilih bagian yang ingin diubah.</p>
        </div>
        <label htmlFor="store-settings-section">Bagian pengaturan
          <select id="store-settings-section" value={tab} onChange={(event) => setTab(event.target.value)}>
            {SETTINGS_GROUPS.map((group) => (
              <optgroup key={group.label} label={group.label}>
                {group.keys.map((key) => {
                  const item = TABS.find((entry) => entry.key === key);
                  return <option key={item.key} value={item.key}>{item.label}</option>;
                })}
              </optgroup>
            ))}
          </select>
        </label>
      </section>

      {message && <p className="message" role="status">{message}</p>}
      {error && <p className="message error" role="alert">{error}</p>}
      {loading && <p className="muted">Memuat setelan toko…</p>}

      {tab === 'landing' && isOwner && (catalogSources || catalogSourceError) && (
        <form className="panel" onSubmit={saveCatalogSources}>
          <h2>Sumber katalog publik</h2>
          <p className="muted">Produk, stok, dan aturan belanja mengikuti toko sumber. Beranda memakai sumber Grosir.</p>
          {catalogSourceError && <p className="message error" role="alert">{catalogSourceError}</p>}
          {catalogSources && (
            <>
              <div className="two-fields">
                {[['grosir', 'Grosir', 'Bawaan (Gudang Utama)'], ['reseller', 'Reseller', 'Bawaan (slug reseller)']].map(([channel, label, fallback]) => (
                  <label key={channel}>Sumber katalog {label}
                    <select value={catalogSources[channel] ?? ''} disabled={saving} onChange={(event) => setCatalogSources({ ...catalogSources, [channel]: event.target.value })}>
                      <option value="">{fallback}</option>
                      {stores.filter((item) => item.is_active !== 0 && item.is_active !== false).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                    </select>
                  </label>
                ))}
              </div>
              <div className="form-actions"><button type="submit" disabled={saving}>Simpan sumber katalog</button></div>
            </>
          )}
        </form>
      )}

      {!loading && tab === 'tema' && (() => {
        const activeTheme = form.theme || 'blue';
        const sidebarStyle = normalizeSidebarStyle(form.theme_sidebar_style);
        const fontScale = normalizeFontScale(form.theme_font_scale);
        const custom = currentCustomTheme();
        return (
          <form className="panel" onSubmit={(event) => { event.preventDefault(); saveTheme(); }}>
            <h2>Tema &amp; tampilan</h2>
            <p className="muted" style={{ marginTop: 0 }}>
              Atur gaya sidebar (gradasi atau solid), pilih dari 14 tema siap pakai, atau buat warna kustom sendiri. Klik opsi apa saja untuk melihat pratinjau langsung, lalu simpan.
            </p>
            <div className="theme-sidebar-style-row">
              <div className="theme-sidebar-style-copy">
                <strong>Gaya latar sidebar</strong>
                <small>Berlaku untuk semua pilihan tema preset maupun kustom.</small>
              </div>
              <div className="theme-sidebar-style-switch" role="group" aria-label="Gaya latar sidebar">
                {[['gradient', 'Gradasi'], ['solid', 'Solid']].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={sidebarStyle === value}
                    className={`theme-sidebar-style-btn${sidebarStyle === value ? ' is-active' : ''}`}
                    onClick={() => selectSidebarStylePreview(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="theme-sidebar-style-row">
              <div className="theme-sidebar-style-copy">
                <strong>Ukuran font</strong>
                <small>Perbesar atau perkecil teks antarmuka web (85% sampai 125%).</small>
              </div>
              <div className="theme-font-scale-controls" role="group" aria-label="Pengaturan ukuran font">
                <button
                  type="button"
                  className="theme-sidebar-style-btn"
                  aria-label="Perkecil ukuran font"
                  disabled={fontScale <= 85}
                  onClick={() => selectFontScalePreview(fontScale - 5)}
                >
                  A-
                </button>
                <button
                  type="button"
                  className={`theme-sidebar-style-btn${fontScale === 100 ? ' is-active' : ''}`}
                  aria-label={`Ukuran font ${fontScale}%, klik untuk reset ke 100%`}
                  onClick={() => selectFontScalePreview(100)}
                >
                  {fontScale}%
                </button>
                <button
                  type="button"
                  className="theme-sidebar-style-btn"
                  aria-label="Perbesar ukuran font"
                  disabled={fontScale >= 125}
                  onClick={() => selectFontScalePreview(fontScale + 5)}
                >
                  A+
                </button>
              </div>
            </div>
            <div className="theme-picker-grid" role="radiogroup" aria-label="Pilihan tema tampilan">
              {THEME_OPTIONS.map((option) => {
                const selected = activeTheme === option.id;
                const sidebarBackground = sidebarStyle === 'solid'
                  ? option.sidebarTop
                  : `linear-gradient(180deg, ${option.sidebarTop} 0%, ${option.sidebarBottom} 100%)`;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`theme-picker-card${selected ? ' is-selected' : ''}`}
                    onClick={() => selectThemePreview(option.id)}
                  >
                    <span className="theme-picker-preview" aria-hidden="true">
                      <span className="theme-picker-sidebar-swatch" style={{ background: sidebarBackground }} />
                      <span className="theme-picker-surface-swatch">
                        <span className="theme-picker-button-swatch" style={{ background: option.button }}>Tombol</span>
                      </span>
                    </span>
                    <span className="theme-picker-meta">
                      <strong>{option.label}</strong>
                      <small>{option.description}</small>
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                role="radio"
                aria-checked={activeTheme === 'custom'}
                className={`theme-picker-card${activeTheme === 'custom' ? ' is-selected' : ''}`}
                onClick={() => selectThemePreview('custom')}
              >
                <span className="theme-picker-preview" aria-hidden="true">
                  <span
                    className="theme-picker-sidebar-swatch"
                    style={{
                      background: sidebarStyle === 'solid'
                        ? custom.sidebarTop
                        : `linear-gradient(180deg, ${custom.sidebarTop} 0%, ${custom.sidebarBottom} 100%)`,
                    }}
                  />
                  <span className="theme-picker-surface-swatch">
                    <span className="theme-picker-button-swatch" style={{ background: custom.button }}>Kustom</span>
                  </span>
                </span>
                <span className="theme-picker-meta">
                  <strong>Kustom (Pilih Sendiri)</strong>
                  <small>Atur warna tombol dan sidebar sesuka Anda.</small>
                </span>
              </button>
            </div>

            {activeTheme === 'custom' && (
              <div className="theme-custom-panel">
                <div className="theme-custom-head">
                  <h3>Kustomisasi warna</h3>
                  <button type="button" className="secondary" onClick={() => copyPresetToCustom('blue')}>
                    Reset ke Denim
                  </button>
                </div>
                <div className="theme-custom-grid">
                  <label className="theme-color-field">
                    <span>Warna tombol utama</span>
                    <span className="theme-color-inputs">
                      <input
                        type="color"
                        value={custom.button}
                        aria-label="Pilih warna tombol utama"
                        onChange={(event) => updateCustomColor('theme_custom_button', event.target.value)}
                      />
                      <input
                        type="text"
                        value={form.theme_custom_button ?? custom.button}
                        maxLength={7}
                        placeholder="#1e3a5f"
                        onChange={(event) => updateCustomColor('theme_custom_button', event.target.value)}
                      />
                    </span>
                  </label>
                  <label className="theme-color-field">
                    <span>{sidebarStyle === 'solid' ? 'Warna sidebar (solid)' : 'Warna sidebar atas'}</span>
                    <span className="theme-color-inputs">
                      <input
                        type="color"
                        value={custom.sidebarTop}
                        aria-label="Pilih warna sidebar atas"
                        onChange={(event) => updateCustomColor('theme_custom_sidebar_top', event.target.value)}
                      />
                      <input
                        type="text"
                        value={form.theme_custom_sidebar_top ?? custom.sidebarTop}
                        maxLength={7}
                        placeholder="#22456e"
                        onChange={(event) => updateCustomColor('theme_custom_sidebar_top', event.target.value)}
                      />
                    </span>
                  </label>
                  {sidebarStyle === 'gradient' && (
                    <label className="theme-color-field">
                      <span>Warna sidebar bawah (gradasi)</span>
                      <span className="theme-color-inputs">
                        <input
                          type="color"
                          value={custom.sidebarBottom}
                          aria-label="Pilih warna sidebar bawah"
                          onChange={(event) => updateCustomColor('theme_custom_sidebar_bottom', event.target.value)}
                        />
                        <input
                          type="text"
                          value={form.theme_custom_sidebar_bottom ?? custom.sidebarBottom}
                          maxLength={7}
                          placeholder="#182c49"
                          onChange={(event) => updateCustomColor('theme_custom_sidebar_bottom', event.target.value)}
                        />
                      </span>
                    </label>
                  )}
                </div>
              </div>
            )}

            <div className="form-actions">
              <button type="submit" disabled={saving}>{saving ? 'Menyimpan…' : `Simpan tema untuk ${store.name || 'toko ini'}`}</button>
            </div>
          </form>
        );
      })()}

      {!loading && tab === 'identitas' && (
        <>
          <form className="panel" onSubmit={(event) => { event.preventDefault(); saveIdentity(); }}>
            <h2>Identitas &amp; kontak</h2>
            <p className="muted" style={{ marginTop: 0 }}>Dipakai di struk, invoice gambar, dan landing page toko ini.</p>
            <label>Nama toko<input value={form.store_name ?? ''} onChange={(event) => set('store_name', event.target.value)} /></label>
            <label>Alamat
              <textarea
                rows={3}
                value={form.store_address ?? ''}
                placeholder={'Baris 1 (gedung / lantai / blok)\nBaris 2 (jalan / kawasan)\nBaris 3 (kota)'}
                onChange={(event) => set('store_address', event.target.value.split('\n').slice(0, 3).join('\n'))}
              />
              <span className="muted" style={{ fontSize: 'var(--fs-sm)' }}>Maksimal 3 baris, tampil apa adanya di struk & invoice.</span>
            </label>
            <div className="two-fields">
              <label>Telepon<input value={form.store_phone ?? ''} onChange={(event) => set('store_phone', event.target.value)} /></label>
              <label>Email toko<input type="email" value={form.store_email ?? ''} onChange={(event) => set('store_email', event.target.value)} /></label>
            </div>
            <div className="two-fields">
              <label>NPWP<input value={form.store_tax_id ?? ''} onChange={(event) => set('store_tax_id', event.target.value)} /></label>
              <label>Tampilkan logo
                <select value={form.show_logo || 'true'} onChange={(event) => set('show_logo', event.target.value)}>
                  {BOOL.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            </div>

            <h3 style={{ fontSize: 'var(--fs-md)', marginBottom: '.5rem' }}>Logo</h3>
            <div className="store-logo-grid">
              {[['store_logo', 'Logo aplikasi'], ['invoice_logo', 'Logo kepala invoice']].map(([key, label]) => (
                <div key={key} className="store-logo-box">
                  <strong>{label}</strong>
                  <div className="store-logo-preview">
                    {form[key] ? <SafeImage src={mediaUrl(form[key])} alt={label} /> : <span>Belum ada</span>}
                  </div>
                  <div className="store-logo-actions">
                    <label className="media-upload">
                      {uploading === key ? 'Mengunggah…' : 'Pilih gambar'}
                      <input type="file" accept="image/jpeg,image/png,image/webp" disabled={!!uploading}
                        onChange={(event) => uploadLogo(event.target.files?.[0], key)} />
                    </label>
                    {form[key] && <button type="button" className="secondary" onClick={() => deleteLogo(key)}>Hapus</button>}
                  </div>
                </div>
              ))}
            </div>

            <div className="form-actions"><button type="submit" disabled={saving}>{saving ? 'Menyimpan…' : `Simpan untuk ${store.name || 'toko ini'}`}</button></div>
          </form>

          <form className="panel" onSubmit={(event) => { event.preventDefault(); saveWhatsapp(); }}>
            <h2>Nomor WhatsApp admin</h2>
            <p className="muted" style={{ marginTop: 0 }}>Semua nomor tampil di struk, invoice, dan tombol chat landing.</p>
            <div className="two-fields">
              <label>WhatsApp 1<input value={waList[0]} onChange={(event) => setWaList([event.target.value, waList[1], waList[2]])} placeholder="08..." /></label>
              <label>WhatsApp 2<input value={waList[1]} onChange={(event) => setWaList([waList[0], event.target.value, waList[2]])} /></label>
            </div>
            <label>WhatsApp 3<input value={waList[2]} onChange={(event) => setWaList([waList[0], waList[1], event.target.value])} /></label>
            <div className="form-actions"><button type="submit" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan nomor WhatsApp'}</button></div>
          </form>

          {isOwner && (
            <section className="panel">
              <h2>Tipe toko &amp; harga</h2>
              <div className="two-fields">
                <label>Tipe cabang
                  <select value={store.type || 'toko'} onChange={(event) => changeType(event.target.value)}>
                    <option value="toko">Toko (kasir & penjualan)</option>
                    <option value="gudang">Gudang (stok saja)</option>
                  </select>
                </label>
                <label>Harga semi grosir
                  <select value={store.semi_grosir_enabled == null || Number(store.semi_grosir_enabled) ? 'true' : 'false'}
                    onChange={(event) => toggleSemiGrosir(event.target.value === 'true')}>
                    <option value="true">Aktif</option>
                    <option value="false">Nonaktif</option>
                  </select>
                </label>
              </div>
              <p className="muted" style={{ margin: 0, fontSize: 'var(--fs-sm)' }}>Tier harga grosir seri/semi grosir mengikuti aturan di menu Promo &amp; Diskon serta Komisi Staf.</p>
            </section>
          )}
        </>
      )}

      {!loading && settingsBranch === branch && tab === 'landing' && (
        <form className="panel" onSubmit={(event) => { event.preventDefault(); saveLanding(); }}>
          <h2>Landing &amp; aturan toko</h2>
          <p className="muted" style={{ marginTop: 0 }}>Aturan yang dipakai katalog publik dan keranjang reseller untuk toko ini.</p>
          <div className="two-fields">
            <label>Produk per halaman
              <select value={form.landing_page_size || '24'} onChange={(event) => set('landing_page_size', event.target.value)}>
                <option value="12">12 produk</option>
                <option value="24">24 produk</option>
                <option value="48">48 produk</option>
              </select>
            </label>
            <label>Minimal order Grosir per model (pcs)
              <input type="number" min="0" value={form.min_order_qty ?? ''} onChange={(event) => set('min_order_qty', event.target.value)} placeholder="0" />
            </label>
          </div>
          <p className="muted" style={{ marginTop: 0, fontSize: 'var(--fs-sm)' }}>
            Isi 0 agar pembeli Grosir bisa belanja satuan.
          </p>
          <h2>Tampilan stok katalog</h2>
          <div className="two-fields">
            <label>Stok minimum tampil (pcs)
              <input type="number" min="1" step="1" required value={catalogMinStock} onChange={(event) => setForm((current) => ({
                ...current, catalog_min_available_stock: event.target.value, catalog_min_stock_default: 'false',
              }))} />
            </label>
            <label>Produk di bawah batas stok
              <select value={form.catalog_low_stock_mode || 'hide'} onChange={(event) => set('catalog_low_stock_mode', event.target.value)}>
                <option value="hide">Sembunyikan</option>
                <option value="separate">Tampilkan di kelompok Stok kurang</option>
              </select>
            </label>
          </div>
          <p className="muted" style={{ marginTop: 0, fontSize: 'var(--fs-sm)' }}>
            Batas ini memakai stok yang masih bisa dijual setelah reservasi.
          </p>
          <label>Urutan awal produk
            <select value={form.catalog_default_sort ?? 'newest'} onChange={(event) => set('catalog_default_sort', event.target.value)}>
              {CATALOG_SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>

          <h2>Belanja Reseller</h2>
          <div className="two-fields">
            <label>Minimal order Reseller per model (pcs)
              <input type="number" min="1" max="999" step="1" required value={form.reseller_min_order_qty ?? '1'} onChange={(event) => set('reseller_min_order_qty', event.target.value)} />
            </label>
            <label>Masa reservasi stok Reseller (jam)
              <input type="number" min="1" max="8760" step="1" required value={form.reseller_reservation_hours ?? '72'} onChange={(event) => set('reseller_reservation_hours', event.target.value)} />
            </label>
          </div>
          <p className="muted">Durasi baru berlaku untuk pesanan Reseller berikutnya.</p>

          <h2>Rekening WhatsApp Grosir</h2>
          <p className="muted">Rekening ini masuk ke pesan pesanan WhatsApp. Daftar kosong menghilangkan instruksi transfer dari pesan.</p>
          {grosirBanks.map((account, index) => (
            <fieldset key={index}>
              <legend>Rekening {index + 1}</legend>
              <div className="two-fields">
                {[['bank', 'Nama bank'], ['number', 'Nomor rekening'], ['holder', 'Nama pemilik']].map(([key, label]) => (
                  <label key={key}>{label}
                    <input required={key !== 'holder'} value={account[key]} onChange={(event) => setGrosirBanks((current) => current.map((row, i) => i === index ? { ...row, [key]: event.target.value } : row))} />
                  </label>
                ))}
              </div>
              <button type="button" className="secondary" onClick={() => setGrosirBanks((current) => current.filter((_, i) => i !== index))}>Hapus rekening</button>
            </fieldset>
          ))}
          <div><button type="button" className="secondary" onClick={() => setGrosirBanks((current) => [...current, emptyBankAccount()])}>Tambah rekening</button></div>

          <h2>Pilihan Denim di beranda</h2>
          <div className="two-fields">
            <label>Jumlah produk unggulan beranda
              <input type="number" min="1" max="100" step="1" required value={form.home_catalog_product_limit ?? '4'} onChange={(event) => set('home_catalog_product_limit', event.target.value)} />
            </label>
            <label>Prioritaskan produk yang punya foto
              <select value={form.home_catalog_prioritize_photos ?? 'true'} onChange={(event) => set('home_catalog_prioritize_photos', event.target.value)}>
                {BOOL.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          <h2 style={{ marginTop: '1.2rem' }}>Tautan marketplace</h2>
          <p className="muted" style={{ marginTop: 0, fontSize: 'var(--fs-sm)' }}>
            Tombol di kartu produk &amp; detail mengarah ke <strong>pencarian di dalam toko Shopee</strong> memakai nama produk, dan ke profil TikTok toko.
            Kosongkan untuk menyembunyikan tombol.
          </p>
          <div className="two-fields">
            <label>Shopee Shop ID
              <input
                value={form.marketplace_shopee_shop_id || ''}
                onChange={(event) => set('marketplace_shopee_shop_id', event.target.value.replace(/[^0-9]/g, ''))}
                placeholder="5046365"
                inputMode="numeric"
              />
              <span className="muted" style={{ fontSize: 'var(--fs-sm)' }}>Angka dari URL toko: shopee.co.id/shop/<strong>5046365</strong></span>
            </label>
            <label>URL pencarian Shopee (opsional, paling akurat)
              <input
                value={form.marketplace_shopee_search_url || ''}
                onChange={(event) => set('marketplace_shopee_search_url', event.target.value)}
                placeholder="https://shopee.co.id/search?keyword={keyword}&shopId=5046365&page_type=search_store"
              />
              <span className="muted" style={{ fontSize: 'var(--fs-sm)' }}>
                Buka pencarian di dalam toko Shopee dari browser Anda, salin URL-nya, lalu ganti kata kunci dengan <code>{'{keyword}'}</code>. Bila diisi, tautan ini yang dipakai.
              </span>
            </label>
            <label>Profil TikTok
              <input
                value={form.marketplace_tiktok_shop_url || ''}
                onChange={(event) => set('marketplace_tiktok_shop_url', event.target.value)}
                placeholder="https://www.tiktok.com/@anyostore"
              />
            </label>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="checkbox"
              checked={String(form.marketplace_show_on_cards || 'false') === 'true'}
              onChange={(event) => set('marketplace_show_on_cards', event.target.checked ? 'true' : 'false')}
            />
            Tampilkan tombol marketplace di kartu produk
          </label>

          <p className="muted" style={{ margin: 0, fontSize: 'var(--fs-sm)' }}>
            Voucher &amp; diskon diatur di menu <a href="/promotions">Promo &amp; Diskon</a>; tarif ongkir manual di tab Ongkir.
          </p>
          <div className="form-actions"><button type="submit" disabled={saving}>{saving ? 'Menyimpan…' : `Simpan untuk ${store.name || 'toko ini'}`}</button></div>
        </form>
      )}

      {!loading && tab === 'penjualan' && (
        <form className="panel" onSubmit={(event) => { event.preventDefault(); save({ allow_negative_stock: form.allow_negative_stock || 'true' }, 'Aturan stok tersimpan.'); }}>
          <h2>Penjualan &amp; stok</h2>
          <p className="muted" style={{ marginTop: 0 }}>Aturan saat jumlah yang dijual melebihi stok gudang pada toko ini.</p>
          <label>Izinkan transaksi melebihi stok
            <select value={form.allow_negative_stock || 'true'} onChange={(event) => set('allow_negative_stock', event.target.value)}>
              <option value="false">Tidak (transaksi ditolak bila stok kurang)</option>
              <option value="true">Ya (kasir boleh lanjut, stok menjadi minus)</option>
            </select>
          </label>
          <p className="muted" style={{ margin: 0, fontSize: 'var(--fs-sm)' }}>
            Bila dipilih <strong>Tidak</strong>, POS web &amp; Android menolak menambah barang melebihi stok tersedia dan transaksi ditolak server.
            Transaksi offline di Android tetap dicatat (stok disesuaikan saat sinkronisasi).
          </p>
          <div className="form-actions"><button type="submit" disabled={saving}>{saving ? 'Menyimpan…' : `Simpan untuk ${store.name || 'toko ini'}`}</button></div>
        </form>
      )}

      {!loading && tab === 'struk' && (
        <form className="panel" onSubmit={(event) => { event.preventDefault(); saveReceipt(); }}>
          <h2>Struk &amp; printer</h2>
          <div className="two-fields">
            <label>Ukuran kertas
              <select value={form.printer_size || '80'} onChange={(event) => set('printer_size', event.target.value)}>
                <option value="58">58 mm</option>
                <option value="80">80 mm</option>
              </select>
            </label>
            <label>Cetak otomatis setelah bayar
              <select value={form.auto_print || 'false'} onChange={(event) => set('auto_print', event.target.value)}>
                {BOOL.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          <div className="two-fields">
            <label>Prefix invoice<input value={form.invoice_prefix ?? ''} onChange={(event) => set('invoice_prefix', event.target.value)} placeholder="INV" /></label>
            <label>Prefix pesanan<input value={form.order_prefix ?? ''} onChange={(event) => set('order_prefix', event.target.value)} placeholder="PO" /></label>
          </div>
          <div className="two-fields">
            <label>Kasir di struk
              <select value={form.show_cashier || 'true'} onChange={(event) => set('show_cashier', event.target.value)}>
                {BOOL.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label>Barcode di struk
              <select value={form.show_barcode || 'false'} onChange={(event) => set('show_barcode', event.target.value)}>
                {BOOL.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          <label>QR di struk
            <select value={form.show_qr || 'false'} onChange={(event) => set('show_qr', event.target.value)}>
              {BOOL.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <div className="form-actions"><button type="submit" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan struk & printer'}</button></div>
        </form>
      )}

      {!loading && tab === 'template' && (
        <div className="receipt-template-layout">
          <form className="panel" onSubmit={(event) => { event.preventDefault(); saveTemplate(); }}>
            <h2>Bagian yang tampil</h2>
            <div className="receipt-toggle-grid">
              {TEMPLATE_TOGGLES.map(([key, label]) => (
                <label key={key} className="receipt-toggle">
                  <input type="checkbox" checked={isOn(form[key])} onChange={(event) => set(key, event.target.checked ? 'true' : 'false')} />
                  {label}
                </label>
              ))}
            </div>

            <h3 style={{ marginTop: '1.1rem', fontSize: 'var(--fs-md)' }}>Teks judul &amp; label</h3>
            <div className="receipt-text-grid">
              {TEMPLATE_TEXTS.map(([key, label, placeholder]) => (
                <label key={key}>{label}
                  <input value={form[key] ?? ''} placeholder={placeholder} onChange={(event) => set(key, event.target.value)} />
                </label>
              ))}
            </div>

            <h3 style={{ marginTop: '1.1rem', fontSize: 'var(--fs-md)' }}>Sapaan, catatan &amp; penutup</h3>
            <label>Sapaan<input value={form.receipt_header ?? ''} onChange={(event) => set('receipt_header', event.target.value)} placeholder="Terima kasih telah berbelanja" /></label>
            <label>Penutup<input value={form.receipt_closing ?? ''} onChange={(event) => set('receipt_closing', event.target.value)} placeholder="Terima kasih, sampai jumpa lagi!" /></label>
            <label>Footer tambahan<input value={form.receipt_footer ?? ''} onChange={(event) => set('receipt_footer', event.target.value)} placeholder="Opsional" /></label>
            <label>Catatan
              <textarea rows={2} value={form.receipt_note ?? ''} onChange={(event) => set('receipt_note', event.target.value.split('\n').slice(0, 2).join('\n'))} />
            </label>

            <div className="two-fields">
              <label>Ukuran font
                <select value={form.receipt_font || 'b'} onChange={(event) => set('receipt_font', event.target.value)}>
                  <option value="b">Kecil (Font B)</option>
                  <option value="a">Normal (Font A)</option>
                </select>
              </label>
              <label>Pemisah
                <select value={form.receipt_separator || 'dash'} onChange={(event) => set('receipt_separator', event.target.value)}>
                  <option value="dash">Garis strip (----)</option>
                  <option value="blank">Baris kosong</option>
                  <option value="none">Tanpa pemisah</option>
                </select>
              </label>
            </div>
            <div className="two-fields">
              <label>Margin kiri-kanan
                <select value={form.receipt_margin || ''} onChange={(event) => set('receipt_margin', event.target.value)}>
                  <option value="">Otomatis</option>
                  <option value="2">2 karakter</option>
                  <option value="3">3 karakter</option>
                  <option value="4">4 karakter</option>
                  <option value="5">5 karakter</option>
                </select>
              </label>
              <label>Lebar kertas
                <select value={form.printer_size || '80'} onChange={(event) => set('printer_size', event.target.value)}>
                  <option value="80">80 mm</option>
                  <option value="58">58 mm</option>
                </select>
              </label>
            </div>
            <div className="form-actions"><button type="submit" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan template struk'}</button></div>
          </form>

          <aside className="receipt-template-preview">
            <h2>Pratinjau</h2>
            <div className="receipt-preview-toolbar">
              <p className="muted">
                {grid.width} kolom · margin {grid.margin} · {String(form.printer_size).startsWith('58') ? '58 mm' : '80 mm'} · {String(form.receipt_font) === 'a' ? 'Font A' : 'Font B'}
              </p>
              <button type="button" className="small secondary" onClick={() => setPreviewZoom(!previewZoom)} aria-pressed={previewZoom}>
                {previewZoom ? 'Perkecil' : 'Perbesar'}
              </button>
            </div>
            <pre className={previewZoom ? 'receipt-preview-paper is-zoomed' : 'receipt-preview-paper'}>{preview}</pre>
          </aside>
        </div>
      )}

      {!loading && tab === 'ongkir' && (
        <>
          <form className="panel" onSubmit={saveOngkir}>
            <h2>Metode ongkir</h2>
            <label>Cara hitung
              <select value={form.ongkir_provider || 'manual'} onChange={(event) => set('ongkir_provider', event.target.value)}>
                <option value="manual">Tarif manual per kota</option>
                <option value="rajaongkir">RajaOngkir (otomatis)</option>
              </select>
            </label>
            {form.ongkir_provider === 'rajaongkir' && (
              <>
                <label>API key RajaOngkir
                  <input type="password" autoComplete="new-password" value={form.rajaongkir_api_key ?? ''} onChange={(event) => set('rajaongkir_api_key', event.target.value)} placeholder={form.rajaongkir_api_key_set ? 'Tersimpan (kosongkan bila tidak diubah)' : 'Tempel API key'} />
                </label>
                <div className="two-fields">
                  <label>Kota asal (cari kecamatan)
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input value={originQuery} onChange={(event) => setOriginQuery(event.target.value)} placeholder="Mis. Metro Pusat" />
                      <button type="button" className="secondary" onClick={searchOrigin} disabled={originLoading}>{originLoading ? '…' : 'Cari'}</button>
                    </div>
                  </label>
                  <label>Kota asal terpilih<input value={form.rajaongkir_origin_label ?? ''} readOnly placeholder="Belum dipilih" /></label>
                </div>
                {originResults.length > 0 && (
                  <div className="product-list">
                    {originResults.map((item) => (
                      <article key={item.id}>
                        <div><strong>{item.label}</strong></div>
                        <button type="button" onClick={() => { set('rajaongkir_origin_id', String(item.id)); set('rajaongkir_origin_label', item.label); setOriginResults([]); setOriginQuery(item.label); }}>Pilih</button>
                      </article>
                    ))}
                  </div>
                )}
                <fieldset style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px', display: 'grid', gap: 8 }}>
                  <legend style={{ padding: '0 6px', fontSize: 12, fontWeight: 800, color: '#334155' }}>Ekspedisi yang dicek</legend>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
                    {['jne', 'jnt', 'sicepat', 'anteraja', 'ninja', 'pos', 'tiki'].map((code) => (
                      <label key={code} style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 32, fontSize: 12, fontWeight: 700 }}>
                        <input
                          type="checkbox"
                          style={{ width: 16, height: 16, minHeight: 0, margin: 0, flex: '0 0 auto' }}
                          checked={couriers.includes(code)}
                          onChange={(event) => {
                            const next = event.target.checked ? [...couriers, code] : couriers.filter((item) => item !== code);
                            set('ongkir_couriers', JSON.stringify(next));
                          }}
                        />
                        {code.toUpperCase()}
                      </label>
                    ))}
                  </div>
                </fieldset>
              </>
            )}
            <div className="form-actions"><button type="submit" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan metode ongkir'}</button></div>
          </form>

          {form.ongkir_provider !== 'rajaongkir' && (
            <div className="product-grid">
              <form className="panel" onSubmit={saveRate}>
                <h2>Tarif manual</h2>
                <label>Kota / kecamatan<input required value={rateForm.area} onChange={(event) => setRateForm({ ...rateForm, area: event.target.value })} placeholder="Metro" /></label>
                <label>Tarif tetap (Rp)<input type="number" min="0" value={rateForm.cost} onChange={(event) => setRateForm({ ...rateForm, cost: event.target.value })} placeholder="0" /></label>
                <label>Tarif per kg (Rp)<input type="number" min="0" value={rateForm.cost_per_kg} onChange={(event) => setRateForm({ ...rateForm, cost_per_kg: event.target.value })} placeholder="0" /></label>
                <button type="submit" disabled={saving}>Tambah / ubah tarif</button>
              </form>
              <section className="panel">
                <h2>Daftar tarif</h2>
                <div className="product-list">
                  {rates.map((rate) => (
                    <article key={rate.id}>
                      <div>
                        <strong>{rate.area}</strong>
                        <span>{Number(rate.cost) > 0 ? `Rp${Number(rate.cost).toLocaleString('id-ID')}` : '-'}{Number(rate.cost_per_kg) > 0 ? ` · Rp${Number(rate.cost_per_kg).toLocaleString('id-ID')}/kg` : ''}</span>
                      </div>
                      <button type="button" className="danger" disabled={saving} onClick={() => removeRate(rate.id)}>Hapus</button>
                    </article>
                  ))}
                  {!rates.length && <p className="muted">Belum ada tarif ongkir untuk toko ini.</p>}
                </div>
              </section>
            </div>
          )}
        </>
      )}

      {!loading && tab === 'pajak' && (
        <form className="panel" onSubmit={(event) => { event.preventDefault(); saveTax(); }}>
          <h2>Pajak &amp; harga</h2>
          <div className="two-fields">
            <label>Pajak (%)<input type="number" step="0.01" value={form.tax_rate ?? ''} onChange={(event) => set('tax_rate', event.target.value)} placeholder="0" /></label>
            <label>Harga sudah termasuk pajak
              <select value={form.prices_include_tax || 'false'} onChange={(event) => set('prices_include_tax', event.target.value)}>
                {BOOL.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          <p className="muted" style={{ margin: 0, fontSize: 'var(--fs-sm)' }}>
            Aturan harga grosir seri/semi grosir &amp; komisi diatur di <a href="/promotions">Promo &amp; Diskon</a> dan <a href="/commissions">Komisi Staf</a>.
          </p>
          <div className="form-actions"><button type="submit" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan pajak & harga'}</button></div>
        </form>
      )}

      {!loading && tab === 'notifikasi' && (
        <form className="panel" onSubmit={(event) => { event.preventDefault(); saveNotification(); }}>
          <h2>Notifikasi</h2>
          <div className="two-fields">
            <label>Peringatan stok menipis
              <select value={form.low_stock_alert || 'false'} onChange={(event) => set('low_stock_alert', event.target.value)}>
                {BOOL.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <label>Email penerima peringatan<input type="email" value={form.low_stock_email ?? ''} onChange={(event) => set('low_stock_email', event.target.value)} /></label>
          </div>
          <h3 style={{ fontSize: 'var(--fs-md)' }}>Laporan harian email</h3>
          <div className="two-fields">
            <label>Status laporan
              <select value={form.daily_email_enabled || 'false'} onChange={(event) => set('daily_email_enabled', event.target.value)}>
                <option value="false">Nonaktif</option>
                <option value="true">Aktif</option>
              </select>
            </label>
            <label>Jam kirim (WIB)<input type="time" value={form.daily_email_time || '07:00'} onChange={(event) => set('daily_email_time', event.target.value)} /></label>
          </div>
          <div className="two-fields">
            <label>Email tujuan<input type="email" value={form.daily_email_to ?? ''} onChange={(event) => set('daily_email_to', event.target.value)} /></label>
            <label>Email pengirim<input value={form.daily_email_from ?? ''} onChange={(event) => set('daily_email_from', event.target.value)} placeholder="Laporan <laporan@domain>" /></label>
          </div>
          <label>API key Resend
            <input
              type="password"
              autoComplete="new-password"
              value={form.daily_email_api_key ?? ''}
              onChange={(event) => set('daily_email_api_key', event.target.value)}
              placeholder="re_… (kosongkan bila tidak diubah)"
            />
          </label>
          <div className="form-actions"><button type="submit" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan notifikasi'}</button></div>
        </form>
      )}

      {!loading && tab === 'sinkronisasi' && isOwner && (
        <>
          <section className="panel">
            <h2>Sinkronisasi produk antar cabang</h2>
            <p className="muted" style={{ marginBottom: 0 }}>
              Samakan foto produk, foto varian, video, varian, atau info produk dari cabang sumber (mis. Gudang Utama) ke cabang tujuan (mis. Blok B).
              Klik <strong>Samakan Sekarang</strong> untuk menyamakan data yang sudah ada, dan aktifkan <strong>Sinkronisasi Otomatis</strong> agar setiap perubahan di cabang sumber langsung ikut berubah di cabang tujuan.
              <strong> Stok tiap cabang tetap terpisah</strong> dan tidak pernah ikut disinkronkan.
            </p>
            {syncSummary && <p className="message" role="status" style={{ marginTop: '.75rem', marginBottom: 0 }}>{syncSummary}</p>}
          </section>

          {syncLoading && <p className="muted">Memuat aturan sinkronisasi…</p>}

          {!syncLoading && syncRules.map((rule) => {
            const busy = syncSavingId === String(rule.id) || syncRunningId === String(rule.id);
            return (
              <section key={rule.id} className="panel">
                <div className="section-heading">
                  <div>
                    <h2 style={{ marginBottom: 4 }}>{rule.source_branch_name} → {rule.target_branch_name}</h2>
                    <p className="muted" style={{ margin: 0, fontSize: 'var(--fs-sm)' }}>
                      Terakhir disamakan: {rule.last_synced_at ? new Date(rule.last_synced_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) : 'Belum pernah'}
                    </p>
                  </div>
                  <span className={`status ${rule.is_enabled ? 'paid' : 'pending'}`}>
                    {rule.is_enabled ? 'Otomatis Aktif' : 'Nonaktif'}
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '.6rem', margin: '.75rem 0 1rem' }}>
                  <label className="receipt-toggle">
                    <input type="checkbox" checked={Boolean(rule.is_enabled)} disabled={busy} onChange={(e) => updateSyncRuleField(rule.id, 'is_enabled', e.target.checked)} />
                    Aktifkan sinkronisasi otomatis
                  </label>
                  <label className="receipt-toggle">
                    <input type="checkbox" checked={Boolean(rule.sync_media)} disabled={busy} onChange={(e) => updateSyncRuleField(rule.id, 'sync_media', e.target.checked)} />
                    Foto produk, foto varian &amp; video
                  </label>
                  <label className="receipt-toggle">
                    <input type="checkbox" checked={Boolean(rule.sync_variants)} disabled={busy} onChange={(e) => updateSyncRuleField(rule.id, 'sync_variants', e.target.checked)} />
                    Varian (warna &amp; ukuran)
                  </label>
                  <label className="receipt-toggle">
                    <input type="checkbox" checked={Boolean(rule.sync_info)} disabled={busy} onChange={(e) => updateSyncRuleField(rule.id, 'sync_info', e.target.checked)} />
                    Info produk (nama, deskripsi, kategori, berat)
                  </label>
                  <label className="receipt-toggle">
                    <input type="checkbox" checked={Boolean(rule.sync_price)} disabled={busy} onChange={(e) => updateSyncRuleField(rule.id, 'sync_price', e.target.checked)} />
                    Harga jual, modal &amp; harga grosir
                  </label>
                  <label className="receipt-toggle">
                    <input type="checkbox" checked={Boolean(rule.sync_create)} disabled={busy} onChange={(e) => updateSyncRuleField(rule.id, 'sync_create', e.target.checked)} />
                    Buat produk baru jika belum ada
                  </label>
                </div>

                <div className="form-actions">
                  <button type="button" disabled={busy} onClick={() => saveSyncRule(rule)}>
                    {syncSavingId === String(rule.id) ? 'Menyimpan…' : 'Simpan aturan'}
                  </button>
                  <button type="button" className="secondary" disabled={busy} onClick={() => runSyncRule(rule)}>
                    {syncRunningId === String(rule.id) ? 'Menyamakan…' : 'Samakan Sekarang'}
                  </button>
                  <button type="button" className="danger" disabled={busy} onClick={() => deleteSyncRule(rule)}>
                    Hapus
                  </button>
                </div>
              </section>
            );
          })}

          <form className="panel" onSubmit={createSyncRule}>
            <h2>Tambah aturan sinkronisasi</h2>
            <div className="two-fields">
              <label>Cabang sumber
                <select required value={newSyncRule.source_branch_id} onChange={(e) => setNewSyncRule({ ...newSyncRule, source_branch_id: e.target.value })}>
                  <option value="">Pilih cabang sumber</option>
                  {stores.filter((item) => item.is_active !== 0 && item.is_active !== false).map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
                </select>
              </label>
              <label>Cabang tujuan
                <select required value={newSyncRule.target_branch_id} onChange={(e) => setNewSyncRule({ ...newSyncRule, target_branch_id: e.target.value })}>
                  <option value="">Pilih cabang tujuan</option>
                  {stores.filter((item) => item.is_active !== 0 && item.is_active !== false).map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
                </select>
              </label>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '.6rem', margin: '.75rem 0 1rem' }}>
              <label className="receipt-toggle">
                <input type="checkbox" checked={newSyncRule.is_enabled} onChange={(e) => setNewSyncRule({ ...newSyncRule, is_enabled: e.target.checked })} />
                Aktifkan sinkronisasi otomatis
              </label>
              <label className="receipt-toggle">
                <input type="checkbox" checked={newSyncRule.sync_media} onChange={(e) => setNewSyncRule({ ...newSyncRule, sync_media: e.target.checked })} />
                Foto produk, foto varian &amp; video
              </label>
              <label className="receipt-toggle">
                <input type="checkbox" checked={newSyncRule.sync_variants} onChange={(e) => setNewSyncRule({ ...newSyncRule, sync_variants: e.target.checked })} />
                Varian (warna &amp; ukuran)
              </label>
              <label className="receipt-toggle">
                <input type="checkbox" checked={newSyncRule.sync_info} onChange={(e) => setNewSyncRule({ ...newSyncRule, sync_info: e.target.checked })} />
                Info produk (nama, deskripsi, kategori, berat)
              </label>
              <label className="receipt-toggle">
                <input type="checkbox" checked={newSyncRule.sync_price} onChange={(e) => setNewSyncRule({ ...newSyncRule, sync_price: e.target.checked })} />
                Harga jual, modal &amp; harga grosir
              </label>
              <label className="receipt-toggle">
                <input type="checkbox" checked={newSyncRule.sync_create} onChange={(e) => setNewSyncRule({ ...newSyncRule, sync_create: e.target.checked })} />
                Buat produk baru jika belum ada
              </label>
            </div>
            <div className="form-actions">
              <button type="submit" disabled={syncSavingId === 'new'}>
                {syncSavingId === 'new' ? 'Menyimpan…' : 'Tambah aturan'}
              </button>
            </div>
          </form>
        </>
      )}

      {!loading && tab === 'administrasi' && isOwner && (
        <>
          <section className="panel">
            <h2>Daftar toko</h2>
            <div className="product-list">
              {stores.map((item) => (
                <article key={item.id}>
                  <div>
                    <strong>{item.name}</strong>
                    <span>{item.type === 'gudang' ? 'Gudang' : 'Toko'} · {item.address || 'Alamat belum diisi'}{item.is_active ? '' : ' · nonaktif'}</span>
                  </div>
                  <button type="button" className="secondary" onClick={() => { setTab('identitas'); changeBranch(String(item.id)); }}>Atur</button>
                </article>
              ))}
            </div>
          </section>

          <form className="panel" onSubmit={createBranch}>
            <h2>Tambah toko</h2>
            <div className="two-fields">
              <label>Nama toko<input required value={newBranch.name} onChange={(event) => setNewBranch({ ...newBranch, name: event.target.value })} /></label>
              <label>Telepon<input value={newBranch.phone} onChange={(event) => setNewBranch({ ...newBranch, phone: event.target.value })} /></label>
            </div>
            <label>Alamat<input value={newBranch.address} onChange={(event) => setNewBranch({ ...newBranch, address: event.target.value })} /></label>
            <div className="two-fields">
              <label>Email<input type="email" value={newBranch.email} onChange={(event) => setNewBranch({ ...newBranch, email: event.target.value })} /></label>
              <label>Salin katalog dari
                <select value={newBranch.source_branch_id} onChange={(event) => setNewBranch({ ...newBranch, source_branch_id: event.target.value })}>
                  <option value="">Tanpa salin</option>
                  {stores.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            </div>
            <div className="two-fields">
              <label>Pengali harga<input type="number" step="0.01" value={newBranch.price_multiplier} onChange={(event) => setNewBranch({ ...newBranch, price_multiplier: event.target.value })} /></label>
              <label className="receipt-toggle" style={{ alignSelf: 'end' }}>
                <input type="checkbox" checked={newBranch.clone_photos} onChange={(event) => setNewBranch({ ...newBranch, clone_photos: event.target.checked })} />
                Salin foto produk
              </label>
            </div>
            <div className="form-actions"><button type="submit" disabled={saving}><Plus aria-hidden="true" size={16} />Buat toko</button></div>
          </form>

          <section className="panel">
            <h2>Alat &amp; data</h2>
            <p className="muted" style={{ marginTop: 0 }}>Backup, impor, dan perbandingan setelan antar toko.</p>
            <div className="form-actions">
              <button type="button" className="secondary" onClick={downloadBackup}><Download aria-hidden="true" size={16} />Unduh backup</button>
              <a className="button-link" href="/settings/branch-compare">Bandingkan setelan</a>
              <a className="button-link" href="/products/excel">Impor produk</a>
              <a className="button-link" href="/settings/olsera-import">Impor Olsera</a>
            </div>
            <p className="muted" style={{ marginBottom: 0, fontSize: 'var(--fs-sm)' }}>
              Kategori produk diatur di halaman <a href="/products">Produk</a> lewat tombol <strong>Kelola Kategori</strong> (tambah, ubah, hapus, dan urutan yang dipakai landing page).
            </p>
          </section>
        </>
      )}
      </div>
    </AppShell>
  );
}
