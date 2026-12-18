'use client';
import '../../styles/admin-app.css';
import '../receipt.css';

import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { Share2 } from 'lucide-react';
import { openPrintView } from '../../lib/print-utils';
import { createInvoiceCanvas, shareInvoiceImage, storePhones, instagramFor, customerTierLabel, invoiceDate, storeLogoUrl } from '../../lib/invoice-image';
import { storeNameFontSize } from '../../lib/receipt-name';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

function invoicePayload(data) {
  return {
    storeName: data.store?.store_name || 'Anyostore',
    storeAddress: data.store?.store_address || '',
    phones: storePhones(data.store || {}).length ? storePhones(data.store || {}) : [data.store?.store_phone].filter(Boolean),
    instagram: instagramFor(data.store?.store_name),
    logoUrl: storeLogoUrl(data.store || {}, api),
    invoiceNo: data.invoice_no,
    dateText: invoiceDate(data.created_at || data.transaction_date),
    cashier: data.cashier || '-',
    customerLabel: data.customer_name
      ? `${data.customer_name} · ${customerTierLabel(data.customer_tier || data.price_tier)}`
      : 'Umum',
    customerName: data.customer_name || '',
    customerPhone: data.customer_phone || '',
    customerAddress: data.customer_address || '',
    expedition: data.customer_expedition || '',
    items: (data.items || []).map((item) => ({
      name: item.name,
      variant: item.variant_detail || '',
      qty: item.quantity,
      price: item.price,
      subtotal: item.subtotal,
    })),
    subtotal: data.subtotal,
    discount: data.discount,
    total: data.grand_total,
    notes: data.notes || '',
  };
}

