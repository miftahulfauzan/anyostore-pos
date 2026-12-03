'use client';

import { useEffect, useState } from 'react';
import { APP_ORIGIN, CatalogFooter, CatalogHeader, GROSIR_ORIGIN } from '../catalog/CatalogChrome';
import { catalogApi } from '../catalog/photo';
import catalogStyles from '../catalog/catalog.module.css';

const RESELLER_ORIGIN = 'https://reseller.anyostore.id';

const FAQ_ITEMS = [
  {
    q: 'Apa perbedaan Katalog Grosir (BASIK) dan Katalog Reseller?',
    a: 'Katalog Grosir (grosir.anyostore.id) ditujukan untuk pembelian seri/grosir dengan minimum 4 pcs per model dan pemesanan melalui WhatsApp Admin. Katalog Reseller (reseller.anyostore.id) bisa dibeli satuan mulai dari 1 pcs dengan checkout langsung di web.',
  },
  {
    q: 'Berapa minimal pembelian di Katalog Grosir?',
    a: 'Minimal pembelian di Katalog Grosir adalah 4 pcs per model (atau mengikuti aturan minimum cabang yang tertera pada katalog). Untuk pembelian 1 pcs, silakan gunakan Katalog Reseller.',
  },
  {
    q: 'Apakah warna atau ukuran boleh dicampur dalam satu model?',
    a: 'Bisa selama stok varian masih tersedia. Untuk memastikan kombinasi warna dan ukuran yang ready di gudang, Anda bisa menuliskannya di catatan atau konfirmasi langsung ke WhatsApp Admin.',
  },
  {
    q: 'Bagaimana cara mengecek stok terbaru?',
    a: 'Stok yang tampil di katalog web diperbarui secara real-time mengikuti gudang cabang. Jika tombol Tambah aktif, berarti stok masih tersedia untuk dipesan.',
  },
  {
    q: 'Metode pembayaran apa saja yang diterima?',
    a: 'Pembayaran dapat dilakukan melalui Transfer Bank dan QRIS. Pada Katalog Reseller, detail rekening atau QRIS akan tampil otomatis setelah checkout; pada Katalog Grosir, admin akan mengirimkan rincian pembayaran melalui WhatsApp.',
  },
  {
    q: 'Pengiriman dari mana dan pakai ekspedisi apa?',
    a: 'Pengiriman diproses dari pusat/cabang kami ke seluruh Indonesia menggunakan ekspedisi darat, laut, maupun udara (JNE, J&T, SiCepat, kargo, atau ekspedisi langganan toko Anda).',
  },
  {
    q: 'Bagaimana jika ada kendala barang cacat atau salah kirim?',
    a: 'Silakan hubungi WhatsApp Admin maksimal 2×24 jam setelah paket diterima dengan menyertakan video unboxing dan foto label paket agar tim kami dapat segera membantu proses retur atau penukaran.',
  },
];

