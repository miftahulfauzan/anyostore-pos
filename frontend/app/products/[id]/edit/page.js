'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Crop, FlipHorizontal2, FlipVertical2, GripVertical, ImagePlus, RotateCcw, RotateCw, Save, Trash2, Video, X, ZoomIn, ZoomOut } from 'lucide-react';
import AppShell from '../../../components/AppShell';
import { fileToDataUrl, isVideoFile, uploadMediaData, validateDataUpload } from '../../../lib/media-upload';
import ProductVariantsField from '../../ProductVariantsField';
import ProductCategoriesField from '../../ProductCategoriesField';

const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
const ACCENT = '#1e3a5f';

// Transform lama disimpan sebagai "scale,xPct,yPct" untuk thumbnail WYSIWYG.
// Modal "Ubah Foto Produk" sekarang mem-bake crop menjadi JPEG 1200x1200 (1:1)
// dan mereset transform ke NULL, jadi thumbnail selalu sama dengan hasil crop.
const parseTransform = (raw) => {
  const t = String(raw || '').split(',').map(Number);
  return { scale: t.length >= 3 && isFinite(t[0]) && t[0] > 0 ? t[0] : 1, x: isFinite(t[1]) ? t[1] : 0, y: isFinite(t[2]) ? t[2] : 0 };
};
const CROP_W = 360;
const CROP_H = 360;
const OUT_W = 1200;
const OUT_H = 1200;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const round2 = (v) => Math.round(v * 100) / 100;

