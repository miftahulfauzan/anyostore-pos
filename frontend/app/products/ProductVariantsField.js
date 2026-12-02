'use client';

import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Plus, X } from 'lucide-react';
import { validateDataUpload } from '../lib/media-upload';

const photoTypes = ['image/jpeg', 'image/png', 'image/webp'];

function VariantPhotoField({ variant, index, mediaUrl, onSelect, disabled }) {
  const [preview, setPreview] = useState('');

  useEffect(() => {
    if (!variant.photoFile) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(variant.photoFile);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [variant.photoFile]);

  const savedPhoto = mediaUrl && variant.photo_path ? mediaUrl(variant.photo_path) : '';
  const src = preview || savedPhoto;
  return (
    <label className="variant-photo-field">
      <span>Foto varian</span>
      <span className="variant-photo-upload">
        {src ? <img src={src} alt={`Foto varian ${variant.color || index + 1}`} /> : <ImagePlus aria-hidden="true" size={16} />}
        <span>{src ? 'Ganti foto' : 'Tambah foto'}</span>
      </span>
      <input
        type="file"
        accept={photoTypes.join(',')}
        aria-label={`Foto varian ${index + 1}`}
        disabled={disabled}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) onSelect(file);
        }}
      />
    </label>
  );
}

export default function ProductVariantsField({ variants, setVariants, disabled, mediaUrl, uploadPhoto, setMessage }) {
  const nextKey = useRef(0);

  function addVariant() {
    const clientKey = `draft-${nextKey.current++}`;
    setVariants((current) => [...current, { clientKey, color: '', size: '', sku: '', barcode: '' }]);
  }

  function updateVariant(index, updates) {
    setVariants((current) => current.map((variant, itemIndex) => itemIndex === index ? { ...variant, ...updates } : variant));
  }

  function selectPhoto(variant, index, file) {
    const error = validateDataUpload(file, photoTypes);
    if (error) {
      setMessage(error);
      return;
    }
    setMessage('');
    updateVariant(index, { photoFile: file });
    if (variant.id && uploadPhoto) uploadPhoto(variant.id, file);
  }

  return (
    <section className="variant-section">
      <div className="section-heading">
        <div><h3>Varian warna</h3><p>Tambahkan foto untuk setiap warna.</p></div>
        <button type="button" className="secondary small" onClick={addVariant} disabled={disabled}>
          <Plus aria-hidden="true" size={14} /> Tambah warna
        </button>
      </div>
      {variants.length > 0 && <div className="variant-list">
        {variants.map((variant, index) => (
          <div className="variant-row" key={variant.clientKey ?? variant.id ?? index}>
            <label>Warna<input value={variant.color} onChange={(event) => updateVariant(index, { color: event.target.value })} placeholder="Contoh: Navy" required={!variant.size} disabled={disabled} /></label>
            <label>SKU varian<input value={variant.sku} onChange={(event) => updateVariant(index, { sku: event.target.value })} placeholder="Opsional" disabled={disabled} /></label>
            <VariantPhotoField
              variant={variant}
              index={index}
              mediaUrl={mediaUrl}
              onSelect={(file) => selectPhoto(variant, index, file)}
              disabled={disabled}
            />
            <button className="remove-variant" type="button" onClick={() => setVariants((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Hapus varian ${index + 1}`} disabled={disabled}>
              <X aria-hidden="true" size={16} />
            </button>
          </div>
        ))}
      </div>}
    </section>
  );
}
