'use client';

import { useEffect, useState } from 'react';
import SafeImage from '../components/SafeImage';
import { CatalogFooter, CatalogHeader, GROSIR_ORIGIN } from './CatalogChrome';
import { catalogApi, catalogPhotoSrc, photoStyle } from './photo';
import styles from './catalog.module.css';

export default function HomeCatalog() {
  const [products, setProducts] = useState(null);
  const [phones, setPhones] = useState([]);

  useEffect(() => {
    const controller = new AbortController();
    const request = async (path) => {
      const response = await fetch(`${catalogApi}/public/${path}`, { signal: controller.signal });
      if (!response.ok) throw new Error(`Gagal memuat ${path}`);
      return (await response.json()).data;
    };

    request('settings').catch(() => null).then(async (settings) => {
      if (controller.signal.aborted) return;
      if (Array.isArray(settings?.whatsapp_numbers)) {
        setPhones([...new Set(settings.whatsapp_numbers.map((phone) => String(phone || '').replace(/\D/g, '').replace(/^0/, '62')).filter(Boolean))].slice(0, 3));
      }
      const limit = settings?.home_catalog_product_limit ?? 4;
      const prioritizePhotos = settings?.home_catalog_prioritize_photos !== false;
      const params = new URLSearchParams({
        limit: String(prioritizePhotos ? Math.min(100, Math.max(12, limit * 3)) : limit),
        sort: settings?.catalog_default_sort || 'newest',
        ...(settings?.branch_id ? { branch_id: String(settings.branch_id) } : {}),
      });
      const rows = await request(`products?${params}`);
      if (controller.signal.aborted) return;
      const items = Array.isArray(rows) ? rows.map((product) => ({
        ...product,
        photo: product.photo_paths?.split('||').find(Boolean) || product.photo_path,
      })) : [];
      const ordered = prioritizePhotos
        ? [...items.filter((product) => product.photo), ...items.filter((product) => !product.photo)]
        : items;
      setProducts(ordered.slice(0, limit));
    }).catch(() => { if (!controller.signal.aborted) setProducts([]); });

    return () => controller.abort();
  }, []);

  return (
    <div className={styles.page}>
      <CatalogHeader home>
        <a className={styles.desktopTool} href="/login">Masuk staf</a>
      </CatalogHeader>
      <main className={styles.collection} id="main-content">
        <div className={styles.heading}><h1>Pilihan Denim</h1></div>
        {products === null && <p role="status" className={styles.note}>Memuat koleksi…</p>}
        {products?.length === 0 && <p className={styles.note}>Koleksi belum tersedia. <a href={GROSIR_ORIGIN}>Buka katalog Grosir</a></p>}
        <div className={styles.grid}>
          {products?.map(({ id, name, category_name: category, photo, photo_transform: transform }) => {
            const href = `${GROSIR_ORIGIN}/produk/${id}`;
            return (
              <article key={id} className={styles.homeProduct}>
                <a className={styles.photo} href={href} aria-label={`Lihat detail ${name}`}>
                  <SafeImage src={catalogPhotoSrc(photo)} alt={name} style={photoStyle(transform, { width: '100%', height: '100%' })} />
                </a>
                {category && <span className={styles.productCategory}>{category}</span>}
                <a className={styles.homeProductName} href={href}>{name}</a>
              </article>
            );
          })}
        </div>
      </main>
      <CatalogFooter>
        <a href="/login">Masuk staf</a>
        {phones.map((phone, index) => (
          <a key={phone} href={`https://wa.me/${phone}?text=${encodeURIComponent('Halo Anyostore, saya mau tanya katalog denim.')}`} target="_blank" rel="noopener noreferrer">
            WhatsApp{phones.length > 1 ? ` Admin ${index + 1}` : ''}
          </a>
        ))}
      </CatalogFooter>
    </div>
  );
}