export default function Receipt() {
  const [data, setData] = useState(null);
  const [message, setMessage] = useState('');
  const [sharing, setSharing] = useState(false);
  const [paidInvoiceImage, setPaidInvoiceImage] = useState('');
  const search = useSearchParams();
  const { id } = useParams();
  const paidInvoice = search.get('invoice') === 'paid';

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    setData(null);
    setMessage('');
    fetch(`${api}/printer/invoice/${id}`, { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.message);
        setData(body.data);
      })
      .catch((error) => { if (!controller.signal.aborted) setMessage(error.message); });
    return () => controller.abort();
  }, [id, paidInvoice]);

  useEffect(() => {
    if (!data || paidInvoice || search.get('print') !== '1') return;
    const timer = window.setTimeout(() => window.print(), 250);
    return () => window.clearTimeout(timer);
  }, [data, paidInvoice, search]);

  const canSharePaidInvoice = data?.id != null && data.status === 'completed';

  useEffect(() => {
    if (!paidInvoice || !canSharePaidInvoice) {
      setPaidInvoiceImage('');
      return undefined;
    }
    let cancelled = false;
    createInvoiceCanvas(invoicePayload(data), { paidWatermark: true })
      .then((canvas) => { if (!cancelled) setPaidInvoiceImage(canvas.toDataURL('image/png')); })
      .catch((error) => { if (!cancelled) setMessage(error.message || 'Invoice gagal disiapkan.'); });
    return () => { cancelled = true; };
  }, [data, paidInvoice, canSharePaidInvoice]);

  // Bagikan invoice sebagai gambar 3:4 (siap dikirim ke WhatsApp pembeli).
  async function shareInvoice() {
    if (!data || sharing || (paidInvoice && !canSharePaidInvoice)) return;
    setSharing(true);
    setMessage('');
    try {
      const result = await shareInvoiceImage(invoicePayload(data), { paidWatermark: paidInvoice });
      if (result === 'downloaded') setMessage('Browser tidak mendukung berbagi file. Gambar invoice sudah diunduh.');
    } catch (error) {
      setMessage(error.message || 'Gagal membagikan invoice');
    } finally {
      setSharing(false);
    }
  }

  if (!data) return <main className="workspace"><p>{message || (paidInvoice ? 'Memuat invoice…' : 'Memuat struk…')}</p></main>;

  if (paidInvoice) return <main className="paid-invoice-page">
    <div className="receipt-share-bar no-print">
      {canSharePaidInvoice && <>
        <button type="button" onClick={shareInvoice} disabled={sharing}>
          <Share2 aria-hidden="true" size={16} /> {sharing ? 'Menyiapkan…' : 'Bagikan Invoice Lunas'}
        </button>
        <button type="button" className="secondary" disabled={!paidInvoiceImage} onClick={() => openPrintView({ selector: '.paid-invoice-paper', title: `Invoice ${data.invoice_no}` })}>Cetak invoice lunas</button>
      </>}
      {!canSharePaidInvoice && <span role="status">Invoice lunas hanya tersedia untuk transaksi selesai.</span>}
      <a className="button-link" href="/history">← Riwayat</a>
      {message && <span className="message" role="status">{message}</span>}
    </div>
    {canSharePaidInvoice && <article className="paid-invoice-paper" aria-label={`Invoice lunas ${data.invoice_no}`} style={{ width: 'min(100%, 540px)', margin: '24px auto', background: '#fff' }}>
      {paidInvoiceImage ? <img src={paidInvoiceImage} alt={`Invoice ${data.invoice_no} dengan watermark PAID / LUNAS`} style={{ display: 'block', width: '100%', height: 'auto' }} /> : <p role="status">Menyiapkan invoice lunas…</p>}
    </article>}
  </main>;

  const logoPath = data.store.invoice_logo || data.store.store_logo;
  const logo = logoPath ? api.replace('/api', '') + logoPath : '';
  const printerSize = String(data.store.printer_size || '80mm').includes('58') ? '58mm' : '80mm';
  // Baris struk disusun server (backend/src/receipt-lines.js) memakai template
  // cabang yang sama dengan aplikasi Android, jadi tampilan web = hasil cetak.
  const storeName = String(data.store.store_name || '').trim();
  // Baris nama toko dari server diganti judul HTML supaya lebarnya bisa
  // disamakan dengan logo (di kertas ukurannya mengikuti Font B printer).
  let nameLineRemoved = false;
  const lines = (Array.isArray(data.lines) ? data.lines : []).filter((line) => {
    if (!nameLineRemoved && line.text.trim() === storeName) {
      nameLineRemoved = true;
      return false;
    }
    return true;
  });

  return <main className="receipt">
    <div className="receipt-share-bar no-print">
      {(!paidInvoice || canSharePaidInvoice) && (
        <button type="button" onClick={shareInvoice} disabled={sharing}>
          <Share2 aria-hidden="true" size={16} /> {sharing ? 'Menyiapkan…' : paidInvoice ? 'Bagikan Invoice Lunas' : 'Bagikan Invoice'}
        </button>
      )}
      {paidInvoice && !canSharePaidInvoice && <span role="status">Invoice lunas hanya tersedia untuk transaksi selesai.</span>}
      <button type="button" className="secondary" onClick={() => openPrintView({ selector: '.receipt-paper', title: `Struk ${data.invoice_no}` })}>Cetak Struk</button>
      <a className="button-link" href="/history">← Riwayat</a>
      {message && <span className="message" role="status">{message}</span>}
    </div>
    <article className={`receipt-paper receipt-${printerSize} receipt-thermal`}>
      {logo && String(data.store.show_logo) !== 'false' && <img className="receipt-logo" src={logo} alt={`Logo ${data.store.store_name}`} />}
      {storeName && <h1 className="receipt-store-name" style={{ fontSize: `${storeNameFontSize(storeName)}px` }}>{storeName}</h1>}
      {lines.length ? (
        <div className="receipt-lines" role="group" aria-label={`Struk ${data.invoice_no}`}>
          {lines.map((line, index) => (
            <div
              key={`${index}-${line.text}`}
              className={line.bold ? 'receipt-line receipt-line--bold' : 'receipt-line'}
            >
              {line.text}
            </div>
          ))}
        </div>
      ) : <p className="muted">Baris struk tidak tersedia. Muat ulang halaman ini.</p>}
    </article>
    <div className="receipt-actions no-print"><button type="button" onClick={() => openPrintView({ selector: '.receipt', title: `Struk ${data.invoice_no}` })}>Cetak struk</button><a href="/history">Kembali ke transaksi</a></div>
  </main>;
}
