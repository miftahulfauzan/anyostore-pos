'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import FloatingWA from '../../components/FloatingWA';
import SafeImage from '../../components/SafeImage';
import { marketplaceLinks } from '../../lib/marketplace';
import { ShopeeMark, TikTokMark } from '../../lib/brand-icons';
import { CatalogHeader } from '../../catalog/CatalogChrome';
import { catalogPhotoSrc } from '../../catalog/photo';
import { dominantImageColor } from '../../catalog/dominant-color';
import { fallbackVariantSwatch, normalizeVariantColor } from '../../catalog/variant-color';
import catalogStyles from '../../catalog/catalog.module.css';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
const C = {
  white: 'var(--catalog-paper, #fffefd)',
  ink: 'var(--catalog-ink, #192127)',
  muted: 'var(--catalog-muted, #535c64)',
  border: 'var(--catalog-line, #d8dde0)',
  accent: 'var(--catalog-denim, #1e3a5f)',
};

const I = {
  box: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /><path d="m3.3 7 8.7 5 8.7-5" /><path d="M12 22V12" /></svg>),
  truck: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M14 18V6a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h2" /><path d="M14 9h4l3 3v5a1 1 0 0 1-1 1h-1" /><circle cx="7" cy="18" r="2" /><circle cx="17" cy="18" r="2" /></svg>),
  chat: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>),
  store: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M3 9l1-5h16l1 5" /><path d="M4 9v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9" /><path d="M3 9a2 2 0 0 0 4 0 2 2 0 0 0 4 0 2 2 0 0 0 4 0 2 2 0 0 0 4 0 2 2 0 0 0 4 0" /></svg>),
  cart: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" /><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" /></svg>),
  plus: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M12 5v14M5 12h14" /></svg>),
  minus: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M5 12h14" /></svg>),
  check: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M20 6 9 17l-5-5" /></svg>),
  play: (p) => (<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...p}><path d="M8 5.75c0-.77.84-1.25 1.5-.85l10.22 6.25a1 1 0 0 1 0 1.7L9.5 19.1c-.66.4-1.5-.08-1.5-.85V5.75z" /></svg>),
};

function waLink(phone, text) {
  if (!phone) return '#';
  const clean = String(phone).replace(/[^0-9+]/g, '').replace(/^0/, '62');
  return `https://wa.me/${clean}?text=${encodeURIComponent(text)}`;
}

