'use client';

import { useEffect, useMemo, useState, useRef } from 'react';
import { marketplaceLinks, showMarketplaceOnCards } from './lib/marketplace';
import { ShopeeMark, TikTokMark } from './lib/brand-icons';
import SafeImage from './components/SafeImage';
import TurnstileWidget from './components/TurnstileWidget';
import { APP_ORIGIN, CatalogFooter } from './catalog/CatalogChrome';
import { catalogApi as api, catalogPhotoSrc, catalogThumbSrc, photoStyle } from './catalog/photo';
import { trackCatalogVisit } from './catalog/visit-tracker';
import { dominantImageColor } from './catalog/dominant-color';
import { fallbackVariantSwatch, normalizeVariantColor } from './catalog/variant-color';
import catalogStyles from './catalog/catalog.module.css';

const T = {
  black: 'var(--catalog-ink, #192127)',
  blue: 'var(--catalog-denim, #1e3a5f)',
  white: 'var(--catalog-paper, #fffefd)',
  card: 'var(--catalog-paper, #fffefd)',
  muted: 'var(--catalog-muted, #535c64)',
  border: 'var(--catalog-line, #d8dde0)',
};
const DEFAULT_MIN_ORDER_QTY = 4;

const I = {
  box: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /><path d="m3.3 7 8.7 5 8.7-5" /><path d="M12 22V12" /></svg>),
  chat: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>),
  chevL: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="m15 18-6-6 6-6" /></svg>),
  chevR: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="m9 18 6-6-6-6" /></svg>),
  search: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...p}><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>),
  cart: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" /><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" /></svg>),
  plus: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M12 5v14M5 12h14" /></svg>),
  minus: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M5 12h14" /></svg>),
  close: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M18 6 6 18M6 6l12 12" /></svg>),
  menu: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" {...p}><line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="17" x2="14" y2="17" /></svg>),
  gridView: (p) => (<svg viewBox="0 0 16 16" fill="currentColor" {...p}><rect x="1" y="1" width="6" height="6" rx="1.2" /><rect x="9" y="1" width="6" height="6" rx="1.2" /><rect x="1" y="9" width="6" height="6" rx="1.2" /><rect x="9" y="9" width="6" height="6" rx="1.2" /></svg>),
  oneView: (p) => (<svg viewBox="0 0 16 16" fill="currentColor" {...p}><rect x="1.5" y="2" width="13" height="5" rx="1.5" /><rect x="1.5" y="9" width="13" height="5" rx="1.5" /></svg>),
};

function waLink(phone, text) {
  if (!phone) return '#';
  const clean = String(phone).replace(/[^0-9+]/g, '').replace(/^0/, '62');
  return `https://wa.me/${clean}?text=${encodeURIComponent(text)}`;
}
const fmtRp = (n) => 'Rp' + Number(n || 0).toLocaleString('id-ID');
const SORTS = [{ value: 'newest', label: 'Terbaru' }, { value: 'price_asc', label: 'Harga Termurah' }, { value: 'price_desc', label: 'Harga Termahal' }, { value: 'name', label: 'Nama A-Z' }];

function parsePhotos(paths) {
  if (!paths) return [];
  return String(paths).split('||').filter(Boolean).map((p) => ({ path: p.trim() }));
}
function parseVariantColorImages(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function categoryParamSlug(key) {
  return String(key || '').trim().toLocaleLowerCase('id-ID').replace(/\s+/g, '-');
}
function matchCategoryKey(groups, rawValue) {
  const norm = String(rawValue || '').trim().toLocaleLowerCase('id-ID');
  if (!norm) return '';
  const found = groups.find((g) => g.key === norm || categoryParamSlug(g.key) === norm);
  return found ? found.key : '';
}
function ProductCard({ product, onWa, onAdd, inCart, marketplace, eager = false }) {
  const photos = useMemo(() => {
    const seen = new Set();
    const list = parsePhotos(product.photo_paths).filter((p) => {
      if (seen.has(p.path)) return false;
      seen.add(p.path);
      return true;
    });
    return list.length ? list : (product.photo_path ? [{ path: product.photo_path }] : []);
  }, [product.photo_paths, product.photo_path]);
  // Hover: langsung ganti ke foto berikutnya, lalu lanjut tiap 1 detik selama mouse di kartu.
  const [photoIdx, setPhotoIdx] = useState(0);
  const photoTimer = useRef(null);
  const swipeStart = useRef(null);
  const ignoreSwipeClick = useRef(false);
  const ignoreSwipeClickTimer = useRef(null);
  function stopCycle() {
    if (photoTimer.current) { clearInterval(photoTimer.current); photoTimer.current = null; }
  }
  function onEnter() {
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches || photos.length <= 1) return;
    stopCycle();
    setPhotoIdx((i) => (i + 1) % photos.length);
    photoTimer.current = setInterval(() => setPhotoIdx((i) => (i + 1) % photos.length), 1000);
  }
  function onLeave() {
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    stopCycle();
    setPhotoIdx(0);
  }
  function onImagePointerDown(event) {
    if (event.pointerType !== 'touch' || photos.length <= 1) return;
    swipeStart.current = { x: event.clientX, y: event.clientY };
  }
  function onImagePointerUp(event) {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start || photos.length <= 1) return;
    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.abs(deltaX) < 32 || Math.abs(deltaX) <= Math.abs(deltaY)) return;
    setPhotoIdx((index) => (index + (deltaX < 0 ? 1 : -1) + photos.length) % photos.length);
    ignoreSwipeClick.current = true;
    clearTimeout(ignoreSwipeClickTimer.current);
    ignoreSwipeClickTimer.current = window.setTimeout(() => { ignoreSwipeClick.current = false; }, 400);
  }
  function onImageClick(event) {
    if (!ignoreSwipeClick.current) return;
    event.preventDefault();
    event.stopPropagation();
    ignoreSwipeClick.current = false;
    clearTimeout(ignoreSwipeClickTimer.current);
  }
  useEffect(() => () => {
    stopCycle();
    clearTimeout(ignoreSwipeClickTimer.current);
  }, []);
  const photo = photos[photoIdx] || photos[0];
  const colors = useMemo(() => [...new Map(String(product.variant_colors || '').split('|').map((color) => color.trim()).filter(Boolean).map((color) => [normalizeVariantColor(color), color])).values()], [product.variant_colors]);
  const colorImages = useMemo(() => {
    const images = new Map();
    for (const entry of parseVariantColorImages(product.variant_color_images)) {
      const key = normalizeVariantColor(entry?.color);
      if (key && entry?.photo_path && !images.has(key)) images.set(key, entry.photo_path);
    }
    return images;
  }, [product.variant_color_images]);
  const mainPhotoPath = photos[0]?.path || product.photo_path || '';
  const primarySwatchKey = '__primary__';
  const swatchEntries = useMemo(() => (
    colors.length
      ? colors.slice(0, 5).map((color) => ({ key: normalizeVariantColor(color), path: colorImages.get(normalizeVariantColor(color)) || '' }))
      : (mainPhotoPath ? [{ key: primarySwatchKey, path: mainPhotoPath }] : [])
  ), [colors, colorImages, mainPhotoPath]);
  const [cardInView, setCardInView] = useState(false);
  const [dominantSwatches, setDominantSwatches] = useState({});
  const cardRef = useRef(null);
  useEffect(() => {
    const element = cardRef.current;
    if (!element) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setCardInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setCardInView(true);
        observer.disconnect();
      }
    }, { rootMargin: '320px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!cardInView) return undefined;
    let active = true;
    Promise.all(swatchEntries.map(async ({ key, path }) => [
      key,
      path ? await dominantImageColor(catalogThumbSrc(path, 240)) : null,
    ])).then((results) => {
      if (!active) return;
      const resolved = Object.fromEntries(results.filter(([, color]) => color));
      if (Object.keys(resolved).length) setDominantSwatches((current) => ({ ...current, ...resolved }));
    });
    return () => { active = false; };
  }, [cardInView, swatchEntries]);
  const shownColors = colors.slice(0, 5);
  const hasVariants = Number(product.variant_count || 0) > 0 || colors.length > 0;
  return (
    <article ref={cardRef} className="pcard" onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <a
        href={`/produk/${product.id}`}
        className={`${catalogStyles.photo} pcard-img`}
        onFocus={onEnter}
        onBlur={onLeave}
        onPointerDown={onImagePointerDown}
        onPointerUp={onImagePointerUp}
        onPointerCancel={() => { swipeStart.current = null; }}
        onClick={onImageClick}
        aria-label={`Lihat detail ${product.name}`}
      >
        {photo ? (
          <SafeImage key={photo.path} src={catalogThumbSrc(photo.path, 800)} alt={product.name} eager={eager} style={photoStyle(product.photo_transform, { width: '100%', height: '100%' })} />
        ) : (
          <span className="pcard-photo-placeholder">
            <span className="pcard-photo-placeholder-icon"><I.box style={{ width: 22, height: 22 }} /></span>
            <span>Foto belum tersedia</span>
          </span>
        )}
        {photos.length > 1 && (
          <span className="pcard-dots">
            {photos.map((p, i) => (
              <i key={p.path} className={`pcard-dot${i === photoIdx ? ' active' : ''}`} />
            ))}
          </span>
        )}
      </a>
      <div className="pcard-body">
        <span className={`${catalogStyles.productCategory} pcard-category`}>{product.category_name || '\u00a0'}</span>
        <a href={`/produk/${product.id}`} className="pcard-title"><strong>{product.name}</strong></a>
        <span className="pcard-price">{fmtRp(product.price)} / pcs</span>
        <div className="pcard-colors" role={colors.length || hasVariants || mainPhotoPath ? 'img' : undefined} aria-label={colors.length ? `Warna tersedia: ${colors.join(', ')}` : hasVariants ? 'Varian produk tersedia' : mainPhotoPath ? 'Warna utama produk' : undefined}>
          {shownColors.map((color) => {
            const sampled = dominantSwatches[normalizeVariantColor(color)];
            return <span key={color} className="pcard-swatch" style={{ background: sampled || fallbackVariantSwatch(color) }} title={color} aria-label={`Warna ${color}`} />;
          })}
          {colors.length === 0 && mainPhotoPath && (
            <span className="pcard-swatch" style={{ background: dominantSwatches[primarySwatchKey] || '#8292a1' }} title="Warna utama produk" aria-label="Warna utama produk" />
          )}
          {colors.length === 1 && <span className="pcard-color-label">{colors[0]}</span>}
          {colors.length > 1 && colors.length <= 5 && <span className="pcard-color-label">{colors.length} warna</span>}
          {colors.length > 5 && <span className="pcard-color-label">+{colors.length - 5}</span>}
          {colors.length === 0 && hasVariants && <span className="pcard-color-label">Ada varian</span>}
        </div>
        {onAdd || onWa ? (
          <div className="pcard-actions">
            {onAdd ? (
              <button type="button" className={'pcard-add' + (inCart ? ' has' : '')} onClick={() => onAdd(product)} aria-label={hasVariants ? `Pilih varian ${product.name}` : `Tambah ${product.name} ke keranjang`} title={hasVariants ? 'Pilih varian' : 'Tambah ke keranjang'}>
                <I.cart style={{ width: 15, height: 15 }} />
                <span>{hasVariants ? 'Pilih varian' : 'Tambah'}</span>
                {inCart > 0 && <span className="pcard-add-badge">{inCart}</span>}
              </button>
            ) : (
              <span className={catalogStyles.note} style={{ flex: 1 }}>{Number(product.available_stock) > 0 ? `Sisa ${product.available_stock} pcs` : 'Stok habis'}</span>
            )}
            {onWa && (
              <button type="button" className="pcard-chat-icon" onClick={() => onWa(`Saya tertarik dengan ${product.name}`)} aria-label={`Chat admin tentang ${product.name}`} title="Chat WhatsApp">
                <I.chat style={{ width: 17, height: 17 }} />
              </button>
            )}
          </div>
        ) : null}
        {(marketplace?.shopee || marketplace?.tiktok) && (
          <div className="pcard-market">
            <span className="pcard-market-label">Tersedia di:</span>
            <div className="pcard-market-links">
              {marketplace?.shopee && (
                <a
                  className="pcard-market-tag pcard-market-shopee"
                  href={marketplace.shopee}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  title="Cari produk ini di toko Shopee kami"
                >
                  <ShopeeMark size={16} /> <span className="pcard-market-text">Shopee</span>
                </a>
              )}
              {marketplace?.tiktok && (
                <a
                  className="pcard-market-tag pcard-market-tiktok"
                  href={marketplace.tiktok}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  title={product.tiktok_url ? 'Buka produk ini di TikTok' : 'Buka toko TikTok kami'}
                >
                  <TikTokMark size={16} /> <span className="pcard-market-text">TikTok</span>
                </a>
              )}
            </div>
          </div>
        )}
      </div>
    </article>
  );
}

