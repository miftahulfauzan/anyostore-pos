'use client';

import { useEffect, useState } from 'react';
import SafeImage from '../components/SafeImage';
import { GROSIR_ORIGIN } from './CatalogChrome';
import { catalogApi, catalogThumbSrc, photoStyle } from './photo';
import styles from './home.module.css';

function thumbSrcSet(path) {
  const w480 = catalogThumbSrc(path, 480);
  const w800 = catalogThumbSrc(path, 800);
  if (!w480 || w480 === w800) return undefined;
  return `${w480} 480w, ${w800} 800w`;
}

export default function HomeCatalogFallback() {
  const [products, setProducts] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const request = async (path) => {
      const response = await fetch(`${catalogApi}/public/${path}`, { signal: controller.signal });
      if (!response.ok) throw new Error(`Gagal memuat ${path}`);
      return (await response.json()).data;
    };

    request('settings').catch(() => null).then(async (settings) => {
      if (controller.signal.aborted) return;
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

  if (products === null) return <p role="status" className={styles.note}>Memuat koleksi…</p>;
  if (products.length === 0) {
    return (
      <p className={styles.note}>
        Koleksi belum tersedia. <a className={styles.textLink} href={GROSIR_ORIGIN}>Buka katalog Grosir</a>
      </p>
    );
  }

  return (
    <div className={styles.productsGrid}>
      {products.map(({ id, name, category_name: category, photo, photo_transform: transform, price }, index) => (
        <a key={id} className={styles.productCard} href={`${GROSIR_ORIGIN}/produk/${id}`} aria-label={`Lihat detail ${name}`}>
          <div className={styles.productPhoto}>
            <SafeImage
              src={catalogThumbSrc(photo, 480)}
              srcSet={thumbSrcSet(photo)}
              sizes="(max-width: 720px) 50vw, 280px"
              width={480}
              height={480}
              eager={index < 2}
              alt={name}
              style={photoStyle(transform, { width: '100%', height: '100%' })}
            />
          </div>
          <div className={styles.productBody}>
            {category && <span className={styles.productCat}>{category}</span>}
            <span className={styles.productName}>{name}</span>
            {Number(price) > 0 && (
              <span className={styles.productPrice}>Rp{Number(price).toLocaleString('id-ID')}</span>
            )}
          </div>
        </a>
      ))}
    </div>
  );
}
