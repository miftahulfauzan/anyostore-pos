'use client';

import { useEffect, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { APP_ORIGIN, CatalogFooter, CatalogHeader, GROSIR_ORIGIN } from '../catalog/CatalogChrome';
import { catalogApi } from '../catalog/photo';
import catalogStyles from '../catalog/catalog.module.css';

const RESELLER_ORIGIN = 'https://reseller.anyostore.id';

const GROSIR_STEPS = [
  'Pilih model di Katalog Grosir (minimal 4 pcs per model).',
  'Masukkan ke keranjang lalu buka ikon keranjang di pojok kanan atas.',
  'Klik tombol kirim ke WhatsApp Admin untuk cek stok, warna, dan total tagihan.',
  'Lakukan pembayaran sesuai rincian admin, lalu pesanan diproses dan dikirim.',
];

const RESELLER_STEPS = [
  'Pilih model di Katalog Reseller (bisa beli satuan mulai 1 pcs).',
  'Masukkan ke keranjang lalu lanjutkan ke langkah Checkout.',
  'Isi alamat pengiriman dan pilih metode pembayaran (QRIS / Transfer).',
  'Pantau status pesanan kapan saja melalui halaman Lacak Pesanan.',
];

const GROSIR_FAQS = [
  {
    q: 'Berapa minimal pembelian di Katalog Grosir (BASIK)?',
    a: 'Minimal pembelian di Katalog Grosir adalah 4 pcs per model (atau mengikuti aturan minimum cabang yang tertera pada katalog).',
  },
  {
    q: 'Apakah warna atau ukuran boleh dicampur dalam satu model?',
    a: 'Bisa selama stok varian masih tersedia. Anda dapat menuliskan kombinasi warna/ukuran di catatan atau mengonfirmasinya ke WhatsApp Admin.',
  },
  {
    q: 'Bagaimana cara mengecek stok yang ready?',
    a: 'Stok pada katalog diperbarui secara real-time mengikuti gudang cabang. Jika tombol Tambah aktif, berarti stok masih tersedia untuk dipesan.',
  },
  {
    q: 'Bagaimana proses pembayaran dan pengiriman grosir?',
    a: 'Setelah daftar keranjang dikirim ke WhatsApp Admin, admin akan mengonfirmasi total tagihan beserta rekening pembayaran. Pengiriman melayani seluruh Indonesia via ekspedisi atau kargo pilihan Anda.',
  },
  {
    q: 'Bagaimana jika ada barang cacat atau salah kirim?',
    a: 'Hubungi WhatsApp Admin maksimal 2x24 jam setelah paket diterima dengan menyertakan video unboxing dan foto label paket agar tim kami dapat membantu proses retur atau penukaran.',
  },
];

const RESELLER_FAQS = [
  {
    q: 'Apakah di Katalog Reseller bisa beli satuan?',
    a: 'Ya. Di Katalog Reseller Anda bebas membeli mulai dari 1 pcs tanpa minimum order.',
  },
  {
    q: 'Bagaimana cara checkout dan bayar di Katalog Reseller?',
    a: 'Masukkan produk ke keranjang, klik Checkout, isi alamat pengiriman, lalu pilih metode pembayaran QRIS atau Transfer Bank. Instruksi pembayaran tampil langsung setelah pesanan dibuat.',
  },
  {
    q: 'Bagaimana cara melacak status pesanan saya?',
    a: 'Buka halaman Lacak Pesanan (/lacak) atau masuk ke Akun Saya (/akun) untuk melihat status pembayaran dan pengiriman terbaru.',
  },
  {
    q: 'Apakah stok di Katalog Reseller selalu update?',
    a: 'Ya, stok diperbarui secara real-time. Produk dengan tombol Tambah aktif berarti siap kirim.',
  },
  {
    q: 'Bagaimana jika ada kendala paket cacat atau salah kirim?',
    a: 'Silakan hubungi WhatsApp Admin maksimal 2x24 jam setelah paket diterima dengan video unboxing dan foto label paket.',
  },
];

function StepsCard({ subtitle, title, steps, href, ctaLabel, single = false }) {
  return (
    <div className="faq-steps-card">
      <div className="faq-steps-head">
        <div>
          <div className="faq-steps-eyebrow">{subtitle}</div>
          <h3 className="faq-steps-title">{title}</h3>
        </div>
        {href && single && (
          <a href={href} className="faq-cta-btn">
            {ctaLabel} →
          </a>
        )}
      </div>
      <ol className={`faq-steps-grid${single ? ' single' : ''}`}>
        {steps.map((text, idx) => (
          <li key={idx} className="faq-step-item">
            <span className="faq-step-num" aria-hidden="true">{idx + 1}</span>
            <span>{text}</span>
          </li>
        ))}
      </ol>
      {href && !single && (
        <div>
          <a href={href} className={catalogStyles.textAction} style={{ minHeight: 32 }}>
            {ctaLabel} →
          </a>
        </div>
      )}
    </div>
  );
}

function FaqList({ items }) {
  return (
    <div className="faq-list">
      {items.map((item, idx) => (
        <details key={idx} open={idx === 0} className="faq-item">
          <summary className="faq-summary">
            <span>{item.q}</span>
            <ChevronDown size={18} className="faq-chevron" aria-hidden="true" />
          </summary>
          <p className="faq-answer">{item.a}</p>
        </details>
      ))}
    </div>
  );
}

export default function FaqClient({ brandName = 'Anyostore', hostRole = 'gateway' }) {
  const [phones, setPhones] = useState([]);
  const isGrosir = hostRole === 'grosir';
  const isReseller = hostRole === 'reseller';
  const isSubdomain = isGrosir || isReseller;
  const catalogHref = isSubdomain ? '/' : GROSIR_ORIGIN;

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${catalogApi}/public/settings`, { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        const nums = body?.data?.whatsapp_numbers;
        if (Array.isArray(nums)) {
          setPhones(
            [...new Set(nums.map((p) => String(p || '').replace(/\D/g, '').replace(/^0/, '62')).filter(Boolean))].slice(0, 3),
          );
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  const headingTitle = isGrosir
    ? 'FAQ & Cara Pesan Grosir'
    : isReseller
      ? 'FAQ & Cara Pesan Reseller'
      : 'FAQ & Cara Pesan';

  const headingNote = isGrosir
    ? 'Panduan pemesanan grosir (minimal 4 pcs per model) dan pertanyaan umum BASIK.'
    : isReseller
      ? 'Panduan belanja satuan dan checkout langsung untuk Reseller Anyostore.'
      : 'Pilih panduan Grosir (BASIK) atau Reseller sesuai kebutuhan belanja Anda.';

  return (
    <div className={catalogStyles.page} style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" }}>
      <CatalogHeader brandHref={isSubdomain ? '/' : APP_ORIGIN} brandName={brandName}>
        <a href={catalogHref} className={catalogStyles.textAction}>← Katalog</a>
      </CatalogHeader>

      <main className={catalogStyles.collection} id="main-content">
        <div className="faq-shell">
          <div className={catalogStyles.heading}>
            <div>
              <h1 id="faq-title">{headingTitle}</h1>
              <p className={catalogStyles.note}>{headingNote}</p>
            </div>
            {!isSubdomain && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                <a href={`${GROSIR_ORIGIN}/faq`} className={catalogStyles.textAction}>FAQ Grosir ↗</a>
                <a href={`${RESELLER_ORIGIN}/faq`} className={catalogStyles.textAction}>FAQ Reseller ↗</a>
              </div>
            )}
          </div>

          {/* Cara Pesan */}
          <section aria-labelledby="cara-pesan-title" style={{ marginTop: 22 }}>
            <h2 id="cara-pesan-title" className="faq-section-title">
              Cara Pesan
            </h2>
            {isGrosir ? (
              <StepsCard
                subtitle="grosir.anyostore.id"
                title="Jalur Grosir (BASIK)"
                steps={GROSIR_STEPS}
                href="/"
                ctaLabel="Kembali ke Katalog Grosir"
                single
              />
            ) : isReseller ? (
              <StepsCard
                subtitle="reseller.anyostore.id"
                title="Jalur Reseller (Satuan)"
                steps={RESELLER_STEPS}
                href="/"
                ctaLabel="Kembali ke Katalog Reseller"
                single
              />
            ) : (
              <div className="faq-two-col">
                <StepsCard
                  subtitle="grosir.anyostore.id"
                  title="Jalur Grosir (BASIK)"
                  steps={GROSIR_STEPS}
                  href={`${GROSIR_ORIGIN}/faq`}
                  ctaLabel="Buka FAQ Grosir"
                />
                <StepsCard
                  subtitle="reseller.anyostore.id"
                  title="Jalur Reseller (Satuan)"
                  steps={RESELLER_STEPS}
                  href={`${RESELLER_ORIGIN}/faq`}
                  ctaLabel="Buka FAQ Reseller"
                />
              </div>
            )}
          </section>

          {/* FAQ */}
          <section aria-labelledby="pertanyaan-title" style={{ marginTop: 30 }}>
            <h2 id="pertanyaan-title" className="faq-section-title">
              Pertanyaan yang Sering Diajukan (FAQ)
            </h2>
            {isGrosir ? (
              <FaqList items={GROSIR_FAQS} />
            ) : isReseller ? (
              <FaqList items={RESELLER_FAQS} />
            ) : (
              <div style={{ display: 'grid', gap: 22 }}>
                <div>
                  <h3 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 700 }}>Grosir (BASIK)</h3>
                  <FaqList items={GROSIR_FAQS} />
                </div>
                <div>
                  <h3 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 700 }}>Reseller (Satuan)</h3>
                  <FaqList items={RESELLER_FAQS} />
                </div>
              </div>
            )}
          </section>
        </div>
      </main>

      <CatalogFooter brandName={brandName}>
        {isGrosir ? (
          <a href="/">Katalog Grosir</a>
        ) : isReseller ? (
          <a href="/">Katalog Reseller</a>
        ) : (
          <>
            <a href={GROSIR_ORIGIN}>Katalog Grosir</a>
            <a href={RESELLER_ORIGIN}>Katalog Reseller</a>
          </>
        )}
        <a href={`${APP_ORIGIN}/login`}>Masuk staf</a>
        {phones.map((ph, index) => (
          <a key={ph} href={`https://wa.me/${ph}?text=${encodeURIComponent('Halo Admin, saya mau tanya info pemesanan.')}`} target="_blank" rel="noopener noreferrer">
            WhatsApp{phones.length > 1 ? ` Admin ${index + 1}` : ''}
          </a>
        ))}
      </CatalogFooter>

      <style>{`
        .faq-shell { max-width: 880px; margin: 0 auto; }
        .faq-section-title { margin: 0 0 12px; font-size: 18px; font-weight: 700; letter-spacing: -0.02em; color: var(--catalog-ink); }
        .faq-two-col { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
        .faq-steps-card {
          padding: 20px;
          border-radius: 12px;
          border: 1px solid var(--catalog-line);
          background: var(--catalog-paper);
          display: grid;
          gap: 16px;
        }
        .faq-steps-head {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding-bottom: 12px;
          border-bottom: 1px solid var(--catalog-line);
        }
        .faq-steps-eyebrow {
          font-size: var(--fs-xs);
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: .08em;
          color: var(--catalog-muted);
        }
        .faq-steps-title { margin: 4px 0 0; font-size: 17px; font-weight: 700; color: var(--catalog-ink); }
        .faq-cta-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: 38px;
          padding: 0 14px;
          border-radius: 8px;
          background: var(--catalog-denim);
          color: #fff;
          font-size: var(--fs-sm);
          font-weight: 600;
          text-decoration: none;
          white-space: nowrap;
        }
        .faq-cta-btn:hover { opacity: 0.92; }
        .faq-steps-grid {
          list-style: none;
          margin: 0;
          padding: 0;
          display: grid;
          gap: 12px;
        }
        .faq-steps-grid.single {
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px 20px;
        }
        .faq-step-item {
          display: grid;
          grid-template-columns: 26px minmax(0, 1fr);
          gap: 10px;
          align-items: start;
          font-size: var(--fs-sm);
          line-height: 1.55;
          color: var(--catalog-ink);
        }
        .faq-step-num {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 26px;
          height: 26px;
          border-radius: 999px;
          background: rgba(30, 58, 95, 0.1);
          color: var(--catalog-denim);
          font-size: var(--fs-xs);
          font-weight: 700;
          margin-top: 1px;
        }
        .faq-list { display: grid; gap: 10px; }
        .faq-item {
          border-radius: 10px;
          border: 1px solid var(--catalog-line);
          background: var(--catalog-paper);
          transition: border-color 150ms ease;
        }
        .faq-item[open] { border-color: rgba(30, 58, 95, 0.35); }
        .faq-summary {
          list-style: none;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 15px 18px;
          cursor: pointer;
          font-size: var(--fs-md);
          font-weight: 700;
          color: var(--catalog-ink);
          user-select: none;
        }
        .faq-summary::-webkit-details-marker { display: none; }
        .faq-chevron {
          flex: 0 0 auto;
          color: var(--catalog-muted);
          transition: transform 180ms ease;
        }
        .faq-item[open] .faq-chevron { transform: rotate(180deg); color: var(--catalog-denim); }
        .faq-answer {
          margin: 0;
          padding: 0 18px 16px;
          max-width: 72ch;
          font-size: var(--fs-sm);
          line-height: 1.65;
          color: var(--catalog-muted);
        }
        @media (max-width: 720px) {
          .faq-two-col { grid-template-columns: 1fr; }
          .faq-steps-grid.single { grid-template-columns: 1fr; }
          .faq-cta-btn { width: 100%; }
        }
      `}</style>
    </div>
  );
}
