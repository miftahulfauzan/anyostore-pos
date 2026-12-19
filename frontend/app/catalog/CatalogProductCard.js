'use client';

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ShopeeMark, TikTokMark } from '../lib/brand-icons';
import SafeImage from '../components/SafeImage';
import { catalogPhotoSrc, catalogThumbSrc, photoStyle } from './photo';
import { dominantImageColor } from './dominant-color';
import { fallbackVariantSwatch, normalizeVariantColor } from './variant-color';
import catalogStyles from './catalog.module.css';

const T = {
  black: 'var(--catalog-ink, #192127)',
  blue: 'var(--catalog-denim, #1e3a5f)',
  white: 'var(--catalog-paper, #fffefd)',
  card: 'var(--catalog-paper, #fffefd)',
  muted: 'var(--catalog-muted, #535c64)',
  border: 'var(--catalog-line, #d8dde0)',
};
const fmtRp = (n) => 'Rp' + Number(n || 0).toLocaleString('id-ID');
const I = {
  box: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /><path d="m3.3 7 8.7 5 8.7-5" /><path d="M12 22V12" /></svg>),
  chat: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" /></svg>),
  chevL: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="m15 18-6-6 6-6" /></svg>),
  chevR: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="m9 18 6-6-6-6" /></svg>),
  cart: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}><circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" /><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" /></svg>),
  plus: (p) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" {...p}><path d="M12 5v14M5 12h14" /></svg>),
};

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
    }, { rootMargin: '40px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!cardInView) return undefined;
    let active = true;
    let idleId = null;
    let timerId = null;
    const sample = () => {
      Promise.all(swatchEntries.map(async ({ key, path }) => [
        key,
        path ? await dominantImageColor(catalogThumbSrc(path, 240)) : null,
      ])).then((results) => {
        if (!active) return;
        const resolved = Object.fromEntries(results.filter(([, color]) => color));
        if (Object.keys(resolved).length) setDominantSwatches((current) => ({ ...current, ...resolved }));
      });
    };
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(sample, { timeout: 1500 });
    } else {
      timerId = window.setTimeout(sample, 120);
    }
    return () => {
      active = false;
      if (idleId !== null && typeof window !== 'undefined' && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      if (timerId !== null) window.clearTimeout(timerId);
    };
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
          <SafeImage
            key={photo.path}
            src={catalogThumbSrc(photo.path, 480)}
            srcSet={(() => {
              const w480 = catalogThumbSrc(photo.path, 480);
              const w800 = catalogThumbSrc(photo.path, 800);
              return w480 && w480 !== w800 ? `${w480} 480w, ${w800} 800w` : undefined;
            })()}
            sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 25vw"
            width={480}
            height={480}
            alt={product.name}
            eager={eager}
            style={photoStyle(product.photo_transform, { width: '100%', height: '100%' })}
          />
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
            return <span key={color} role="img" className="pcard-swatch" style={{ background: sampled || fallbackVariantSwatch(color) }} title={color} aria-label={`Warna ${color}`} />;
          })}
          {colors.length === 0 && mainPhotoPath && (
            <span role="img" className="pcard-swatch" style={{ background: dominantSwatches[primarySwatchKey] || '#8292a1' }} title="Warna utama produk" aria-label="Warna utama produk" />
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

export default memo(ProductCard);