export default function LandingPage({ branchMatch = '', branchSlug = '', wholesaleCopy = true, orderMode = 'whatsapp', brandName = 'Anyostore' } = {}) {
  // Landing utama tetap memakai alur WhatsApp saja. Landing reseller
  // (orderMode="reseller") menambahkan akun pembeli, info pembayaran QRIS/
  // rekening, dan tombol "Kirim Pesanan ke Sistem".
  const isResellerOrder = orderMode === 'reseller';
  const visitSite = isResellerOrder ? 'reseller' : 'grosir';
  const visitTrackedRef = useRef(false);
  useEffect(() => {
    if (visitTrackedRef.current) return;
    visitTrackedRef.current = true;
    trackCatalogVisit({ api, site: visitSite });
  }, [visitSite]);
  // Landing cabang: cari id cabang berdasarkan potongan nama (mis. "Blok B").
  const [selectedBranchId, setBranchId] = useState(null);
  const [settings, setSettings] = useState(undefined);
  const [branchReady, setBranchReady] = useState(!branchMatch && !branchSlug);
  const branchId = selectedBranchId ?? settings?.branch_id ?? null;
  const branchQuery = branchId ? `branch_id=${branchId}` : '';
  const settingsBranchQuery = selectedBranchId ? `?branch_id=${selectedBranchId}` : '';
  useEffect(() => {
    if (!branchMatch && !branchSlug) return;
    const url = branchSlug
      ? `${api}/public/branches?slug=${encodeURIComponent(branchSlug)}`
      : `${api}/public/branches`;
    fetch(url)
      .then((response) => response.json())
      .then((body) => {
        const list = Array.isArray(body.data) ? body.data : [];
        if (branchSlug) {
          setBranchId(list[0]?.id ?? null);
          return;
        }
        const needle = branchMatch.toUpperCase();
        // Prioritas nama cabang, baru alamat (alamat BASIK juga memuat "Blok B").
        const byName = (item) => String(item.name || '').toUpperCase().includes(needle);
        const match = list.find(byName) || list.find((item) => String(item.address || '').toUpperCase().includes(needle));
        setBranchId(match ? match.id : null);
      })
      .catch(() => setBranchId(null))
      .finally(() => setBranchReady(true));
  }, [branchMatch, branchSlug]);

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [cat, setCat] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [viewMode, setViewMode] = useState('one');
  const searchInputRef = useRef(null);
  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setDrawerOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);
  const [pendingUrlCat, setPendingUrlCat] = useState('');
  const categoryGroups = useMemo(() => {
    const groups = new Map();
    categories.forEach((category) => {
      const name = String(category.name || '').trim().replace(/\s+/g, ' ');
      const key = name.toLocaleLowerCase('id-ID');
      if (!key) return;
      const label = key.replace(/(^|\s)(\S)/g, (_, space, character) => space + character.toLocaleUpperCase('id-ID'));
      const group = groups.get(key) || { key, label, ids: [] };
      group.ids.push(String(category.id));
      groups.set(key, group);
    });
    return Array.from(groups.values());
  }, [categories]);
  function selectCategory(nextCat) {
    setCat(nextCat);
    setPage(1);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (nextCat) url.searchParams.set('kategori', categoryParamSlug(nextCat));
      else url.searchParams.delete('kategori');
      url.searchParams.delete('category');
      const nextHref = `${url.pathname}${url.search}${url.hash}`;
      window.history.replaceState(null, '', nextHref);
    }
  }
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const initial = params.get('kategori') || params.get('category') || '';
    if (initial) setPendingUrlCat(initial);
  }, []);
  useEffect(() => {
    if (!pendingUrlCat || settings === undefined) return;
    const matched = matchCategoryKey(categoryGroups, pendingUrlCat);
    if (matched) setCat(matched);
    setPendingUrlCat('');
  }, [pendingUrlCat, settings, categoryGroups]);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('');
  const selectedSort = sort || settings?.catalog_default_sort || 'newest';
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [showLowStock, setShowLowStock] = useState(false);
  const hasLowStockGroup = settings?.catalog_low_stock_mode === 'separate';

  function changeStockGroup(show) {
    if (show === showLowStock) return;
    setShowLowStock(show);
    setPage(1);
    setLoading(true);
  }
  const [waPicker, setWaPicker] = useState(false);
  const [waMsg, setWaMsg] = useState('');
  const [cart, setCart] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartStep, setCartStep] = useState('cart');
  const [orderChecking, setOrderChecking] = useState(false);
  // Ongkir (tarif per kota) + voucher + data pembeli untuk pesanan.
  const [shippingRates, setShippingRates] = useState([]);
  // Ongkir otomatis (RajaOngkir/Komerce) untuk cabang dengan integrasi aktif.
  const [destinationQuery, setDestinationQuery] = useState('');
  const [destinations, setDestinations] = useState([]);
  const [destination, setDestination] = useState(null);
  const [shippingOptions, setShippingOptions] = useState([]);
  const [selectedShipping, setSelectedShipping] = useState(null);
  const [shippingLoading, setShippingLoading] = useState(false);
  const [shippingNotice, setShippingNotice] = useState('');
  const [shippingArea, setShippingArea] = useState('');
  const [buyer, setBuyer] = useState({ name: '', phone: '', address: '', note: '' });
  const [voucherCode, setVoucherCode] = useState('');
  const [voucher, setVoucher] = useState(null);
  const [voucherMessage, setVoucherMessage] = useState('');
  const [voucherChecking, setVoucherChecking] = useState(false);
  // Pesanan langsung ke sistem (khusus landing reseller).
  const [paymentInfo, setPaymentInfo] = useState(null);
  const [systemBusy, setSystemBusy] = useState(false);
  const [systemNotice, setSystemNotice] = useState('');
  const [orderResult, setOrderResult] = useState(null);
  const [buyerAccount, setBuyerAccount] = useState(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const clientOrderId = useRef(typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `order-${Date.now()}`);
  const [picker, setPicker] = useState(null);
  const pickerRequest = useRef(0);
  const [pickVariantId, setPickVariantId] = useState(null);
  const [pickQty, setPickQty] = useState(1);
  const [variantSearch, setVariantSearch] = useState('');
  const [pickerLoading, setPickerLoading] = useState(false);
  const [stockNotice, setStockNotice] = useState('');
  const stockNoticeTimer = useRef(null);
  const waPhone = settings?.whatsapp || settings?.store_phone || '';
  const waPhones = settings?.whatsapp_numbers?.length ? settings.whatsapp_numbers : waPhone ? [waPhone] : [];
  function pickWa(msg) { if (!waPhones.length) return; setWaMsg(msg); setWaPicker(true); }

  useEffect(() => { try { const raw = localStorage.getItem('landing_cart'); if (raw) setCart(JSON.parse(raw)); } catch { setCart([]); } }, []);
  useEffect(() => { try { localStorage.setItem('landing_cart', JSON.stringify(cart)); } catch { /* storage may be unavailable in private browsing */ } }, [cart]);
  function countInCart(productId) { return cart.filter((i) => Number(i.productId) === Number(productId)).reduce((s, i) => s + Number(i.qty || 0), 0); }
  const cartPcs = cart.reduce((s, i) => s + Number(i.qty || 0), 0);
  // Setiap kanal punya minimum pembelian sendiri di cabang sumbernya.
  const minOrderQty = (() => {
    if (isResellerOrder) return Number(settings?.reseller_min_order_qty) || 1;
    const configured = Number(settings?.min_order_qty);
    if (!Number.isFinite(configured) || configured < 0) return DEFAULT_MIN_ORDER_QTY;
    return configured === 0 ? 1 : configured;
  })();
  const hasMinimumOrder = minOrderQty > 1;
  const cartTotal = cart.reduce((s, i) => s + Number(i.qty || 0) * Number(i.price || 0), 0);
  const cartWeightGram = cart.reduce((total, item) => total + Number(item.weightGram || 0) * Number(item.qty || 0), 0);
  const usesCourierApi = settings?.ongkir_provider === 'rajaongkir';
  const selectedRate = shippingRates.find((rate) => rate.area === shippingArea) || null;
  const manualShippingCost = selectedRate
    ? (Number(selectedRate.cost_per_kg) > 0
        ? Math.ceil(Math.max(cartWeightGram, 1) / 1000) * Number(selectedRate.cost_per_kg)
        : Number(selectedRate.cost || 0))
    : 0;
  const shippingCost = usesCourierApi ? Number(selectedShipping?.cost || 0) : manualShippingCost;
  const shippingLabel = usesCourierApi
    ? (selectedShipping ? `${selectedShipping.courier_name} ${selectedShipping.service}${selectedShipping.etd ? ` · ${selectedShipping.etd}` : ''}` : '')
    : shippingArea;
  const voucherDiscount = voucher ? Math.min(Number(voucher.discount || 0), cartTotal) : 0;
  const grandTotal = Math.max(0, cartTotal - voucherDiscount) + shippingCost;
  const buyerReady = buyer.name.trim() && buyer.phone.trim() && buyer.address.trim();
  const pickerSelected = picker ? picker.variants.find((v) => v.id === pickVariantId) || null : null;
  const pickerPhoto = pickerSelected?.photo_path || picker?.product?.photo_path || null;
  const modelStockRemaining = picker ? Math.max(0, Number(picker.product.available_stock || 0) - countInCart(picker.product.id)) : 0;
  const pickMax = modelStockRemaining;
  const visiblePickerVariants = picker
    ? picker.variants.filter((variant) => [variant.color, variant.size].filter(Boolean).join(' ').toLocaleLowerCase().includes(variantSearch.trim().toLocaleLowerCase()))
    : [];
  const modelTotals = cart.reduce((m, i) => { const id = Number(i.productId); m[id] = (m[id] || 0) + Number(i.qty || 0); return m; }, {});
  const cartWarnings = Object.entries(modelTotals)
    .map(([pid, qty]) => {
      const item = cart.find((i) => Number(i.productId) === Number(pid));
      return { name: item?.name || 'Produk', qty, available: item?.modelAvailableStock };
    })
    .filter((w) => w.qty < minOrderQty || (w.available != null && w.qty > Number(w.available)));
  const hasMinimumWarning = cartWarnings.some((warning) => warning.qty < minOrderQty);

  function showStockNotice(message) {
    setStockNotice(message);
    if (stockNoticeTimer.current) clearTimeout(stockNoticeTimer.current);
    stockNoticeTimer.current = setTimeout(() => setStockNotice(''), 3600);
  }

  useEffect(() => () => { if (stockNoticeTimer.current) clearTimeout(stockNoticeTimer.current); }, []);

  function closePicker() {
    pickerRequest.current += 1;
    setPickerLoading(false);
    setPicker(null);
    setVariantSearch('');
  }

  function openPicker(product) {
    const requestId = ++pickerRequest.current;
    setPickVariantId(null);
    setVariantSearch('');
    setPickerLoading(true);
    setPicker({ product, variants: [] });
    fetch(`${api}/public/products/${product.id}${branchQuery ? `?${branchQuery}` : ''}`)
      .then(async (response) => {
        const body = await response.json();
        if (requestId !== pickerRequest.current) return;
        if (!response.ok || !body.data) throw new Error('Gagal memuat stok produk');
        const currentProduct = { ...product, ...body.data };
        const available = Number(currentProduct.available_stock || 0);
        const alreadyInCart = countInCart(product.id);
        if (available < minOrderQty) {
          setPicker(null);
          showStockNotice(`Stok ${product.name} hanya ${available} pcs. Minimum pembelian ${minOrderQty} pcs per model.`);
          return;
        }
        if (alreadyInCart >= available) {
          setPicker(null);
          showStockNotice(`Stok ${product.name} sudah habis untuk jumlah di keranjang.`);
          return;
        }

        const variants = (currentProduct.variants || []).filter((variant) => variant.is_active !== false);
        if (Number(product.variant_count) > 0 && variants.length === 0) throw new Error('Varian produk tidak tersedia');
        const firstVariant = variants[0] || null;

        setPicker((current) => current?.product.id === product.id ? { product: currentProduct, variants } : current);
        setPickVariantId(firstVariant?.id ?? null);
        const remaining = Math.min(minOrderQty - alreadyInCart, available - alreadyInCart);
        setPickQty(Math.max(1, remaining));
      })
      .catch(() => {
        if (requestId !== pickerRequest.current) return;
        setPicker((current) => current?.product.id === product.id ? null : current);
        showStockNotice(`Stok ${product.name} gagal diperiksa. Coba lagi.`);
      })
      .finally(() => { if (requestId === pickerRequest.current) setPickerLoading(false); });
  }

  function addFromPicker() {
    if (!picker) return;
    const selected = picker.variants.find((v) => v.id === pickVariantId) || null;
    const key = `${picker.product.id}-${selected?.id || 0}`;
    const variantLabel = selected ? [selected.color, selected.size].filter(Boolean).join(' · ') : '';
    const price = Number(picker.product.price ?? 0);
    const photo = selected?.photo_path || picker.product.photo_path || null;
    const qty = Math.max(1, pickQty);
    const modelAvailableStock = Number(picker.product.available_stock || 0);
    const alreadyInModel = countInCart(picker.product.id);
    if (qty > modelAvailableStock - alreadyInModel) {
      showStockNotice(`Stok ${picker.product.name} tidak cukup untuk jumlah yang dipilih.`);
      return;
    }
    setCart((prev) => {
      const existing = prev.find((i) => i.key === key);
      if (existing) return prev.map((i) => (i.key === key ? { ...i, qty: i.qty + qty, variantId: selected?.id || null, availableStock: modelAvailableStock, modelAvailableStock } : i));
      return [...prev, { key, productId: picker.product.id, variantId: selected?.id || null, name: picker.product.name, sku: picker.product.sku, variantLabel, price, qty, photo, weightGram: Number(picker.product.weight_gram || 0), availableStock: modelAvailableStock, modelAvailableStock }];
    });
    closePicker();
    setCartStep('cart');
    setCartOpen(true);
  }

  function setItemQty(key, qty) {
    const item = cart.find((current) => current.key === key);
    if (!item) return;
    const modelTotal = cart.filter((current) => Number(current.productId) === Number(item.productId)).reduce((sum, current) => sum + Number(current.qty || 0), 0);
    const others = modelTotal - item.qty;
    const minQty = Math.max(1, minOrderQty - others);
    const maxQty = Math.min(
      item.availableStock == null ? Number.POSITIVE_INFINITY : Number(item.availableStock) - cart.filter((current) => current.key === key).reduce((sum, current) => sum + current.qty, 0) + item.qty,
      item.modelAvailableStock == null ? Number.POSITIVE_INFINITY : Number(item.modelAvailableStock) - others,
    );
    if (maxQty < minQty) {
      showStockNotice(`Stok ${item.name} tidak cukup untuk minimum ${minOrderQty} pcs per model.`);
      return;
    }
    const requested = Math.max(minQty, Number(qty) || minQty);
    if (requested > maxQty) showStockNotice(`Stok ${item.name} tidak cukup untuk jumlah yang dipilih.`);
    const nextQty = Math.min(requested, maxQty);
    setCart((prev) => prev.map((i) => {
      if (i.key !== key) return i;
      return { ...i, qty: nextQty };
    }));
  }
  function removeItem(key) { setCart((prev) => prev.filter((i) => i.key !== key)); }
  function clearCart() { setCart([]); }

  // Voucher per pcs bergantung pada jumlah barang: hitung ulang saat keranjang berubah.
  useEffect(() => {
    if (!voucher || !branchId) return undefined;
    const timer = setTimeout(() => {
      fetch(`${api}/public/voucher`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branch_id: branchId, code: voucher.code, subtotal: cartTotal, pcs: cartPcs }),
      })
        .then(async (response) => {
          const body = await response.json();
          if (!response.ok) throw new Error(body.message || 'Voucher tidak berlaku');
          setVoucher(body.data);
          setVoucherMessage(`Voucher ${body.data.code} dipakai (-${fmtRp(body.data.discount)}).`);
        })
        .catch((error) => {
          setVoucher(null);
          setVoucherMessage(error.message);
        });
    }, 400);
    return () => clearTimeout(timer);
  }, [cartTotal, cartPcs]);

  async function applyVoucher() {
    const code = voucherCode.trim();
    if (!code || !branchId) return;
    setVoucherChecking(true);
    setVoucherMessage('');
    try {
      const response = await fetch(`${api}/public/voucher`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ branch_id: branchId, code, subtotal: cartTotal, pcs: cartPcs }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Voucher tidak berlaku');
      setVoucher(body.data);
      setVoucherMessage(`Voucher ${body.data.code} dipakai (-${fmtRp(body.data.discount)}).`);
    } catch (error) {
      setVoucher(null);
      setVoucherMessage(error.message);
    } finally {
      setVoucherChecking(false);
    }
  }

  // Cari kecamatan tujuan (RajaOngkir) dengan jeda ketik.
  useEffect(() => {
    if (!usesCourierApi || !branchId) return undefined;
    const query = destinationQuery.trim();
    if (query.length < 3) {
      setDestinations([]);
      return undefined;
    }
    const timer = setTimeout(() => {
      fetch(`${api}/public/shipping/destinations?branch_id=${branchId}&q=${encodeURIComponent(query)}`)
        .then((response) => response.json())
        .then((body) => setDestinations(Array.isArray(body.data) ? body.data : []))
        .catch(() => setDestinations([]));
    }, 350);
    return () => clearTimeout(timer);
  }, [destinationQuery, usesCourierApi, branchId]);

  // Hitung tarif ekspedisi saat tujuan/berat keranjang berubah.
  useEffect(() => {
    if (!usesCourierApi || !branchId || !destination?.id) {
      setShippingOptions([]);
      setSelectedShipping(null);
      return;
    }
    let cancelled = false;
    setShippingLoading(true);
    setShippingNotice('');
    fetch(`${api}/public/shipping/cost`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ branch_id: branchId, destination: String(destination.id), weight: Math.max(cartWeightGram, 300) }),
    })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.message || 'Gagal menghitung ongkir');
        if (cancelled) return;
        const options = Array.isArray(body.data?.options) ? body.data.options : [];
        setShippingOptions(options);
        setSelectedShipping(options[0] || null);
        if (!options.length) setShippingNotice('Tidak ada layanan pengiriman untuk tujuan ini.');
      })
      .catch((error) => {
        if (cancelled) return;
        setShippingOptions([]);
        setSelectedShipping(null);
        setShippingNotice(error.message);
      })
      .finally(() => { if (!cancelled) setShippingLoading(false); });
    return () => { cancelled = true; };
  }, [destination, cartWeightGram, usesCourierApi, branchId]);

  function buildOrderMsg() {
    const groups = {};
    for (const it of cart) {
      if (!groups[it.productId]) groups[it.productId] = { name: it.name, items: [] };
      groups[it.productId].items.push(it);
    }
    const lines = Object.values(groups).map((g, gi) => {
      const detail = g.items.map((it) => `    ${it.variantLabel ? `${it.variantLabel}: ` : ''}${it.qty} pcs × ${fmtRp(it.price)} = ${fmtRp(it.qty * it.price)}`).join('\n');
      return `${gi + 1}. ${g.name}\n${detail}`;
    });
    // Grosir langsung ke WhatsApp: tanpa form alamat/ongkir.
    const buyerBlock = isResellerOrder ? [
      buyer.name.trim() ? `Nama: ${buyer.name.trim()}` : null,
      buyer.phone.trim() ? `No HP: ${buyer.phone.trim()}` : null,
      (usesCourierApi ? destination?.label : shippingArea) ? `Tujuan: ${usesCourierApi ? destination?.label : shippingArea}` : null,
      buyer.address.trim() ? `Alamat: ${buyer.address.trim()}` : null,
      buyer.note.trim() ? `Catatan: ${buyer.note.trim()}` : null,
    ].filter(Boolean).join('\n') : '';
    const costBlock = [
      `Subtotal: ${fmtRp(cartTotal)}`,
      voucher ? `Voucher ${voucher.code}: -${fmtRp(voucherDiscount)}` : null,
      (shippingArea || selectedShipping) ? `Ongkir${shippingLabel ? ` (${shippingLabel})` : ''}: ${fmtRp(shippingCost)}` : null,
      `Total: ${fmtRp(grandTotal)}`,
    ].filter(Boolean).join('\n');
    const accounts = (isResellerOrder ? paymentInfo?.bank_accounts : settings?.grosir_bank_accounts) ?? [];
    const holders = [...new Set(accounts.map(({ holder }) => holder))];
    const sameHolder = holders.length === 1 ? holders[0] : '';
    const accountLines = accounts.map(({ bank, number, holder }) => `[ ] ${bank}: ${number}${holder && !sameHolder ? ` (a.n. ${holder})` : ''}`);
    const paymentBlock = accounts.length
      ? `\n\nSilahkan Transfer ke Rekening Berikut:\n\n${accountLines.join('\n')}${sameHolder ? `\n\na.n. ${sameHolder}` : ''}\n\nJika sudah transfer Mohon Konfirmasinya ya ka`
      : '';
    return `Halo ${brandName}, saya mau order${wholesaleCopy ? ' grosir' : ''}:\n\n${lines.join('\n')}\n\n${buyerBlock ? `${buyerBlock}\n\n` : ''}${costBlock}\n${cartPcs} pcs${hasMinimumOrder ? ` · min. pembelian ${minOrderQty} pcs per model` : ''}${paymentBlock}`;
  }
  async function sendOrder() {
    if (!cart.length || hasMinimumWarning || orderChecking) return;
    setOrderChecking(true);
    try {
      const productIds = [...new Set(cart.map((item) => Number(item.productId)))];
      const checkedProducts = await Promise.all(productIds.map(async (productId) => {
        const response = await fetch(`${api}/public/products/${productId}${branchQuery ? `?${branchQuery}` : ''}`);
        const body = await response.json();
        if (!response.ok || !body.data) throw new Error('Stok produk gagal diperiksa');
        return [productId, body.data];
      }));
      const productsById = new Map(checkedProducts);
      const quantitiesByModel = cart.reduce((totals, item) => {
        const productId = Number(item.productId);
        totals[productId] = (totals[productId] || 0) + Number(item.qty || 0);
        return totals;
      }, {});

      for (const [productId, qty] of Object.entries(quantitiesByModel)) {
        const product = productsById.get(Number(productId));
        const available = Number(product.available_stock || 0);
        if (qty < minOrderQty) {
          showStockNotice(`${product.name}: minimum pembelian ${minOrderQty} pcs per model.`);
          return;
        }
        if (qty > available) {
          showStockNotice(`Stok ${product.name} tersisa ${available} pcs, sedangkan keranjang berisi ${qty} pcs.`);
          return;
        }
      }

      const refreshedCart = [];
      for (const item of cart) {
        const product = productsById.get(Number(item.productId));
        const encodedVariantId = Number(String(item.key).split('-').pop()) || null;
        const variantId = Number(item.variantId) || encodedVariantId;
        const variant = variantId ? (product.variants || []).find((candidate) => Number(candidate.id) === variantId) : null;
        if (variantId && !variant) {
          showStockNotice(`Varian ${item.variantLabel || item.name} sudah tidak tersedia. Perbarui keranjang.`);
          return;
        }
        const availableStock = Number(product.available_stock || 0);
        if (Number(item.qty) > availableStock) {
          showStockNotice(`Stok ${item.name}${item.variantLabel ? ` (${item.variantLabel})` : ''} tersisa ${availableStock} pcs.`);
          return;
        }
        refreshedCart.push({ ...item, variantId, availableStock, weightGram: Number(product.weight_gram ?? item.weightGram ?? 0), modelAvailableStock: Number(product.available_stock || 0) });
      }

      setCart(refreshedCart);
      setCartOpen(false);
      pickWa(buildOrderMsg());
    } catch {
      showStockNotice('Stok gagal diperiksa. Coba lagi sebelum mengirim pesanan.');
    } finally {
      setOrderChecking(false);
    }
  }

  const turnstileSiteKey = String(settings?.turnstile_site_key || '').trim();
  const needsTurnstile = Boolean(isResellerOrder && !buyerAccount && turnstileSiteKey);

  async function sendOrderToSystem() {
    if (!isResellerOrder || !cart.length || hasMinimumWarning || systemBusy) return;
    if (needsTurnstile && !turnstileToken) {
      setSystemNotice('Selesaikan verifikasi keamanan terlebih dahulu');
      return;
    }
    setSystemBusy(true);
    setSystemNotice('');
    try {
      const response = await fetch(`${api}/reseller/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          ...(branchId ? { branch_id: branchId } : {}),
          buyer: {
            name: buyer.name,
            phone: buyer.phone,
            address: buyer.address,
            note: buyer.note,
          },
          items: cart.map((item) => ({
            product_id: Number(item.productId),
            variant_id: item.variantId ? Number(item.variantId) : null,
            quantity: Number(item.qty),
          })),
          ...(usesCourierApi ? { shipping_cost: shippingCost } : { shipping_area: shippingArea }),
          ...(voucher ? { voucher_code: voucher.code } : {}),
          ...(needsTurnstile ? { turnstile_token: turnstileToken } : {}),
          client_order_id: clientOrderId.current,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Pesanan gagal dikirim');
      setOrderResult(body.data);
      setCart([]);
      setTurnstileToken('');
      setCartStep('cart');
      setCartOpen(false);
      clientOrderId.current = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `order-${Date.now()}`;
    } catch (error) {
      setTurnstileToken('');
      setSystemNotice(error.message);
    } finally {
      setSystemBusy(false);
    }
  }

  useEffect(() => {
    if (!branchReady) return;
    let active = true;
    const settingsUrl = `${api}/public/settings${settingsBranchQuery}`;
    Promise.all([
      fetch(settingsUrl).then((r) => r.json()).then((b) => b.data).catch(() => null),
      fetch(`${api}/public/categories`).then((r) => r.json()).then((b) => b.data || []).catch(() => []),
    ]).then(([s, c]) => {
      if (!active) return;
      setSettings(s ?? null);
      setCategories(c);
    });
    return () => { active = false; };
  }, [branchReady, settingsBranchQuery]);
  useEffect(() => {
    if (!branchReady || !branchId) return;
    fetch(`${api}/public/shipping-rates?branch_id=${branchId}`)
      .then((response) => response.json())
      .then((body) => setShippingRates(Array.isArray(body.data) ? body.data : []))
      .catch(() => setShippingRates([]));
  }, [branchReady, branchId]);

  // Info pembayaran (QRIS statis + rekening) dan sesi pembeli hanya untuk
  // landing reseller.
  useEffect(() => {
    if (!isResellerOrder) return;
    const qs = branchId ? `?branch_id=${branchId}` : '';
    fetch(`${api}/reseller/payment-info${qs}`, { credentials: 'include' })
      .then((response) => response.json())
      .then((body) => setPaymentInfo(body.data || null))
      .catch(() => setPaymentInfo(null));
    fetch(`${api}/reseller/me`, { credentials: 'include' })
      .then((response) => response.json())
      .then((body) => setBuyerAccount(body.data || null))
      .catch(() => setBuyerAccount(null));
  }, [branchId, isResellerOrder]);

  useEffect(() => {
    if (!buyerAccount) return;
    const primary = (buyerAccount.addresses || []).find((row) => row.is_default) || (buyerAccount.addresses || [])[0];
    setBuyer((prev) => ({
      ...prev,
      name: prev.name || buyerAccount.name || '',
      phone: prev.phone || buyerAccount.phone || '',
      address: prev.address || primary?.address || '',
    }));
  }, [buyerAccount]);

  useEffect(() => {
    if (!branchReady || settings === undefined || pendingUrlCat) return;
    const controller = new AbortController();
    setLoading(true);
    const pageSize = [12, 24, 48].includes(Number(settings?.landing_page_size)) ? Number(settings.landing_page_size) : 24;
    const minStock = settings?.catalog_min_available_stock ?? (isResellerOrder ? 1 : 4);
    const stockFilter = showLowStock && hasLowStockGroup ? 'below_available_stock' : 'min_available_stock';
    const selectedCategory = categoryGroups.find((category) => category.key === cat);
    const categoryIds = selectedCategory?.ids || [];
    const qs = new URLSearchParams({
      limit: String(pageSize),
      page: String(page),
      [stockFilter]: String(minStock),
      ...(categoryIds.length ? { category_ids: categoryIds.join(',') } : {}),
      ...(categoryIds.length === 1 ? { category_id: categoryIds[0] } : {}),
      ...(q ? { search: q } : {}),
      sort: selectedSort,
      ...(branchId ? { branch_id: String(branchId) } : {}),
    }).toString();
    fetch(`${api}/public/products?${qs}`, { signal: controller.signal })
      .then((response) => response.json())
      .then((body) => {
        if (controller.signal.aborted) return;
        setProducts(body.data || []);
        setTotalPages(body.totalPages || 1);
        setTotal(body.total || 0);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setProducts([]);
        setTotalPages(1);
        setTotal(0);
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [cat, categoryGroups, q, selectedSort, page, settings, branchReady, branchId, isResellerOrder, showLowStock, hasLowStockGroup]);
  const pages = useMemo(() => { const tp = totalPages; let s = Math.max(1, page - 2); let e = Math.min(tp, s + 4); s = Math.max(1, e - 4); const o = []; for (let i = s; i <= e; i++) o.push(i); return o; }, [page, totalPages]);
  return (
    <div className={catalogStyles.page}>
      {stockNotice && <div role="status" aria-live="polite" style={{ position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)', zIndex: 160, width: 'min(520px, calc(100% - 32px))', padding: '12px 16px', borderRadius: 10, background: '#fff7ed', border: '1px solid #fed7aa', color: '#9a3412', fontSize: 14, fontWeight: 700, boxShadow: '0 8px 24px rgba(15,23,42,.16)' }}>{stockNotice}</div>}
      <div className="catalog-announcement">
        {hasMinimumOrder ? `Minimal ${minOrderQty} pcs per model · Pengiriman ke seluruh Indonesia` : 'Bisa beli satuan · Pengiriman ke seluruh Indonesia'}
      </div>
      <header className={catalogStyles.header}>
        <div className="catalog-header-bar">
          <button type="button" className="catalog-icon-btn" onClick={() => setDrawerOpen(true)} aria-label="Buka menu kategori dan navigasi">
            <I.menu style={{ width: 20, height: 20 }} aria-hidden="true" />
          </button>
          <a className="catalog-brand-center" href="/" aria-label={`Beranda ${brandName}`}>
            {brandName.toUpperCase()}
          </a>
          <div className="catalog-header-actions">
            {isResellerOrder && (
              <a className={`${catalogStyles.desktopTool} catalog-header-link`} href={buyerAccount ? '/akun' : '/masuk'}>
                {buyerAccount ? 'Akun Saya' : 'Masuk'}
              </a>
            )}
            <a href="/faq" className={`${catalogStyles.desktopTool} catalog-header-link`}>FAQ</a>
            <button
              type="button"
              className="catalog-icon-btn"
              onClick={() => {
                setSearchOpen((open) => {
                  const next = !open;
                  if (next) setTimeout(() => searchInputRef.current?.focus(), 40);
                  return next;
                });
              }}
              aria-label="Cari produk"
              aria-expanded={searchOpen || Boolean(q)}
            >
              <I.search style={{ width: 19, height: 19 }} aria-hidden="true" />
            </button>
            <button type="button" onClick={() => { setCartStep('cart'); setCartOpen(true); }} className="catalog-icon-btn catalog-cart-trigger" aria-label="Buka keranjang">
              <I.cart style={{ width: 19, height: 19 }} aria-hidden="true" />
              {cartPcs > 0 && <span className="catalog-cart-badge" aria-hidden="true">{cartPcs}</span>}
              <span className="sr-only" role="status">{cartPcs} pcs di keranjang</span>
            </button>
          </div>
        </div>
        {(searchOpen || q) && (
          <div className="catalog-search-drawer">
            <div className="catalog-search-drawer-inner">
              <div className="catalog-search-wrap" style={{ flex: 1 }}>
                <I.search className="catalog-search-icon" aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  type="search"
                  className="public-catalog-search"
                  aria-label="Cari produk"
                  placeholder="Cari model denim, tunik, kemeja..."
                  value={q}
                  onChange={(e) => { setQ(e.target.value); setPage(1); }}
                />
              </div>
              {q && (
                <button type="button" className="catalog-search-clear" onClick={() => { setQ(''); setPage(1); }}>
                  Reset
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      {drawerOpen && (
        <div className="catalog-drawer-backdrop" role="dialog" aria-modal="true" aria-label="Menu katalog" onClick={() => setDrawerOpen(false)}>
          <aside className="catalog-drawer-panel" onClick={(e) => e.stopPropagation()}>
            <div className="catalog-drawer-head">
              <div className="catalog-drawer-brand-wrap">
                <span className="catalog-drawer-brand">{brandName.toUpperCase()}</span>
                <span className="catalog-drawer-sub">{wholesaleCopy ? 'Katalog Grosir' : 'Katalog Reseller'}</span>
              </div>
              <button type="button" className="catalog-icon-btn catalog-drawer-close" onClick={() => setDrawerOpen(false)} aria-label="Tutup menu">
                <I.close style={{ width: 18, height: 18 }} />
              </button>
            </div>
            <div className="catalog-drawer-body">
              <section className="catalog-drawer-section">
                <div className="catalog-drawer-label">Kategori Produk</div>
                <div className="catalog-drawer-list">
                  <button
                    type="button"
                    className={`catalog-drawer-item${!cat ? ' active' : ''}`}
                    onClick={() => { selectCategory(''); setDrawerOpen(false); }}
                  >
                    <span>Semua Koleksi</span>
                    <I.chevR className="catalog-drawer-chev" aria-hidden="true" />
                  </button>
                  {categoryGroups.map((category) => (
                    <button
                      type="button"
                      key={category.key}
                      className={`catalog-drawer-item${category.key === cat ? ' active' : ''}`}
                      onClick={() => { selectCategory(category.key); setDrawerOpen(false); }}
                    >
                      <span>{category.label}</span>
                      <I.chevR className="catalog-drawer-chev" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </section>

              {hasLowStockGroup && (
                <section className="catalog-drawer-section">
                  <div className="catalog-drawer-label">Ketersediaan Stok</div>
                  <div className="catalog-drawer-seg" role="group" aria-label="Kelompok stok">
                    <button type="button" className={`catalog-drawer-seg-btn${!showLowStock ? ' active' : ''}`} onClick={() => { changeStockGroup(false); setDrawerOpen(false); }}>
                      Stok tersedia
                    </button>
                    <button type="button" className={`catalog-drawer-seg-btn${showLowStock ? ' active' : ''}`} onClick={() => { changeStockGroup(true); setDrawerOpen(false); }}>
                      Stok kurang
                    </button>
                  </div>
                </section>
              )}

              <section className="catalog-drawer-section">
                <div className="catalog-drawer-label">Layanan &amp; Akun</div>
                <div className="catalog-drawer-list">
                  {isResellerOrder && (
                    <>
                      <a href={buyerAccount ? '/akun' : '/masuk'} className="catalog-drawer-item">
                        <span>{buyerAccount ? 'Akun Saya' : 'Masuk Reseller'}</span>
                        <I.chevR className="catalog-drawer-chev" aria-hidden="true" />
                      </a>
                      <a href="/lacak" className="catalog-drawer-item">
                        <span>Lacak Pesanan</span>
                        <I.chevR className="catalog-drawer-chev" aria-hidden="true" />
                      </a>
                    </>
                  )}
                  <button type="button" className="catalog-drawer-item" onClick={() => { setDrawerOpen(false); setCartStep('cart'); setCartOpen(true); }}>
                    <span>Keranjang Belanja</span>
                    {cartPcs > 0 ? <span className="catalog-drawer-pill">{cartPcs} pcs</span> : <I.chevR className="catalog-drawer-chev" aria-hidden="true" />}
                  </button>
                  <a href="/faq" className="catalog-drawer-item">
                    <span>FAQ &amp; Cara Pesan</span>
                    <I.chevR className="catalog-drawer-chev" aria-hidden="true" />
                  </a>
                </div>
              </section>
            </div>
            {waPhones.length > 0 && (
              <div className="catalog-drawer-foot">
                <button type="button" className="catalog-drawer-wa" onClick={() => { setDrawerOpen(false); pickWa(''); }}>
                  <I.chat style={{ width: 17, height: 17 }} aria-hidden="true" />
                  <span>Chat Admin WhatsApp</span>
                </button>
              </div>
            )}
          </aside>
        </div>
      )}

      <main id="main-content" className={catalogStyles.collection}>
        <section id="produk" aria-labelledby="catalog-title">
          <div className="catalog-heading-grid">
            <div className="catalog-heading-row">
              <h1 id="catalog-title">{wholesaleCopy ? 'Katalog Grosir' : 'Katalog Reseller'}</h1>
              {!loading && <span className={catalogStyles.note}>{total} produk</span>}
            </div>
            <div className="catalog-heading-row">
              <p className={catalogStyles.note}>{hasMinimumOrder ? `Minimal ${minOrderQty} pcs per model` : 'Bisa belanja satuan'}</p>
              {isResellerOrder ? (
                <a href="/lacak" className={catalogStyles.textAction}>Lacak pesanan <span aria-hidden="true">↗</span></a>
              ) : waPhones.length > 0 && (
                <button type="button" onClick={() => pickWa('')} className={catalogStyles.textAction}>Chat admin <span aria-hidden="true">↗</span></button>
              )}
            </div>
          </div>

          <div className="product-controls">
            {categoryGroups.length > 0 && (
              <div className="category-strip" role="group" aria-label="Filter kategori">
                <button type="button" className={'category-chip' + (!cat ? ' active' : '')} aria-pressed={!cat} onClick={() => selectCategory('')}>Semua</button>
                {categoryGroups.map((category) => (
                  <button
                    type="button"
                    key={category.key}
                    className={'category-chip' + (category.key === cat ? ' active' : '')}
                    aria-pressed={category.key === cat}
                    onClick={() => selectCategory(category.key)}
                  >
                    {category.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="catalog-toolbar">
            <div className="catalog-toolbar-left">
              {hasLowStockGroup && (
                <div className="catalog-stock-pills" role="group" aria-label="Kelompok stok">
                  <button type="button" className={`catalog-stock-pill${showLowStock ? '' : ' active'}`} aria-pressed={!showLowStock} onClick={() => changeStockGroup(false)}>Stok tersedia</button>
                  <button type="button" className={`catalog-stock-pill${showLowStock ? ' active' : ''}`} aria-pressed={showLowStock} onClick={() => changeStockGroup(true)}>Stok kurang</button>
                </div>
              )}
            </div>
            <div className="catalog-toolbar-right">
              <select className="catalog-sort" aria-label="Urutkan produk" value={selectedSort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>
                {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
              <div className="catalog-view-toggle" role="group" aria-label="Tata letak produk">
                <button type="button" className={`catalog-view-btn${viewMode === 'grid' ? ' active' : ''}`} onClick={() => setViewMode('grid')} aria-label="2 per baris" aria-pressed={viewMode === 'grid'} title="2 per baris">
                  <I.gridView style={{ width: 13, height: 13 }} />
                </button>
                <button type="button" className={`catalog-view-btn${viewMode === 'one' ? ' active' : ''}`} onClick={() => setViewMode('one')} aria-label="1 per baris" aria-pressed={viewMode === 'one'} title="1 per baris">
                  <I.oneView style={{ width: 13, height: 13 }} />
                </button>
              </div>
            </div>
          </div>

          <span className="sr-only" role="status">{loading ? 'Memuat produk' : `${total} produk ${showLowStock ? 'dengan stok kurang' : 'tersedia'}`}</span>
          <div className={`${catalogStyles.grid}${viewMode === 'one' ? ` ${catalogStyles.gridOne}` : ''}`}>
            {loading && Array.from({ length: 8 }, (_, i) => <div key={i} className="pcard-skeleton" aria-hidden="true" />)}
            {!loading && products.map((p, index) => <ProductCard key={p.id} product={p} eager={index < 4} onWa={waPhones.length ? pickWa : undefined} onAdd={showLowStock ? undefined : openPicker} inCart={countInCart(p.id)} marketplace={showMarketplaceOnCards(settings) ? marketplaceLinks(settings, p.name, p.tiktok_url) : null} />)}
          </div>
          {!loading && !products.length && <p style={{ textAlign: 'center', color: T.muted, marginTop: 32, fontSize: 15 }}>Tidak ada produk ditemukan.</p>}
          {!loading && totalPages > 1 && (
            <div className="catalog-pagination">
              <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} className="page-btn" aria-label="Halaman sebelumnya"><I.chevL style={{ width: 14, height: 14 }} /></button>
              {pages.map((p) => <button type="button" key={p} onClick={() => setPage(p)} className={`page-btn${p === page ? ' active' : ''}`} aria-current={p === page ? 'page' : undefined}>{p}</button>)}
              <button type="button" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages} className="page-btn" aria-label="Halaman berikutnya"><I.chevR style={{ width: 14, height: 14 }} /></button>
            </div>
          )}
        </section>
      </main>

      <CatalogFooter brandName={brandName}>
        {isResellerOrder && <a href={buyerAccount ? '/akun' : '/masuk'}>{buyerAccount ? 'Akun Saya' : 'Masuk reseller'}</a>}
        <a href="/faq">FAQ &amp; Cara Pesan</a>
        <a href={`${APP_ORIGIN}/login`}>Masuk staf</a>
        {waPhones.map((ph, index) => (
          <a key={ph} href={waLink(ph, '')} target="_blank" rel="noopener noreferrer">WhatsApp{waPhones.length > 1 ? ` Admin ${index + 1}` : ''}</a>
        ))}
      </CatalogFooter>

      {/* WA picker modal */}
      {waPicker && (
        <div onClick={() => setWaPicker(false)} role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', display: 'grid', placeItems: 'center', zIndex: 100, padding: 16, backdropFilter: 'blur(4px)' }}>
          <div onClick={(e) => e.stopPropagation()} className="wa-modal-in" style={{ background: T.card, borderRadius: 14, padding: 28, maxWidth: 400, width: '100%', boxShadow: '0 24px 48px rgba(0,0,0,.18)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: T.black }}>Pilih Admin WhatsApp</h3>
              <button type="button" onClick={() => setWaPicker(false)} style={{ width: 34, height: 34, minHeight: 34, flex: '0 0 auto', padding: 0, borderRadius: 8, border: `1px solid ${T.border}`, background: T.card, cursor: 'pointer', color: T.muted, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1 }} aria-label="Tutup"><I.close aria-hidden="true" style={{ width: 16, height: 16, display: 'block' }} /></button>
            </div>
            <div style={{ display: 'grid', gap: 10 }}>
              {waPhones.map((ph, idx) => (
                <a key={idx} href={waLink(ph, waMsg)} target="_blank" rel="noopener noreferrer" onClick={() => setWaPicker(false)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46, borderRadius: 8, background: T.blue, color: '#fff', fontWeight: 700, fontSize: 14, textDecoration: 'none', boxShadow: '0 2px 8px rgba(30,58,95,.2)', transition: 'all .2s' }}><I.chat style={{ width: 16, height: 16 }} /> Admin {idx + 1}: {ph}</a>
              ))}
            </div>
            <p style={{ margin: '16px 0 0', fontSize: 'var(--fs-sm)', color: T.muted, textAlign: 'center' }}>{wholesaleCopy ? 'Pilih admin untuk chat harga grosir & stok.' : 'Pilih admin untuk chat harga & stok.'}</p>
          </div>
        </div>
      )}

      {/* Keranjang: grosir langsung WhatsApp; reseller 3 langkah (produk -> alamat -> review) */}
      {cartOpen && (
        <div onClick={() => setCartOpen(false)} className={catalogStyles.cartOverlay}>
          <div onClick={(e) => e.stopPropagation()} className={`wa-modal-in ${catalogStyles.cartDialog}`} role="dialog" aria-modal="true" aria-labelledby="catalog-cart-title">
            <div className={catalogStyles.cartHeading}>
              <h2 id="catalog-cart-title">Keranjang <span>{cartPcs} pcs</span></h2>
              <button type="button" onClick={() => setCartOpen(false)} aria-label="Tutup" className={catalogStyles.cartClose}><I.close aria-hidden="true" /></button>
            </div>

            {isResellerOrder && <nav aria-label="Langkah pemesanan" className={catalogStyles.cartSteps}>
              {[['cart', 'Keranjang'], ['address', 'Alamat'], ['review', 'Review']].map(([key, label], index) => (
                <button key={key} type="button" className={catalogStyles.cartStep} aria-current={cartStep === key ? 'step' : undefined} onClick={() => setCartStep(key)} disabled={key !== 'cart' && !cart.length}>
                  <span aria-hidden="true">{index + 1}</span>{label}
                </button>
              ))}
            </nav>}

            <div key={cartStep} className={catalogStyles.cartBody}>
              {cartStep === 'cart' && (
                <>
                  {cart.length > 0 && (
                    <ul className={catalogStyles.cartItems}>
                      {cart.map((it) => (
                        <li key={it.key} className={catalogStyles.cartItem}>
                          {it.photo
                            ? <img src={catalogThumbSrc(it.photo, 240)} alt="" className={catalogStyles.cartThumb} />
                            : <span aria-hidden="true" className={catalogStyles.cartThumb} />}
                          <div className={catalogStyles.cartItemInfo}>
                            <strong>{it.name}</strong>
                            {it.variantLabel && <span>{it.variantLabel}</span>}
                            <b>{fmtRp(it.price)}/pcs</b>
                          </div>
                          <div className={catalogStyles.cartItemActions}>
                            <div className={catalogStyles.cartQuantity}>
                              <button type="button" className={catalogStyles.cartQtyButton} onClick={() => setItemQty(it.key, it.qty - 1)} aria-label="Kurangi jumlah"><I.minus aria-hidden="true" /></button>
                              <input type="number" min="1" value={it.qty} onChange={(e) => setItemQty(it.key, Math.max(1, Number(e.target.value) || 1))} aria-label={`Jumlah ${it.name}${it.variantLabel ? ` ${it.variantLabel}` : ''}`} className="qty-input" />
                              <button type="button" className={catalogStyles.cartQtyButton} onClick={() => setItemQty(it.key, it.qty + 1)} aria-label="Tambah jumlah"><I.plus aria-hidden="true" /></button>
                            </div>
                            <button type="button" onClick={() => removeItem(it.key)} className={catalogStyles.cartRemove}>Hapus</button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!cart.length && <p style={{ textAlign: 'center', color: T.muted, padding: '24px 0', fontSize: 14 }}>Keranjang masih kosong.</p>}
                  {cartWarnings.length > 0 && (
                    <div style={{ display: 'grid', gap: 3 }}>
                      {cartWarnings.map((w) => <p key={w.name} style={{ margin: 0, fontSize: 'var(--fs-xs)', color: '#b45309' }}>{w.qty < minOrderQty ? `${w.name} ${w.qty} pcs. Minimum ${minOrderQty} pcs per model.` : `${w.name}: jumlah melebihi stok tersedia (${Number(w.available || 0)} pcs).`}</p>)}
                    </div>
                  )}
                  <p style={{ margin: 0, fontSize: 11.5, color: T.muted }}>{hasMinimumOrder ? `Minimal pembelian ${minOrderQty} pcs per model.` : 'Tanpa minimum pembelian.'} Varian boleh dicampur.</p>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: T.muted }}><span>Subtotal</span><strong style={{ color: T.black }}>{fmtRp(cartTotal)}</strong></div>
                  {!isResellerOrder && (
                    <>
                      <div className={catalogStyles.voucherRow}>
                        <input value={voucherCode} onChange={(e) => { setVoucherCode(e.target.value.toUpperCase()); setVoucherMessage(''); }} placeholder="Kode voucher (opsional)" aria-label="Kode voucher" className={catalogStyles.checkoutField} />
                        <button type="button" onClick={applyVoucher} disabled={!voucherCode.trim() || voucherChecking || !cart.length} className={catalogStyles.checkoutAction}>{voucherChecking ? 'Cek…' : 'Pakai'}</button>
                      </div>
                      {voucherMessage && <p style={{ margin: 0, fontSize: 11.5, color: voucher ? '#15803d' : '#b45309' }}>{voucherMessage}</p>}
                      {voucher && <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, color: '#15803d', fontWeight: 700 }}><span>Voucher {voucher.code}</span><span style={{ whiteSpace: 'nowrap' }}>-{fmtRp(voucherDiscount)}</span></div>}
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 700, fontSize: 15, color: T.black, paddingTop: 4, borderTop: `1px solid ${T.border}` }}><span>Total</span><span>{fmtRp(grandTotal)}</span></div>
                      <p style={{ margin: 0, fontSize: 11.5, color: T.muted }}>Langsung ke WhatsApp admin, tanpa isi alamat. Ongkir & pembayaran dikonfirmasi di chat.</p>
                    </>
                  )}
                </>
              )}

              {isResellerOrder && cartStep === 'address' && (
                <div style={{ display: 'grid', gap: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: T.black }}>Alamat pengiriman</span>
                  <input value={buyer.name} onChange={(e) => setBuyer({ ...buyer, name: e.target.value })} placeholder="Nama penerima" aria-label="Nama penerima" className={catalogStyles.checkoutField} />
                  <input value={buyer.phone} onChange={(e) => setBuyer({ ...buyer, phone: e.target.value })} placeholder="No HP / WhatsApp" inputMode="tel" aria-label="No HP" className={catalogStyles.checkoutField} />
                  <textarea value={buyer.address} onChange={(e) => setBuyer({ ...buyer, address: e.target.value })} placeholder="Alamat lengkap (jalan, RT/RW, kelurahan, kode pos)" rows={2} aria-label="Alamat" className={catalogStyles.checkoutField} />
                  {usesCourierApi ? (
                    <div style={{ display: 'grid', gap: 6 }}>
                      <input value={destinationQuery} onChange={(e) => { setDestinationQuery(e.target.value); setDestination(null); }} placeholder="Cari kecamatan tujuan (mis. Metro Pusat)" aria-label="Kecamatan tujuan" className={catalogStyles.checkoutField} />
                      {destination && <p style={{ margin: 0, fontSize: 11.5, color: '#15803d', fontWeight: 700 }}>Tujuan: {destination.label}</p>}
                      {!destination && destinations.length > 0 && (
                        <div style={{ display: 'grid', gap: 4, maxHeight: 132, overflowY: 'auto', border: `1px solid ${T.border}`, borderRadius: 8, padding: 6 }}>
                          {destinations.map((item) => (
                            <button key={item.id} type="button" onClick={() => { setDestination(item); setDestinationQuery(item.label); setDestinations([]); }} style={{ textAlign: 'left', border: 0, background: 'transparent', padding: '6px 4px', fontSize: 12, color: T.black, cursor: 'pointer' }}>{item.label}</button>
                          ))}
                        </div>
                      )}
                      {shippingLoading && <p style={{ margin: 0, fontSize: 11.5, color: T.muted }}>Menghitung ongkir…</p>}
                      {shippingNotice && <p style={{ margin: 0, fontSize: 11.5, color: '#b45309' }}>{shippingNotice}</p>}
                      {shippingOptions.length > 0 && (
                        <div style={{ display: 'grid', gap: 4 }}>
                          {shippingOptions.map((option) => (
                            <label key={`${option.courier}-${option.service}`} style={{ display: 'grid', gridTemplateColumns: '16px minmax(0, 1fr) auto', alignItems: 'center', gap: 8, padding: '7px 9px', border: `1px solid ${selectedShipping?.courier === option.courier && selectedShipping?.service === option.service ? T.blue : T.border}`, borderRadius: 8, fontSize: 12, cursor: 'pointer' }}>
                              <input type="radio" name="shipping-option" style={{ width: 16, height: 16, margin: 0 }} checked={selectedShipping?.courier === option.courier && selectedShipping?.service === option.service} onChange={() => setSelectedShipping(option)} />
                              <span style={{ minWidth: 0, lineHeight: 1.3 }}>
                                <span style={{ display: 'block', fontWeight: 700, color: T.black, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{option.courier_name}</span>
                                <span style={{ display: 'block', color: T.muted, fontSize: 11 }}>{option.service}{option.etd ? ` · ${option.etd}` : ''}</span>
                              </span>
                              <strong style={{ whiteSpace: 'nowrap', fontSize: 12.5 }}>{fmtRp(option.cost)}</strong>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : shippingRates.length > 0 && (
                    <select value={shippingArea} onChange={(e) => setShippingArea(e.target.value)} aria-label="Kota / kecamatan" className={catalogStyles.checkoutField}>
                      <option value="">Pilih kota/kecamatan (cek ongkir)</option>
                      {shippingRates.map((rate) => <option key={rate.area} value={rate.area}>{rate.area}{Number(rate.cost) > 0 ? ` · ${fmtRp(rate.cost)}` : Number(rate.cost_per_kg) > 0 ? ` · ${fmtRp(rate.cost_per_kg)}/kg` : ''}</option>)}
                    </select>
                  )}
                  <input value={buyer.note} onChange={(e) => setBuyer({ ...buyer, note: e.target.value })} placeholder="Catatan untuk admin (opsional)" aria-label="Catatan" className={catalogStyles.checkoutField} />
                </div>
              )}

              {isResellerOrder && cartStep === 'review' && (
                <div style={{ display: 'grid', gap: 10 }}>
                  <div className={catalogStyles.voucherRow}>
                    <input value={voucherCode} onChange={(e) => { setVoucherCode(e.target.value.toUpperCase()); setVoucherMessage(''); }} placeholder="Kode voucher" aria-label="Kode voucher" className={catalogStyles.checkoutField} />
                    <button type="button" onClick={applyVoucher} disabled={!voucherCode.trim() || voucherChecking || !cart.length} className={catalogStyles.checkoutAction}>{voucherChecking ? 'Cek…' : 'Pakai'}</button>
                  </div>
                  {voucherMessage && <p style={{ margin: 0, fontSize: 11.5, color: voucher ? '#15803d' : '#b45309' }}>{voucherMessage}</p>}

                  <div style={{ display: 'grid', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, color: T.muted }}><span>Subtotal</span><span>{fmtRp(cartTotal)}</span></div>
                    {voucher && <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, color: '#15803d', fontWeight: 700 }}><span>Voucher {voucher.code}{voucher.discount_type === 'per_pcs' ? ` (${fmtRp(voucher.discount_value)} × ${cartPcs} pcs)` : ''}</span><span style={{ whiteSpace: 'nowrap' }}>-{fmtRp(voucherDiscount)}</span></div>}
                    {(shippingArea || selectedShipping) && <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, color: T.muted }}><span>Ongkir{shippingLabel ? ` (${shippingLabel})` : ''}</span><span style={{ whiteSpace: 'nowrap' }}>{fmtRp(shippingCost)}</span></div>}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 700, fontSize: 15, color: T.black, paddingTop: 4, borderTop: `1px solid ${T.border}` }}><span>Total</span><span>{fmtRp(grandTotal)}</span></div>
                  </div>

                  <div style={{ display: 'grid', gap: 2, fontSize: 12, color: T.muted, padding: '8px 10px', border: `1px solid ${T.border}`, borderRadius: 8, overflowWrap: 'anywhere' }}>
                    <strong style={{ color: T.black, fontSize: 12 }}>{buyer.name || '-'} · {buyer.phone || '-'}</strong>
                    <span>{buyer.address || 'Alamat belum diisi'}</span>
                    {(usesCourierApi ? destination?.label : shippingArea) && <span>Tujuan: {usesCourierApi ? destination?.label : shippingArea}</span>}
                    {shippingLabel && <span>Kurir: {shippingLabel}</span>}
                    {buyer.note && <span>Catatan: {buyer.note}</span>}
                  </div>

                  <button type="button" onClick={sendOrder} disabled={orderChecking} className="reseller-review-help reseller-review-help-web">
                    <I.chat style={{ width: 16, height: 16 }} />
                    <span>Butuh bantuan? Chat Admin via WhatsApp</span>
                    <span aria-hidden="true">›</span>
                  </button>

                  {isResellerOrder && paymentInfo && (
                    <div className={catalogStyles.paymentPanel}>
                      <strong>Pembayaran</strong>
                      <div className={catalogStyles.paymentOptions}>
                        {paymentInfo.qris_image && (
                          <img className={catalogStyles.paymentQr} src={catalogPhotoSrc(paymentInfo.qris_image)} alt="QRIS" />
                        )}
                        {!!paymentInfo.bank_accounts?.length && (
                          <div className={catalogStyles.paymentAccounts}>
                            {paymentInfo.bank_accounts.map((account) => (
                              <div key={`${account.bank}-${account.number}`} className={catalogStyles.paymentAccount}>
                                <div>
                                  <strong>{account.bank}</strong>
                                  <span>{account.number}</span>
                                  {account.holder && <small>a.n. {account.holder}</small>}
                                </div>
                                <button type="button" className={catalogStyles.checkoutAction} onClick={() => navigator.clipboard?.writeText(account.number)}>Salin</button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      {paymentInfo.note && <p className={catalogStyles.note}>{paymentInfo.note}</p>}
                    </div>
                  )}
                  {needsTurnstile && (
                    <TurnstileWidget
                      siteKey={turnstileSiteKey}
                      onToken={setTurnstileToken}
                      onError={() => setSystemNotice('Verifikasi keamanan gagal dimuat, muat ulang halaman jika perlu')}
                    />
                  )}
                  {isResellerOrder && systemNotice && (
                    <p style={{ margin: 0, fontSize: 11.5, color: '#b45309' }}>{systemNotice}</p>
                  )}
                </div>
              )}
            </div>

            <div className={catalogStyles.cartFooter}>
              {cartStep === 'cart' && (
                <>
                  <button type="button" onClick={clearCart} disabled={!cart.length} className={catalogStyles.checkoutAction}>Kosongkan</button>
                  {isResellerOrder ? (
                    <button type="button" onClick={() => setCartStep('address')} disabled={!cart.length || hasMinimumWarning} className={`${catalogStyles.checkoutAction} ${catalogStyles.checkoutPrimary}`}>Lanjut ke alamat</button>
                  ) : (
                    <button type="button" onClick={sendOrder} disabled={!cart.length || hasMinimumWarning || orderChecking} className={`${catalogStyles.checkoutAction} ${catalogStyles.checkoutPrimary}`}><I.chat aria-hidden="true" /> {orderChecking ? 'Memeriksa stok…' : 'Pesan via WhatsApp'}</button>
                  )}
                </>
              )}
              {cartStep === 'address' && isResellerOrder && (
                <>
                  <button type="button" onClick={() => setCartStep('cart')} className={catalogStyles.checkoutAction}>Kembali</button>
                  <button type="button" onClick={() => setCartStep('review')} disabled={!buyerReady || (usesCourierApi && shippingOptions.length > 0 && !selectedShipping)} className={`${catalogStyles.checkoutAction} ${catalogStyles.checkoutPrimary}`}>Lanjut ke review</button>
                </>
              )}
              {cartStep === 'review' && isResellerOrder && (
                <>
                  <button type="button" onClick={() => setCartStep('address')} className={catalogStyles.checkoutAction}>Kembali</button>
                  <button type="button" onClick={sendOrder} disabled={!cart.length || orderChecking} className={`${catalogStyles.checkoutAction} reseller-review-whatsapp`}><I.chat aria-hidden="true" /> WhatsApp</button>
                  <button type="button" onClick={sendOrderToSystem} disabled={!cart.length || hasMinimumWarning || systemBusy || (needsTurnstile && !turnstileToken)} className={`${catalogStyles.checkoutAction} ${catalogStyles.checkoutPrimary}`}>
                    {systemBusy ? 'Mengirim…' : 'Kirim Pesanan ke Sistem'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Hasil pesanan langsung ke sistem (landing reseller) */}
      {orderResult && (
        <div onClick={() => setOrderResult(null)} role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', display: 'grid', placeItems: 'center', zIndex: 140, padding: 16, backdropFilter: 'blur(4px)' }}>
          <div onClick={(e) => e.stopPropagation()} className="wa-modal-in" style={{ background: T.card, borderRadius: 14, padding: 24, maxWidth: 420, width: '100%', boxShadow: '0 24px 48px rgba(0,0,0,.18)' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 700, color: T.black }}>Pesanan terkirim</h3>
            <p style={{ margin: '0 0 6px', fontSize: 13, color: T.muted }}>Nomor pesanan</p>
            <p style={{ margin: '0 0 12px', fontSize: 20, fontWeight: 800, color: T.black, letterSpacing: '.02em' }}>{orderResult.order_no}</p>
            <p style={{ margin: '0 0 12px', fontSize: 13, color: T.black }}>Total {fmtRp(orderResult.total)} · menunggu konfirmasi admin.</p>
            <div style={{ display: 'grid', gap: 8 }}>
              <a href={`/pesanan/${orderResult.public_token}`} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: 8, border: `1px solid ${T.blue}`, color: T.blue, fontWeight: 700, textDecoration: 'none', fontSize: 13 }}>Lihat status pesanan</a>
              <button type="button" onClick={() => { pickWa(`Halo Anyostore, saya sudah kirim pesanan ${orderResult.order_no} lewat website. Mohon dikonfirmasi ya.`); setOrderResult(null); }} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, borderRadius: 8, background: T.blue, color: '#fff', fontWeight: 700, fontSize: 13, border: 0, cursor: 'pointer' }}><I.chat style={{ width: 15, height: 15 }} /> Konfirmasi via WhatsApp</button>
              <button type="button" onClick={() => setOrderResult(null)} style={{ minHeight: 40, borderRadius: 8, border: `1px solid ${T.border}`, background: T.card, color: T.muted, fontSize: 13, cursor: 'pointer' }}>Tutup</button>
            </div>
          </div>
        </div>
      )}

      {/* Pilih varian + jumlah */}
      {picker && (
        <div onClick={closePicker} role="dialog" aria-modal="true" className="variant-picker-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', display: 'grid', placeItems: 'center', zIndex: 130, padding: 16, backdropFilter: 'blur(4px)' }}>
          <div onClick={(e) => e.stopPropagation()} className="wa-modal-in variant-picker-dialog" style={{ background: T.card, borderRadius: 14, maxWidth: 480, width: '100%', maxHeight: 'min(760px, calc(100dvh - 32px))', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 24px 48px rgba(0,0,0,.18)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 18px 12px', borderBottom: `1px solid ${T.border}` }}>
              <div style={{ minWidth: 0 }}>
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: T.black }}>{picker.product.name}</h3>
                <span style={{ display: 'block', marginTop: 3, color: T.blue, fontSize: 'var(--fs-md)', fontWeight: 700 }}>{fmtRp(picker.product.price)} / pcs</span>
              </div>
              <button type="button" onClick={closePicker} aria-label="Tutup" style={{ width: 34, height: 34, flex: '0 0 auto', padding: 0, borderRadius: 8, border: `1px solid ${T.border}`, background: T.card, cursor: 'pointer', color: T.muted, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1 }}><I.close style={{ width: 16, height: 16, display: 'block' }} /></button>
            </div>
            <div className="variant-picker-content" style={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', padding: '14px 18px' }}>
              {pickerLoading && <p style={{ margin: 0, color: T.muted, fontSize: 'var(--fs-md)' }}>Memuat varian…</p>}
              {!pickerLoading && picker.variants.length > 0 && (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
                    <strong style={{ fontSize: 'var(--fs-sm)', color: T.black }}>Pilih varian</strong>
                    <span style={{ fontSize: 'var(--fs-xs)', color: T.muted }}>{picker.variants.length} pilihan</span>
                  </div>
                  {picker.variants.length > 6 && (
                    <input className="variant-picker-search" type="search" value={variantSearch} onChange={(event) => setVariantSearch(event.target.value)} placeholder="Cari warna atau ukuran" aria-label="Cari warna atau ukuran" />
                  )}
                  <div className="variant-picker-grid">
                    {visiblePickerVariants.map((variant) => {
                      const active = variant.id === pickVariantId;
                      const label = [variant.color, variant.size].filter(Boolean).join(' · ') || 'Varian';
                      return (
                        <button key={variant.id} type="button" aria-pressed={active} onClick={() => setPickVariantId(variant.id)} className={`variant-picker-option${active ? ' active' : ''}`} title={label}>
                          {variant.photo_path
                            ? <img src={catalogPhotoSrc(variant.photo_path)} alt="" className="variant-picker-photo" />
                            : <span className="variant-picker-photo variant-picker-swatch" style={{ background: fallbackVariantSwatch(variant.color) }} aria-hidden="true" />}
                          <span className="variant-picker-label">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {!visiblePickerVariants.length && <p style={{ margin: '12px 0', color: T.muted, fontSize: 'var(--fs-sm)' }}>Varian tidak ditemukan.</p>}
                </>
              )}
              {!pickerLoading && picker.variants.length === 0 && (
                <div className="variant-picker-no-variant">
                  {pickerPhoto
                    ? <img src={catalogPhotoSrc(pickerPhoto)} alt={picker.product.name} />
                    : <span>Tanpa foto</span>}
                </div>
              )}
            </div>
            <div className="variant-picker-footer" style={{ flex: '0 0 auto', padding: '12px 18px 16px', borderTop: `1px solid ${T.border}` }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
                <div style={{ minWidth: 0 }}>
                  <strong style={{ display: 'block', color: T.black, fontSize: 'var(--fs-sm)' }}>Jumlah</strong>
                  <span style={{ color: T.muted, fontSize: 'var(--fs-xs)' }}>{pickerSelected ? [pickerSelected.color, pickerSelected.size].filter(Boolean).join(' · ') : 'Produk'}</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '0 0 auto' }}>
                  <button type="button" className="qty-btn" disabled={pickQty <= 1} onClick={() => setPickQty((q) => Math.max(1, q - 1))} aria-label="Kurangi jumlah"><I.minus style={{ width: 16, height: 16 }} /></button>
                  <input type="number" min="1" max={pickMax} value={pickQty} onChange={(e) => setPickQty(Math.max(1, Math.min(pickMax, Number(e.target.value) || 1)))} aria-label="Jumlah" className="qty-input" style={{ width: 54, height: 36, fontSize: 16 }} />
                  <button type="button" className="qty-btn" disabled={pickQty >= pickMax} onClick={() => setPickQty((q) => Math.min(pickMax, q + 1))} aria-label="Tambah jumlah"><I.plus style={{ width: 16, height: 16 }} /></button>
                </div>
              </div>
              <button type="button" onClick={addFromPicker} disabled={!pickMax || pickerLoading} className="pcard-btn primary" style={{ width: '100%', minHeight: 46, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, fontSize: 14 }}><I.cart style={{ width: 16, height: 16 }} /> Tambah ke Keranjang</button>
              <p style={{ margin: '10px 0 0', fontSize: 'var(--fs-sm)', color: T.muted, textAlign: 'center' }}>{hasMinimumOrder ? `Minimal ${minOrderQty} pcs per model.` : 'Bisa belanja satuan.'} Varian boleh dicampur.</p>
            </div>
          </div>
        </div>
      )}

      <style>{`
        .pcard { display: flex; height: 100%; min-width: 0; flex-direction: column; border: 1px solid var(--catalog-line); border-radius: 16px; background: var(--catalog-paper); overflow: hidden; transition: transform .2s cubic-bezier(.22,1,.36,1), box-shadow .2s ease, border-color .2s ease; }
        .pcard:hover { transform: translateY(-2px); box-shadow: 0 12px 24px -12px rgba(15, 23, 42, .16); }
        .pcard-actions { display: flex; align-items: stretch; gap: 6px; margin-top: auto; padding-top: 6px; }
        .pcard-add { display: inline-flex; flex: 1 1 auto; min-width: 0; align-items: center; justify-content: center; gap: 6px; height: 38px; min-height: 38px; padding: 0 10px; border: 1px solid var(--catalog-line); border-radius: 10px; background: transparent; color: var(--catalog-denim); font-weight: 700; font-size: var(--fs-sm); line-height: 1; cursor: pointer; transition: background-color .16s ease, border-color .16s ease; }
        .pcard-add:hover, .pcard-add.has { border-color: var(--catalog-denim); background: rgba(30,58,95,.05); }
        .pcard-add-badge { color: var(--catalog-denim); font-size: var(--fs-xs); }
        .pcard-chat-icon { display: inline-flex; width: 38px; height: 38px; min-height: 38px; flex: 0 0 38px; align-items: center; justify-content: center; padding: 0; border: 1px solid var(--catalog-line); border-radius: 10px; background: transparent; color: var(--catalog-muted); cursor: pointer; transition: border-color .16s ease, color .16s ease, background-color .16s ease; }
        .pcard-chat-icon svg { width: 17px; height: 17px; flex: 0 0 auto; display: block; }
        .pcard-chat-icon:hover { border-color: var(--catalog-denim); color: var(--catalog-denim); background: rgba(30,58,95,.05); }
        .qty-btn { width: 34px; height: 34px; padding: 0; border-radius: 8px; border: 1px solid rgba(30,58,95,.3); background: #fff; color: ${T.blue}; display: grid; place-items: center; cursor: pointer; transition: all .2s; }
        .qty-btn:hover:not(:disabled) { background: rgba(30,58,95,.07); border-color: ${T.blue}; }
        .qty-btn:disabled { opacity: .45; cursor: not-allowed; }
        .qty-btn svg { display: block; }
        .qty-input { width: 52px; height: 28px; text-align: center; border: 1px solid #94a3b8; border-radius: 8px; font-weight: 700; font-size: 13px; color: #1a1a1a; background: #fff; -moz-appearance: textfield; }
        .qty-input::-webkit-outer-spin-button, .qty-input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
        .pcard-img { position: relative; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
        .pcard-img img { animation: photoIn .35s ease; }
        .pcard-dots { position: absolute; left: 0; right: 0; bottom: 8px; display: flex; justify-content: center; gap: 4px; z-index: 2; pointer-events: none; }
        .pcard-dot { width: 5px; height: 5px; border-radius: 999px; background: rgba(255,255,255,.7); box-shadow: 0 0 0 1px rgba(0,0,0,.18); transition: all .25s cubic-bezier(.4,0,.2,1); }
        .pcard-dot.active { width: 14px; background: #fff; }
        @keyframes photoIn { from { opacity: .25; } to { opacity: 1; } }
        .pcard-body { flex: 1 1 auto; min-width: 0; padding: 12px 14px; display: flex; flex-direction: column; align-items: stretch; gap: 3px; }
        .pcard-category { min-height: 1.35em; }
        .pcard-body strong { font-size: var(--fs-md); line-height: 1.35; overflow-wrap: anywhere; }
        .pcard-title { display: block; overflow: hidden; }
        .pcard-title strong { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
        .pcard-price { min-height: 1.4em; color: var(--catalog-denim); font-size: var(--fs-md); }
        .pcard-market { display: flex; align-items: center; justify-content: space-between; flex-wrap: nowrap; gap: 6px; margin-top: 6px; padding-top: 8px; border-top: 1px solid var(--catalog-line); white-space: nowrap; overflow: hidden; }
        .pcard-market-label { flex: 0 0 auto; color: var(--catalog-muted); font-size: var(--fs-xs); }
        .pcard-market-links { display: flex; align-items: center; flex-wrap: nowrap; gap: 10px; flex: 0 0 auto; }
        .pcard-market-tag { display: inline-flex; align-items: center; justify-content: flex-start; gap: 4px; min-height: 28px; color: ${T.muted}; font-size: var(--fs-xs); font-weight: 650; line-height: 1; text-decoration: none; white-space: nowrap; }
        .pcard-market-tag:hover { color: ${T.blue}; text-decoration: underline; }
        /* Mark brand memakai file gambar; radius mengikuti bentuk logonya. */
        .pcard-market-shopee img { border-radius: 999px; }
        .pcard-market-tiktok img { border-radius: 5px; }
        .pcard-colors { display: flex; min-height: 25px; align-items: center; gap: 5px; }
        .pcard-swatch { display: inline-block; width: 17px; height: 17px; flex: 0 0 17px; border: 1px solid rgba(25,33,39,.2); border-radius: 50%; box-shadow: inset 0 0 0 1px rgba(255,255,255,.24); }
        .pcard-color-label { overflow: hidden; color: var(--catalog-muted); font-size: var(--fs-xs); line-height: 1.2; text-overflow: ellipsis; white-space: nowrap; }
        .pcard-btn { display: inline-flex; align-items: center; justify-content: center; width: 100%; height: 40px; min-height: 40px; padding: 0 8px; border-radius: 10px; font-size: 12.5px; font-weight: 700; line-height: 1.1; text-align: center; text-decoration: none; cursor: pointer; box-sizing: border-box; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: all .3s cubic-bezier(.4,0,.2,1); }
        .pcard-btn.primary { background: ${T.blue}; color: #fff; border: 1.5px solid ${T.blue}; }
        .pcard-btn.primary:hover { background: #152d4a; transform: translateY(-1px); }
        .pcard-btn.secondary { background: #fff; color: ${T.blue}; border: 1.5px solid rgba(30,58,95,.3); }
        .pcard-btn.secondary:hover { background: rgba(30,58,95,.07); color: ${T.blue}; border-color: ${T.blue}; }
        .pcard-skeleton { aspect-ratio: 1; background: #edf1f4; }
        .page-btn { min-width: 42px; min-height: 42px; border-radius: 10px; border: 1.5px solid #cbd5e1; background: #fff; font-weight: 600; font-size: 14px; color: ${T.black}; cursor: pointer; transition: all .3s cubic-bezier(.4,0,.2,1); display: inline-flex; align-items: center; justify-content: center; }
        .page-btn:hover { border-color: ${T.blue}; color: ${T.blue}; background: rgba(255,255,255,.8); }
        .page-btn.active { background: ${T.blue}; color: ${T.white}; border-color: ${T.blue}; box-shadow: 0 2px 8px rgba(30,58,95,.25); }
        .wa-modal-in { animation: modalIn .35s cubic-bezier(.4,0,.2,1); }
        @keyframes modalIn { from { opacity: 0; transform: translateY(10px) scale(.98); } to { opacity: 1; transform: none; } }
        .catalog-announcement { background: #11161b; color: #fff; font-size: var(--fs-xs); font-weight: 500; text-align: center; padding: 7px 14px; letter-spacing: -.01em; }
        .catalog-header-bar { width: min(calc(100% - 24px), 1200px); margin-inline: auto; min-height: 54px; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 8px; }
        .catalog-icon-btn { position: relative; width: 40px; height: 40px; min-width: 40px; min-height: 40px; padding: 0; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 999px; background: transparent; color: var(--catalog-ink); cursor: pointer; justify-self: start; }
        .catalog-icon-btn svg { width: 21px; height: 21px; display: block; flex-shrink: 0; }
        .catalog-icon-btn:hover { background: rgba(25,33,39,.06); }
        .catalog-brand-center { font-size: var(--fs-lg); font-weight: 800; letter-spacing: .12em; color: var(--catalog-ink); text-decoration: none; white-space: nowrap; justify-self: center; }
        .catalog-header-actions { display: flex; align-items: center; justify-self: end; gap: 4px; }
        .catalog-header-link { font-size: var(--fs-sm); font-weight: 700; color: var(--catalog-denim); text-decoration: none; padding: 0 8px; white-space: nowrap; }
        .catalog-header-link:hover { text-decoration: underline; text-underline-offset: 4px; }
        .catalog-cart-badge { position: absolute; top: 3px; right: 2px; min-width: 17px; height: 17px; padding: 0 4px; border-radius: 999px; background: #c92a2a; color: #fff; font-size: 10px; font-weight: 800; display: grid; place-items: center; line-height: 1; }
        .catalog-heading-grid { display: grid; gap: 4px; margin-bottom: 14px; }
        .catalog-heading-row { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
        .catalog-heading-row h1 { margin: 0; color: var(--catalog-ink); font-size: clamp(var(--fs-xl), 3vw, 34px); font-weight: 700; line-height: 1.15; letter-spacing: -.045em; }
        .catalog-heading-row p { margin: 0; }
        .catalog-search-drawer { border-top: 1px solid var(--catalog-line); background: #f8f7f5; padding: 10px 0; }
        .catalog-search-drawer-inner { width: min(calc(100% - 24px), 1200px); margin-inline: auto; display: flex; align-items: center; gap: 8px; }
        .catalog-search-clear { min-height: 40px; padding: 0 12px; border: 1px solid var(--catalog-line); border-radius: 10px; background: var(--catalog-paper); color: var(--catalog-ink); font: inherit; font-size: var(--fs-sm); font-weight: 600; cursor: pointer; }
        .catalog-drawer-backdrop { position: fixed; inset: 0; z-index: 130; background: rgba(15,23,42,.45); backdrop-filter: blur(3px); display: flex; justify-content: flex-start; }
        .catalog-drawer-panel { width: min(84vw, 320px); height: 100%; background: var(--catalog-paper); color: var(--catalog-ink); display: flex; flex-direction: column; box-shadow: 12px 0 36px rgba(0,0,0,.18); }
        .catalog-drawer-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: max(14px, env(safe-area-inset-top, 0px)) 16px 14px; border-bottom: 1px solid var(--catalog-line); }
        .catalog-drawer-brand-wrap { display: grid; gap: 2px; }
        .catalog-drawer-brand { font-size: var(--fs-lg); font-weight: 800; letter-spacing: .12em; color: var(--catalog-ink); line-height: 1.1; }
        .catalog-drawer-sub { font-size: var(--fs-xs); color: var(--catalog-muted); font-weight: 500; }
        .catalog-drawer-panel button.catalog-drawer-close { justify-self: end; border: 1px solid var(--catalog-line); background: var(--catalog-paper); color: var(--catalog-ink); }
        .catalog-drawer-body { flex: 1; overflow-y: auto; padding: 16px; display: grid; gap: 20px; align-content: start; }
        .catalog-drawer-section { display: grid; gap: 8px; }
        .catalog-drawer-label { font-size: var(--fs-xs); font-weight: 700; text-transform: uppercase; letter-spacing: .07em; color: var(--catalog-muted); padding: 0 4px; }
        .catalog-drawer-list { display: grid; gap: 4px; }
        .catalog-drawer-panel button.catalog-drawer-item, .catalog-drawer-panel a.catalog-drawer-item { display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%; min-height: 44px; padding: 10px 12px; border: 0; border-radius: 10px; background: transparent; color: var(--catalog-ink); font: inherit; font-size: var(--fs-md); font-weight: 600; text-align: left; text-decoration: none; cursor: pointer; box-shadow: none; }
        .catalog-drawer-panel button.catalog-drawer-item:hover, .catalog-drawer-panel a.catalog-drawer-item:hover { background: #f1f5f9; color: var(--catalog-ink); }
        .catalog-drawer-panel button.catalog-drawer-item.active, .catalog-drawer-panel a.catalog-drawer-item.active { background: #eef3f8; color: var(--catalog-denim); font-weight: 700; box-shadow: inset 3px 0 0 var(--catalog-denim); }
        .catalog-drawer-chev { width: 15px; height: 15px; color: var(--catalog-muted); flex-shrink: 0; }
        .catalog-drawer-panel .catalog-drawer-item.active .catalog-drawer-chev { color: var(--catalog-denim); }
        .catalog-drawer-pill { padding: 2px 8px; border-radius: 999px; background: var(--catalog-denim); color: #fff; font-size: var(--fs-2xs); font-weight: 700; }
        .catalog-drawer-seg { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; padding: 4px; border-radius: 12px; background: #f1f5f9; }
        .catalog-drawer-panel button.catalog-drawer-seg-btn { min-height: 36px; padding: 6px 8px; border: 0; border-radius: 9px; background: transparent; color: var(--catalog-muted); font: inherit; font-size: var(--fs-xs); font-weight: 600; cursor: pointer; }
        .catalog-drawer-panel button.catalog-drawer-seg-btn.active { background: #fff; color: var(--catalog-denim); font-weight: 700; box-shadow: 0 1px 3px rgba(0,0,0,.08); }
        .catalog-drawer-foot { padding: 12px 16px max(16px, env(safe-area-inset-bottom, 0px)); border-top: 1px solid var(--catalog-line); background: var(--catalog-paper); }
        .catalog-drawer-panel button.catalog-drawer-wa { width: 100%; min-height: 44px; padding: 10px 14px; border: 0; border-radius: 12px; background: var(--catalog-denim); color: #fff; font: inherit; font-size: var(--fs-sm); font-weight: 700; display: flex; align-items: center; justify-content: center; gap: 8px; cursor: pointer; }
        .catalog-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; margin-bottom: 14px; }
        .catalog-toolbar-left, .catalog-toolbar-right { display: flex; align-items: center; gap: 8px; }
        .catalog-toolbar-right { margin-left: auto; }
        .catalog-stock-pills { display: inline-flex; gap: 6px; }
        .catalog-stock-pill { min-height: 32px; padding: 0 11px; border: 1px solid var(--catalog-line); border-radius: 999px; background: var(--catalog-paper); color: var(--catalog-muted); font: inherit; font-size: var(--fs-xs); font-weight: 600; cursor: pointer; }
        .catalog-stock-pill.active { border-color: var(--catalog-denim); background: var(--catalog-denim); color: #fff; }
        .catalog-view-toggle { display: none; align-items: center; gap: 2px; padding: 3px; border-radius: 999px; background: #f1f2f4; border: 1px solid var(--catalog-line); }
        .catalog-view-btn { width: 32px; height: 28px; min-width: 32px; min-height: 28px; padding: 0; border: 0; border-radius: 999px; background: transparent; color: #535c64; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; }
        .catalog-view-btn svg { width: 14px; height: 14px; display: block; flex-shrink: 0; }
        .catalog-view-btn.active { background: #192127; color: #fff; }
        .product-controls { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 8px 18px; border-bottom: 1px solid var(--catalog-line); margin-bottom: 10px; }
        .category-strip { display: flex; flex: 1 1 260px; min-width: 0; gap: 14px; overflow-x: auto; scrollbar-width: none; overscroll-behavior-x: contain; }
        .category-chip { flex: 0 0 auto; min-height: 44px; padding: 0 2px; border: 0; border-bottom: 2px solid transparent; border-radius: 0; background: transparent; color: var(--catalog-muted); font: inherit; font-size: var(--fs-sm); white-space: nowrap; cursor: pointer; }
        .category-chip.active { border-color: var(--catalog-denim); color: var(--catalog-denim); font-weight: 700; }
        .product-controls .category-chip:focus-visible { outline-offset: -3px; }
        .catalog-fields { display: flex; align-items: center; gap: 8px; min-width: 0; margin-left: auto; padding-bottom: 7px; }
        .catalog-search-wrap { position: relative; min-width: 0; }
        .catalog-search-icon { position: absolute; top: 50%; left: 10px; z-index: 1; width: 15px; height: 15px; color: var(--catalog-muted); transform: translateY(-50%); pointer-events: none; }
        .public-catalog-search, .catalog-sort { height: 40px; min-width: 0; border: 1px solid var(--catalog-line); border-radius: 10px; background: var(--catalog-paper); color: var(--catalog-ink); font: inherit; font-size: var(--fs-md); }
        .public-catalog-search { width: 100%; padding: 0 10px 0 32px; }
        .catalog-sort { width: 136px; padding: 0 8px; }
        .catalog-pagination { display: flex; justify-content: center; flex-wrap: wrap; gap: 6px; margin-top: 32px; }
        @media (max-width: 680px) {
          .catalog-header-link { display: none; }
          .catalog-view-toggle { display: inline-flex; }
          .catalog-fields { order: -1; width: 100%; padding-bottom: 0; }
          .catalog-search-wrap { flex: 1; }
          .public-catalog-search { width: 100%; font-size: max(16px, var(--fs-md)); }
          .catalog-sort { width: 122px; }
          .pcard-body { padding: 10px 11px; }
          .public-catalog-search, .catalog-sort, .pcard-add, .pcard-chat-icon { height: 40px; min-height: 40px; }
          .pcard-chat-icon { width: 40px; height: 40px; flex-basis: 40px; }
          .pcard-market { gap: 4px; }
          .pcard-market-links { gap: 8px; }
          .pcard-market-text { display: none; }
          .pcard-market-tag { min-height: 30px; font-size: var(--fs-2xs); }
          .pcard-market-tag img { width: 18px !important; height: 18px !important; }
          .pcard-btn { height: 36px; min-height: 36px; padding: 0 4px; border-radius: 9px; font-size: var(--fs-xs); }
        }
        @media (max-width: 360px) {
          .pcard-market { gap: 2px 8px; }
        }
        .pcard-title { color: inherit; text-decoration: none; }
        .pcard-title:hover { color: #1e3a5f; }
        .pcard-photo-placeholder { display: grid; width: 100%; height: 100%; align-content: center; justify-items: center; gap: 9px; background: #eef1f5; color: #667085; font-size: var(--fs-sm); font-weight: 600; }
        .pcard-photo-placeholder-icon { display: grid; width: 42px; height: 42px; place-items: center; border-radius: 12px; background: #fff; color: #64748b; }
        .variant-picker-dialog { border: 1px solid ${T.border}; }
        .variant-picker-content { overscroll-behavior: contain; }
        .variant-picker-search { width: 100%; min-height: 40px; margin-bottom: 10px; padding: 8px 11px; border: 1px solid ${T.border}; border-radius: 8px; background: #fff; color: ${T.black}; font: inherit; font-size: var(--fs-md); }
        .variant-picker-grid { display: grid; max-height: min(360px, 46dvh); grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; overflow-y: auto; overscroll-behavior: contain; }
        .variant-picker-option { display: flex; min-width: 0; min-height: 68px; align-items: center; gap: 9px; padding: 6px; border: 1px solid ${T.border}; border-radius: 9px; background: #fff; color: ${T.black}; text-align: left; cursor: pointer; }
        .variant-picker-option:hover { border-color: rgba(30,58,95,.55); }
        .variant-picker-option.active { border-color: ${T.blue}; background: rgba(30,58,95,.055); box-shadow: inset 0 0 0 1px ${T.blue}; }
        .variant-picker-photo { display: block; width: 54px; height: 54px; flex: 0 0 54px; border-radius: 6px; background: #edf1f4; object-fit: cover; }
        .variant-picker-swatch { width: 38px; height: 38px; flex-basis: 38px; margin: 0 8px; border: 1px solid rgba(25,33,39,.2); border-radius: 50%; }
        .variant-picker-label { display: -webkit-box; min-width: 0; overflow: hidden; font-size: var(--fs-sm); font-weight: 650; line-height: 1.3; overflow-wrap: anywhere; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
        .variant-picker-no-variant { display: grid; min-height: 180px; place-items: center; border-radius: 8px; background: #f3f4f6; color: ${T.muted}; font-size: var(--fs-sm); }
        .variant-picker-no-variant img { display: block; width: min(180px, 100%); aspect-ratio: 1; border-radius: 8px; object-fit: cover; }
        .reseller-review-help { display:none; min-height:40px; align-items:center; gap:8px; padding:6px 2px; border:0; border-top:1px solid ${T.border}; background:transparent; color:${T.muted}; font:inherit; font-size:var(--fs-xs); text-align:left; cursor:pointer; }
        .reseller-review-help span:nth-child(2) { flex:1; }
        .reseller-review-help svg, .reseller-review-help span:last-child { color:#16a34a; }
        .reseller-review-help:disabled { cursor:wait; opacity:.6; }
        @media (display-mode: browser) {
          .reseller-review-help-web { display: flex; }
          .reseller-review-whatsapp { display: none !important; }
        }
        .pcard-market-chat { display: inline-flex; align-items: center; gap: 5px; min-height: 32px; padding: 0; border: 0; background: transparent; color: #71717a; font: inherit; font-size: var(--fs-2xs); font-weight: 650; white-space: nowrap; cursor: pointer; }
        .pcard-market-chat:hover { color: #1e3a5f; text-decoration: underline; }
        @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; } }
      `}</style>
    </div>
  );
}