function AdjModal({ photo, mediaUrl, onClose, onSave }) {
  const [image, setImage] = useState(null);
  const [status, setStatus] = useState('loading');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const cropRef = useRef(null);
  const previewRef = useRef(null);
  const cropCanvasRef = useRef(null);
  const previewCanvasRef = useRef(null);
  const dragRef = useRef(null);
  const pinchRef = useRef(null);
  const [cropScale, setCropScale] = useState(1);
  const [previewScale, setPreviewScale] = useState(0.66);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, []);

  useEffect(() => {
    setStatus('loading');
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setError('');
    const img = new Image();
    img.onload = () => { setImage(img); setStatus('ready'); };
    img.onerror = () => setStatus('error');
    img.src = mediaUrl(photo.path);
    return () => { img.onload = null; img.onerror = null; };
  }, [photo.path, mediaUrl]);

  useEffect(() => {
    function measure() {
      if (cropRef.current) setCropScale(cropRef.current.clientWidth / CROP_W);
      if (previewRef.current) setPreviewScale(previewRef.current.clientWidth / CROP_W);
    }
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      if (cropRef.current) ro.observe(cropRef.current);
      if (previewRef.current) ro.observe(previewRef.current);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const rotDim = image && rotation % 180 !== 0
    ? { w: image.naturalHeight, h: image.naturalWidth }
    : { w: image?.naturalWidth || 1, h: image?.naturalHeight || 1 };
  const cover = image ? Math.max(CROP_W / rotDim.w, CROP_H / rotDim.h) : 1;
  const scale = cover * zoom;
  const dw = rotDim.w * scale;
  const dh = rotDim.h * scale;
  const maxPanX = Math.max(0, (dw - CROP_W) / 2);
  const maxPanY = Math.max(0, (dh - CROP_H) / 2);
  const panX = clamp(pan.x, -maxPanX, maxPanX);
  const panY = clamp(pan.y, -maxPanY, maxPanY);

  function zoomBy(factor) {
    const nextZoom = clamp(zoom * factor, 1, 4);
    const nextScale = cover * nextZoom;
    const cu = -panX / scale;
    const cv = -panY / scale;
    const nextMaxX = Math.max(0, (rotDim.w * nextScale - CROP_W) / 2);
    const nextMaxY = Math.max(0, (rotDim.h * nextScale - CROP_H) / 2);
    setZoom(round2(nextZoom));
    setPan({ x: clamp(-cu * nextScale, -nextMaxX, nextMaxX), y: clamp(-cv * nextScale, -nextMaxY, nextMaxY) });
  }

  function onWheel(e) {
    e.preventDefault();
    const el = cropRef.current;
    if (!el || !image) return;
    const rect = el.getBoundingClientRect();
    const k = rect.width / CROP_W;
    const lx = (e.clientX - rect.left) / k;
    const ly = (e.clientY - rect.top) / k;
    const nextZoom = clamp(zoom * (e.deltaY > 0 ? 1 / 1.12 : 1.12), 1, 4);
    const nextScale = cover * nextZoom;
    const cu = (lx - CROP_W / 2 - panX) / scale;
    const cv = (ly - CROP_H / 2 - panY) / scale;
    const nextMaxX = Math.max(0, (rotDim.w * nextScale - CROP_W) / 2);
    const nextMaxY = Math.max(0, (rotDim.h * nextScale - CROP_H) / 2);
    setZoom(round2(nextZoom));
    setPan({ x: clamp(lx - CROP_W / 2 - cu * nextScale, -nextMaxX, nextMaxX), y: clamp(ly - CROP_H / 2 - cv * nextScale, -nextMaxY, nextMaxY) });
  }
  useEffect(() => {
    const el = cropRef.current;
    if (!el) return;
    const handler = (e) => { e.preventDefault(); onWheel(e); };
    el.addEventListener('wheel', handler, { passive: false });
    return () => el.removeEventListener('wheel', handler);
  });

  function onPointerDown(e) {
    if (e.pointerType === 'touch') return;
    e.preventDefault();
    dragRef.current = { id: e.pointerId, clientX: e.clientX, clientY: e.clientY, panX, panY };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer capture is optional */ }
  }
  function onPointerMove(e) {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.id || !cropRef.current) return;
    const rect = cropRef.current.getBoundingClientRect();
    const k = rect.width / CROP_W;
    setPan({ x: clamp(d.panX + (e.clientX - d.clientX) / k, -maxPanX, maxPanX), y: clamp(d.panY + (e.clientY - d.clientY) / k, -maxPanY, maxPanY) });
  }
  function onPointerEnd(e) {
    if (dragRef.current?.id === e.pointerId) dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* pointer capture is optional */ }
  }

  function onTouchStart(e) {
    if (e.touches.length === 2) {
      const t = e.touches;
      pinchRef.current = {
        dist: Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY),
        midX: (t[0].clientX + t[1].clientX) / 2,
        midY: (t[0].clientY + t[1].clientY) / 2,
        zoom, panX, panY,
      };
      dragRef.current = null;
    } else if (e.touches.length === 1) {
      const t = e.touches[0];
      pinchRef.current = null;
      dragRef.current = { id: `touch-${t.identifier}`, clientX: t.clientX, clientY: t.clientY, panX, panY };
    }
  }
  function onTouchMove(e) {
    const el = cropRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const k = rect.width / CROP_W;
    if (e.touches.length === 2 && pinchRef.current) {
      const t = e.touches;
      const dist = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
      if (dist > 0 && pinchRef.current.dist > 0) {
        const s = pinchRef.current;
        const nextZoom = clamp(s.zoom * (dist / s.dist), 1, 4);
        const nextScale = cover * nextZoom;
        const lx0 = (s.midX - rect.left) / k;
        const ly0 = (s.midY - rect.top) / k;
        const lx1 = ((t[0].clientX + t[1].clientX) / 2 - rect.left) / k;
        const ly1 = ((t[0].clientY + t[1].clientY) / 2 - rect.top) / k;
        const cu = (lx0 - CROP_W / 2 - s.panX) / (cover * s.zoom);
        const cv = (ly0 - CROP_H / 2 - s.panY) / (cover * s.zoom);
        const nextMaxX = Math.max(0, (rotDim.w * nextScale - CROP_W) / 2);
        const nextMaxY = Math.max(0, (rotDim.h * nextScale - CROP_H) / 2);
        const nx = clamp(lx1 - CROP_W / 2 - cu * nextScale, -nextMaxX, nextMaxX);
        const ny = clamp(ly1 - CROP_H / 2 - cv * nextScale, -nextMaxY, nextMaxY);
        setZoom(round2(nextZoom));
        setPan({ x: nx, y: ny });
        pinchRef.current = { ...s, dist, midX: (t[0].clientX + t[1].clientX) / 2, midY: (t[0].clientY + t[1].clientY) / 2, zoom: nextZoom, panX: nx, panY: ny };
      }
    } else if (e.touches.length === 1 && dragRef.current && String(dragRef.current.id).startsWith('touch')) {
      const t = e.touches[0];
      const d = dragRef.current;
      setPan({ x: clamp(d.panX + (t.clientX - d.clientX) / k, -maxPanX, maxPanX), y: clamp(d.panY + (t.clientY - d.clientY) / k, -maxPanY, maxPanY) });
    }
  }
  function onTouchEnd() { pinchRef.current = null; dragRef.current = null; }

  function reset() { setZoom(1); setPan({ x: 0, y: 0 }); setRotation(0); setFlipH(false); setFlipV(false); setError(''); }

  function computeSourceRect() {
    const corners = [[0, 0], [CROP_W, 0], [0, CROP_H], [CROP_W, CROP_H]];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [vx, vy] of corners) {
      let u = (vx - CROP_W / 2 - panX) / scale;
      let v = (vy - CROP_H / 2 - panY) / scale;
      if (flipH) u = -u;
      if (flipV) v = -v;
      let nx, ny;
      if (rotation === 90) { nx = v; ny = -u; }
      else if (rotation === 180) { nx = -u; ny = -v; }
      else if (rotation === 270) { nx = -v; ny = u; }
      else { nx = u; ny = v; }
      const ox = nx + image.naturalWidth / 2;
      const oy = ny + image.naturalHeight / 2;
      minX = Math.min(minX, ox); minY = Math.min(minY, oy);
      maxX = Math.max(maxX, ox); maxY = Math.max(maxY, oy);
    }
    const sx = clamp(minX, 0, image.naturalWidth);
    const sy = clamp(minY, 0, image.naturalHeight);
    const sw = clamp(maxX, 0, image.naturalWidth) - sx;
    const sh = clamp(maxY, 0, image.naturalHeight) - sy;
    return { sx, sy, sw, sh };
  }

  function drawCropInto(canvas) {
    if (!image || status !== 'ready') return;
    const { sx, sy, sw, sh } = computeSourceRect();
    if (sw <= 0 || sh <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(2, Math.round(canvas.clientWidth * dpr));
    canvas.height = Math.max(2, Math.round(canvas.clientHeight * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  }

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      if (cropCanvasRef.current) drawCropInto(cropCanvasRef.current);
      if (previewCanvasRef.current) drawCropInto(previewCanvasRef.current);
    });
    return () => cancelAnimationFrame(id);
  }, [image, status, zoom, panX, panY, rotation, flipH, flipV, cropScale, previewScale]);

  async function handleSave() {
    if (!image || status !== 'ready') return;
    setSaving(true);
    setError('');
    try {
      const { sx, sy, sw, sh } = computeSourceRect();
      if (sw <= 0 || sh <= 0) throw new Error('Area crop tidak valid.');
      const canvas = document.createElement('canvas');
      canvas.width = OUT_W;
      canvas.height = OUT_H;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Browser tidak mendukung pemrosesan gambar.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, OUT_W, OUT_H);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, sx, sy, sw, sh, 0, 0, OUT_W, OUT_H);
      const webpBlob = await new Promise((resolve) => canvas.toBlob((b) => resolve(b && b.type === 'image/webp' ? b : null), 'image/webp', 0.92));
      const blob = webpBlob || await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Gagal membuat gambar hasil crop'))), 'image/jpeg', 0.92));
      const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
      const file = new File([blob], `crop-1200x1200.${ext}`, { type: blob.type || 'image/jpeg' });
      await onSave(file);
      onClose();
    } catch (err) {
      setError(err.message || 'Gagal menyimpan foto.');
    } finally {
      setSaving(false);
    }
  }

  const toolBtn = { display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 36, padding: '0 12px', borderRadius: 8, border: '1px solid var(--border, #e2e8f0)', background: 'var(--card, #fff)', color: 'var(--foreground, #1e293b)', fontSize: 'var(--fs-sm)', fontWeight: 600, cursor: 'pointer' };
  const toolBtnActive = { ...toolBtn, background: ACCENT, borderColor: ACCENT, color: '#fff' };

  return createPortal((
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, .62)', backdropFilter: 'blur(4px)', display: 'grid', placeItems: 'center', zIndex: 120, padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Ubah Foto Produk" style={{ background: 'var(--card, #fff)', color: 'var(--foreground, #0f172a)', border: '1px solid var(--border, #e2e8f0)', borderRadius: 16, width: '100%', maxWidth: 920, maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', overscrollBehavior: 'contain', boxShadow: '0 24px 60px rgba(15, 23, 42, .35)' }}>
        <div style={{ position: 'sticky', top: 0, zIndex: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: '16px 20px', borderBottom: '1px solid var(--border, #eef1f5)', background: 'var(--card, #fff)' }}>
          <div>
            <strong style={{ fontSize: 16, color: 'var(--foreground, #0f172a)' }}>Ubah Foto Produk</strong>
            <p style={{ margin: '2px 0 0', fontSize: 'var(--fs-xs)', color: 'var(--muted-foreground, #94a3b8)' }}>Geser untuk posisi · gulir / pinch untuk zoom · hasil 1200×1200 (1:1)</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Tutup" style={{ flex: '0 0 auto', width: 36, height: 36, padding: 0, borderRadius: 10, border: 'none', background: 'var(--muted, #f1f5f9)', cursor: 'pointer', color: 'var(--muted-foreground, #475569)', display: 'grid', placeItems: 'center' }}><X aria-hidden="true" size={18} /></button>
        </div>

        <div style={{ display: 'flex', gap: 18, padding: 20, flexWrap: 'wrap', alignItems: 'flex-start' }}>
          {/* Kiri: area crop */}
          <div style={{ flex: '1 1 320px', minWidth: 0 }}>
            <div
              ref={cropRef}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerEnd}
              onPointerLeave={onPointerEnd}
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
              onTouchEnd={onTouchEnd}
              style={{ position: 'relative', width: '100%', maxWidth: 440, margin: '0 auto', aspectRatio: '1/1', overflow: 'hidden', borderRadius: 12, background: '#0f172a', border: '1px solid #e2e8f0', cursor: 'grab', touchAction: 'none', userSelect: 'none' }}
            >
              <canvas ref={cropCanvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
              {status === 'loading' && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#94a3b8', fontSize: 'var(--fs-md)', background: '#0f172a' }}>Memuat foto…</div>}
              {status === 'error' && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: '#fca5a5', fontSize: 'var(--fs-md)', padding: 20, textAlign: 'center', background: '#0f172a' }}>Foto tidak dapat dimuat. Silakan pilih foto lain.</div>}
              <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
                <div style={{ position: 'absolute', left: '33.33%', top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,.32)' }} />
                <div style={{ position: 'absolute', left: '66.66%', top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,.32)' }} />
                <div style={{ position: 'absolute', top: '33.33%', left: 0, right: 0, height: 1, background: 'rgba(255,255,255,.32)' }} />
                <div style={{ position: 'absolute', top: '66.66%', left: 0, right: 0, height: 1, background: 'rgba(255,255,255,.32)' }} />
              </div>
              <div style={{ position: 'absolute', inset: 0, border: '2px solid rgba(255,255,255,.75)', boxShadow: 'inset 0 0 0 1px rgba(0,0,0,.2)', pointerEvents: 'none' }} />
            </div>
          </div>

          {/* Kanan: preview realtime */}
          <div style={{ flex: '1 1 220px', minWidth: 0, display: 'grid', gap: 8, alignContent: 'start' }}>
            <strong style={{ fontSize: 'var(--fs-sm)', color: 'var(--muted-foreground, #334155)', textTransform: 'uppercase', letterSpacing: '.05em' }}>Preview · 1200×1200</strong>
            <div ref={previewRef} style={{ position: 'relative', width: '100%', maxWidth: 180, margin: '0 auto', aspectRatio: '1/1', overflow: 'hidden', borderRadius: 10, background: 'var(--muted, #fff)', border: '1px solid var(--border, #e2e8f0)', boxShadow: '0 4px 16px rgba(15,23,42,.12)' }}>
              <canvas ref={previewCanvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
            </div>
            <p style={{ margin: 0, fontSize: 'var(--fs-xs)', color: 'var(--muted-foreground, #64748b)', textAlign: 'center' }}>Hasil crop otomatis mengikuti preview. Tersimpan sebagai JPEG 1200×1200.</p>
          </div>
        </div>

        {/* Toolbar + aksi */}
        <div style={{ padding: '14px 20px 18px', borderTop: '1px solid var(--border, #eef1f5)', display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" onClick={() => zoomBy(1 / 1.2)} style={toolBtn}><ZoomOut size={15} /> Perkecil</button>
            <span style={{ fontSize: 'var(--fs-sm)', color: 'var(--muted-foreground, #475569)', minWidth: 46, textAlign: 'center', fontVariantNumeric: 'tabular-nums' }}>{zoom.toFixed(2)}×</span>
            <button type="button" onClick={() => zoomBy(1.2)} style={toolBtn}><ZoomIn size={15} /> Perbesar</button>
            <span style={{ width: 1, height: 24, background: 'var(--border, #e2e8f0)' }} />
            <button type="button" onClick={() => setRotation((r) => (r + 270) % 360)} style={toolBtn}><RotateCcw size={15} /> Putar Kiri</button>
            <button type="button" onClick={() => setRotation((r) => (r + 90) % 360)} style={toolBtn}><RotateCw size={15} /> Putar Kanan</button>
            <button type="button" onClick={() => setFlipH((v) => !v)} style={flipH ? toolBtnActive : toolBtn}><FlipHorizontal2 size={15} /> Horizontal</button>
            <button type="button" onClick={() => setFlipV((v) => !v)} style={flipV ? toolBtnActive : toolBtn}><FlipVertical2 size={15} /> Vertikal</button>
            <button type="button" onClick={reset} style={toolBtn}>Reset</button>
          </div>
          {error && <p style={{ margin: 0, color: 'var(--destructive, #b91c1c)', fontSize: 'var(--fs-sm)' }}>{error}</p>}
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" onClick={onClose} disabled={saving} style={{ minHeight: 44, padding: '0 18px', borderRadius: 10, border: '1px solid var(--border, #e2e8f0)', background: 'var(--card, #fff)', color: 'var(--foreground, #1e293b)', fontWeight: 600, fontSize: 'var(--fs-md)', cursor: 'pointer' }}>Tutup</button>
            <button type="button" onClick={handleSave} disabled={!image || saving || status !== 'ready'} style={{ flex: 1, minHeight: 44, borderRadius: 10, border: 'none', background: ACCENT, color: '#fff', fontWeight: 700, fontSize: 14, cursor: 'pointer', opacity: !image || status !== 'ready' ? .55 : 1 }}>{saving ? 'Menyimpan…' : 'Simpan Hasil Crop'}</button>
          </div>
        </div>
      </div>
    </div>
  ), document.body);
}

export default function EditProductPage() {
  const [product, setProduct] = useState(null);
  const [categories, setCategories] = useState([]);
  const [form, setForm] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [tiers, setTiers] = useState([]);
  const [variants, setVariants] = useState([]);
  const [variantPhotoUploading, setVariantPhotoUploading] = useState(false);
  const [media, setMedia] = useState([]);
  const [mediaUploading, setMediaUploading] = useState(false);
  const [videoUploadProgress, setVideoUploadProgress] = useState(null);
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const productId = params?.id;
  const branchId = searchParams.get('branch_id');
  const branchQuery = branchId ? `?branch_id=${encodeURIComponent(branchId)}` : '';
  const headers = () => ({ 'Content-Type': 'application/json'});
  const mediaUrl = (path) => path ? `${apiUrl.replace('/api', '')}${path}` : '';
  const thumbStyle = (m) => {
    const t = parseTransform(m.transform);
    return t.scale !== 1 || t.x !== 0 || t.y !== 0 ? { objectFit: 'cover', objectPosition: 'center', transform: `translate(${t.x}%, ${t.y}%) scale(${t.scale})` } : { objectFit: 'contain', objectPosition: 'center' };
  };

  useEffect(() => {
    /* sesi via httpOnly cookie */
    Promise.all([fetch(`${apiUrl}/products/${productId}${branchQuery}`, { headers: headers() }), fetch(`${apiUrl}/products/categories`, { headers: headers() })])
      .then(async ([itemResponse, categoriesResponse]) => {
        const itemBody = await itemResponse.json();
        const categoriesBody = await categoriesResponse.json();
        if (!itemResponse.ok) throw new Error(itemBody.message);
        if (!categoriesResponse.ok) throw new Error(categoriesBody.message);
        setProduct(itemBody.data);
        setCategories(categoriesBody.data || []);
        setTiers((itemBody.data.wholesale_prices || []).map((tier) => ({ min_qty: String(tier.min_qty), max_qty: tier.max_qty == null ? '' : String(tier.max_qty), price: String(tier.price) })));
        setVariants((itemBody.data.variants || []).map((variant) => ({ id: variant.id, color: variant.color || '', size: variant.size || '', sku: variant.sku || '', barcode: variant.barcode || '', photo_path: variant.photo_path || '' })));
        setMedia(itemBody.data.media || []);
        const categoryId = String(itemBody.data.category_id ?? '');
        const additionalCategoryIds = (itemBody.data.category_ids || []).map(String).filter((id) => id !== categoryId);
        setForm({ branch_id: itemBody.data.branch_id, name: itemBody.data.name || '', category_id: categoryId, additionalCategoryIds, sku: itemBody.data.sku || '', barcode: itemBody.data.barcode || '', price: String(itemBody.data.price || ''), cost: String(itemBody.data.cost || ''), min_stock: String(itemBody.data.min_stock || 0), weight_gram: String(itemBody.data.weight_gram || 0), gender: itemBody.data.gender || 'unisex', tiktok_url: itemBody.data.tiktok_url || '', description: itemBody.data.description || '' });
      })
      .catch((error) => setMessage(error.message || 'Produk tidak dapat dimuat'));
  }, [productId, branchQuery]);

  useEffect(() => {
    function onPaste(event) {
      if (mediaUploading) return;
      const files = [];
      const seen = new Set();
      const key = (f) => `${f.name}|${f.size}|${f.type}|${f.lastModified}`;
      for (const item of Array.from(event.clipboardData?.items || [])) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file && !seen.has(key(file))) {
            seen.add(key(file));
            files.push(file);
          }
        }
      }
      for (const f of Array.from(event.clipboardData?.files || [])) {
        if (f.type.startsWith('image/') && !seen.has(key(f))) {
          seen.add(key(f));
          files.push(f);
        }
      }
      if (!files.length) return;
      event.preventDefault();
      uploadMedia(files);
    }
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, [mediaUploading, uploadMedia]);

  function choosePhoto(file) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setMessage('Pilih JPG, PNG, atau WebP.'); return; }
    setPhoto(file);
    setPreview(URL.createObjectURL(file));
    setMessage('');
  }
  function updateTier(index, key, value) { setTiers((current) => current.map((tier, itemIndex) => itemIndex === index ? { ...tier, [key]: value } : tier)); }
  async function uploadMedia(files) {
    const selected = Array.from(files || []);
    if (!selected.length) return;
    const images = selected.filter((file) => file.type.startsWith('image/'));
    const videos = selected.filter(isVideoFile);
    const imageCount = media.filter((item) => item.media_type === 'image').length;
    const videoCount = media.filter((item) => item.media_type === 'video').length;
    if (images.length + imageCount > 10 || videos.length + videoCount > 1) { setMessage('Produk maksimal memiliki 10 foto dan 1 video.'); return; }
    const invalid = selected.map((file) => validateDataUpload(file, ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime'])).find(Boolean);
    if (invalid) { setMessage(invalid); return; }
    setMediaUploading(true); setMessage('');
    try {
      for (const file of selected) {
        if (isVideoFile(file)) {
          setVideoUploadProgress({ phase: 'uploading', percent: 0 });
          await uploadMediaData(
            `${apiUrl}/products/${productId}/media-data${branchQuery}`,
            file,
            {
              onProgress: (percent) => setVideoUploadProgress({ phase: 'uploading', percent }),
              onProcessing: () => setVideoUploadProgress({ phase: 'processing', percent: 100 }),
            },
          );
          setVideoUploadProgress(null);
        } else {
          await uploadMediaData(`${apiUrl}/products/${productId}/media-data${branchQuery}`, file);
        }
      }
      const refreshed = await fetch(`${apiUrl}/products/${productId}${branchQuery}`, { headers: headers() }).then((result) => result.json());
      setMedia(refreshed.data?.media || []);
      setMessage('Media produk berhasil diunggah.');
    } catch (error) { setMessage(error.message); } finally { setMediaUploading(false); setVideoUploadProgress(null); }
  }
  async function saveVariantPhoto(variantId, file) {
    const body = await uploadMediaData(`${apiUrl}/products/${productId}/variants/${variantId}/photo-data${branchQuery}`, file);
    setVariants((current) => current.map((variant) => variant.id === variantId ? { ...variant, photo_path: body.data.path, photoFile: null } : variant));
  }

  async function uploadVariantPhoto(variantId, file) {
    setVariantPhotoUploading(true);
    try {
      await saveVariantPhoto(variantId, file);
      setMessage('Foto varian berhasil diperbarui.');
    } catch (error) { setMessage(error.message); } finally { setVariantPhotoUploading(false); }
  }

  async function deleteMedia(mediaId, kind = 'foto') {
    if (!window.confirm(`Hapus ${kind} ini?`)) return;
    setMessage('');
    try {
      const response = await fetch(`${apiUrl}/products/${productId}/media/${mediaId}${branchQuery}`, { method: 'DELETE', headers: headers() });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Media gagal dihapus');
      setMedia((current) => current.filter((item) => item.id !== mediaId));
      setMessage(`${kind === 'video' ? 'Video' : 'Foto'} berhasil dihapus.`);
    } catch (error) { setMessage(error.message); }
  }

  async function saveOrder(images) {
    try {
      await fetch(`${apiUrl}/products/${productId}/media/reorder${branchQuery}`, { method: 'PATCH', headers: headers(), body: JSON.stringify({ order: images.map((item) => item.id) }) });
    } catch { /* urutan tetap tersimpan lokal; abaikan kegagalan kecil */ }
  }

  function moveImage(fromIndex, toIndex) {
    if (fromIndex === toIndex) return;
    setMedia((current) => {
      const images = current.filter((item) => item.media_type === 'image');
      const others = current.filter((item) => item.media_type !== 'image');
      const reordered = [...images];
      const [moved] = reordered.splice(fromIndex, 1);
      reordered.splice(toIndex, 0, moved);
      saveOrder(reordered);
      return [...reordered, ...others];
    });
    setMessage('Urutan foto diperbarui. Foto pertama menjadi foto utama.');
  }

  const [dragFrom, setDragFrom] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);
  const [adjPhoto, setAdjPhoto] = useState(null);
  const [dropFilesOver, setDropFilesOver] = useState(false);

  function openAdj(m) {
    if (m.media_type !== 'image') return;
    setAdjPhoto({ mediaId: m.id, path: m.path });
  }
  async function saveCropped(file) {
    if (!adjPhoto) return;
    const dataUrl = await fileToDataUrl(file);
    const response = await fetch(`${apiUrl}/products/${productId}/media/${adjPhoto.mediaId}/image-data${branchQuery}`, {
      method: 'PATCH',
      headers: headers(),
      body: JSON.stringify({ filename: file.name || 'crop.jpg', content_type: file.type || 'image/jpeg', data_url: dataUrl }),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.message || 'Gagal menyimpan foto.');
    setMedia((current) => current.map((m) => m.id === adjPhoto.mediaId ? { ...m, path: body.data.path, transform: null } : m));
    setMessage('Foto berhasil diperbarui.');
  }
  function onDragStart(index) { return (event) => { setDragFrom(index); event.dataTransfer.effectAllowed = 'move'; }; }
  function onDragEnd() { setDragFrom(null); setDropTarget(null); }
  function onDragOver(index) { return (event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; if (dropTarget !== index) setDropTarget(index); }; }
  function onDrop(toIndex) { return (event) => { event.preventDefault(); if (dragFrom != null) moveImage(dragFrom, toIndex); setDragFrom(null); setDropTarget(null); }; }
  function mediaDragOver(event) {
    if (Array.from(event.dataTransfer?.types || []).includes('Files')) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      setDropFilesOver(true);
    }
  }
  function mediaDragLeave(event) {
    if (!event.currentTarget.contains(event.relatedTarget)) setDropFilesOver(false);
  }
  function mediaDrop(event) {
    event.preventDefault();
    setDropFilesOver(false);
    if (mediaUploading) return;
    const files = Array.from(event.dataTransfer?.files || []);
    if (files.length) uploadMedia(files);
  }

  async function submit(event) {
    event.preventDefault();
    if (saving || variantPhotoUploading) return;
    setSaving(true);
    setMessage('');
    let productSaved = false;
    try {
      const { additionalCategoryIds, ...productForm } = form;
      const response = await fetch(`${apiUrl}/products/${productId}`, { method: 'PUT', headers: headers(), body: JSON.stringify({ ...productForm, branch_id: Number(form.branch_id || branchId || 0), category_id: Number(form.category_id), category_ids: [form.category_id, ...additionalCategoryIds].map(Number), price: Number(form.price), cost: Number(form.cost || 0), min_stock: Number(form.min_stock), weight_gram: Number(form.weight_gram || 0), wholesale_prices: tiers, variants: variants.map(({ id, color, size, sku, barcode }) => ({ id, color, size, sku, barcode })) }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || 'Produk gagal diperbarui');
      productSaved = true;
      // Keep assigned IDs on the form so retrying a photo never creates another variant.
      const savedVariants = variants.map((variant, index) => ({ ...variant, id: variant.id ?? body.data.variant_ids?.[index] }));
      setVariants(savedVariants);
      for (const { id, photoFile } of savedVariants) {
        if (!photoFile) continue;
        if (!id) throw new Error('ID varian belum tersedia. Buka ulang produk untuk mengunggah foto varian.');
        await saveVariantPhoto(id, photoFile);
      }
      if (photo) {
        const upload = new FormData();
        upload.append('photo', photo);
        const uploadResponse = await fetch(`${apiUrl}/products/${productId}/photo${branchQuery}`, { method: 'POST', headers: {}, body: upload });
        const uploadBody = await uploadResponse.json();
        if (!uploadResponse.ok) throw new Error(uploadBody.message || 'Unggah foto gagal. Coba lagi.');
        setProduct({ ...product, photo_path: uploadBody.data.path });
        setPhoto(null);
        setPreview('');
      }
      setMessage('Produk dan varian berhasil diperbarui.');
      router.replace('/products');
    } catch (error) {
      setMessage(productSaved ? `Data produk tersimpan. Unggah foto belum selesai. ${error.message}` : error.message);
    } finally { setSaving(false); }
  }

  const productImages = media.filter((item) => item.media_type === 'image');
  const productVideo = media.find((item) => item.media_type === 'video');

  return (
    <AppShell title="Edit Produk" eyebrow="KATALOG PRODUK" actions={<><a className="button-link" href={`/produk/${productId}`} target="_blank" rel="noopener noreferrer">Cek Detail Produk</a><a className="button-link" href="/products">Kembali ke Daftar</a></>}>
      <section className="form-page">
        {!form ? <section className="panel"><p>Memuat data produk…</p>{message && <p className="message">{message}</p>}</section> : (
          <form className="panel product-form" onSubmit={submit}>
            <div><h2>{product.name}</h2><p className="muted">Stok saat ini {product.stock}. Ubah stok melalui menu inventori agar mutasi tercatat.</p></div>
            <section className="media-manager">
              <div className="section-heading">
                <div>
                  <h3>Media produk</h3>
                  <p>Isi hingga 10 foto dan 1 video, seret &amp; lepas dari Finder/Explorer, atau tempel gambar (Ctrl/Cmd+V). Seret kartu foto untuk mengubah urutan; foto pertama menjadi foto utama katalog.</p>
                </div>
                <span className="media-counter">{productImages.length}/10 foto · {productVideo ? '1/1 video' : '0/1 video'}</span>
              </div>
              <div
                className={`media-grid media-photo-grid${dropFilesOver ? ' drop-files-over' : ''}`}
                onDragOver={mediaDragOver}
                onDragLeave={mediaDragLeave}
                onDrop={mediaDrop}
              >
                {dropFilesOver && <div className="media-drop-hint">Lepaskan foto/video di sini</div>}
                {productImages.map((item, index) => (
                  <figure
                    key={item.id}
                    draggable
                    onDragStart={onDragStart(index)}
                    onDragEnd={onDragEnd}
                    onDragOver={onDragOver(index)}
                    onDrop={onDrop(index)}
                    className={`media-card media-draggable${dragFrom === index ? ' is-dragging' : ''}${dropTarget === index && dragFrom !== index ? ' drop-target' : ''}`}
                  >
                    <div className="media-card-thumb">
                      <img src={mediaUrl(item.path)} alt={`Foto ${index + 1} ${product.name}`} style={{ width: '100%', height: '100%', ...thumbStyle(item) }} />
                      <span className="media-drag-handle" aria-hidden="true"><GripVertical size={14} /></span>
                    </div>
                    <figcaption className="media-card-footer">
                      <span className={`media-card-label${index === 0 ? ' is-primary' : ''}`}>{index === 0 ? 'Foto utama' : `Foto ${index + 1}`}</span>
                      <span className="media-card-buttons">
                        <button type="button" className="media-action" onClick={() => openAdj(item)} title={`Atur foto ${index + 1}`} aria-label={`Atur foto ${index + 1}`}>
                          <Crop aria-hidden="true" size={13} /><span>Atur</span>
                        </button>
                        <button type="button" className="media-action is-danger" onClick={() => deleteMedia(item.id, 'foto')} title={`Hapus foto ${index + 1}`} aria-label={`Hapus foto ${index + 1}`}>
                          <Trash2 aria-hidden="true" size={13} />
                        </button>
                      </span>
                    </figcaption>
                  </figure>
                ))}
                {productImages.length < 10 && (
                  <label className="media-add-card">
                    <ImagePlus aria-hidden="true" size={22} />
                    <strong>Tambah foto</strong>
                    <span>{productImages.length}/10 · JPG, PNG, WebP</span>
                    <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={mediaUploading} onChange={(event) => uploadMedia(event.target.files)} />
                  </label>
                )}
              </div>
              {mediaUploading && (
                videoUploadProgress ? (
                  <div className="video-upload-status" role="status" aria-live="polite">
                    <span>
                      {videoUploadProgress.phase === 'uploading'
                        ? 'Mengunggah video… ' + videoUploadProgress.percent + '%'
                        : 'Unggahan selesai; sedang menyiapkan video dengan kualitas tinggi…'}
                    </span>
                    <div
                      className={`video-upload-meter${videoUploadProgress.phase === 'processing' ? ' is-indeterminate' : ''}`}
                      role="progressbar"
                      aria-label={videoUploadProgress.phase === 'uploading' ? 'Progres unggah video' : 'Memproses video'}
                      aria-valuemin="0"
                      aria-valuemax="100"
                      aria-valuenow={videoUploadProgress.phase === 'uploading' ? videoUploadProgress.percent : undefined}
                    >
                      {videoUploadProgress.phase === 'uploading' && <span style={{ width: `${videoUploadProgress.percent}%` }} />}
                    </div>
                  </div>
                ) : <p className="muted" role="status">Mengunggah media…</p>
              )}
              <div className="media-video-row">
                <div className="media-video-head">
                  <span className="media-video-title"><Video aria-hidden="true" size={14} /> Video produk</span>
                  <span className="muted">Maksimal 1 · MP4/WebM/MOV hingga 512 MB</span>
                </div>
                {productVideo ? (
                  <figure className="media-video-card">
                    <video controls preload="metadata" src={mediaUrl(productVideo.path)} />
                    <figcaption className="media-card-footer">
                      <span className="media-card-label">Video produk</span>
                      <button type="button" className="media-action is-danger" disabled={mediaUploading} onClick={() => deleteMedia(productVideo.id, 'video')} title="Hapus video produk" aria-label="Hapus video produk">
                        <Trash2 aria-hidden="true" size={13} /><span>Hapus</span>
                      </button>
                    </figcaption>
                  </figure>
                ) : (
                  <label className="media-video-add">
                    <Video aria-hidden="true" size={20} />
                    <strong>Tambah video</strong>
                    <span>MP4/WebM/MOV hingga 512 MB · target sekitar 20 MB, video panjang bisa lebih besar</span>
                    <input type="file" accept="video/mp4,video/webm,video/quicktime,.mov" disabled={mediaUploading} onChange={(event) => uploadMedia(event.target.files)} />
                  </label>
                )}
              </div>
            </section>
            <label>Nama produk<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
            <ProductCategoriesField categories={categories} form={form} setForm={setForm} disabled={saving} />
            <div className="two-fields"><label>SKU<input value={form.sku} onChange={(event) => setForm({ ...form, sku: event.target.value })} /></label><label>Barcode<input value={form.barcode} onChange={(event) => setForm({ ...form, barcode: event.target.value })} /></label></div>
            <div className="two-fields"><label>Harga jual<input type="number" min="0" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} required /></label><label>Harga beli<input type="number" min="0" value={form.cost} onChange={(event) => setForm({ ...form, cost: event.target.value })} /></label></div>
            <div className="two-fields"><label>Stok minimum<input type="number" min="0" value={form.min_stock} onChange={(event) => setForm({ ...form, min_stock: event.target.value })} required /></label><label>Berat (gram)<input type="number" min="0" value={form.weight_gram} onChange={(event) => setForm({ ...form, weight_gram: event.target.value })} placeholder="0" /></label></div>
            <label>Link Produk TikTok (opsional)<input type="url" value={form.tiktok_url} onChange={(event) => setForm({ ...form, tiktok_url: event.target.value })} placeholder="https://... (kosongkan untuk memakai link toko TikTok)" /></label>
          <div className="two-fields"><label>Target pengguna<select value={form.gender} onChange={(event) => setForm({ ...form, gender: event.target.value })}><option value="unisex">Unisex</option><option value="male">Pria</option><option value="female">Wanita</option><option value="kids">Anak</option></select></label></div>
            <label>Deskripsi<textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} rows={5} style={{ resize: 'vertical', minHeight: 100 }} /></label>
            <ProductVariantsField
              variants={variants}
              setVariants={setVariants}
              setMessage={setMessage}
              disabled={saving || variantPhotoUploading}
              mediaUrl={mediaUrl}
              uploadPhoto={uploadVariantPhoto}
            />
            <section className="wholesale-section"><div className="section-heading"><div><h3>Harga grosir</h3><p>Atur harga berdasarkan jumlah pembelian.</p></div><button type="button" className="secondary small" onClick={() => setTiers((current) => [...current, { min_qty: '', max_qty: '', price: '' }])}>Tambah tingkat</button></div>{tiers.map((tier, index) => <div className="wholesale-row" key={index}><label>Min. qty<input type="number" min="1" value={tier.min_qty} onChange={(event) => updateTier(index, 'min_qty', event.target.value)} required /></label><label>Maks. qty<input type="number" min="1" value={tier.max_qty} onChange={(event) => updateTier(index, 'max_qty', event.target.value)} placeholder="Tanpa batas" /></label><label>Harga/unit<input type="number" min="0" value={tier.price} onChange={(event) => updateTier(index, 'price', event.target.value)} required /></label><button type="button" className="remove-tier" onClick={() => setTiers((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Hapus</button></div>)}</section>
            <div className="form-actions"><button type="submit" disabled={saving || variantPhotoUploading}><Save aria-hidden="true" size={16} />{saving ? 'Menyimpan…' : 'Simpan Perubahan'}</button><a href="/products" className="button-link secondary">Batal</a></div>
            {message && <p className="message" role="status">{message}</p>}
          </form>
        )}
      </section>

      {adjPhoto && (
        <AdjModal photo={adjPhoto} mediaUrl={mediaUrl} onClose={() => setAdjPhoto(null)} onSave={saveCropped} />
      )}

    </AppShell>
  );
}
