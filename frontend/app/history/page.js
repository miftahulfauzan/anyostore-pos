'use client';
import '../receipt/receipt.css';
import './history-page.css';
import { localDateString } from '../lib/local-date';
import { useEffect, useRef, useState } from 'react';
import AppShell from '../components/AppShell';
import { useAppSession } from '../components/AppStateProvider';
import DateRangePresets from '../components/DateRangePresets';
import { labelFor, paymentLabels, statusLabels } from '../lib/ui-labels';
import { Ban, Check, ChevronDown, Eye, FileText, Info, Printer, RotateCcw, Search, X } from 'lucide-react';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
const rp = (n) => 'Rp' + Number(n || 0).toLocaleString('id-ID');
const todayStr = () => localDateString();
const transactionDateTime = (transaction) => {
  const date = String(transaction.transaction_date || transaction.created_at || '').slice(0, 10);
  const time = transaction.created_at ? new Date(transaction.created_at).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta' }) : '';
  return `${date ? date.split('-').reverse().join('/') : '-'}${time ? `, ${time}` : ''}`;
};

export default function HistoryPage() {
  const { user, activeBranchId } = useAppSession();
  const [transactions, setTransactions] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState(null);
  const [transactionDateDraft, setTransactionDateDraft] = useState('');
  const [paymentMethodDraft, setPaymentMethodDraft] = useState('cash');
  const [splitPaymentsDraft, setSplitPaymentsDraft] = useState([]);
  const [notesDraft, setNotesDraft] = useState('');
  const [quantities, setQuantities] = useState({});
  const [cancelQuantities, setCancelQuantities] = useState({});
  const [refundMethod, setRefundMethod] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [filters, setFilters] = useState({ search: '', date_from: '', date_to: '', status: '' });
  const [preset, setPreset] = useState('today');
  const [periodOpen, setPeriodOpen] = useState(true);
  const [dateDraft, setDateDraft] = useState({ from: '', to: '' });
  const periodLabel = preset === 'custom'
    ? 'Rentang kustom'
    : ({ today: 'Hari ini', yesterday: 'Kemarin', last7: '7 hari', last30: '30 hari', thisMonth: 'Bulan ini', previousMonth: 'Bulan lalu' }[preset] || 'Hari ini');
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState('info'); // info | retur | cancel
  const [isMobile, setIsMobile] = useState(false);
  const loadSeq = useRef(0);
  const detailSeq = useRef(0);
  const detailRef = useRef(null);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth <= 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const h = () => ({});
  const canCancel = ['owner', 'manager', 'admin'].includes(user?.role);
  const canEditTransactionDate = user?.role === 'owner';
  const canEditPaymentMethod = Boolean(selected && user?.role === 'owner' && !['cancelled', 'refunded'].includes(selected.status));
  const canEditNotes = Boolean(selected && (user?.role === 'owner' || (user?.id != null && Number(selected.user_id) === Number(user.id))));

  async function load(p = page, override = null) {
    setLoading(true);
    const seq = ++loadSeq.current;
    try {
      const f = override || filters;
      const qs = new URLSearchParams({ page: String(p), limit: '20', search: f.search, date_from: f.date_from, date_to: f.date_to, status: f.status });
      if (user?.role === 'owner' && activeBranchId) qs.set('branch_id', activeBranchId);
      const r = await fetch(api + '/transactions?' + qs.toString(), { headers: h() });
      const b = await r.json();
      if (seq !== loadSeq.current) return;
      if (!r.ok) throw Error(b.message);
      setTransactions(b.data);
      setTotal(b.total || 0);
      setTotalPages(b.totalPages || 1);
      setPage(b.page || p);
    } catch (e) {
      if (seq === loadSeq.current) setMessage(e.message);
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  }

  useEffect(() => { if (!filters.date_from || !filters.date_to) setFilters((f) => ({ ...f, date_from: f.date_from || todayStr(), date_to: f.date_to || todayStr() })); }, []);

  // Filter periode: pola sama dengan dashboard (show/hide + terapkan otomatis).
  useEffect(() => {
    if (window.localStorage.getItem('pos_period_filter_open') === '0') setPeriodOpen(false);
  }, []);

  useEffect(() => {
    setDateDraft({ from: filters.date_from, to: filters.date_to });
  }, [filters.date_from, filters.date_to]);

  useEffect(() => {
    if (!dateDraft.from || !dateDraft.to || dateDraft.from > dateDraft.to) return undefined;
    if (dateDraft.from === filters.date_from && dateDraft.to === filters.date_to) return undefined;
    const timer = setTimeout(() => {
      const next = { ...filters, date_from: dateDraft.from, date_to: dateDraft.to };
      setFilters(next);
      setPage(1);
      load(1, next);
    }, 350);
    return () => clearTimeout(timer);
  }, [dateDraft, filters.date_from, filters.date_to]);

  function togglePeriod() {
    setPeriodOpen((open) => {
      window.localStorage.setItem('pos_period_filter_open', open ? '0' : '1');
      return !open;
    });
  }

  useEffect(() => {
    if (!user?.role || !activeBranchId) return;
    detailSeq.current += 1;
    setSelected(null);
    setTransactions([]);
    setTotal(0);
    setMessage('');
    load(1, { ...filters, date_from: filters.date_from || todayStr(), date_to: filters.date_to || todayStr() });
    return () => { loadSeq.current += 1; detailSeq.current += 1; };
  }, [user?.role, activeBranchId]);

  useEffect(() => {
    if (!selected || !isMobile) return undefined;
    const closeOnEscape = (event) => { if (event.key === 'Escape') setSelected(null); };
    window.addEventListener('keydown', closeOnEscape);
    detailRef.current?.focus();
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [selected, isMobile]);

  async function applyFilter() {
    setPage(1);
    await load(1);
  }

  async function inspect(transaction) {
    const seq = ++detailSeq.current;
    try {
      const qs = new URLSearchParams();
      if (user?.role === 'owner') qs.set('branch_id', String(transaction.branch_id));
      const r = await fetch(api + '/transactions/' + transaction.id + '?' + qs.toString(), { headers: h() });
      const b = await r.json();
      if (seq !== detailSeq.current) return;
      if (!r.ok) throw Error(b.message);
      setSelected(b.data);
      setTransactionDateDraft(String(b.data.transaction_date || '').slice(0, 10));
      const existingPayments = Array.isArray(b.data.payments) ? b.data.payments : [];
      const initialPaymentMethod = b.data.payment_method || (existingPayments.length > 1 ? 'split' : existingPayments[0]?.payment_method) || 'cash';
      setPaymentMethodDraft(initialPaymentMethod);
      setSplitPaymentsDraft(
        existingPayments.length > 1
          ? existingPayments.map((p) => ({
              payment_method: p.payment_method || 'cash',
              amount: String(Math.round(Number(p.amount || 0))),
            }))
          : [
              { payment_method: existingPayments[0]?.payment_method || (initialPaymentMethod !== 'split' ? initialPaymentMethod : 'cash'), amount: String(Math.round(Number(b.data.grand_total || 0))) },
              { payment_method: 'qris', amount: '0' },
            ]
      );
      setNotesDraft(b.data.notes || '');
      const maxQty = (i) => i.quantity - (i.cancelled_qty || 0) - (i.returned_qty || 0);
      setQuantities(Object.fromEntries(b.data.items.map((i) => [i.transaction_item_id, maxQty(i)])));
      setCancelQuantities(Object.fromEntries(b.data.items.map((i) => [i.transaction_item_id, 0])));
      setRefundMethod('');
      setCancelReason('');
      setActiveTab('info');
    } catch (e) { if (seq === detailSeq.current) setMessage(e.message); }
  }

  async function createReturn() {
    const seq = detailSeq.current;
    const items = selected.items.map((i) => ({ transaction_item_id: i.transaction_item_id, quantity: Number(quantities[i.transaction_item_id] || 0) })).filter((i) => i.quantity > 0);
    if (!items.length) return setMessage('Pilih minimal satu item untuk diretur.');
    try {
      setSaving(true);
      const r = await fetch(api + '/returns', { method: 'POST', headers: { ...h(), 'Content-Type': 'application/json' }, body: JSON.stringify({ transaction_id: selected.id, branch_id: selected.branch_id, items, reason: 'Retur dari riwayat transaksi', refund_method: refundMethod || null }) });
      const b = await r.json();
      if (seq !== detailSeq.current) return;
      if (!r.ok) throw Error(b.message);
      setMessage('Retur ' + b.data.return_no + ' dibuat.');
      setSelected(null);
      load();
    } catch (e) { if (seq === detailSeq.current) setMessage(e.message); } finally { setSaving(false); }
  }

  async function cancelItems() {
    const seq = detailSeq.current;
    const items = selected.items.map((i) => ({ transaction_item_id: i.transaction_item_id, qty: Number(cancelQuantities[i.transaction_item_id] || 0), reason: cancelReason })).filter((i) => i.qty > 0);
    if (!items.length) return setMessage('Pilih minimal satu item untuk dibatalkan.');
    try {
      setSaving(true);
      const r = await fetch(api + '/transactions/' + selected.id + '/cancel', { method: 'PUT', headers: { ...h(), 'Content-Type': 'application/json' }, body: JSON.stringify({ branch_id: selected.branch_id, items, reason: cancelReason }) });
      const b = await r.json();
      if (seq !== detailSeq.current) return;
      if (!r.ok) throw Error(b.message);
      setMessage('Transaksi dibatalkan. Refund: ' + rp(b.data.refund));
      setSelected(null);
      load();
    } catch (e) { if (seq === detailSeq.current) setMessage(e.message); } finally { setSaving(false); }
  }

  async function saveTransactionDate() {
    if (!selected || !transactionDateDraft) return setMessage('Pilih tanggal transaksi.');
    const seq = detailSeq.current;
    try {
      setSaving(true);
      const r = await fetch(`${api}/transactions/${selected.id}/date`, {
        method: 'PUT',
        headers: { ...h(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ branch_id: selected.branch_id, transaction_date: transactionDateDraft }),
      });
      const b = await r.json();
      if (seq !== detailSeq.current) return;
      if (!r.ok) throw Error(b.message);
      setSelected((current) => ({ ...current, transaction_date: b.data.transaction_date }));
      setMessage('Tanggal transaksi berhasil diperbarui.');
      await load(1);
    } catch (e) { if (seq === detailSeq.current) setMessage(e.message); } finally { setSaving(false); }
  }

  async function saveTransactionNotes() {
    if (!selected) return;
    const seq = detailSeq.current;
    try {
      setSaving(true);
      const r = await fetch(`${api}/transactions/${selected.id}/notes`, {
        method: 'PUT',
        headers: { ...h(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ branch_id: selected.branch_id, notes: notesDraft }),
      });
      const b = await r.json();
      if (seq !== detailSeq.current) return;
      if (!r.ok) throw Error(b.message);
      const nextNotes = b.data.notes || '';
      setSelected((current) => (current ? { ...current, notes: nextNotes } : current));
      setNotesDraft(nextNotes);
      setTransactions((current) => current.map((item) => (item.id === selected.id ? { ...item, notes: nextNotes || null } : item)));
      setMessage('Catatan transaksi berhasil diperbarui.');
    } catch (e) { if (seq === detailSeq.current) setMessage(e.message); } finally { setSaving(false); }
  }

  async function savePaymentMethod() {
    if (!selected) return;
    const grandTotal = Math.round(Number(selected.grand_total || 0));
    const payload = { branch_id: selected.branch_id };
    if (paymentMethodDraft === 'split') {
      const cleaned = splitPaymentsDraft
        .map((row) => ({ payment_method: row.payment_method, amount: Math.round(Number(row.amount || 0)) }))
        .filter((row) => row.amount > 0);
      if (cleaned.length < 2) {
        setMessage('Pembayaran gabungan minimal 2 metode dengan nominal lebih dari 0.');
        return;
      }
      const totalSplit = cleaned.reduce((sum, row) => sum + row.amount, 0);
      if (totalSplit !== grandTotal) {
        setMessage(`Total pembayaran gabungan (${rp(totalSplit)}) harus sama dengan total transaksi (${rp(grandTotal)}).`);
        return;
      }
      payload.payments = cleaned;
    } else {
      payload.payment_method = paymentMethodDraft;
    }
    const seq = detailSeq.current;
    try {
      setSaving(true);
      const r = await fetch(`${api}/transactions/${selected.id}/payment-method`, {
        method: 'PUT',
        headers: { ...h(), 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const b = await r.json();
      if (seq !== detailSeq.current) return;
      if (!r.ok) throw Error(b.message);
      setSelected((current) => (current ? {
        ...current,
        payment_method: b.data.payment_method,
        amount_paid: b.data.amount_paid,
        change: b.data.change,
        payments: b.data.payments,
      } : current));
      setTransactions((current) => current.map((item) => (item.id === selected.id ? { ...item, payment_method: b.data.payment_method } : item)));
      setMessage('Metode pembayaran berhasil diperbarui.');
    } catch (e) { if (seq === detailSeq.current) setMessage(e.message); } finally { setSaving(false); }
  }

  return (
    <AppShell title="Riwayat Transaksi" eyebrow="PENJUALAN" actions={<><a className="button-link" href="/closing">Cetak Penutupan</a><a className="button-link is-primary" href="/pos">Buka Kasir</a></>}>
      <div style={{ display: 'grid', gridTemplateColumns: selected && !isMobile ? '1.1fr .9fr' : '1fr', gap: '1rem', alignItems: 'start' }}>
        {/* LEFT LIST */}
        <div style={{ display: 'grid', gap: '1rem' }}>
          <section className="panel">
            <div className="section-heading">
              <div><h2>Cari Transaksi</h2><p>Invoice, kasir, pelanggan, atau rentang tanggal</p></div>
              <span className="tag">{total} trx</span>
            </div>
            <div className="history-filter">
              <div className="history-filter-row">
                <label className="history-search-label">Cari transaksi<input placeholder="Invoice, kasir, atau pelanggan" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); applyFilter(); } }} /></label>
                <label className="history-status-label">Status
                  <select value={filters.status} onChange={(e) => { const next = { ...filters, status: e.target.value }; setFilters(next); setPage(1); load(1, next); }}>
                    <option value="">Semua</option>
                    <option value="completed">Selesai</option>
                    <option value="partially_cancelled">Sebagian batal</option>
                    <option value="cancelled">Batal</option>
                    <option value="partially_refunded">Retur sebagian</option>
                    <option value="refunded">Retur penuh</option>
                  </select>
                </label>
                <button type="button" onClick={applyFilter} disabled={loading}><Search aria-hidden="true" size={15} />{loading ? 'Memuat…' : 'Cari'}</button>
              </div>
              <div className={`period-filter${periodOpen ? '' : ' period-filter-collapsed'}`}>
                <button type="button" className="period-filter-toggle period-filter-toggle-compact" onClick={togglePeriod} aria-expanded={periodOpen}>
                  <span className="period-filter-label">Periode</span>
                  <strong className="period-filter-value">{periodLabel}</strong>
                  <span className="period-filter-range">
                    {String(filters.date_from || '').split('-').reverse().join('/') || '-'} – {String(filters.date_to || '').split('-').reverse().join('/') || '-'}
                  </span>
                  <ChevronDown aria-hidden="true" size={16} className={periodOpen ? 'chevron-open' : ''} />
                </button>
                {periodOpen ? (
                  <div className="period-filter-body">
                    <DateRangePresets active={preset} onPick={(key, range) => {
                      setPreset(key);
                      if (range) {
                        const next = { ...filters, date_from: range.start, date_to: range.end };
                        setFilters(next);
                        setDateDraft({ from: range.start, to: range.end });
                        setPage(1);
                        load(1, next);
                      }
                    }} label="Pilih periode transaksi" />
                    <div className="dashboard-report-date-filter">
                      <label>Dari<input type="date" value={dateDraft.from} onChange={(e) => { setPreset('custom'); setDateDraft((current) => ({ ...current, from: e.target.value })); }} /></label>
                      <span aria-hidden="true">s/d</span>
                      <label>Sampai<input type="date" value={dateDraft.to} onChange={(e) => { setPreset('custom'); setDateDraft((current) => ({ ...current, to: e.target.value })); }} /></label>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
            {message && <p className={`message ${message.toLowerCase().includes('berhasil') || message.toLowerCase().includes('retur') ? 'success' : ''}`}>{message}</p>}
          </section>

          <section className="panel">
            <div className="product-list" role="list">
              {transactions.map((t) => (
                <article
                  key={t.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => inspect(t)}
                  onKeyDown={(e) => { if ((e.key === 'Enter' && !e.isComposing) || e.key === ' ') { e.preventDefault(); inspect(t); } }}
                  className={`history-list-item${selected?.id === t.id ? ' is-selected' : ''}`}
                >
                  <div>
                    <strong style={{ fontSize: 'var(--fs-md)' }}>{t.invoice_no}{t.source_system === 'olsera' ? <small className="muted"> · Olsera</small> : null}</strong>
                    <span>{t.cashier} {t.customer ? `• ${t.customer} (${t.customer_tier})` : ''} • {transactionDateTime(t)}</span>
                    {t.notes ? <span style={{ display: 'block', marginTop: 2, color: 'var(--muted-foreground)', fontSize: 'var(--fs-xs)' }}>Catatan: {t.notes}</span> : null}
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <strong>{rp(t.grand_total)}</strong>
                    <span><span className={'status ' + (t.status === 'completed' ? 'paid' : t.status === 'cancelled' ? 'pending' : 'approved')}>{labelFor(statusLabels, t.status)}</span> • {labelFor(paymentLabels, t.payment_method)}</span>
                  </div>
                </article>
              ))}
              {!transactions.length && !loading && <p className="muted">Belum ada transaksi.</p>}
              {loading && <p className="muted">Memuat…</p>}
            </div>
            {totalPages > 1 && (
              <div style={{ display: 'flex', gap: '.5rem', justifyContent: 'center', marginTop: '1rem' }}>
                <button type="button" disabled={page <= 1} onClick={() => load(page - 1)} className="small secondary">Sebelumnya</button>
                <span className="muted" style={{ alignSelf: 'center', fontSize: 'var(--fs-sm)' }}>Hal {page} / {totalPages}</span>
                <button type="button" disabled={page >= totalPages} onClick={() => load(page + 1)} className="small secondary">Berikutnya</button>
              </div>
            )}
          </section>
        </div>

        {/* RIGHT DETAIL — desktop sidebar / mobile full-screen modal */}
        {selected && (
          <div onClick={isMobile ? () => setSelected(null) : undefined} style={isMobile ? { position: 'fixed', inset: 0, background: 'rgba(15,23,42,.55)', zIndex: 100, overflow: 'auto', padding: 'max(12px, env(safe-area-inset-top)) 12px max(12px, env(safe-area-inset-bottom))', WebkitOverflowScrolling: 'touch' } : { position: 'sticky', top: '1rem', display: 'grid', gap: '1rem' }}>
            <div ref={detailRef} tabIndex={-1} role={isMobile ? 'dialog' : undefined} aria-modal={isMobile ? 'true' : undefined} aria-labelledby={isMobile ? 'transaction-detail-title' : undefined} onClick={(e) => e.stopPropagation()} style={isMobile ? { maxWidth: 720, margin: '0 auto', display: 'grid', gap: '1rem' } : { display: 'grid', gap: '1rem' }}>
              <section className="panel history-detail-panel">
                <div className="section-heading history-detail-head">
                  <div style={{ minWidth: 0 }}>
                    <h2 id={isMobile ? 'transaction-detail-title' : undefined} style={{ fontSize: '1.05rem', margin: 0 }}>{selected.invoice_no}</h2>
                    <p style={{ margin: '2px 0 0', fontSize: 'var(--fs-xs)' }}>{transactionDateTime(selected)} • {labelFor(paymentLabels, selected.payment_method)} • {rp(selected.grand_total)}{Number(selected.cancelled_amount || 0) + Number(selected.refunded_amount || 0) > 0 ? ` • refund ${rp(Number(selected.cancelled_amount || 0) + Number(selected.refunded_amount || 0))}` : ''}</p>
                  </div>
                  <button type="button" className="history-detail-close" data-dialog-close onClick={() => setSelected(null)} aria-label="Tutup">
                    <X size={18} aria-hidden="true" />
                  </button>
                </div>

              <div className="history-detail-tabs">
                <button type="button" className={activeTab === 'info' ? 'small' : 'small secondary'} onClick={() => setActiveTab('info')}><Info size={14} aria-hidden="true" /><span>Info</span></button>
                {selected.source_system !== 'olsera' && <button type="button" className={activeTab === 'retur' ? 'small' : 'small secondary'} onClick={() => setActiveTab('retur')}><RotateCcw size={14} aria-hidden="true" /><span>Retur</span></button>}
                {canCancel && selected.source_system !== 'olsera' && (
                  <button
                    type="button"
                    className={activeTab === 'cancel' ? 'small' : 'small secondary'}
                    onClick={() => setActiveTab('cancel')}
                    style={activeTab === 'cancel' ? { background: '#b42318', color: '#fff', borderColor: '#b42318' } : { color: '#b42318', borderColor: '#fca5a5' }}
                  ><Ban size={14} aria-hidden="true" /><span>Batal</span></button>
                )}
              </div>

              <div className="history-detail-content">
                {activeTab === 'info' && (
                  <div className="history-info-content">
                    <div className={`history-action-strip history-secondary-actions${selected.status === 'completed' ? ' has-invoice' : ''}`}>
                      <a
                        className="button-link history-action-link history-action-primary"
                        href={'/receipt/' + selected.id + '?print=1'}
                        target="_blank"
                        rel="noopener noreferrer"
                      ><Printer size={14} aria-hidden="true" /><span>Struk</span></a>
                      {selected.status === 'completed' && (
                        <a className="button-link secondary history-action-link" href={`/receipt/${selected.id}?invoice=paid`} target="_blank" rel="noopener noreferrer">
                          <FileText size={14} aria-hidden="true" /><span>Invoice</span>
                        </a>
                      )}
                      <a
                        href={'/receipt/' + selected.id}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="button-link secondary history-action-link history-action-details"
                      ><Eye size={14} aria-hidden="true" /><span>Rincian</span></a>
                    </div>
                    {selected.source_system === 'olsera' || selected.status !== 'completed' ? (
                      <p className="muted history-notice">{selected.source_system === 'olsera' ? `Riwayat impor Olsera · nomor sumber ${selected.source_order_no || selected.offline_invoice_no || '-'}. Retur stok dan pembatalan dinonaktifkan untuk data lama.` : ''} {selected.status !== 'completed' ? `Status: ${labelFor(statusLabels, selected.status)}. Alasan: ${selected.cancel_reason || '-'}` : ''}</p>
                    ) : null}
                    <div className="history-card history-items-card">
                      <div className="history-card-head">
                        <strong>Item transaksi</strong>
                        <span className="muted">{selected.items.length} item</span>
                      </div>
                      <div className="history-items-list">
                        {selected.items.map((it) => (
                          <div key={it.transaction_item_id} className="history-item-row">
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <strong style={{ fontSize: 'var(--fs-md)' }}>{it.product_name}</strong>
                              <p style={{ margin: '2px 0 0', fontSize: 'var(--fs-xs)', color: 'var(--muted-foreground)' }}>{it.product_sku} {it.variant_detail ? `· ${it.variant_detail}` : ''}{Number(it.cancelled_qty || 0) > 0 ? ` · batal ${it.cancelled_qty}` : ''}{Number(it.returned_qty || 0) > 0 ? ` · retur ${it.returned_qty}` : ''}</p>
                            </div>
                            <div style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                              <div style={{ fontSize: 'var(--fs-md)', fontWeight: 600 }}>×{it.quantity}</div>
                              <div style={{ fontSize: 'var(--fs-sm)', color: 'var(--muted-foreground)' }}>{rp(it.price)}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                    {(canEditPaymentMethod || (Array.isArray(selected.payments) && selected.payments.length > 0)) && (
                      <div className="history-card">
                        <div className="history-card-head">
                          <strong>Metode pembayaran</strong>
                          <span className="tag">{labelFor(paymentLabels, selected.payment_method)}</span>
                        </div>
                        {Array.isArray(selected.payments) && selected.payments.length > 1 && (
                          <p className="muted" style={{ margin: 0, fontSize: 'var(--fs-xs)' }}>
                            Rincian: {selected.payments.map((p) => `${labelFor(paymentLabels, p.payment_method)} ${rp(p.amount)}`).join(' · ')}
                          </p>
                        )}
                        {canEditPaymentMethod && (() => {
                          const currentPayments = Array.isArray(selected.payments) ? selected.payments : [];
                          const isSplit = paymentMethodDraft === 'split';
                          const splitChanged = isSplit && (
                            selected.payment_method !== 'split'
                            || splitPaymentsDraft.length !== currentPayments.length
                            || splitPaymentsDraft.some((row, idx) => row.payment_method !== currentPayments[idx]?.payment_method || Math.round(Number(row.amount || 0)) !== Math.round(Number(currentPayments[idx]?.amount || 0)))
                          );
                          const singleChanged = !isSplit && paymentMethodDraft !== selected.payment_method;
                          const canSavePayment = !saving && (isSplit ? splitChanged : singleChanged);
                          const splitSum = splitPaymentsDraft.reduce((sum, row) => sum + Math.round(Number(row.amount || 0)), 0);
                          const grandTotal = Math.round(Number(selected.grand_total || 0));
                          return (
                            <>
                              <div className={isSplit ? 'history-split-controls' : 'history-inline-edit'}>
                                <label htmlFor="history-payment-method">
                                  Ubah metode
                                  <select
                                    id="history-payment-method"
                                    value={paymentMethodDraft}
                                    onChange={(e) => setPaymentMethodDraft(e.target.value)}
                                    disabled={saving}
                                  >
                                    <option value="cash">Tunai</option>
                                    <option value="qris">QRIS</option>
                                    <option value="debit">Debit</option>
                                    <option value="transfer">Transfer</option>
                                    <option value="split">Gabungan</option>
                                  </select>
                                </label>
                                {!isSplit && (
                                  <button type="button" className="small" onClick={savePaymentMethod} disabled={!canSavePayment}>
                                    <Check size={14} aria-hidden="true" /><span>{saving ? 'Menyimpan…' : 'Simpan metode'}</span>
                                  </button>
                                )}
                              </div>
                              {isSplit && (
                                <div className="history-split-list">
                                  {splitPaymentsDraft.map((row, index) => (
                                    <div key={index} className="history-split-row">
                                      <select
                                        aria-label={`Metode pembayaran ${index + 1}`}
                                        value={row.payment_method}
                                        disabled={saving}
                                        onChange={(e) => setSplitPaymentsDraft((prev) => prev.map((item, i) => (i === index ? { ...item, payment_method: e.target.value } : item)))}
                                      >
                                        <option value="cash">Tunai</option>
                                        <option value="qris">QRIS</option>
                                        <option value="debit">Debit</option>
                                        <option value="transfer">Transfer</option>
                                      </select>
                                      <input
                                        type="number"
                                        min="0"
                                        aria-label={`Nominal pembayaran ${index + 1}`}
                                        value={row.amount}
                                        disabled={saving}
                                        onChange={(e) => setSplitPaymentsDraft((prev) => prev.map((item, i) => (i === index ? { ...item, amount: e.target.value } : item)))}
                                      />
                                      {splitPaymentsDraft.length > 2 && (
                                        <button
                                          type="button"
                                          className="small secondary"
                                          disabled={saving}
                                          onClick={() => setSplitPaymentsDraft((prev) => prev.filter((_, i) => i !== index))}
                                          aria-label="Hapus baris pembayaran"
                                        >×</button>
                                      )}
                                    </div>
                                  ))}
                                  <div className="history-card-footer">
                                    <button
                                      type="button"
                                      className="small secondary"
                                      disabled={saving}
                                      onClick={() => setSplitPaymentsDraft((prev) => [...prev, { payment_method: 'transfer', amount: String(Math.max(0, grandTotal - splitSum)) }])}
                                    >+ Tambah metode</button>
                                    <span className="muted" style={{ fontSize: 'var(--fs-xs)', color: splitSum === grandTotal ? undefined : '#b42318' }}>
                                      {rp(splitSum)} / {rp(grandTotal)}
                                    </span>
                                    <button type="button" className="small" onClick={savePaymentMethod} disabled={!canSavePayment || splitSum !== grandTotal}>
                                      <Check size={14} aria-hidden="true" /><span>{saving ? 'Menyimpan…' : 'Simpan metode'}</span>
                                    </button>
                                  </div>
                                </div>
                              )}
                              <small className="muted">Perubahan metode pembayaran tercatat di log aktivitas.</small>
                            </>
                          );
                        })()}
                      </div>
                    )}
                    {canEditTransactionDate && (
                      <div className="history-card">
                        <div className="history-inline-edit">
                          <label>Tanggal transaksi<input type="date" value={transactionDateDraft} max={todayStr()} onChange={(event) => setTransactionDateDraft(event.target.value)} disabled={saving} /></label>
                          <button type="button" className="small" onClick={saveTransactionDate} disabled={saving || !transactionDateDraft || transactionDateDraft === selected.transaction_date}><Check size={14} aria-hidden="true" /><span>{saving ? 'Menyimpan…' : 'Simpan'}</span></button>
                        </div>
                        <small className="muted">Waktu pencatatan dan nomor invoice tetap. Perubahan tercatat di log aktivitas.</small>
                      </div>
                    )}
                    {canEditNotes ? (
                      <div className="history-card">
                        <label htmlFor="history-transaction-notes">
                          Catatan transaksi
                          <textarea
                            id="history-transaction-notes"
                            rows={2}
                            value={notesDraft}
                            onChange={(event) => setNotesDraft(event.target.value)}
                            placeholder="Tambahkan catatan transaksi (opsional)"
                            disabled={saving}
                          />
                        </label>
                        <div className="history-card-footer">
                          <small className="muted">Perubahan catatan tercatat di log aktivitas.</small>
                          <button
                            type="button"
                            className="small"
                            onClick={saveTransactionNotes}
                            disabled={saving || notesDraft.trim() === (selected.notes || '').trim()}
                          >
                            <Check size={14} aria-hidden="true" /><span>{saving ? 'Menyimpan…' : 'Simpan catatan'}</span>
                          </button>
                        </div>
                      </div>
                    ) : selected.notes ? (
                      <div className="history-card">
                        <strong style={{ fontSize: 'var(--fs-sm)' }}>Catatan transaksi</strong>
                        <p style={{ margin: 0, whiteSpace: 'pre-wrap', fontSize: 'var(--fs-sm)' }}>{selected.notes}</p>
                      </div>
                    ) : null}
                  </div>
                )}
                {activeTab === 'retur' && selected.source_system !== 'olsera' && (
                  <div style={{ display: 'grid', gap: '.6rem' }}>
                    <p className="muted" style={{ margin: 0, fontSize: 'var(--fs-sm)' }}>Pilih qty yang mau diretur. Stok akan kembali setelah approve.</p>
                    {selected.items.map((item) => {
                      const remaining = item.quantity - (item.cancelled_qty || 0) - (item.returned_qty || 0);
                      const qty = quantities[item.transaction_item_id] ?? 0;
                      return (
                        <div key={item.transaction_item_id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 8, background: qty > 0 ? 'var(--accent)' : undefined }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <strong style={{ fontSize: 'var(--fs-md)' }}>{item.product_name}</strong>
                            <p style={{ margin: '2px 0 0', fontSize: 'var(--fs-xs)', color: 'var(--muted-foreground)' }}>sisa {remaining}/{item.quantity} · Rp{Number(item.price || 0).toLocaleString('id-ID')}</p>
                          </div>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            <button type="button" className="icon-action" onClick={() => setQuantities({ ...quantities, [item.transaction_item_id]: Math.max(0, qty - 1) })} disabled={qty <= 0} style={{ width: 32, height: 32, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', fontWeight: 700, cursor: qty <= 0 ? 'default' : 'pointer', opacity: qty <= 0 ? .4 : 1 }}>−</button>
                            <input type="number" min="0" max={remaining} value={qty} aria-label={`Jumlah retur ${item.product_name}`} onChange={(e) => setQuantities({ ...quantities, [item.transaction_item_id]: Math.min(remaining, Math.max(0, Number(e.target.value))) })} style={{ width: 48, height: 36, textAlign: 'center', borderRadius: 6, border: '1px solid var(--border)', fontWeight: 700, fontSize: 14 }} />
                            <button type="button" className="icon-action" onClick={() => setQuantities({ ...quantities, [item.transaction_item_id]: Math.min(remaining, qty + 1) })} disabled={qty >= remaining} style={{ width: 32, height: 32, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', fontWeight: 700, cursor: qty >= remaining ? 'default' : 'pointer', opacity: qty >= remaining ? .4 : 1 }}>+</button>
                          </div>
                        </div>
                      );
                    })}
                    <label>Metode refund
                      <select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}>
                        <option value="">Sesuai metode pembayaran asli</option>
                        <option value="cash">Kas</option>
                        <option value="qris">QRIS</option>
                        <option value="transfer">Transfer</option>
                        <option value="debit">Debit</option>
                      </select>
                    </label>
                    <button type="button" disabled={saving} onClick={createReturn} style={{ minHeight: 44 }}><RotateCcw aria-hidden="true" size={15} />{saving ? '…' : 'Buat retur'}</button>
                  </div>
                )}
                {activeTab === 'cancel' && canCancel && selected.source_system !== 'olsera' && (
                  <div style={{ display: 'grid', gap: '.6rem' }}>
                    {selected.status === 'cancelled' ? <p className="message">Transaksi sudah batal total.</p> : <>
                      <p className="muted" style={{ margin: 0, fontSize: 'var(--fs-sm)' }}>Batalkan sebagian atau semua item. Refund dihitung otomatis.</p>
                      {selected.items.map((item) => {
                        const remaining = item.quantity - (item.cancelled_qty || 0) - (item.returned_qty || 0);
                        if (remaining <= 0) return null;
                        const qty = cancelQuantities[item.transaction_item_id] ?? 0;
                        return (
                          <div key={item.transaction_item_id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 8, background: qty > 0 ? 'rgba(220, 38, 38, 0.12)' : undefined }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <strong style={{ fontSize: 'var(--fs-md)' }}>{item.product_name}</strong>
                              <p style={{ margin: '2px 0 0', fontSize: 'var(--fs-xs)', color: 'var(--muted-foreground)' }}>sisa {remaining} · Rp{Number(item.price || 0).toLocaleString('id-ID')}</p>
                            </div>
                            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                              <button type="button" className="icon-action" onClick={() => setCancelQuantities({ ...cancelQuantities, [item.transaction_item_id]: Math.max(0, qty - 1) })} disabled={qty <= 0} style={{ width: 32, height: 32, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', fontWeight: 700, cursor: qty <= 0 ? 'default' : 'pointer', opacity: qty <= 0 ? .4 : 1 }}>−</button>
                              <input type="number" min="0" max={remaining} value={qty} aria-label={`Jumlah pembatalan ${item.product_name}`} onChange={(e) => setCancelQuantities({ ...cancelQuantities, [item.transaction_item_id]: Math.min(remaining, Math.max(0, Number(e.target.value))) })} style={{ width: 48, height: 36, textAlign: 'center', borderRadius: 6, border: '1px solid var(--border)', fontWeight: 700, fontSize: 14 }} />
                              <button type="button" className="icon-action" onClick={() => setCancelQuantities({ ...cancelQuantities, [item.transaction_item_id]: Math.min(remaining, qty + 1) })} disabled={qty >= remaining} style={{ width: 32, height: 32, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--foreground)', fontWeight: 700, cursor: qty >= remaining ? 'default' : 'pointer', opacity: qty >= remaining ? .4 : 1 }}>+</button>
                            </div>
                          </div>
                        );
                      })}
                      <label style={{ fontSize: 'var(--fs-md)' }}>Alasan batal<input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Opsional, misalnya salah input" style={{ marginTop: 4 }} /></label>
                      <button type="button" className="secondary" disabled={saving} onClick={cancelItems} style={{ minHeight: 44 }}><Ban aria-hidden="true" size={15} />{saving ? '…' : 'Batalkan item'}</button>
                    </>}
                  </div>
                )}
              </div>
            </section>
          </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
