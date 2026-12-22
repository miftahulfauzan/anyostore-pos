'use client';
import './expenses.css';

import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import AppShell from '../components/AppShell';
import { useAppSession } from '../components/AppStateProvider';
import DateRangePresets from '../components/DateRangePresets';
import { localDateString } from '../lib/local-date';
import { labelFor, paymentLabels, statusLabels } from '../lib/ui-labels';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
const rupiah = (value) => `Rp${Number(value || 0).toLocaleString('id-ID')}`;

function dateLabel(value) {
  const [year, month, day] = String(value || '').split('-');
  return year ? `${day}/${month}/${year}` : '-';
}

export default function ExpensesPage() {
  const { user, activeBranchId } = useAppSession();
  const [categories, setCategories] = useState([]);
  const [rows, setRows] = useState([]);
  const [filters, setFilters] = useState({ start: '', end: '', categoryId: '', paymentMethod: '', search: '' });
  const [draftFilters, setDraftFilters] = useState({ start: '', end: '', categoryId: '', paymentMethod: '', search: '' });
  const [period, setPeriod] = useState('today');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ total: 0, totalPages: 0, limit: 20 });
  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [message, setMessage] = useState('');
  const [currentType, setCurrentType] = useState('expense');
  const requestSequence = useRef(0);

  useEffect(() => {
    const today = localDateString();
    setFilters((current) => ({ ...current, start: today, end: today }));
    setDraftFilters((current) => ({ ...current, start: today, end: today }));
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    let active = true;
    fetch(`${api}/finance/expense-categories`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.message || 'Kategori tidak dapat dimuat.');
        return body.data || [];
      })
      .then((items) => { if (active) setCategories(items.filter((item) => item.type === currentType || (!item.type && currentType === 'expense'))); })
      .catch((error) => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [user, currentType]);

  useEffect(() => {
    if (!user || !filters.start || !filters.end) return undefined;
    const requestId = ++requestSequence.current;
    const query = new URLSearchParams({
      type: currentType,
      date_from: filters.start,
      date_to: filters.end,
      page: String(page),
      limit: '20',
    });
    if (filters.categoryId) query.set('category_id', filters.categoryId);
    if (filters.paymentMethod) query.set('payment_method', filters.paymentMethod);
    if (filters.search.trim()) query.set('search', filters.search.trim());
    if (user.role === 'owner' && activeBranchId) query.set('branch_id', activeBranchId);
    setLoading(true);
    setMessage('');
    fetch(`${api}/finance/expenses?${query.toString()}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.message || `Riwayat ${currentType === 'income' ? 'pemasukan' : 'pengeluaran'} tidak dapat dimuat.`);
        return body;
      })
      .then((body) => {
        if (requestId !== requestSequence.current) return;
        setRows(body.data || []);
        setPagination({ total: Number(body.total || 0), totalPages: Number(body.totalPages || 0), limit: Number(body.limit || 20) });
      })
      .catch((error) => { if (requestId === requestSequence.current) setMessage(error.message); })
      .finally(() => { if (requestId === requestSequence.current) setLoading(false); });
    return () => { requestSequence.current += 1; };
  }, [user, activeBranchId, currentType, filters, page, reloadKey]);

  useEffect(() => {
    if (!draftFilters.start || !draftFilters.end) return undefined;
    if (draftFilters.start > draftFilters.end) {
      setMessage('Rentang tanggal tidak valid.');
      return undefined;
    }
    const timer = setTimeout(() => {
      setFilters((current) => {
        const nextSearch = draftFilters.search.trim();
        if (
          current.start === draftFilters.start &&
          current.end === draftFilters.end &&
          current.categoryId === draftFilters.categoryId &&
          current.paymentMethod === draftFilters.paymentMethod &&
          current.search === nextSearch
        ) {
          return current;
        }
        setPage(1);
        return { ...draftFilters, search: nextSearch };
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [draftFilters]);

  function setDraft(key, value) {
    if (key === 'start' || key === 'end') setPeriod('custom');
    setDraftFilters((current) => ({ ...current, [key]: value }));
  }

  function pickPeriod(key, range) {
    setPeriod(key);
    const next = { ...draftFilters, start: range.start, end: range.end };
    setDraftFilters(next);
    setFilters((current) => ({ ...current, start: range.start, end: range.end }));
    setPage(1);
  }

  function resetFilters() {
    const today = localDateString();
    const next = { start: today, end: today, categoryId: '', paymentMethod: '', search: '' };
    setPeriod('today');
    setDraftFilters(next);
    setFilters(next);
    setPage(1);
  }

  const showBranch = user?.role === 'owner' && activeBranchId === 'all';
  const canDelete = ['owner', 'manager', 'admin'].includes(user?.role);
  const typeLabel = currentType === 'income' ? 'pemasukan' : 'pengeluaran';

  async function removeExpense(row) {
    const label = row.name || row.category || '-';
    if (!window.confirm(`Hapus ${typeLabel} "${label}" sebesar ${rupiah(row.amount)}?`)) return;
    setDeletingId(row.id);
    setMessage('');
    try {
      const query = user?.role === 'owner' && activeBranchId ? `?branch_id=${encodeURIComponent(activeBranchId)}` : '';
      const response = await fetch(`${api}/finance/expenses/${row.id}${query}`, { method: 'DELETE' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || `Gagal menghapus ${typeLabel}.`);
      setMessage(`${currentType === 'income' ? 'Pemasukan' : 'Pengeluaran'} berhasil dihapus.`);
      if (rows.length === 1 && page > 1) {
        setPage((current) => current - 1);
      } else {
        setReloadKey((current) => current + 1);
      }
    } catch (error) {
      setMessage(error.message);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <AppShell
      title={`Riwayat ${currentType === 'income' ? 'Pemasukan' : 'Pengeluaran'}`}
      eyebrow="KEUANGAN"
      actions={<a className="button-link" href="/finance">← Kembali ke Keuangan</a>}
    >
      <section className="panel expense-history-toolbar">
        <div className="section-heading">
          <div>
            <p className="eyebrow">FILTER DATA</p>
            <h2>Telusuri {typeLabel}</h2>
            <p className="muted">Pilih periode dan filter lain untuk melihat transaksi yang dibutuhkan.</p>
          </div>
          <strong className="expense-history-total">{pagination.total} data</strong>
        </div>
        <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap', margin: '.75rem 0' }} role="tablist" aria-label="Jenis keuangan">
          <button type="button" className={currentType === 'expense' ? undefined : 'secondary'} onClick={() => { setCurrentType('expense'); setPage(1); setFilters((current) => ({ ...current, categoryId: '' })); setDraftFilters((current) => ({ ...current, categoryId: '' })); }}>Pengeluaran</button>
          <button type="button" className={currentType === 'income' ? undefined : 'secondary'} onClick={() => { setCurrentType('income'); setPage(1); setFilters((current) => ({ ...current, categoryId: '' })); setDraftFilters((current) => ({ ...current, categoryId: '' })); }}>Pemasukan</button>
        </div>
        <DateRangePresets active={period} onPick={pickPeriod} label={`Pilih periode riwayat ${typeLabel}`} />
        <form className="expense-history-filters" onSubmit={(event) => event.preventDefault()}>
          <label>Dari<input type="date" value={draftFilters.start} onChange={(event) => setDraft('start', event.target.value)} /></label>
          <label>Sampai<input type="date" value={draftFilters.end} onChange={(event) => setDraft('end', event.target.value)} /></label>
          <label>Kategori<select value={draftFilters.categoryId} onChange={(event) => setDraft('categoryId', event.target.value)}><option value="">Semua kategori</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
          <label>Metode<select value={draftFilters.paymentMethod} onChange={(event) => setDraft('paymentMethod', event.target.value)}><option value="">Semua metode</option><option value="cash">Tunai</option><option value="transfer">Transfer</option><option value="debit">Debit</option></select></label>
          <label className="expense-history-search">Cari keterangan<input value={draftFilters.search} onChange={(event) => setDraft('search', event.target.value)} placeholder="Contoh: sewa, listrik…" /></label>
          <div className="expense-history-filter-actions"><button type="button" className="secondary" onClick={resetFilters}><RotateCcw aria-hidden="true" size={15} />Reset</button></div>
        </form>
      </section>

      {message && <p className="message" role="status">{message}</p>}
      <section className="panel expense-history-results" aria-busy={loading}>
        <div className="section-heading"><div><h2>Daftar {typeLabel}</h2><p className="muted">{filters.start ? `${dateLabel(filters.start)} – ${dateLabel(filters.end)}` : 'Memuat periode…'}</p></div>{loading && <span className="muted">Memuat…</span>}</div>
        {rows.length ? <div className="table-wrap"><table>
          <thead><tr><th>Tanggal</th>{showBranch && <th>Toko</th>}<th>Kategori</th><th>Keterangan</th><th>Metode</th><th>Jumlah</th><th>Status</th>{canDelete && <th>Aksi</th>}</tr></thead>
          <tbody>{rows.map((row) => <tr key={row.id}>
            <td>{dateLabel(row.expense_date)}</td>
            {showBranch && <td>{row.branch_name || '-'}</td>}
            <td>{row.category || '-'}</td>
            <td><strong>{row.name || '-'}</strong>{row.notes && <small className="expense-history-note">{row.notes}</small>}</td>
            <td>{labelFor(paymentLabels, row.payment_method)}</td>
            <td><strong>{rupiah(row.amount)}</strong></td>
            <td><span className={`status ${row.status || ''}`}>{labelFor(statusLabels, row.status)}</span></td>
            {canDelete && <td><button type="button" className="danger" disabled={deletingId === row.id} onClick={() => removeExpense(row)}>{deletingId === row.id ? 'Menghapus…' : 'Hapus'}</button></td>}
          </tr>)}</tbody>
        </table></div> : <div className="empty-state"><strong>{loading ? 'Memuat data…' : `Belum ada ${typeLabel}`}</strong><span>{loading ? 'Mohon tunggu sebentar.' : 'Coba ubah periode atau filter pencarian.'}</span></div>}
        {pagination.totalPages > 1 && <div className="expense-history-pagination"><button type="button" className="secondary" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)}>Sebelumnya</button><span>Halaman {page} dari {pagination.totalPages}</span><button type="button" className="secondary" disabled={page >= pagination.totalPages || loading} onClick={() => setPage((current) => current + 1)}>Berikutnya</button></div>}
      </section>
    </AppShell>
  );
}
