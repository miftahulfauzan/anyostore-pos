import SafeImage from '../components/SafeImage';
import { CatalogFooter, GROSIR_ORIGIN } from './CatalogChrome';
import { catalogApi, catalogThumbSrc, photoStyle } from './photo';
import HomeCatalogFallback from './HomeCatalogFallback';
import styles from './home.module.css';

const RESELLER_ORIGIN = 'https://reseller.anyostore.id';

const HIGHLIGHTS = [
  { title: 'Grosir BASIK', desc: 'Min. 4 pcs per model' },
  { title: 'Reseller Satuan', desc: 'Bebas beli mulai 1 pcs' },
  { title: 'Stok Real-Time', desc: 'Foto 1:1 update harian' },
  { title: 'Kirim Nasional', desc: 'Ekspedisi seluruh Indonesia' },
];

const ORDER_STEPS = [
  {
    num: '01',
    title: 'Pilih Jalur',
    desc: 'Masuk Katalog Grosir (min. 4 pcs/model) atau Reseller (satuan).',
  },
  {
    num: '02',
    title: 'Pilih Model',
    desc: 'Cek foto detail 1:1 dan jumlah stok, lalu masukkan keranjang.',
  },
  {
    num: '03',
    title: 'Konfirmasi',
    desc: 'Kirim ke WhatsApp Admin (Grosir) atau checkout web (Reseller).',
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
  const primaryWa = phones[0]
    ? `https://wa.me/${phones[0]}?text=${encodeURIComponent('Halo Anyostore, saya mau tanya katalog denim.')}`
    : null;
  const grosirPhoto = products?.[0] || null;
  const resellerPhoto = products?.[1] || products?.[0] || null;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <a className={styles.brand} href="/" aria-label="Beranda Anyostore">ANYOSTORE</a>
          <nav className={styles.nav} aria-label="Navigasi utama">
            <a className={`${styles.navLink} ${styles.navLinkDesktop}`} href="#koleksi">Koleksi</a>
            <a className={styles.navLink} href="/faq">FAQ</a>
            {primaryWa && (
              <a
                className={styles.navLinkAccent}
                href={primaryWa}
                target="_blank"
                rel="noopener noreferrer"
              >
                WA Admin
              </a>
            )}
            <a className={`${styles.navLinkMuted} ${styles.navLinkDesktop}`} href="/login">Masuk staf</a>
          </nav>
        </div>
      </header>

      <main className={`${styles.container} ${styles.main}`} id="main-content">
        <h1 className={styles.srOnly}>Anyostore - Grosir &amp; Reseller Pakaian Denim Wanita</h1>

        {/* Split Photo 50/50 Hero */}
        <section className={styles.splitHero} aria-label="Pilih jalur belanja">
          <a
            className={`${styles.splitPanel} ${styles.splitPanelGrosir}`}
            href={GROSIR_ORIGIN}
            aria-label="Buka Katalog Grosir (minimal 4 pcs per model)"
          >
            {grosirPhoto?.photo && (
              <div className={styles.splitMedia} aria-hidden="true">
                <SafeImage
                  src={catalogThumbSrc(grosirPhoto.photo, 800)}
                  srcSet={thumbSrcSet(grosirPhoto.photo)}
                  sizes="(max-width: 760px) 100vw, 50vw"
                  width={800}
                  height={800}
                  eager
                  alt=""
                  style={photoStyle(grosirPhoto.photo_transform, { width: '100%', height: '100%', objectFit: 'cover' })}
                />
              </div>
            )}
            <div className={styles.splitScrimGrosir} aria-hidden="true" />
            <div className={styles.splitTop}>
              <span className={styles.splitEyebrow}>Untuk Toko &amp; Agen</span>
              <span className={styles.splitPill}>Min. 4 pcs</span>
            </div>
            <div className={styles.splitBottom}>
              <div className={styles.splitText}>
                <h2 className={styles.splitTitle}>Katalog Grosir</h2>
                <p className={styles.splitDesc}>Harga seri · Order via WhatsApp Admin</p>
              </div>
              <span className={styles.splitCta}>Buka →</span>
            </div>
          </a>

          <a
            className={`${styles.splitPanel} ${styles.splitPanelReseller}`}
            href={RESELLER_ORIGIN}
            aria-label="Buka Katalog Reseller (bisa satuan mulai 1 pcs)"
          >
            {resellerPhoto?.photo && (
              <div className={styles.splitMedia} aria-hidden="true">
                <SafeImage
                  src={catalogThumbSrc(resellerPhoto.photo, 800)}
                  srcSet={thumbSrcSet(resellerPhoto.photo)}
                  sizes="(max-width: 760px) 100vw, 50vw"
                  width={800}
                  height={800}
                  eager
                  alt=""
                  style={photoStyle(resellerPhoto.photo_transform, { width: '100%', height: '100%', objectFit: 'cover' })}
                />
              </div>
            )}
            <div className={styles.splitScrimReseller} aria-hidden="true" />
            <div className={styles.splitTop}>
              <span className={styles.splitEyebrow}>Satuan &amp; Dropship</span>
              <span className={styles.splitPill}>Mulai 1 pcs</span>
            </div>
            <div className={styles.splitBottom}>
              <div className={styles.splitText}>
                <h2 className={styles.splitTitle}>Katalog Reseller</h2>
                <p className={styles.splitDesc}>Bebas satuan · Checkout langsung di web</p>
              </div>
              <span className={styles.splitCta}>Belanja →</span>
            </div>
          </a>
        </section>

        {/* Clean Info Strip */}
        <section className={styles.highlights} aria-label="Keunggulan Anyostore">
          {HIGHLIGHTS.map((item) => (
            <div key={item.title} className={styles.highlightItem}>
              <strong className={styles.highlightTitle}>{item.title}</strong>
              <span className={styles.highlightDesc}>{item.desc}</span>
            </div>
          ))}
        </section>

        {/* Frameless Product Grid */}
        <section id="koleksi" aria-labelledby="collection-title">
          <div className={styles.sectionHeader}>
            <div>
              <h2 id="collection-title" className={styles.sectionTitle}>Model Paling Diminati</h2>
              <p className={styles.sectionSub}>Koleksi terbaru dari gudang utama Anyostore.</p>
            </div>
            <a className={styles.textLink} href={GROSIR_ORIGIN}>Lihat semua →</a>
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
                      sizes="(max-width: 860px) 50vw, 280px"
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

        {/* Simple 3-Step Guide */}
        <section id="cara-pesan" className={styles.stepsSection} aria-labelledby="how-to-title">
          <div className={styles.sectionHeader}>
            <h2 id="how-to-title" className={styles.sectionTitle}>Cara Pesan</h2>
            <a className={styles.textLink} href="/faq">Panduan lengkap →</a>
          </div>
          <div className={styles.stepsGrid}>
            {ORDER_STEPS.map((item) => (
              <div key={item.num} className={styles.stepItem}>
                <span className={styles.stepNum}>{item.num}</span>
                <div>
                  <h3 className={styles.stepTitle}>{item.title}</h3>
                  <p className={styles.stepDesc}>{item.desc}</p>
                </div>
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