export default function ProdukDetail({ brandName: initialBrandName, isCatalogSubdomain: initialSubdomain = false }) {
  // Di subdomain grosir/reseller, "/" adalah katalog host tersebut (rewrite
  // middleware). Di domain utama, katalog buyer ada di /reseller. Jangan arahkan
  // host grosir ke /reseller — middleware me-redirect path itu ke subdomain
  // reseller sehingga pengguna "pindah katalog" tanpa sengaja.
  const catalogHref =
    initialSubdomain ||
    (typeof window !== 'undefined' &&
    (window.location.hostname.startsWith('reseller.') ||
      window.location.hostname.startsWith('grosir.')))
      ? '/'
      : '/reseller';
  const params = useParams();
  const id = params?.id;
  const [product, setProduct] = useState(null);
  const [settings, setSettings] = useState(null);
  const [recommended, setRecommended] = useState([]);
  const [activeImg, setActiveImg] = useState(0);
  const [videoDimensions, setVideoDimensions] = useState(null);
  const [loading, setLoading] = useState(true);
  const [qty, setQty] = useState(4);
  const [selectedVariantId, setSelectedVariantId] = useState(null);
  const [variantSwatches, setVariantSwatches] = useState({});
  const [variantSearch, setVariantSearch] = useState('');
  const [added, setAdded] = useState(false);
  const [stockError, setStockError] = useState('');
  const [cartCount, setCartCount] = useState(0);
  const [mounted, setMounted] = useState(false);
  const selectedVariant = product?.variants?.find((variant) => variant.id === selectedVariantId) || null;
  const modelAvailableStock = Number(product?.available_stock || 0);
  const selectedAvailableStock = selectedVariant ? Number(selectedVariant.available_stock || 0) : modelAvailableStock;
  // Minimum pembelian memakai aturan kanal di cabang produk ini.
  const isResellerHost = mounted && typeof window !== 'undefined' && window.location.hostname.startsWith('reseller.');
  const isGrosirHost = mounted && typeof window !== 'undefined' && window.location.hostname.startsWith('grosir.');
  const brandName = initialBrandName || (isGrosirHost ? 'BASIK' : 'Anyostore');
  const configuredMin = Number(settings?.min_order_qty);
  const minOrderQty = isResellerHost
    ? Number(settings?.reseller_min_order_qty) || 1
    : (Number.isFinite(configuredMin) && configuredMin >= 0 ? Math.max(1, configuredMin) : 4);
  const hasMinimumOrder = minOrderQty > 1;

  function loadCart() {
    try { const c = JSON.parse(localStorage.getItem('landing_cart') || '[]'); return Array.isArray(c) ? c : []; } catch { return []; }
  }
  function saveCart(cart) {
    try { localStorage.setItem('landing_cart', JSON.stringify(cart)); } catch { /* storage may be unavailable in private browsing */ }
  }

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!product) return;
    const vars = product.variants || [];
    const firstAvailable = vars.find((variant) => Number(variant.available_stock || 0) > 0) || vars[0];
    const existingCart = loadCart();
    const alreadyInModel = existingCart.filter((item) => item.productId === product.id).reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
    const alreadyInVariant = firstAvailable
      ? existingCart.filter((item) => item.key === `${product.id}-${firstAvailable.id}`).reduce((sum, item) => sum + (Number(item.qty) || 0), 0)
      : 0;
    const modelRemaining = Math.max(0, Number(product.available_stock || 0) - alreadyInModel);
    const variantRemaining = firstAvailable ? Math.max(0, Number(firstAvailable.available_stock || 0) - alreadyInVariant) : modelRemaining;
    setSelectedVariantId(firstAvailable?.id ?? null);
    const target = hasMinimumOrder ? minOrderQty : 1;
    setQty(Math.max(1, Math.min(target, modelRemaining || target, variantRemaining || target)));
    setCartCount(existingCart.reduce((s, i) => s + (Number(i.qty) || 0), 0));
  }, [product, hasMinimumOrder, minOrderQty]);

  useEffect(() => {
    setVariantSwatches({});
    const variantPhotosByColor = new Map();
    for (const variant of product?.variants || []) {
      const key = normalizeVariantColor(variant.color);
      if (key && variant.photo_path && !variantPhotosByColor.has(key)) variantPhotosByColor.set(key, variant.photo_path);
    }
    if (!variantPhotosByColor.size) return undefined;
    let active = true;
    Promise.all([...variantPhotosByColor].map(async ([color, path]) => [color, await dominantImageColor(catalogPhotoSrc(path))]))
      .then((entries) => {
        if (!active) return;
        const resolved = Object.fromEntries(entries.filter(([, color]) => color));
        if (Object.keys(resolved).length) setVariantSwatches((current) => ({ ...current, ...resolved }));
      });
    return () => { active = false; };
  }, [product]);

  function addToCart() {
    if (!product) return;
    const sel = selectedVariant;
    const key = `${product.id}-${sel?.id || 0}`;
    const next = loadCart();
    const existing = next.find((i) => i.key === key);
    const alreadyInModel = next.filter((i) => i.productId === product.id).reduce((sum, i) => sum + (Number(i.qty) || 0), 0);
    // Minimum order hanya berlaku di landing utama; reseller boleh 1 pcs.
    if (hasMinimumOrder && alreadyInModel + qty < minOrderQty) {
      setStockError(`Minimum pembelian ${minOrderQty} pcs per model (keranjang baru ${alreadyInModel + qty} pcs).`);
      return;
    }
    const alreadyInVariant = Number(existing?.qty || 0);
    const lineAvailableStock = sel ? Number(sel.available_stock || 0) : modelAvailableStock;
    if (qty > modelAvailableStock - alreadyInModel || qty > lineAvailableStock - alreadyInVariant) {
      setStockError('Stok tidak cukup untuk jumlah yang dipilih. Kurangi jumlah atau pilih varian lain.');
      return;
    }
    const item = {
      key,
      productId: product.id,
      variantId: sel?.id || null,
      name: product.name,
      sku: product.sku,
      variantLabel: sel ? [sel.color, sel.size].filter(Boolean).join(' · ') : '',
      price: Number(product.price || 0),
      qty: Math.max(1, qty),
      photo: sel?.photo_path || product.media?.find((item) => item.media_type === 'image')?.path || null,
      availableStock: lineAvailableStock,
      modelAvailableStock,
    };
    if (existing) {
      existing.qty += item.qty;
      existing.availableStock = lineAvailableStock;
      existing.modelAvailableStock = modelAvailableStock;
      existing.variantId = sel?.id || null;
    }
    else next.push(item);
    saveCart(next);
    setCartCount(next.reduce((s, i) => s + (Number(i.qty) || 0), 0));
    setStockError('');
    setAdded(true);
    window.setTimeout(() => setAdded(false), 2600);
  }

  useEffect(() => {
    if (!id) return;
    setLoading(true);
    // Setelan toko (termasuk nomor WhatsApp admin) WAJIB memakai cabang produk
    // ini. Tanpa branch_id, backend jatuh ke cabang default ("Gudang Utama")
    // sehingga nomor admin toko lain yang tampil di detail produk reseller.
    fetch(`${api}/public/products/${id}`)
      .then((r) => r.json())
      .then((b) => b.data || null)
      .catch(() => null)
      .then(async (productData) => {
        setProduct(productData);
        if (!productData) return;
        const scope = productData.branch_id ? `?branch_id=${productData.branch_id}` : '';
        const [settingsData, recData] = await Promise.all([
          fetch(`${api}/public/settings${scope}`)
            .then((r) => r.json())
            .then((b) => b.data || null)
            .catch(() => null),
          fetch(`${api}/public/products?limit=9${productData.branch_id ? `&branch_id=${productData.branch_id}` : ''}`)
            .then((r) => r.json())
            .then((b) => (Array.isArray(b.data) ? b.data : []))
            .catch(() => []),
        ]);
        setSettings(settingsData);
        setRecommended(recData.filter((item) => Number(item.id) !== Number(productData.id)).slice(0, 8));
      })
      .finally(() => setLoading(false));
  }, [id]);

  if (!mounted) return null;
  if (loading) return <div className={catalogStyles.page} style={{ padding: 24 }}>Memuat produk…</div>;
  if (!product) return <div className={catalogStyles.page} style={{ padding: 24 }}>Produk tidak ditemukan. <a href={catalogHref} className={catalogStyles.textAction}>Kembali ke katalog</a></div>;

  const media = product.media || [];
  const variants = product.variants || [];
  const displayPrice = Number(product.price || 0);
  const productImages = media.filter((item) => item.media_type === 'image' && item.path);
  const productVideos = media.filter((item) => item.media_type === 'video' && item.path);
  const imgs = [...new Map([
    ...productImages.map((item) => ({ ...item, color: null })),
    ...productVideos.map((item) => ({ ...item, color: null })),
    ...variants.filter((v) => v.photo_path).map((v) => ({ path: v.photo_path, transform: v.photo_transform || null, color: v.color, media_type: 'image' })),
  ].map((item) => [item.path, item])).values()];
  const filteredVariants = variants.filter((variant) => [variant.color, variant.size].filter(Boolean).join(' ').toLocaleLowerCase().includes(variantSearch.trim().toLocaleLowerCase()));
  const activeMedia = imgs[activeImg] || imgs[0] || null;
  const videoAspectRatio = activeMedia?.media_type === 'video' && videoDimensions?.path === activeMedia.path
    ? videoDimensions.aspectRatio
    : 16 / 9;
  const isPortraitVideo = activeMedia?.media_type === 'video' && videoAspectRatio < 1;
  const mediaOrigin = api.replace(/\/api\/?$/, '');
  const firstProductImage = productImages[0]?.path ? `${mediaOrigin}${productImages[0].path}` : undefined;
  const market = marketplaceLinks(settings || {}, product.name);
  const waPhones = [...(settings?.whatsapp_numbers || [])];
  const waPhone = settings?.whatsapp || settings?.store_phone || '';
  if (!waPhones.length && waPhone) waPhones.push(waPhone);

  return (
    <div className={`${catalogStyles.page} product-detail-page`}>
      <CatalogHeader brandHref={catalogHref} brandName={brandName}>
        <a href={catalogHref} className={catalogStyles.textAction}>← Katalog</a>
        <a href="/faq" className={catalogStyles.textAction}>FAQ</a>
        <a href={catalogHref} className={catalogStyles.cartButton} aria-label={`Buka katalog, ${cartCount} pcs di keranjang`}>
          <I.cart aria-hidden="true" />
          <span>{cartCount}</span>
        </a>
      </CatalogHeader>

      <nav className="product-breadcrumbs" aria-label="Breadcrumb">
        <a href={catalogHref}>Beranda</a><span aria-hidden="true">›</span>
        <a href={catalogHref}>Katalog</a><span aria-hidden="true">›</span>
        <span>{product.category_name || 'Produk'}</span><span aria-hidden="true">›</span>
        <strong aria-current="page">{product.name}</strong>
      </nav>

      <main className="product-detail-layout" style={{ width: 'min(calc(100% - 32px), 1200px)', margin: '0 auto', padding: '22px 0 42px', display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 'clamp(24px, 4vw, 56px)', alignItems: 'start' }}>
        {/* gallery */}
        <div className="product-detail-gallery m-fade-up" style={{ display: 'grid', gap: 10 }}>
          <div className="product-detail-main-image" style={{ position: 'relative', width: isPortraitVideo ? `${videoAspectRatio * 100}%` : '100%', marginInline: 'auto', borderRadius: 8, overflow: 'hidden', background: activeMedia?.media_type === 'video' ? '#0b1020' : C.white, border: `1px solid ${C.border}`, aspectRatio: activeMedia?.media_type === 'video' ? videoAspectRatio : '1 / 1' }}>
            {activeMedia?.media_type === 'video' ? (
              <video
                key={activeMedia.path}
                src={`${mediaOrigin}${activeMedia.path}`}
                poster={firstProductImage}
                controls
                playsInline
                preload="metadata"
                aria-label={`Video produk ${product.name}`}
                onLoadedMetadata={(event) => {
                  const { videoWidth, videoHeight } = event.currentTarget;
                  if (videoWidth > 0 && videoHeight > 0) {
                    setVideoDimensions({ path: activeMedia.path, aspectRatio: videoWidth / videoHeight });
                  }
                }}
                style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', objectFit: 'contain', background: '#0b1020' }}
              />
            ) : (
              <SafeImage src={activeMedia?.path ? `${mediaOrigin}${activeMedia.path}` : ''} alt={product.name} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', objectFit: 'cover', objectPosition: 'center', ...((activeMedia?.transform||'').trim() ? (() => { const t = (activeMedia.transform||'').split(',').map(Number); return { objectFit: 'cover', transform: `translate(${t[1]||0}%, ${t[2]||0}%) scale(${t[0]})` }; })() : {}) }} />
            )}
          </div>
          {imgs.length > 1 && (
            <div className="product-detail-thumbnails" style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
              {imgs.map((m, i) => (
                <button type="button" key={`${m.path}-${i}`} onClick={() => setActiveImg(i)} title={m.media_type === 'video' ? 'Putar video produk' : (m.color || `Foto ${i + 1}`)} aria-label={m.media_type === 'video' ? 'Tampilkan video produk' : `Tampilkan foto ${i + 1}${m.color ? `, ${m.color}` : ''}`} aria-pressed={i === activeImg} style={{ position: 'relative', flex: '0 0 56px', width: 56, height: 56, borderRadius: 0, overflow: 'hidden', border: i === activeImg ? `2px solid ${C.accent}` : `1px solid ${C.border}`, padding: 0, background: m.media_type === 'video' ? '#0b1020' : C.white }}>
                  {m.media_type === 'video' ? (
                    <>
                      {firstProductImage && <SafeImage src={firstProductImage} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.55 }} />}
                      <span style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: C.white, background: 'rgba(15,23,42,.24)' }}><I.play style={{ width: 24, height: 24 }} /></span>
                    </>
                  ) : (
                    <SafeImage src={`${mediaOrigin}${m.path}`} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'center' }} />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* info */}
        <div className="product-detail-info m-fade-up" style={{ display: 'grid', gap: 16 }}>
          <div className="product-detail-heading">
            <p style={{ margin: 0, color: C.muted, fontSize: 'var(--fs-xs)', fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase' }}>{product.categories?.map(({ name }) => name).join(', ') || product.category_name || 'Denim'}</p>
            <h1 style={{ margin: '6px 0 0', fontSize: 30, fontWeight: 700, lineHeight: 1.2, color: C.ink }}>{product.name}</h1>
          </div>

          <strong className="product-detail-price" style={{ fontSize: 30, color: C.accent }}>Rp{displayPrice.toLocaleString('id-ID')} <span>/ pcs</span></strong>

          <div className="product-detail-selection" style={{ padding: 20, borderRadius: 12, background: C.white, border: `1px solid ${C.border}`, display: 'grid', gap: 16 }}>
            {variants.length > 0 && (
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <strong style={{ fontSize: 'var(--fs-md)', color: C.ink }}>Pilih varian</strong>
                  <span style={{ color: C.muted, fontSize: 'var(--fs-xs)' }}>{variants.length} pilihan</span>
                </div>
                {variants.length > 6 && <input className="product-variant-search" type="search" value={variantSearch} onChange={(event) => setVariantSearch(event.target.value)} placeholder="Cari warna atau ukuran" aria-label="Cari varian" />}
                <div className={`product-variant-grid${variants.length > 6 ? ' is-scrollable' : ''}`}>
                  {filteredVariants.map((v) => {
                    const active = v.id === selectedVariantId;
                    const swatch = variantSwatches[normalizeVariantColor(v.color)] || fallbackVariantSwatch(v.color);
                    return (
                      <button
                        key={v.id}
                        type="button"
                        className={`product-variant-option${active ? ' active' : ''}`}
                        aria-pressed={active}
                        disabled={Number(v.available_stock || 0) <= 0}
                        onClick={() => {
                          setSelectedVariantId(v.id);
                          setStockError('');
                          const existingCart = loadCart();
                          const alreadyInVariant = existingCart.filter((item) => item.key === `${product.id}-${v.id}`).reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
                          const alreadyInModel = existingCart.filter((item) => item.productId === product.id).reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
                          const remaining = Math.min(Number(v.available_stock || 0) - alreadyInVariant, modelAvailableStock - alreadyInModel);
                          setQty((current) => Math.max(1, Math.min(current, remaining)));
                          if (v.photo_path) {
                            const idx = imgs.findIndex((m) => m.path === v.photo_path);
                            if (idx >= 0) setActiveImg(idx);
                          }
                        }}
                      >
                        {v.photo_path ? (
                          <SafeImage
                            src={catalogPhotoSrc(v.photo_path)}
                            alt={v.color || 'Varian'}
                            style={{ width: 32, height: 32, borderRadius: 6, objectFit: 'cover', flex: '0 0 32px', background: '#edf1f4', border: active ? `1.5px solid ${C.accent}` : `1px solid ${C.border}` }}
                          />
                        ) : (
                          <span className="product-variant-swatch" style={{ background: swatch }} aria-hidden="true" />
                        )}
                        <span className="product-variant-label">{[v.color, v.size].filter(Boolean).join(' · ') || 'Varian'}</span>
                      </button>
                    );
                  })}
                  {!filteredVariants.length && <p style={{ gridColumn: '1 / -1', margin: 0, color: C.muted, fontSize: 'var(--fs-sm)' }}>Varian tidak ditemukan.</p>}
                </div>
              </div>
            )}

            <div className="product-cta-row">
              <div className="product-quantity-pill">
                <button type="button" onClick={() => { setQty((q) => Math.max(1, q - 1)); setStockError(''); }} aria-label="Kurangi jumlah" className="product-quantity-button"><I.minus style={{ width: 16, height: 16 }} /></button>
                <input type="number" min="1" max={selectedAvailableStock} value={qty} onChange={(e) => { setQty(Math.max(1, Math.min(selectedAvailableStock, Number(e.target.value) || 1))); setStockError(''); }} aria-label="Jumlah" className="product-quantity-input" />
                <button type="button" disabled={qty >= selectedAvailableStock} onClick={() => setQty((q) => Math.min(selectedAvailableStock, q + 1))} aria-label="Tambah jumlah" className="product-quantity-button"><I.plus style={{ width: 16, height: 16 }} /></button>
              </div>
              <button type="button" onClick={addToCart} className="product-add-to-cart">
                <span className="product-add-cart-icon" aria-hidden="true">
                  {added ? <I.check style={{ width: 16, height: 16 }} /> : <I.cart style={{ width: 16, height: 16 }} />}
                </span>
                <span>{added ? 'Ditambahkan ke Keranjang' : 'Tambah ke Keranjang'}</span>
              </button>
            </div>

            {stockError && <p role="alert" style={{ margin: '-8px 0 0', color: '#b91c1c', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>{stockError}</p>}
            {(market.shopee || market.tiktok) && (
              <div className="product-marketplace-grid" style={{ display: 'grid', gap: 8, marginTop: 4 }}>
                {market.shopee && (
                  <a
                    href={market.shopee}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="product-marketplace-link shopee"
                  >
                    <ShopeeMark size={26} />
                    <span style={{ flex: 1 }}>Beli di Shopee</span>
                    <span aria-hidden="true" style={{ fontSize: 16 }}>{'\u203A'}</span>
                  </a>
                )}
                {market.tiktok && (
                  <a
                    href={market.tiktok}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="product-marketplace-link tiktok"
                  >
                    <TikTokMark size={26} />
                    <span style={{ flex: 1 }}>Beli di TikTok</span>
                    <span aria-hidden="true" style={{ fontSize: 16 }}>{'\u203A'}</span>
                  </a>
                )}
                <p style={{ margin: 0, fontSize: 'var(--fs-xs)', color: C.muted, textAlign: 'center' }}>
                  Stok &amp; harga final mengikuti marketplace.
                </p>
              </div>
            )}
            {added && (
              <p style={{ margin: 0, fontSize: 'var(--fs-sm)', color: '#16a34a', textAlign: 'center' }}>
                Masuk keranjang. <a href={catalogHref} style={{ color: C.accent, fontWeight: 700 }}>Lihat Keranjang ({cartCount})</a>
              </p>
            )}
          </div>

          {/* CTA */}
          {waPhones.length > 0 && (
            <div style={{ display: 'grid', gap: 8 }}>
              <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 600, color: C.muted }}>Tanya stok atau order via WhatsApp</span>
              <div className="product-admin-actions" style={{ display: 'grid', gap: 8 }}>
                {waPhones.map((ph, idx) => (
                  <a key={idx} href={waLink(ph, `Saya tertarik dengan ${product.name}. Link: /produk/${product.id}. Harga grosir, stok, warna ready?`)} target="_blank" rel="noopener noreferrer" className="product-admin-cta">
                    <span className="product-admin-label">
                      <I.chat style={{ width: 14, height: 14 }} /> {waPhones.length > 1 ? `Admin ${idx + 1}` : 'WA Admin'}
                    </span>
                    <span className="product-admin-phone">{ph}</span>
                  </a>
                ))}
              </div>
            </div>
          )}
          {/* trust strip */}
          <div className="product-trust-strip" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px 14px', paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
            {[{ icon: I.box, label: hasMinimumOrder ? `Min ${minOrderQty} pcs/model` : 'Tanpa minimum' }, { icon: I.truck, label: 'Kirim Nasional' }, { icon: I.store, label: 'Ready Stock' }].map((it, i) => (
              <div key={i} className="product-trust-item" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <it.icon style={{ width: 14, height: 14, color: C.muted }} />
                <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 600, color: C.muted }}>{it.label}</span>
              </div>
            ))}
          </div>
        </div>
      </main>

      {product.description && (
        <section className="product-description-section" style={{ width: 'min(calc(100% - 32px), 1200px)', margin: '0 auto', padding: '0 0 36px' }}>
          <div style={{ padding: 20, borderRadius: 10, background: C.white, border: `1px solid ${C.border}` }}>
            <h2 style={{ margin: '0 0 10px', fontSize: 16, fontWeight: 700 }}>Deskripsi Produk</h2>
            <div style={{ fontSize: 'var(--fs-lg)', lineHeight: 1.7, color: C.ink, whiteSpace: 'pre-wrap' }}>{product.description}</div>
          </div>
        </section>
      )}

      {recommended.length > 0 && (
        <section className="product-recommendations" aria-labelledby="rec-title" style={{ width: 'min(calc(100% - 32px), 1200px)', margin: '0 auto', padding: '0 0 48px' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
            <h2 id="rec-title" style={{ margin: 0, fontSize: 18, fontWeight: 700, letterSpacing: '-0.03em' }}>Produk Lainnya</h2>
            <a href={catalogHref} className={catalogStyles.textAction}>Lihat semua ↗</a>
          </div>
          <div className="product-rec-grid">
            {recommended.map((item) => {
              const thumb = item.photo_paths?.split('||').find(Boolean) || item.photo_path || '';
              return (
                <a key={item.id} href={`/produk/${item.id}`} className="product-rec-card">
                  <div className="product-rec-photo">
                    <SafeImage src={catalogPhotoSrc(thumb)} alt={item.name} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                  </div>
                  <div className="product-rec-body">
                    {item.category_name && <span className="product-rec-cat">{item.category_name}</span>}
                    <span className="product-rec-name">{item.name}</span>
                    {Number(item.price) > 0 && <span className="product-rec-price">Rp{Number(item.price).toLocaleString('id-ID')} / pcs</span>}
                  </div>
                </a>
              );
            })}
          </div>
        </section>
      )}

      <FloatingWA phones={waPhones} message={`Saya tertarik dengan ${product.name}. Harga grosir, stok, warna ready?`} />

      <style>{`
        .product-breadcrumbs { display:flex; flex-wrap:wrap; align-items:center; gap:8px; width:min(calc(100% - 32px),1200px); margin:0 auto; padding-top:16px; color:${C.muted}; font-size:var(--fs-sm); }
        .product-breadcrumbs a { color:inherit; text-decoration:none; }
        .product-breadcrumbs a:hover { color:${C.accent}; text-decoration:underline; }
        .product-breadcrumbs strong { overflow:hidden; color:${C.ink}; font-weight:600; text-overflow:ellipsis; white-space:nowrap; }
        .product-detail-layout { min-width:0; }
        .product-detail-gallery, .product-detail-info { min-width:0; }
        .product-detail-main-image { aspect-ratio:1 / 1; }
        .product-detail-thumbnails { scrollbar-width:thin; overscroll-behavior-x:contain; }
        .product-detail-thumbnails button { flex:0 0 80px !important; width:80px !important; height:80px !important; border-radius:6px !important; cursor:pointer; }
        .product-detail-heading h1 { letter-spacing:-.035em; }
        .product-detail-price { display:flex; align-items:baseline; gap:8px; font-variant-numeric:tabular-nums; }
        .product-detail-price span { color:${C.muted}; font-size:var(--fs-md); font-weight:500; }
        .product-variant-search { width:100%; min-height:42px; margin-top:10px; padding:8px 12px; border:1px solid ${C.border}; border-radius:8px; background:${C.white}; color:${C.ink}; font:inherit; font-size:var(--fs-md); }
        .product-variant-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; margin-top:10px; }
        .product-variant-grid.is-scrollable { max-height:min(300px,38vh); overflow-y:auto; padding:1px 2px 1px 1px; overscroll-behavior:contain; }
        .product-variant-option { display:flex; min-width:0; min-height:54px; align-items:center; gap:10px; padding:8px 10px; border:1px solid ${C.border}; border-radius:10px; background:${C.white}; color:${C.ink}; font:inherit; text-align:left; cursor:pointer; transition:border-color .15s ease, background .15s ease; }
        .product-variant-option:hover:not(:disabled) { border-color:${C.accent}; }
        .product-variant-option.active { border:2px solid ${C.accent}; background:#edf1f4; color:${C.ink}; }
        .product-variant-option:disabled { cursor:not-allowed; opacity:.48; }
        .product-variant-swatch { display:block; width:28px; height:28px; flex:0 0 28px; border:1px solid rgba(25,33,39,.22); border-radius:50%; box-shadow:inset 0 0 0 1px rgba(255,255,255,.18); }
        .product-variant-option.active .product-variant-swatch { border:2px solid ${C.accent}; }
        .product-variant-label { min-width:0; overflow:hidden; font-size:var(--fs-sm); font-weight:650; line-height:1.3; text-overflow:ellipsis; }
        .product-cta-row { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
        .product-quantity-pill { display:inline-flex; align-items:center; height:48px; border:1px solid ${C.border}; border-radius:999px; background:${C.white}; overflow:hidden; flex:0 0 auto; }
        .product-quantity-button { display:inline-flex; width:42px; height:100%; align-items:center; justify-content:center; padding:0; border:0; background:transparent; color:${C.accent}; cursor:pointer; }
        .product-quantity-button:hover:not(:disabled) { background:#edf1f4; }
        .product-quantity-button:disabled { cursor:not-allowed; opacity:.45; }
        .product-quantity-input { width:46px; height:100%; padding:0; border:0; border-inline:1px solid ${C.border}; background:${C.white}; color:${C.ink}; text-align:center; font:inherit; font-size:15px; font-weight:700; font-variant-numeric:tabular-nums; -moz-appearance:textfield; appearance:textfield; }
        .product-quantity-input::-webkit-inner-spin-button,
        .product-quantity-input::-webkit-outer-spin-button { -webkit-appearance:none; margin:0; }
        .product-add-to-cart { flex:1 1 200px; display:inline-flex; min-height:48px; padding:0 20px; align-items:center; justify-content:center; gap:10px; border:0; border-radius:999px; background:${C.accent}; color:#fff; font:inherit; font-size:var(--fs-md); font-weight:700; cursor:pointer; }
        .product-add-to-cart:hover { background:#16304f; }
        .product-add-cart-icon { width:28px; height:28px; border-radius:50%; background:rgba(255,255,255,.16); display:inline-flex; align-items:center; justify-content:center; flex:0 0 28px; }
        .product-marketplace-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }
        .product-marketplace-link { display:flex; min-width:0; min-height:48px; align-items:center; gap:10px; padding:0 14px; border:1px solid ${C.border}; border-radius:10px; background:${C.white}; color:${C.ink}; font-size:var(--fs-md); font-weight:650; text-decoration:none; }
        .product-marketplace-link:hover { border-color:${C.accent}; background:#f8fafc; }
        .product-marketplace-link span:nth-last-child(1) { margin-left:auto; }
        .product-admin-actions { grid-template-columns:repeat(3, minmax(0, 1fr)); }
        .product-admin-cta { display:flex; flex-direction:column; min-height:50px; padding:8px 10px; align-items:center; justify-content:center; gap:2px; border:1px solid ${C.border}; border-radius:10px; background:${C.white}; color:${C.accent}; text-decoration:none; text-align:center; }
        .product-admin-cta:hover { border-color:${C.accent}; background:#f3f6fa; }
        .product-admin-label { display:inline-flex; align-items:center; gap:5px; font-size:var(--fs-xs); font-weight:700; color:${C.accent}; }
        .product-admin-phone { font-size:var(--fs-xs); font-weight:600; color:${C.muted}; font-variant-numeric:tabular-nums; }
        .product-rec-grid { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:16px; }
        .product-rec-card { display:flex; flex-direction:column; border:1px solid ${C.border}; border-radius:10px; overflow:hidden; background:${C.white}; color:inherit; text-decoration:none; }
        .product-rec-card:hover { border-color:${C.accent}; }
        .product-rec-photo { width:100%; aspect-ratio:1; background:#edf1f4; overflow:hidden; }
        .product-rec-body { padding:10px 12px; display:grid; gap:2px; }
        .product-rec-cat { color:${C.muted}; font-size:var(--fs-xs); }
        .product-rec-name { color:${C.ink}; font-size:var(--fs-md); font-weight:700; overflow-wrap:anywhere; }
        .product-rec-price { color:${C.accent}; font-size:var(--fs-sm); font-weight:700; margin-top:2px; }
        .product-description-section { width:min(calc(100% - 32px),1200px) !important; }
        .product-description-section > div { padding:18px !important; border-radius:12px !important; }
        @media(max-width:900px){ .product-detail-layout { gap:24px !important; } }
        @media(max-width:720px){
          .product-breadcrumbs { width:min(calc(100% - 28px),480px); padding-top:12px; gap:6px; font-size:var(--fs-xs); }
          .product-detail-layout { width:min(calc(100% - 28px),480px) !important; grid-template-columns:1fr !important; gap:22px !important; padding:16px 0 28px !important; }
          .product-detail-gallery, .product-detail-info { width:100%; }
          .product-detail-thumbnails button { flex-basis:64px !important; width:64px !important; height:64px !important; }
          .product-detail-heading h1 { font-size:26px !important; }
          .product-detail-price { font-size:26px !important; }
          .product-detail-selection { padding:16px !important; }
          .product-description-section { width:min(calc(100% - 28px),480px) !important; margin-bottom:10px !important; }
          .product-recommendations { width:min(calc(100% - 28px),480px) !important; }
          .product-rec-grid { grid-template-columns:repeat(2, minmax(0, 1fr)); gap:12px; }
        }
        @media(max-width:420px){
          .product-detail-layout { width:calc(100% - 24px) !important; }
          .product-variant-grid { grid-template-columns:1fr; }
          .product-marketplace-grid { grid-template-columns:1fr; }
          .product-admin-actions { grid-template-columns:1fr !important; }
          .product-detail-heading h1 { font-size:23px !important; }
        }
      `}</style>
    </div>
  );
}
