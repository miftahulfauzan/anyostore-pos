'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import FloatingWA from '../../components/FloatingWA';
import SafeImage from '../../components/SafeImage';
import { marketplaceLinks } from '../../lib/marketplace';
import { ShopeeMark, TikTokMark } from '../../lib/brand-icons';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
const C = { white: '#ffffff', bg: '#f8fafc', ink: '#0f172a', muted: '#64748b', border: '#e2e8f0', accent: '#1e3a5f', accentLight: '#eef2ff' };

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

export default function ProdukDetail() {
  // Di subdomain grosir/reseller, "/" adalah katalog host tersebut (rewrite
  // middleware). Di domain utama, katalog buyer ada di /reseller. Jangan arahkan
  // host grosir ke /reseller — middleware me-redirect path itu ke subdomain
  // reseller sehingga pengguna "pindah katalog" tanpa sengaja.
  const catalogHref =
    typeof window !== 'undefined' &&
    (window.location.hostname.startsWith('reseller.') ||
      window.location.hostname.startsWith('grosir.'))
      ? '/'
      : '/reseller';
  const params = useParams();
  const id = params?.id;
  const [product, setProduct] = useState(null);
  const [settings, setSettings] = useState(null);
  const [activeImg, setActiveImg] = useState(0);
  const [videoDimensions, setVideoDimensions] = useState(null);
  const [loading, setLoading] = useState(true);
  const [qty, setQty] = useState(4);
  const [selectedVariantId, setSelectedVariantId] = useState(null);
  const [added, setAdded] = useState(false);
  const [stockError, setStockError] = useState('');
  const [cartCount, setCartCount] = useState(0);
  const [mounted, setMounted] = useState(false);
  const selectedVariant = product?.variants?.find((variant) => variant.id === selectedVariantId) || null;
  const modelAvailableStock = Number(product?.available_stock || 0);
  const selectedAvailableStock = selectedVariant ? Number(selectedVariant.available_stock || 0) : modelAvailableStock;
  // Minimum order mengikuti setelan cabang; landing reseller tidak memakai
  // minimum sama sekali (sama dengan aturan di LandingClient).
  const isResellerHost = mounted && typeof window !== 'undefined' && window.location.hostname.startsWith('reseller.');
  const configuredMin = Number(settings?.min_order_qty);
  const minOrderQty = isResellerHost
    ? 1
    : (Number.isFinite(configuredMin) && configuredMin > 0 ? configuredMin : 4);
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
      price: Number(sel?.price > 0 ? sel.price : product.price ?? 0),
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
        const settingsData = await fetch(`${api}/public/settings${scope}`)
          .then((r) => r.json())
          .then((b) => b.data || null)
          .catch(() => null);
        setSettings(settingsData);
      })
      .finally(() => setLoading(false));
  }, [id]);

  if (!mounted) return null;
  if (loading) return <div style={{ padding: 24, maxWidth: 1100, margin: '0 auto', fontFamily: "'Plus Jakarta Sans', sans-serif" }}>Memuat produk…</div>;
  if (!product) return <div style={{ padding: 24, maxWidth: 1100, margin: '0 auto', fontFamily: "'Plus Jakarta Sans', sans-serif" }}>Produk tidak ditemukan. <a href={catalogHref} style={{ color: C.accent, fontWeight: 700 }}>Kembali ke katalog</a></div>;

  const media = product.media || [];
  const variants = product.variants || [];
  const displayPrice = Number(selectedVariant?.price > 0 ? selectedVariant.price : product.price ?? 0);
  const productImages = media.filter((item) => item.media_type === 'image' && item.path);
  const productVideos = media.filter((item) => item.media_type === 'video' && item.path);
  const imgs = [
    ...productImages.map((item) => ({ ...item, color: null })),
    ...productVideos.map((item) => ({ ...item, color: null })),
    ...variants.filter((v) => v.photo_path).map((v) => ({ path: v.photo_path, transform: v.photo_transform || null, color: v.color, media_type: 'image' })),
  ];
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
    <div style={{ background: C.bg, color: C.ink, minHeight: '100vh', fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" }}>
      <header style={{ background: C.white, borderBottom: `1px solid ${C.border}`, position: 'sticky', top: 0, zIndex: 40 }}>
        <div style={{ maxWidth: 1100, margin: '0 auto', padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <a href={catalogHref} style={{ fontSize: 14, fontWeight: 600, color: C.ink, textDecoration: 'none' }}>← Katalog</a>
          <span style={{ fontSize: 'var(--fs-md)', color: C.muted }}>{product.branch_name || ''}</span>
        </div>
      </header>

      <main style={{ maxWidth: 1100, margin: '0 auto', padding: '24px 16px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 28, alignItems: 'start' }}>
        {/* gallery */}
        <div style={{ display: 'grid', gap: 10 }} className="m-fade-up">
          <div style={{ position: 'relative', width: isPortraitVideo ? `${videoAspectRatio * 100}%` : '100%', marginInline: 'auto', borderRadius: 12, overflow: 'hidden', background: activeMedia?.media_type === 'video' ? '#0b1020' : C.white, border: `1px solid ${C.border}`, aspectRatio: activeMedia?.media_type === 'video' ? videoAspectRatio : '1 / 1' }}>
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
            <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
              {imgs.map((m, i) => (
                <button type="button" key={`${m.path}-${i}`} onClick={() => setActiveImg(i)} title={m.media_type === 'video' ? 'Putar video produk' : (m.color || `Foto ${i + 1}`)} aria-label={m.media_type === 'video' ? 'Tampilkan video produk' : `Tampilkan foto ${i + 1}${m.color ? `, ${m.color}` : ''}`} aria-pressed={i === activeImg} style={{ position: 'relative', flex: '0 0 56px', width: 56, height: 56, borderRadius: 6, overflow: 'hidden', border: i === activeImg ? `2px solid ${C.accent}` : `1px solid ${C.border}`, padding: 0, background: m.media_type === 'video' ? '#0b1020' : C.white }}>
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
        <div style={{ display: 'grid', gap: 16 }} className="m-fade-up">
          <div>
            <p style={{ margin: 0, color: C.muted, fontSize: 'var(--fs-xs)', fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase' }}>{product.category_name || 'Denim'}</p>
            <h1 style={{ margin: '6px 0 0', fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: 26, fontWeight: 700, lineHeight: 1.2, color: C.ink }}>{product.name}</h1>
            <p style={{ margin: '6px 0 0', color: C.muted, fontSize: 'var(--fs-md)' }}>{product.sku || ''}</p>
          </div>

          <strong style={{ fontSize: 24, color: C.accent }}>Rp{displayPrice.toLocaleString('id-ID')}</strong>

          <div style={{ padding: 16, borderRadius: 10, background: C.white, border: `1px solid ${C.border}`, display: 'grid', gap: 14 }}>
            {variants.length > 0 && (
              <div>
                <strong style={{ fontSize: 'var(--fs-md)', color: C.ink }}>Pilih varian</strong>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                  {variants.map((v) => {
                    const active = v.id === selectedVariantId;
                    return (
                      <button
                        key={v.id}
                        type="button"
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
                        style={{ padding: '8px 12px', borderRadius: 8, border: `1.5px solid ${active ? C.accent : C.border}`, background: active ? C.accent : C.white, color: active ? '#fff' : C.ink, fontWeight: 600, fontSize: 'var(--fs-sm)', cursor: Number(v.available_stock || 0) <= 0 ? 'not-allowed' : 'pointer', opacity: Number(v.available_stock || 0) <= 0 ? .5 : 1 }}
                      >
                        {v.color || 'Varian'}
                        {Number(v.price) > 0 && Number(v.price) !== Number(product.price) && <span style={{ display: 'block', fontSize: 'var(--fs-xs)', opacity: .85 }}>Rp{Number(v.price).toLocaleString('id-ID')}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <strong style={{ fontSize: 'var(--fs-md)', color: C.ink, minWidth: 56 }}>Jumlah</strong>
              <button type="button" onClick={() => { setQty((q) => Math.max(1, q - 1)); setStockError(''); }} aria-label="Kurangi jumlah" style={{ width: 36, height: 36, padding: 0, borderRadius: 8, border: 'none', background: C.accent, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}><I.minus style={{ width: 16, height: 16 }} /></button>
              <input type="number" min="1" max={selectedAvailableStock} value={qty} onChange={(e) => { setQty(Math.max(1, Math.min(selectedAvailableStock, Number(e.target.value) || 1))); setStockError(''); }} aria-label="Jumlah" style={{ width: 56, height: 36, textAlign: 'center', border: `1px solid ${C.border}`, borderRadius: 8, fontWeight: 700, fontSize: 15 }} />
              <button type="button" disabled={qty >= selectedAvailableStock} onClick={() => setQty((q) => Math.min(selectedAvailableStock, q + 1))} aria-label="Tambah jumlah" style={{ width: 36, height: 36, padding: 0, borderRadius: 8, border: 'none', background: C.accent, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: qty >= selectedAvailableStock ? 'not-allowed' : 'pointer', opacity: qty >= selectedAvailableStock ? .55 : 1 }}><I.plus style={{ width: 16, height: 16 }} /></button>
            </div>

            {stockError && <p role="alert" style={{ margin: '-8px 0 0', color: '#b91c1c', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>{stockError}</p>}
            <button type="button" onClick={addToCart} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46, borderRadius: 10, border: 'none', background: C.accent, color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer' }}>
              {added ? <I.check style={{ width: 17, height: 17 }} /> : <I.cart style={{ width: 17, height: 17 }} />} {added ? 'Ditambahkan ke Keranjang' : 'Tambah ke Keranjang'}
            </button>
            {(market.shopee || market.tiktok) && (
              <div style={{ display: 'grid', gap: 8, marginTop: 4 }}>
                {market.shopee && (
                  <a
                    href={market.shopee}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 48, padding: '0 14px', borderRadius: 12, border: '1px solid #f3d3c9', background: '#fff7f4', color: '#c43d16', fontWeight: 700, fontSize: 14, textDecoration: 'none' }}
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
                    style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 48, padding: '0 14px', borderRadius: 12, border: '1px solid #d8dbe2', background: '#f7f8fa', color: '#111827', fontWeight: 700, fontSize: 14, textDecoration: 'none' }}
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
          <div style={{ display: 'grid', gap: 8 }}>
            {waPhones.map((ph, idx) => (
              <a key={idx} href={waLink(ph, `Saya tertarik dengan ${product.name}. Link: /produk/${product.id}. Harga grosir, stok, warna ready?`)} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, borderRadius: 8, background: C.accent, color: C.white, fontWeight: 700, fontSize: 14, textDecoration: 'none' }}>
                <I.chat style={{ width: 16, height: 16 }} /> WA Admin {waPhones.length > 1 ? `${idx + 1}: ` : ''}{ph}
              </a>
            ))}
          </div>
          {/* trust strip */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8 }}>
            {[{ icon: I.box, label: hasMinimumOrder ? `Min ${minOrderQty} pcs/model` : 'Tanpa minimum' }, { icon: I.truck, label: 'Kirim Nasional' }, { icon: I.store, label: 'Ready Stock' }].map((it, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', border: `1px solid ${C.border}`, borderRadius: 6, background: C.white, justifyContent: 'center' }}>
                <it.icon style={{ width: 15, height: 15, color: C.muted }} />
                <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 600, color: C.ink }}>{it.label}</span>
              </div>
            ))}
          </div>
        </div>
      </main>

      {product.description && (
        <section style={{ maxWidth: 1100, margin: '0 auto', padding: '0 16px 24px' }}>
          <div style={{ padding: 20, borderRadius: 10, background: C.white, border: `1px solid ${C.border}` }}>
            <h2 style={{ margin: '0 0 10px', fontSize: 16, fontWeight: 700 }}>Deskripsi Produk</h2>
            <div style={{ fontSize: 14, lineHeight: 1.7, color: '#334155', whiteSpace: 'pre-wrap' }}>{product.description}</div>
          </div>
        </section>
      )}

      {cartCount > 0 && (
        <a href={catalogHref} aria-label="Buka keranjang" style={{ position: 'fixed', right: 16, bottom: 82, zIndex: 95, width: 56, height: 56, borderRadius: '50%', background: C.accent, color: '#fff', display: 'grid', placeItems: 'center', boxShadow: '0 12px 28px rgba(15,23,42,.25)', textDecoration: 'none' }}>
          <I.cart style={{ width: 22, height: 22 }} />
          <span style={{ position: 'absolute', top: -2, right: -2, minWidth: 20, height: 20, borderRadius: 999, background: '#dc2626', color: '#fff', fontSize: 'var(--fs-xs)', fontWeight: 800, display: 'grid', placeItems: 'center', padding: '0 5px', border: '2px solid #fff' }}>{cartCount}</span>
        </a>
      )}

      <FloatingWA phones={waPhones} message={`Saya tertarik dengan ${product.name}. Harga grosir, stok, warna ready?`} />

      <style>{`
        @media(max-width:720px){
          main{ grid-template-columns:1fr !important; padding: 16px 14px 28px; }
          main > div:first-child{ max-width: 480px; margin: 0 auto; width: 100%; }
          main > div:last-child{ max-width: 480px; margin: 0 auto; width: 100%; }
        }
        @media(max-width:420px){
          main > div:last-child > div:last-child{ grid-template-columns:1fr !important; }
          main > div:last-child h1{ font-size: 22px; }
        }
      `}</style>
    </div>
  );
}
