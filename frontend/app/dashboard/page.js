'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowUpRight, ChevronDown, Store } from 'lucide-react';
import AppShell from '../components/AppShell';
import { useAppSession } from '../components/AppStateProvider';
import { createRequestSequence } from '../components/app-state.cjs';
import WarehouseDashboard from './WarehouseDashboard';
import OlseraDashboardSections from './OlseraDashboardSections';
import useDashboardRefresh from './useDashboardRefresh';
import { getWarehousePeriodRange, WAREHOUSE_PERIOD_OPTIONS } from './warehouse-periods.mjs';
import { labelFor, paymentLabels } from '../lib/ui-labels';

const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
const rupiah = (value) => 'Rp' + Number(value || 0).toLocaleString('id-ID');
const fullDate = (value) => { const [year, month, day] = String(value || '').split('-'); return year ? `${day}/${month}/${year}` : '-'; };
const transactionDateTime = (transaction) => `${fullDate(transaction.transaction_date)}${transaction.created_at ? `, ${new Date(transaction.created_at).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta' })}` : ''}`;
const DASHBOARD_REQUEST_PATHS = new Set(['/dashboard', '/reports/overview', '/reports/daily-closing']);
const requestPath = (url) => {
  try {
    return new URL(String(url), window.location.origin).pathname.replace(/^\/api/, '');
  } catch {
    return '';
  }
};

export default function DashboardPage() {
  const router = useRouter();
  const { user, resolved, activeBranchId } = useAppSession();
  const [data, setData] = useState(null);
  const [reportData, setReportData] = useState(null);
  const [message, setMessage] = useState('');
  const [range, setRange] = useState({ start: '', end: '' });
  const [draftStart, setDraftStart] = useState('');
  const [draftEnd, setDraftEnd] = useState('');
  const dashboardLoadSequence = useRef(createRequestSequence());
  const refreshVersion = useDashboardRefresh(user?.role === 'gudang');
  const [selectedPeriod, setSelectedPeriod] = useState('today');
  const [periodOpen, setPeriodOpen] = useState(true);
  const [retryVersion, setRetryVersion] = useState(0);

  useEffect(() => {
    const initialRange = getWarehousePeriodRange('today');
    setRange(initialRange);
    setDraftStart(initialRange.start);
    setDraftEnd(initialRange.end);
  }, []);

  useEffect(() => {
    if (window.localStorage.getItem('pos_period_filter_open') === '0') setPeriodOpen(false);
  }, []);

  useEffect(() => {
    const onRequestError = (event) => {
      const detail = event.detail || {};
      const status = Number(detail.status);
      if (status < 400 || !DASHBOARD_REQUEST_PATHS.has(requestPath(detail.url))) return;
      dashboardLoadSequence.current.next();
      setData(null);
      setReportData(null);
      setMessage(detail.message || 'Dasbor tidak dapat dimuat karena akses ditolak.');
    };
    window.addEventListener('pos:request-error', onRequestError);
    return () => window.removeEventListener('pos:request-error', onRequestError);
  }, []);

  function togglePeriod() {
    setPeriodOpen((open) => {
      window.localStorage.setItem('pos_period_filter_open', open ? '0' : '1');
      return !open;
    });
  }

  // Tanggal diketik → terapkan otomatis setelah jeda singkat (tanpa tombol).
  useEffect(() => {
    if (!draftStart || !draftEnd || draftStart > draftEnd) return undefined;
    if (draftStart === range.start && draftEnd === range.end) return undefined;
    const timer = setTimeout(() => {
      setSelectedPeriod('custom');
      setRange({ start: draftStart, end: draftEnd });
    }, 350);
    return () => clearTimeout(timer);
  }, [draftStart, draftEnd, range.start, range.end]);

  const activePeriodLabel = selectedPeriod === 'custom'
    ? 'Rentang kustom'
    : (WAREHOUSE_PERIOD_OPTIONS.find((option) => option.key === selectedPeriod)?.label || 'Hari ini');

  useEffect(() => { setData(null); setReportData(null); }, [range, activeBranchId, user?.role]);

  const applyPeriod = (period) => {
    const nextRange = getWarehousePeriodRange(period);
    setSelectedPeriod(period);
    setRange(nextRange);
    setDraftStart(nextRange.start);
    setDraftEnd(nextRange.end);
  };

  useEffect(() => {
    if (!range.start || !range.end || !resolved) return undefined;
    const requestId = dashboardLoadSequence.current.next();
    setMessage('');
    async function loadDashboard() {
      const query = new URLSearchParams({ start: range.start, end: range.end });
      if (user?.role === 'owner' && activeBranchId && activeBranchId !== 'all') query.set('branch_id', activeBranchId);
      const dashboardQuery = new URLSearchParams(query);
      dashboardQuery.set('selected_only', '1');
      const fetchWithRefresh = async (path) => {
        let response = await fetch(apiUrl + path, { cache: 'no-store' });
        if (response.status !== 401) return response;
        const refreshResponse = await fetch(apiUrl + '/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
        if (refreshResponse.ok) {
          response = await fetch(apiUrl + path, { cache: 'no-store' });
        }
        return response;
      };
      const dashboardResponse = await fetchWithRefresh('/dashboard?' + dashboardQuery);
      const dashboardBody = await dashboardResponse.json();
      if (!dashboardResponse.ok) throw new Error(dashboardBody.message);
      if (!['owner', 'manager', 'admin'].includes(user?.role)) return { data: dashboardBody.data, report: null };
      const reportResponse = await fetchWithRefresh('/reports/overview?' + query);
      const reportBody = await reportResponse.json();
      if (!reportResponse.ok) throw new Error(reportBody.message);
      return { data: dashboardBody.data, report: reportBody.data };
    }
    loadDashboard()
      .then(async ({ data: dashboardData, report }) => {
        if (!dashboardLoadSequence.current.isCurrent(requestId)) return;
        setData(dashboardData);
        setReportData(report);
      })
      .catch((error) => {
        if (!dashboardLoadSequence.current.isCurrent(requestId)) return;
        setData(null);
        setReportData(null);
        if (/token|401/i.test(error.message || '')) {
          localStorage.removeItem('pos_access_token');
          localStorage.removeItem('pos_refresh_token');
          router.replace('/');
          return;
        }
        setMessage(error.message || 'Dasbor tidak dapat dimuat');
      });
    return () => { dashboardLoadSequence.current.next(); };
  }, [range, activeBranchId, user?.role, resolved, refreshVersion, retryVersion]);

  const role = user?.role || null;
  const isGudang = role === 'gudang';
  const selectedRecent = data?.selected_recent_transactions || data?.recent_transactions || [];
  const selectedStores = data?.selected_stores || data?.stores || [];
  const selectedPeriodRange = data?.selected_period || range;

  return <AppShell title="Dasbor" eyebrow={isGudang ? 'RINGKASAN GUDANG' : 'RINGKASAN TOKO'} actions={isGudang ? <><Link className="button-link" href="/inventory">Kelola Stok</Link><a className="button-link" href="/" target="_blank" rel="noopener noreferrer">Landing Page</a></> : <><a className="button-link" href="/" target="_blank" rel="noopener noreferrer">Landing Page</a><Link className="button-link" href="/closing">Cetak Penutupan</Link><Link className="button-link is-primary" href="/pos">Buka Kasir <ArrowUpRight aria-hidden="true" size={15} /></Link></>}>
    {message ? (
      <section className="panel dashboard-load-error" role="alert">
        <p>{message}</p>
        <button type="button" className="button-secondary" onClick={() => {
          setMessage('');
          setData(null);
          setReportData(null);
          setRetryVersion((version) => version + 1);
        }}>Coba lagi</button>
      </section>
    ) : !data ? <section className="panel"><p>Memuat ringkasan toko…</p></section> : isGudang ? (
      <>
        <section className="warehouse-dashboard-toolbar period-toolbar-compact">
          <div className="warehouse-dashboard-range-controls">
            <button type="button" className="period-filter-toggle period-filter-toggle-compact" onClick={togglePeriod} aria-expanded={periodOpen}>
              <span className="period-filter-label">Periode</span>
              <strong className="period-filter-value">{activePeriodLabel}</strong>
              <span className="period-filter-range">{fullDate(range.start)} – {fullDate(range.end)}</span>
              <ChevronDown aria-hidden="true" size={16} className={periodOpen ? 'chevron-open' : ''} />
            </button>
            {periodOpen ? (
              <div className="period-filter-body">
                <div className="warehouse-dashboard-periods" role="group" aria-label="Pilih periode dashboard gudang">
                  {WAREHOUSE_PERIOD_OPTIONS.map(({ key, label }) => (
                    <button
                      type="button"
                      key={key}
                      className="period-chip"
                      aria-pressed={selectedPeriod === key}
                      onClick={() => applyPeriod(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="warehouse-date-filter">
                  <label>Dari<input type="date" value={draftStart} onChange={(event) => setDraftStart(event.target.value)} /></label>
                  <span>s/d</span>
                  <label>Sampai<input type="date" value={draftEnd} onChange={(event) => setDraftEnd(event.target.value)} /></label>
                </div>
              </div>
            ) : null}
          </div>
        </section>
        <WarehouseDashboard data={data} start={range.start} end={range.end} canMutateStock={isGudang} />
      </>
    ) : role === 'kasir' ? <>
      <OlseraDashboardSections reportData={null} fallbackData={data} activeBranchId={activeBranchId} period={range} role={role} />
      <section className="panel dashboard-recent"><div className="section-heading dashboard-panel-head"><div className="section-head-main"><span className="section-accent" aria-hidden="true" /><h2>Transaksi terbaru</h2></div><Link href="/history">Lihat semua</Link></div><div className="data-list dashboard-recent-list">{selectedRecent.length ? selectedRecent.map((tx) => <article className="dashboard-recent-item" key={tx.id}><div className="dashboard-recent-item__main"><strong>{tx.invoice_no}</strong><span className="dashboard-recent-item__meta">{tx.cashier} · {transactionDateTime(tx)}</span></div><div className="dashboard-recent-item__amount"><strong>{rupiah(tx.grand_total)}</strong><span className="tag">{labelFor(paymentLabels, tx.payment_method)}</span></div></article>) : <p>Belum ada transaksi.</p>}</div></section>
    </> : <>
      {role === 'owner' && activeBranchId === 'all' && <p className="dashboard-note"><Store aria-hidden="true" size={15} /> Menampilkan gabungan seluruh toko/gudang.</p>}
      <section className="dashboard-report-toolbar period-toolbar-compact">
        <div className="dashboard-report-range-controls">
          <button type="button" className="period-filter-toggle period-filter-toggle-compact" onClick={togglePeriod} aria-expanded={periodOpen}>
            <span className="period-filter-label">Periode</span>
            <strong className="period-filter-value">{activePeriodLabel}</strong>
            <span className="period-filter-range">{fullDate(range.start)} – {fullDate(range.end)}</span>
            <ChevronDown aria-hidden="true" size={16} className={periodOpen ? 'chevron-open' : ''} />
          </button>
          {periodOpen ? (
            <div className="period-filter-body">
              <div className="dashboard-report-periods" role="group" aria-label="Pilih periode dashboard penjualan">
                {WAREHOUSE_PERIOD_OPTIONS.map(({ key, label }) => (
                  <button type="button" key={key} className="period-chip" aria-pressed={selectedPeriod === key} onClick={() => applyPeriod(key)}>{label}</button>
                ))}
              </div>
              <div className="dashboard-report-date-filter">
                <label>Dari<input type="date" value={draftStart} onChange={(event) => setDraftStart(event.target.value)} /></label>
                <span>s/d</span>
                <label>Sampai<input type="date" value={draftEnd} onChange={(event) => setDraftEnd(event.target.value)} /></label>
              </div>
            </div>
          ) : null}
        </div>
      </section>
          <OlseraDashboardSections reportData={reportData} fallbackData={role === 'kasir' ? data : null} activeBranchId={activeBranchId} period={range} role={role} />
          {role === 'owner' && activeBranchId === 'all' && selectedStores.length > 1 && <section className="panel store-summary"><div className="section-heading dashboard-panel-head"><div className="section-head-main"><span className="section-accent dashboard-accent-purple" aria-hidden="true" /><h2>Ringkasan semua toko</h2></div><span className="section-head-meta"><strong>{selectedStores.length}</strong><small> toko</small></span></div><div className="store-summary-grid">{selectedStores.map((store) => <article key={store.id}><header><div><strong>{store.name}</strong><span>{store.address || 'Alamat belum diatur'}</span></div><b>{store.products} produk</b></header><dl><div><dt>Penjualan periode</dt><dd>{rupiah(store.selected_sales)}</dd></div><div><dt>Transaksi periode</dt><dd>{store.selected_transactions || 0}</dd></div><div><dt>Pengeluaran periode</dt><dd>{rupiah(store.selected_expenses)}</dd></div></dl></article>)}</div></section>}
              <section className="panel dashboard-recent"><div className="section-heading dashboard-panel-head"><div className="section-head-main"><span className="section-accent" aria-hidden="true" /><h2>Transaksi terbaru</h2></div><Link href="/history">Lihat semua</Link></div><div className="data-list dashboard-recent-list">{selectedRecent.length ? selectedRecent.map((tx) => <article className="dashboard-recent-item" key={tx.id}><div className="dashboard-recent-item__main"><strong>{tx.invoice_no}</strong><span className="dashboard-recent-item__meta">{tx.cashier}{data.owner_summary ? ' · ' + tx.branch_name : ''} · {transactionDateTime(tx)}</span></div><div className="dashboard-recent-item__amount"><strong>{rupiah(tx.grand_total)}</strong><span className="tag">{labelFor(paymentLabels, tx.payment_method)}</span></div></article>) : <p>Belum ada transaksi.</p>}</div></section>
    </>}
  </AppShell>;
}
