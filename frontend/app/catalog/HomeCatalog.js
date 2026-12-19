import SafeImage from '../components/SafeImage';
import { CatalogFooter, GROSIR_ORIGIN } from './CatalogChrome';
import { catalogApi, catalogThumbSrc, photoStyle } from './photo';
import HomeCatalogFallback from './HomeCatalogFallback';
import styles from './home.module.css';

const RESELLER_ORIGIN = 'https://reseller.anyostore.id';

const SERVICES = [
  { num: '01', title: 'Grosir BASIK', desc: 'Minimal 4 pcs per model dengan harga seri grosir.' },
  { num: '02', title: 'Bisa Satuan', desc: 'Khusus katalog reseller, bebas beli mulai 1 pcs.' },
  { num: '03', title: 'Stok Real-Time', desc: 'Foto asli 1:1 dan ketersediaan stok diperbarui harian.' },
  { num: '04', title: 'Kirim Nasional', desc: 'Pengiriman ke seluruh Indonesia melalui ekspedisi pilihan.' },
];

const ORDER_STEPS = [
  {
    step: 'Langkah 1',
    title: 'Pilih Jalur Belanja',
    desc: 'Masuk ke Katalog Grosir (BASIK) untuk pembelian minimal 4 pcs/model, atau Katalog Reseller untuk belanja satuan.',
  },
  {
    step: 'Langkah 2',
    title: 'Pilih Model & Jumlah',
    desc: 'Cek foto detail 1:1, ukuran, dan jumlah stok yang tersedia, lalu masukkan produk ke keranjang.',
  },
  {
    step: 'Langkah 3',
    title: 'Konfirmasi WA atau Checkout',
    desc: 'Untuk Grosir, kirim daftar keranjang ke WhatsApp Admin. Untuk Reseller, selesaikan checkout & pembayaran langsung di web.',
  },
];

function thumbSrcSet(path) {
  const w480 = catalogThumbSrc(path, 480);
  const w800 = catalogThumbSrc(path, 800);
  if (!w480 || w480 === w800) return undefined;
  return `${w480} 480w, ${w800} 800w`;
}