export default function FaqClient({ brandName = 'Anyostore', hostRole = 'gateway' }) {
  const [phones, setPhones] = useState([]);
  const isSubdomain = hostRole === 'grosir' || hostRole === 'reseller';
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

  return (
    <div className={catalogStyles.page} style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" }}>
      <CatalogHeader brandHref={isSubdomain ? '/' : APP_ORIGIN} brandName={brandName}>
        <a href={catalogHref} className={catalogStyles.textAction}>← Katalog</a>
      </CatalogHeader>

      <main className={catalogStyles.collection} id="main-content">
        <div className={catalogStyles.heading}>
          <div>
            <h1 id="faq-title">FAQ &amp; Cara Pesan</h1>
            <p className={catalogStyles.note}>Panduan pemesanan Grosir (BASIK) dan Reseller serta jawaban pertanyaan umum.</p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            <a href={GROSIR_ORIGIN} className={catalogStyles.textAction}>Katalog Grosir ↗</a>
            <a href={RESELLER_ORIGIN} className={catalogStyles.textAction}>Katalog Reseller ↗</a>
          </div>
        </div>

        {/* Cara Pesan */}
        <section aria-labelledby="cara-pesan-title" style={{ marginTop: 20 }}>
          <h2 id="cara-pesan-title" style={{ margin: '0 0 12px', fontSize: 18, fontWeight: 700, letterSpacing: '-0.03em' }}>
            Cara Pesan
          </h2>
          <div className="faq-two-col" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 }}>
            <div style={{ padding: 18, borderRadius: 12, border: '1px solid var(--catalog-line)', background: 'var(--catalog-paper)', display: 'grid', gap: 10 }}>
              <div>
                <div style={{ fontSize: 'var(--fs-xs)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--catalog-muted)' }}>
                  grosir.anyostore.id
                </div>
                <h3 style={{ margin: '4px 0 0', fontSize: 16, fontWeight: 700 }}>Jalur Grosir (BASIK)</h3>
              </div>
              <ol style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6, fontSize: 'var(--fs-sm)', color: 'var(--catalog-muted)', lineHeight: 1.55 }}>
                <li>Pilih model di Katalog Grosir, minimal <strong>4 pcs per model</strong>.</li>
                <li>Masukkan ke keranjang lalu buka ikon keranjang di pojok kanan atas.</li>
                <li>Klik tombol kirim ke <strong>WhatsApp Admin</strong> untuk cek stok &amp; total tagihan.</li>
                <li>Lakukan pembayaran sesuai rincian admin, pesanan langsung diproses &amp; dikirim.</li>
              </ol>
              <a href={GROSIR_ORIGIN} className={catalogStyles.textAction} style={{ minHeight: 32 }}>Buka Katalog Grosir →</a>
            </div>

            <div style={{ padding: 18, borderRadius: 12, border: '1px solid var(--catalog-line)', background: 'var(--catalog-paper)', display: 'grid', gap: 10 }}>
              <div>
                <div style={{ fontSize: 'var(--fs-xs)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--catalog-muted)' }}>
                  reseller.anyostore.id
                </div>
                <h3 style={{ margin: '4px 0 0', fontSize: 16, fontWeight: 700 }}>Jalur Reseller (Satuan)</h3>
              </div>
              <ol style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6, fontSize: 'var(--fs-sm)', color: 'var(--catalog-muted)', lineHeight: 1.55 }}>
                <li>Pilih model di Katalog Reseller (bisa beli <strong>mulai 1 pcs</strong>).</li>
                <li>Masukkan ke keranjang lalu lanjutkan ke langkah Checkout.</li>
                <li>Isi alamat pengiriman dan pilih metode pembayaran (QRIS / Transfer).</li>
                <li>Pantau status pesanan kapan saja melalui halaman <strong>Lacak Pesanan</strong>.</li>
              </ol>
              <a href={RESELLER_ORIGIN} className={catalogStyles.textAction} style={{ minHeight: 32 }}>Buka Katalog Reseller →</a>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section aria-labelledby="pertanyaan-title" style={{ marginTop: 28 }}>
          <h2 id="pertanyaan-title" style={{ margin: '0 0 12px', fontSize: 18, fontWeight: 700, letterSpacing: '-0.03em' }}>
            Pertanyaan yang Sering Diajukan (FAQ)
          </h2>
          <div style={{ display: 'grid', gap: 10 }}>
            {FAQ_ITEMS.map((item, idx) => (
              <details
                key={idx}
                open={idx === 0}
                style={{ padding: '14px 16px', borderRadius: 10, border: '1px solid var(--catalog-line)', background: 'var(--catalog-paper)' }}
              >
                <summary style={{ cursor: 'pointer', fontSize: 'var(--fs-md)', fontWeight: 700, color: 'var(--catalog-ink)', listStylePosition: 'outside' }}>
                  {item.q}
                </summary>
                <p style={{ margin: '8px 0 0', fontSize: 'var(--fs-sm)', lineHeight: 1.65, color: 'var(--catalog-muted)' }}>
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <CatalogFooter brandName={brandName}>
        <a href={GROSIR_ORIGIN}>Katalog Grosir</a>
        <a href={RESELLER_ORIGIN}>Katalog Reseller</a>
        <a href={`${APP_ORIGIN}/login`}>Masuk staf</a>
        {phones.map((ph, index) => (
          <a key={ph} href={`https://wa.me/${ph}?text=${encodeURIComponent('Halo Admin, saya mau tanya info pemesanan.')}`} target="_blank" rel="noopener noreferrer">
            WhatsApp{phones.length > 1 ? ` Admin ${index + 1}` : ''}
          </a>
        ))}
      </CatalogFooter>

      <style>{`
        @media (max-width: 720px) {
          .faq-two-col { grid-template-columns: 1fr !important; }
        }
      `}</style>
    </div>
  );
}
