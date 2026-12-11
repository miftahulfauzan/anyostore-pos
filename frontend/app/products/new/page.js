'use client';

import { useEffect, useState } from 'react';
import { GripVertical, ImagePlus, Trash2, Video } from 'lucide-react';
import AppShell from '../../components/AppShell';
import { isVideoFile, uploadMediaData, validateDataUpload } from '../../lib/media-upload';
import ProductVariantsField from '../ProductVariantsField';
import ProductCategoriesField from '../ProductCategoriesField';

const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
const emptyForm = { name: '', category_id: '', additionalCategoryIds: [], sku: '', barcode: '', price: '', cost: '', min_stock: '5', weight_gram: '0', gender: 'unisex', tiktok_url: '', description: '' };

export default function NewProductPage() {
  const [categories, setCategories] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [imageFiles, setImageFiles] = useState(Array(10).fill(null));
  const [imagePreviews, setImagePreviews] = useState(Array(10).fill(''));
  const [videoFile, setVideoFile] = useState(null);
  const [videoPreview, setVideoPreview] = useState('');
  const [videoProgress, setVideoProgress] = useState(null);
  const [mediaRecovery, setMediaRecovery] = useState(null);
  const canRetryVariantPhoto = Boolean(mediaRecovery?.uploads[0]?.variantPhoto);
  const [tiers, setTiers] = useState([]);
  const [variants, setVariants] = useState([]);
  const headers = () => ({ 'Content-Type': 'application/json'});

  useEffect(() => {
    /* sesi via httpOnly cookie */
    fetch(`${apiUrl}/products/categories`, { headers: headers() })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.message);
        setCategories(body.data || []);
      })
      .catch((error) => setMessage(error.message || 'Kategori tidak dapat dimuat'));
  }, []);

  useEffect(() => {
    function onPaste(event) {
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
      chooseMany(files);
    }
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  });

  function chooseImage(index, file) {
    if (!file) return;
    const error = validateDataUpload(file, ['image/jpeg', 'image/png', 'image/webp']);
    if (error) {
      setMessage(error);
      return;
    }
    setImageFiles((current) => current.map((item, itemIndex) => itemIndex === index ? file : item));
    setImagePreviews((current) => current.map((item, itemIndex) => itemIndex === index ? URL.createObjectURL(file) : item));
    setMessage('');
  }
  function chooseMany(files) {
    const incoming = Array.from(files || []).filter((f) => f.type.startsWith('image/'));
    if (!incoming.length) return;
    for (const f of incoming) { const e = validateDataUpload(f, ['image/jpeg', 'image/png', 'image/webp']); if (e) { setMessage(e); return; } }
    let p = 0;
    setImageFiles((current) => {
      const next = [...current];
      for (let i = 0; i < next.length && p < incoming.length; i++) { if (!next[i]) { next[i] = incoming[p]; p++; } }
      return next;
    });
    p = 0;
    setImagePreviews((current) => {
      const next = [...current];
      for (let i = 0; i < next.length && p < incoming.length; i++) { if (!next[i]) { next[i] = URL.createObjectURL(incoming[p]); p++; } }
      return next;
    });
    setMessage('');
  }
  function chooseVideo(file) {
    if (!file) return;
    const error = validateDataUpload(file, ['video/mp4', 'video/webm', 'video/quicktime']);
    if (error) {
      setMessage(error);
      return;
    }
    setVideoFile(file);
    setVideoPreview(URL.createObjectURL(file));
    setMessage('');
  }
  function removeImage(index) {
    setImageFiles((current) => current.map((item, itemIndex) => itemIndex === index ? null : item));
    setImagePreviews((current) => current.map((item, itemIndex) => itemIndex === index ? '' : item));
  }
  function moveImage(fromIndex, toIndex) {
    if (fromIndex === toIndex) return;
    setImageFiles((current) => { const next = [...current]; const [moved] = next.splice(fromIndex, 1); next.splice(toIndex, 0, moved); return next; });
    setImagePreviews((current) => { const next = [...current]; const [moved] = next.splice(fromIndex, 1); next.splice(toIndex, 0, moved); return next; });
  }
  const [dragFrom, setDragFrom] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);
  const [dropFilesOver, setDropFilesOver] = useState(false);
  const onDragStart = (index) => (event) => { setDragFrom(index); event.dataTransfer.effectAllowed = 'move'; };
  const onDragEnd = () => { setDragFrom(null); setDropTarget(null); };
  const onDragOver = (index) => (event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; if (dropTarget !== index) setDropTarget(index); };
  const onDrop = (toIndex) => (event) => { event.preventDefault(); if (dragFrom != null) moveImage(dragFrom, toIndex); setDragFrom(null); setDropTarget(null); };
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
    const files = Array.from(event.dataTransfer?.files || []);
    const images = files.filter((f) => f.type.startsWith('image/'));
    const video = files.find(isVideoFile);
    if (images.length) chooseMany(images);
    if (video) chooseVideo(video);
  }
  function updateTier(index, key, value) { setTiers((current) => current.map((tier, itemIndex) => itemIndex === index ? { ...tier, [key]: value } : tier)); }

  async function submit(event) {
    event.preventDefault();
    if (saving || (mediaRecovery && !canRetryVariantPhoto)) return;
    const formElement = event.currentTarget;
    setSaving(true);
    setMessage('');
    let createdProductId = mediaRecovery?.productId;
    let uploads = mediaRecovery ? [...mediaRecovery.uploads] : [];
    const hasVariantPhotos = variants.some((variant) => variant.photoFile);
    const hasProductMedia = imageFiles.some(Boolean) || Boolean(videoFile);
    try {
      if (!createdProductId) {
        const { additionalCategoryIds, ...productForm } = form;
        const response = await fetch(`${apiUrl}/products`, {
          method: 'POST',
          headers: headers(),
          body: JSON.stringify({ ...productForm, category_id: Number(form.category_id), category_ids: [form.category_id, ...additionalCategoryIds].map(Number), price: Number(form.price), cost: Number(form.cost || 0), min_stock: Number(form.min_stock), weight_gram: Number(form.weight_gram || 0), wholesale_prices: tiers, variants: variants.map(({ photoFile, ...variant }) => variant) }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.message || 'Gagal menyimpan produk');
        createdProductId = body.data.id;
        const productUrl = `${apiUrl}/products/${createdProductId}`;
        if (hasVariantPhotos && body.data.variant_ids?.length !== variants.length) {
          throw new Error('ID varian belum tersedia. Buka produk untuk mengunggah foto varian.');
        }
        // Upload Foto 1 after the other product images so it becomes the cover.
        const selectedMedia = [...imageFiles.filter(Boolean).reverse(), ...(videoFile ? [videoFile] : [])];
        variants.forEach(({ photoFile }, index) => {
          if (photoFile) uploads.push({ file: photoFile, url: `${productUrl}/variants/${body.data.variant_ids[index]}/photo-data`, variantPhoto: true });
        });
        uploads.push(...selectedMedia.map((file) => ({ file, url: `${productUrl}/media-data` })));
      }
      while (uploads.length) {
        const { file, url } = uploads[0];
        if (isVideoFile(file)) {
          setVideoProgress({ phase: 'uploading', percent: 0 });
          await uploadMediaData(
            url,
            file,
            {
              onProgress: (percent) => setVideoProgress({ phase: 'uploading', percent }),
              onProcessing: () => setVideoProgress({ phase: 'processing', percent: 100 }),
            },
          );
          setVideoProgress(null);
        } else {
          await uploadMediaData(url, file);
        }
        uploads.shift();
      }
      setForm(emptyForm);
      setImageFiles(Array(10).fill(null));
      setImagePreviews(Array(10).fill(''));
      setVideoFile(null);
      setVideoPreview('');
      setTiers([]);
      setVariants([]);
      setMediaRecovery(null);
      formElement.reset();
      if (hasProductMedia) setMessage('Produk, varian, foto, dan video berhasil disimpan.');
      else setMessage(hasVariantPhotos ? 'Produk dan foto varian berhasil disimpan.' : 'Produk dan varian berhasil disimpan.');
    } catch (error) {
      if (createdProductId) {
        setMediaRecovery({ productId: createdProductId, uploads });
        setMessage(`Produk berhasil dibuat, tetapi media belum selesai diunggah: ${error.message}`);
      } else {
        setMessage(error.message);
      }
    } finally { setSaving(false); setVideoProgress(null); }
  }

  return (
    <AppShell title="Tambah Produk" eyebrow="KATALOG PRODUK" actions={<a className="button-link" href="/products">Kembali ke Daftar</a>}>
      <section className="form-page">
        <form className="panel product-form" onSubmit={submit}>
          <div><h2>Informasi produk</h2><p className="muted">Isi data produk sekaligus dengan maksimal 10 foto dan 1 video.</p></div>
          <section className="media-manager new-product-media">
            <div className="section-heading">
              <div>
                <h3>Foto &amp; video produk</h3>
                <p>Isi hingga 10 foto dan 1 video, seret &amp; lepas dari Finder/Explorer, atau tempel gambar (Ctrl/Cmd+V). Foto pertama menjadi gambar utama.</p>
              </div>
              <span className="media-counter">{imageFiles.filter(Boolean).length}/10 foto · {videoFile ? 1 : 0}/1 video</span>
            </div>
            <div
              className={`media-grid media-photo-grid${dropFilesOver ? ' drop-files-over' : ''}`}
              onDragOver={mediaDragOver}
              onDragLeave={mediaDragLeave}
              onDrop={mediaDrop}
            >
              {dropFilesOver && <div className="media-drop-hint">Lepaskan foto/video di sini</div>}
              {imageFiles.map((file, index) => {
                if (!imagePreviews[index]) return null;
                return (
                  <figure
                    key={index}
                    draggable
                    onDragStart={onDragStart(index)}
                    onDragEnd={onDragEnd}
                    onDragOver={onDragOver(index)}
                    onDrop={onDrop(index)}
                    className={`media-card media-draggable${dragFrom === index ? ' is-dragging' : ''}${dropTarget === index && dragFrom !== index ? ' drop-target' : ''}`}
                  >
                    <div className="media-card-thumb">
                      <img src={imagePreviews[index]} alt={`Pratinjau foto produk ${index + 1}`} />
                      <span className="media-drag-handle" aria-hidden="true"><GripVertical size={14} /></span>
                    </div>
                    <figcaption className="media-card-footer">
                      <span className={`media-card-label${index === 0 ? ' is-primary' : ''}`}>{index === 0 ? 'Foto utama' : `Foto ${index + 1}`}</span>
                      <button type="button" className="media-action is-danger" onClick={() => removeImage(index)} title={`Hapus foto ${index + 1}`} aria-label={`Hapus foto ${index + 1}`}>
                        <Trash2 aria-hidden="true" size={13} />
                      </button>
                    </figcaption>
                  </figure>
                );
              })}
              {imageFiles.some((file) => !file) && (
                <label className="media-add-card">
                  <ImagePlus aria-hidden="true" size={22} />
                  <strong>Tambah foto</strong>
                  <span>{imageFiles.filter(Boolean).length}/10 · JPG, PNG, WebP</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => chooseMany(event.target.files)} />
                </label>
              )}
            </div>
            <div className="media-video-row">
              <div className="media-video-head">
                <span className="media-video-title"><Video aria-hidden="true" size={14} /> Video produk</span>
                <span className="muted">Maksimal 1 · MP4/WebM/MOV hingga 512 MB</span>
              </div>
              {videoPreview ? (
                <figure className="media-video-card">
                  <video src={videoPreview} controls muted />
                  <figcaption className="media-card-footer">
                    <span className="media-card-label">Video produk</span>
                    <button type="button" className="media-action is-danger" disabled={saving} onClick={() => { setVideoFile(null); setVideoPreview(''); }} title="Hapus video produk" aria-label="Hapus video produk">
                      <Trash2 aria-hidden="true" size={13} /><span>Hapus</span>
                    </button>
                  </figcaption>
                </figure>
              ) : (
                <label className="media-video-add">
                  <Video aria-hidden="true" size={20} />
                  <strong>Tambah video</strong>
                  <span>MP4/WebM/MOV hingga 512 MB · target sekitar 20 MB, video panjang bisa lebih besar</span>
                  <input type="file" accept="video/mp4,video/webm,video/quicktime,.mov" disabled={saving} onChange={(event) => chooseVideo(event.target.files?.[0])} />
                </label>
              )}
              {videoProgress && (
                <div className="video-upload-status" role="status" aria-live="polite">
                  <span>
                    {videoProgress.phase === 'uploading'
                      ? 'Mengunggah video… ' + videoProgress.percent + '%'
                      : 'Unggahan selesai; sedang menyiapkan video dengan kualitas tinggi…'}
                  </span>
                  <div
                    className={`video-upload-meter${videoProgress.phase === 'processing' ? ' is-indeterminate' : ''}`}
                    role="progressbar"
                    aria-label={videoProgress.phase === 'uploading' ? 'Progres unggah video' : 'Memproses video'}
                    aria-valuemin="0"
                    aria-valuemax="100"
                    aria-valuenow={videoProgress.phase === 'uploading' ? videoProgress.percent : undefined}
                  >
                    {videoProgress.phase === 'uploading' && <span style={{ width: `${videoProgress.percent}%` }} />}
                  </div>
                </div>
              )}
            </div>
          </section>
          <label>Nama produk<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required autoFocus /></label>
          <ProductCategoriesField categories={categories} form={form} setForm={setForm} disabled={saving || Boolean(mediaRecovery)} />
          <div className="two-fields"><label>SKU<input value={form.sku} onChange={(event) => setForm({ ...form, sku: event.target.value })} /></label><label>Barcode<input value={form.barcode} onChange={(event) => setForm({ ...form, barcode: event.target.value })} /></label></div>
          <div className="two-fields"><label>Harga jual<input type="number" min="0" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} required /></label><label>Harga beli<input type="number" min="0" value={form.cost} onChange={(event) => setForm({ ...form, cost: event.target.value })} /></label></div>
          <div className="two-fields"><label>Stok minimum<input type="number" min="0" value={form.min_stock} onChange={(event) => setForm({ ...form, min_stock: event.target.value })} required /></label><label>Berat (gram)<input type="number" min="0" value={form.weight_gram} onChange={(event) => setForm({ ...form, weight_gram: event.target.value })} placeholder="0" /></label></div>
          <label>Link Produk TikTok (opsional)<input type="url" value={form.tiktok_url} onChange={(event) => setForm({ ...form, tiktok_url: event.target.value })} placeholder="https://... (kosongkan untuk memakai link toko TikTok)" /></label>
          <div className="two-fields"><label>Target pengguna<select value={form.gender} onChange={(event) => setForm({ ...form, gender: event.target.value })}><option value="unisex">Unisex</option><option value="male">Pria</option><option value="female">Wanita</option><option value="kids">Anak</option></select></label></div>
          <label>Deskripsi<textarea value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} rows={5} style={{ resize: 'vertical', minHeight: 100 }} /></label>
          <ProductVariantsField variants={variants} setVariants={setVariants} setMessage={setMessage} disabled={saving || Boolean(mediaRecovery)} />
          <section className="wholesale-section"><div className="section-heading"><div><h3>Harga grosir</h3><p>Berlaku otomatis saat pembelian mencapai jumlah minimum.</p></div><button type="button" className="secondary small" onClick={() => setTiers((current) => [...current, { min_qty: '', max_qty: '', price: '' }])}>Tambah tingkat</button></div>{tiers.map((tier, index) => <div className="wholesale-row" key={index}><label>Min. qty<input type="number" min="1" value={tier.min_qty} onChange={(event) => updateTier(index, 'min_qty', event.target.value)} required /></label><label>Maks. qty<input type="number" min="1" value={tier.max_qty} onChange={(event) => updateTier(index, 'max_qty', event.target.value)} placeholder="Tanpa batas" /></label><label>Harga/unit<input type="number" min="0" value={tier.price} onChange={(event) => updateTier(index, 'price', event.target.value)} required /></label><button type="button" className="remove-tier" onClick={() => setTiers((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Hapus</button></div>)}</section>
          <div className="form-actions"><button type="submit" formNoValidate={canRetryVariantPhoto} disabled={saving || (Boolean(mediaRecovery) && !canRetryVariantPhoto)}>{saving ? 'Menyimpan…' : canRetryVariantPhoto ? 'Ulangi Unggah Foto Varian' : mediaRecovery ? 'Produk Sudah Dibuat' : 'Simpan Produk'}</button><a href="/products" className="button-link secondary">Batal</a></div>
          {message && <p className="message" role="status">{message}</p>}
          {mediaRecovery && <p className="muted"><a href={`/products/${mediaRecovery.productId}/edit`}>Buka produk untuk melanjutkan unggah media</a></p>}
        </form>
      </section>
    </AppShell>
  );
}