async function fetchHomeData() {
  const serverApi = process.env.INTERNAL_API_URL
    || (/^https?:\/\//i.test(catalogApi) ? catalogApi : 'http://127.0.0.1:3001/api');
  const request = async (path) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetch(`${serverApi}/public/${path}`, {
        next: { revalidate: 60 },
        signal: controller.signal,
      });
      if (!response.ok) return null;
      return (await response.json()).data;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const settings = await request('settings');
  const phones = Array.isArray(settings?.whatsapp_numbers)
    ? [...new Set(settings.whatsapp_numbers.map((phone) => String(phone || '').replace(/\D/g, '').replace(/^0/, '62')).filter(Boolean))].slice(0, 3)
    : [];

  const limit = settings?.home_catalog_product_limit ?? 4;
  const prioritizePhotos = settings?.home_catalog_prioritize_photos !== false;
  const params = new URLSearchParams({
    limit: String(prioritizePhotos ? Math.min(100, Math.max(12, limit * 3)) : limit),
    sort: settings?.catalog_default_sort || 'newest',
    ...(settings?.branch_id ? { branch_id: String(settings.branch_id) } : {}),
  });
  const rows = await request(`products?${params}`);
  if (!Array.isArray(rows)) {
    return { products: null, phones };
  }
  const items = rows.map((product) => ({
    ...product,
    photo: product.photo_paths?.split('||').find(Boolean) || product.photo_path,
  }));
  const ordered = prioritizePhotos
    ? [...items.filter((product) => product.photo), ...items.filter((product) => !product.photo)]
    : items;
  return { products: ordered.slice(0, limit), phones };
}

export default async function HomeCatalog() {
  const { products, phones } = await fetchHomeData();
  const featured = products?.[0] || null;

  return (
    <div className={styles.page}>
      <div className={styles.blob} aria-hidden="true" />

      <header className={styles.header}>
        <div className={styles.headerInner}>
          <a className={styles.brand} href="/" aria-label="Beranda Anyostore">ANYOSTORE</a>
          <nav className={styles.nav} aria-label="Navigasi utama">
            <a className={`${styles.navLink} ${styles.navLinkDesktop}`} href="#koleksi">Koleksi</a>
            <a className={`${styles.navLink} ${styles.navLinkDesktop}`} href={GROSIR_ORIGIN}>Grosir</a>
            <a className={`${styles.navLink} ${styles.navLinkDesktop}`} href={RESELLER_ORIGIN}>Reseller</a>
            <a className={`${styles.navLink} ${styles.navLinkDesktop}`} href="/faq">FAQ &amp; Cara Pesan</a>
            <a className={styles.staffBtn} href="/login">Masuk staf</a>
          </nav>
        </div>
      </header>

      <main className={`${styles.container} ${styles.main}`} id="main-content">
        {/* Hero */}
        <section className={styles.hero} aria-labelledby="home-hero-title">
          <div>
            <p className={styles.eyebrow}>Supplier Denim Wanita</p>
            <h1 id="home-hero-title" className={styles.heroTitle}>
              Grosir &amp; <span className={styles.heroAccent}>Reseller</span> Denim Siap Jual
            </h1>
            <p className={styles.heroCopy}>
              Tunik, kemeja, blazer, dan celana denim wanita langsung dari pusat grosir. Pilih beli seri untuk toko atau satuan untuk reseller.
            </p>
            <div className={styles.heroActions}>
              <a className={styles.primaryBtn} href={GROSIR_ORIGIN}>Buka Katalog Grosir</a>
              <a className={styles.secondaryBtn} href={RESELLER_ORIGIN}>Belanja Reseller →</a>
            </div>
          </div>

          <a
            className={styles.heroShowcase}
            href={featured ? `${GROSIR_ORIGIN}/produk/${featured.id}` : GROSIR_ORIGIN}
            aria-label={featured ? `Lihat ${featured.name}` : 'Lihat Katalog Grosir'}
          >
            <span className={styles.heroBadge}>Koleksi Terbaru</span>
            <div className={styles.heroPhoto}>
              {featured?.photo ? (
                <SafeImage
                  src={catalogThumbSrc(featured.photo, 800)}
                  srcSet={thumbSrcSet(featured.photo)}
                  sizes="(max-width: 720px) 320px, 440px"
                  width={800}
                  height={800}
                  eager
                  alt={featured.name}
                  style={photoStyle(featured.photo_transform, { width: '100%', height: '100%' })}
                />
              ) : (
                <div style={{ width: '100%', height: '100%', display: 'grid', placeItems: 'center', fontSize: 12, color: 'var(--home-muted)' }}>
                  Koleksi Denim Wanita
                </div>
              )}
            </div>
            <div className={styles.heroShowcaseMeta}>
              <div className={styles.productCat}>{featured?.category_name || 'Denim Wanita'}</div>
              <div className={styles.productName}>{featured?.name || 'Lihat Semua Model di Katalog'}</div>
            </div>
          </a>
        </section>

        {/* Layanan Kami */}
        <section aria-labelledby="services-title">
          <div className={styles.sectionHeaderCenter}>
            <p className={styles.eyebrow}>Layanan Kami</p>
            <h2 id="services-title" className={styles.sectionTitle}>Belanja Mudah untuk Semua Skala</h2>
          </div>
          <div className={styles.servicesGrid}>
            {SERVICES.map((item) => (
              <div key={item.num} className={styles.serviceCard}>
                <span className={styles.serviceNum}>{item.num}</span>
                <h3 className={styles.serviceTitle}>{item.title}</h3>
                <p className={styles.serviceDesc}>{item.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Pilihan Denim */}
        <section id="koleksi" aria-labelledby="collection-title">
          <div className={styles.sectionHeader}>
            <div>
              <p className={styles.eyebrow}>Pilihan Denim</p>
              <h2 id="collection-title" className={styles.sectionTitle}>Model Paling Diminati</h2>
            </div>
            <a className={styles.textLink} href={GROSIR_ORIGIN}>Lihat semua di Grosir ↗</a>
          </div>

          {products === null && <HomeCatalogFallback />}
          {products?.length === 0 && (
            <p className={styles.note}>
              Koleksi belum tersedia. <a className={styles.textLink} href={GROSIR_ORIGIN}>Buka katalog Grosir</a>
            </p>
          )}

          {products?.length > 0 && (
            <div className={styles.productsGrid}>
              {products.map(({ id, name, category_name: category, photo, photo_transform: transform, price }) => (
                <a key={id} className={styles.productCard} href={`${GROSIR_ORIGIN}/produk/${id}`} aria-label={`Lihat detail ${name}`}>
                  <div className={styles.productPhoto}>
                    <SafeImage
                      src={catalogThumbSrc(photo, 480)}
                      srcSet={thumbSrcSet(photo)}
                      sizes="(max-width: 720px) 50vw, 280px"
                      width={480}
                      height={480}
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
          )}
        </section>

        {/* Cara Pesan */}
        <section id="cara-pesan" aria-labelledby="how-to-title">
          <div className={styles.sectionHeader}>
            <div>
              <p className={styles.eyebrow}>Panduan Belanja</p>
              <h2 id="how-to-title" className={styles.sectionTitle}>Cara Pesan di Anyostore</h2>
            </div>
            <a className={styles.textLink} href="/faq">Lihat FAQ &amp; panduan lengkap ↗</a>
          </div>
          <div className={styles.stepsGrid}>
            {ORDER_STEPS.map((item) => (
              <div key={item.step} className={styles.stepCard}>
                <span className={styles.stepBadge}>{item.step}</span>
                <h3 className={styles.serviceTitle}>{item.title}</h3>
                <p className={styles.serviceDesc}>{item.desc}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <CatalogFooter>
        <a href={GROSIR_ORIGIN}>Katalog Grosir</a>
        <a href={RESELLER_ORIGIN}>Katalog Reseller</a>
        <a href="/faq">FAQ &amp; Cara Pesan</a>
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
