'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import AppShell from '../../components/AppShell';
import { useAppSession, useUnsavedWork } from '../../components/AppStateProvider';
import { createRequestSequence } from '../../components/app-state.cjs';
import { countedOpnameItems, createOpnameRows, mergeOpnameRows, opnameProductSubLabel } from './opname-state.cjs';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

function opnameCountState(item) {
  const value = String(item.physical_stock ?? '').trim();
  if (!value) return { entered: false, valid: false, difference: null };
  const physical = Number(value);
  if (!Number.isSafeInteger(physical) || physical < 0) {
    return { entered: true, valid: false, difference: null };
  }
  return { entered: true, valid: true, difference: physical - Number(item.quantity) };
}

export default function Opname() {
  const { user, activeBranchId, requestActiveBranchChange } = useAppSession();
  const [warehouses, setWarehouses] = useState([]);
  const [warehouse, setWarehouse] = useState('');
  const [branchId, setBranchId] = useState('');
  const role = user?.role || '';
  const [stock, setStock] = useState([]);
  const [stockLoading, setStockLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [opnameFilter, setOpnameFilter] = useState('all');
  const [notes, setNotes] = useState('');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const historyRequestSequence = useRef(createRequestSequence());
  const isOwner = role === 'owner';
  const branchOptions = useMemo(() => {
    const unique = new Map();
    for (const item of warehouses) {
      if (item.branch_id != null && !unique.has(String(item.branch_id))) {
        unique.set(String(item.branch_id), {
          id: String(item.branch_id),
          name: item.branch_name || 'Toko/gudang',
          type: item.branch_type,
        });
      }
    }
    return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [warehouses]);
  const visibleWarehouses = useMemo(() => isOwner
    ? warehouses.filter((item) => String(item.branch_id) === String(branchId))
    : warehouses, [warehouses, branchId, isOwner]);

  const headers = () => ({ 'Content-Type': 'application/json' });
  useUnsavedWork('stock-opname', stock.some((item) => String(item.physical_stock ?? '').trim() !== ''));

  async function load(id, { preservePhysical = false, signal } = {}) {
    const selectedWarehouse = warehouses.find((item) => String(item.id) === String(id));
    const query = new URLSearchParams({ warehouse_id: String(id) });
    if (role === 'owner' && selectedWarehouse?.branch_id) query.set('branch_id', String(selectedWarehouse.branch_id));
    const response = await fetch(`${api}/inventory/stock?${query}`, { headers: headers(), signal });
    const body = await response.json();
    if (!response.ok) throw Error(body.message);
    if (signal?.aborted) return;
    setStock((previous) => preservePhysical
      ? mergeOpnameRows(previous, body.data)
      : createOpnameRows(body.data));
  }

  async function loadHistory(id = warehouse) {
    const requestId = historyRequestSequence.current.next();
    if (!id) {
      setHistory([]);
      setHistoryLoading(false);
      return;
    }
    setHistoryLoading(true);
    try {
      const selectedWarehouse = warehouses.find((item) => String(item.id) === String(id));
      const query = new URLSearchParams({ warehouse_id: String(id), limit: '25' });
      if (role === 'owner' && selectedWarehouse?.branch_id) query.set('branch_id', String(selectedWarehouse.branch_id));
      const response = await fetch(`${api}/inventory-control/opnames?${query}`, { headers: headers() });
      const body = await response.json();
      if (!response.ok) throw Error(body.message);
      if (!historyRequestSequence.current.isCurrent(requestId)) return;
      setHistory(body.data || []);
    } catch (error) {
      if (historyRequestSequence.current.isCurrent(requestId)) setMessage(error.message);
    } finally {
      if (historyRequestSequence.current.isCurrent(requestId)) setHistoryLoading(false);
    }
  }

  useEffect(() => {
    if (!role) return undefined;
    let active = true;
    const endpoint = isOwner ? '/inventory/warehouses/all' : '/inventory/warehouses';
    fetch(`${api}${endpoint}`, { headers: headers() })
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw Error(body.message);
        return body.data || [];
      })
      .then((list) => {
        if (!active) return;
        setWarehouses(list);
        if (!isOwner) {
          const preferred = list.find((item) => item.type === 'utama') || list[0];
          setWarehouse(String(preferred?.id || ''));
        }
      })
      .catch((error) => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [role, isOwner]);

  useEffect(() => {
    if (!isOwner) return;
    historyRequestSequence.current.next();
    const selected = activeBranchId === 'all' ? '' : String(activeBranchId || '');
    setBranchId(selected);
    setWarehouse('');
    setStock([]);
    setHistory([]);
    setHistoryLoading(false);
    setSearch('');
    setOpnameFilter('all');
  }, [activeBranchId, isOwner]);

  useEffect(() => {
    if (!warehouse || !warehouses.length || (isOwner && !branchId)) return undefined;
    const controller = new AbortController();
    setStock([]);
    setStockLoading(true);
    load(warehouse, { signal: controller.signal })
      .catch((error) => { if (error.name !== 'AbortError') setMessage(error.message); })
      .finally(() => { if (!controller.signal.aborted) setStockLoading(false); });
    return () => controller.abort();
  }, [warehouse, warehouses, role, branchId, isOwner]);

  useEffect(() => {
    if (warehouse) loadHistory(warehouse);
  }, [warehouse, warehouses, role]);

  const visibleStock = useMemo(() => {
    const query = search.trim().toLowerCase();
    return stock.filter((item) => {
      const state = opnameCountState(item);
      const matchesSearch = !query || `${item.name || ''} ${item.sku || ''} ${item.rack_position || ''}`.toLowerCase().includes(query);
      const matchesFilter = opnameFilter === 'all'
        || (opnameFilter === 'uncounted' && !state.valid)
        || (opnameFilter === 'difference' && state.valid && state.difference !== 0);
      return matchesSearch && matchesFilter;
    });
  }, [opnameFilter, search, stock]);

  const opnameCount = stock.filter((item) => opnameCountState(item).valid).length;
  const enteredCount = stock.filter((item) => opnameCountState(item).entered).length;
  const differenceCount = stock.filter((item) => {
    const state = opnameCountState(item);
    return state.valid && state.difference !== 0;
  }).length;
  const uncountedCount = Math.max(0, stock.length - opnameCount);
  const progressPercent = stock.length ? Math.round((opnameCount / stock.length) * 100) : 0;
  const reviewSummary = useMemo(() => {
    const counted = stock.filter((item) => opnameCountState(item).valid);
    const differences = counted
      .map((item) => ({ ...item, difference: opnameCountState(item).difference }))
      .filter((item) => item.difference !== 0);
    return {
      counted: counted.length,
      differences,
      surplus: differences.reduce((total, item) => total + Math.max(0, item.difference), 0),
      shortage: differences.reduce((total, item) => total + Math.max(0, -item.difference), 0),
    };
  }, [stock]);

  useEffect(() => {
    if (!reviewOpen) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === 'Escape' && !saving) setReviewOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [reviewOpen, saving]);

  function reviewSave(event) {
    event.preventDefault();
    let items;
    try {
      items = countedOpnameItems(stock);
    } catch (error) {
      setMessage(error.message);
      return;
    }
    if (!items.length) {
      setMessage('Isi stok fisik minimal satu produk sebelum menyimpan.');
      return;
    }
    setMessage('');
    setReviewOpen(true);
  }

  async function save() {
    let items;
    try {
      items = countedOpnameItems(stock);
    } catch (error) {
      setMessage(error.message);
      return;
    }
    try {
      setSaving(true);
      const payload = {
        warehouse_id: Number(warehouse),
        notes,
        items,
      };
      const selectedWarehouse = warehouses.find((item) => String(item.id) === String(warehouse));
      if (role === 'owner' && selectedWarehouse?.branch_id) payload.branch_id = Number(selectedWarehouse.branch_id);
      const response = await fetch(`${api}/inventory-control/opnames`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw Error(body.message);
      setMessage(`Stok opname tersimpan. Total selisih: ${body.data.total_selisih}.`);
      setReviewOpen(false);
      await load(warehouse);
      await loadHistory(warehouse);
    } catch (error) {
      if (error?.message?.includes('Muat ulang')) {
        try {
          await load(warehouse, { preservePhysical: true });
          setMessage(`${error.message} Snapshot sudah diperbarui tanpa menghapus isian stok fisik; periksa kembali lalu simpan lagi.`);
        } catch (reloadError) {
          setMessage(reloadError.message);
        }
      } else {
        setMessage(error.message);
      }
    } finally {
      setSaving(false);
    }
  }

  function changeBranch(event) {
    const id = event.target.value;
    if (!id || !requestActiveBranchChange(id)) return;
    setBranchId(id === 'all' ? '' : id);
    setWarehouse('');
    setSearch('');
    setOpnameFilter('all');
    setStock([]);
    setHistory([]);
  }

  async function exportOpname() {
    if (!warehouse || exporting) return;
    setExporting(true);
    setMessage('');
    try {
      const selectedWarehouse = warehouses.find((item) => String(item.id) === String(warehouse));
      const query = new URLSearchParams({ warehouse_id: String(warehouse) });
      if (['owner', 'gudang'].includes(role) && selectedWarehouse?.branch_id) {
        query.set('branch_id', String(selectedWarehouse.branch_id));
      }
      const response = await fetch(`${api}/inventory-control/opnames/export?${query}`, {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.message || 'File Excel gagal diunduh.');
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchorEl = document.createElement('a');
      const fromHeader = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1];
      anchorEl.href = url;
      anchorEl.download = fromHeader || `stock-opname-${warehouse}.xlsx`;
      anchorEl.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setMessage(error.message || 'File Excel gagal diunduh.');
    } finally {
      setExporting(false);
    }
  }

  function changeWarehouse(event) {
    const id = event.target.value;
    setWarehouse(id);
    setSearch('');
    setOpnameFilter('all');
    setStock([]);
    setHistory([]);
  }

  const statusLabels = { approved: 'Disetujui', pending_approval: 'Menunggu persetujuan', rejected: 'Ditolak', draft: 'Draft' };

  return (
    <AppShell title="Stok Opname" eyebrow="Produk & inventori" actions={<a className="button-link" href="/inventory">Lihat Stok</a>}>
      <section className="panel opname-panel">
        <p className="muted opname-intro">Masukkan jumlah fisik yang dihitung. Stok akan disesuaikan setelah opname ditinjau dan disimpan.</p>
        <form onSubmit={reviewSave}>
          <div className={`opname-controls${isOwner ? ' is-owner' : ''}`}>
            {isOwner && <label>Toko / gudang
              <select value={branchId || (activeBranchId === 'all' ? 'all' : '')} onChange={changeBranch} aria-label="Pilih toko atau gudang untuk opname">
                <option value="" disabled>Pilih toko/gudang</option>
                <option value="all">Semua toko/gudang (pilih satu lokasi untuk opname)</option>
                {branchOptions.map((branch) => <option key={branch.id} value={branch.id}>{branch.type === 'gudang' ? 'Gudang' : 'Toko'} · {branch.name}</option>)}
              </select>
            </label>}
            <label>Gudang
              <select value={warehouse} onChange={changeWarehouse} disabled={isOwner && !branchId} aria-label="Pilih gudang untuk opname">
                <option value="">{isOwner && !branchId ? 'Pilih toko terlebih dahulu' : 'Pilih gudang'}</option>
                {visibleWarehouses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label>Cari produk
              <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari nama atau SKU..." aria-label="Cari produk berdasarkan nama atau SKU" disabled={!warehouse} />
            </label>
          </div>
          {warehouse && <>
            <div className="opname-toolbar">
              <div className="opname-search-meta" aria-live="polite">
                {search.trim() || opnameFilter !== 'all' ? `${visibleStock.length} dari ${stock.length} item stok` : `${stock.length} item stok`}
              </div>
              <button type="button" className="secondary" onClick={exportOpname} disabled={exporting || stockLoading}>
                {exporting ? 'Menyiapkan…' : 'Ekspor Excel'}
              </button>
            </div>
            <section className="opname-progress" aria-label="Progres stok opname">
              <div className="opname-progress-stats">
                <div><strong>{opnameCount} / {stock.length}</strong><span>item dihitung</span></div>
                <div><strong>{differenceCount}</strong><span>item ada selisih</span></div>
                <div><strong>{uncountedCount}</strong><span>belum dihitung</span></div>
              </div>
              <div className="opname-progress-meter">
                <div
                  className="opname-progress-track"
                  role="progressbar"
                  aria-label="Persentase stok opname"
                  aria-valuemin="0"
                  aria-valuemax={stock.length || 1}
                  aria-valuenow={opnameCount}
                ><span style={{ width: `${progressPercent}%` }} /></div>
                <strong>{progressPercent}%</strong>
              </div>
            </section>
            <div className="opname-filters" role="group" aria-label="Filter item stok opname">
              {[['all', 'Semua'], ['uncounted', 'Belum dihitung'], ['difference', 'Ada selisih']].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={`opname-filter-chip${opnameFilter === value ? ' active' : ''}`}
                  aria-pressed={opnameFilter === value}
                  onClick={() => setOpnameFilter(value)}
                >{label}</button>
              ))}
            </div>
            <div className="table-wrap opname-table-wrap">
              <table className="opname-table">
                <caption className="sr-only">Daftar produk dan jumlah stok fisik untuk opname</caption>
                <colgroup><col className="opname-product-column" /><col className="opname-system-column" /><col className="opname-physical-column" /><col className="opname-difference-column" /></colgroup>
              <thead><tr><th scope="col">Produk</th><th scope="col">Stok sistem</th><th scope="col">Stok fisik</th><th scope="col">Selisih</th></tr></thead>
              <tbody>
                {visibleStock.map((item) => {
                  const countState = opnameCountState(item);
                  return <tr key={`${item.product_id}-${item.variant_id || 0}`}>
                    <td className="opname-product-cell"><strong>{item.name}</strong>{opnameProductSubLabel(item) && <small>{opnameProductSubLabel(item)}</small>}{item.rack_position && <small>Posisi Rak: {item.rack_position}</small>}</td>
                    <td className="opname-system-cell"><span className="opname-mobile-label">Stok sistem</span><strong>{item.quantity}</strong></td>
                    <td className="opname-physical-cell"><span className="opname-mobile-label">Stok fisik</span><input type="number" min="0" step="1" inputMode="numeric" value={item.physical_stock} aria-label={`Stok fisik ${item.name}`} onChange={(event) => setStock((rows) => rows.map((row) => row === item ? { ...row, physical_stock: event.target.value } : row))} /></td>
                    <td className={`opname-delta${countState.valid && countState.difference < 0 ? ' negative' : countState.valid && countState.difference > 0 ? ' positive' : ''}`}>
                      <span className="opname-mobile-label">Selisih</span>
                      {!countState.entered ? <span className="opname-not-counted"><strong>-</strong><small>Belum dihitung</small></span>
                        : !countState.valid ? <span className="opname-invalid-count">Jumlah tidak valid</span>
                          : <strong>{countState.difference > 0 ? '+' : ''}{countState.difference}</strong>}
                    </td>
                  </tr>;
                })}
                {!visibleStock.length && <tr><td colSpan="4" className="opname-empty">{opnameFilter === 'difference' ? 'Tidak ada item dengan selisih.' : opnameFilter === 'uncounted' ? 'Semua item sudah dihitung.' : 'Produk tidak ditemukan.'}</td></tr>}
              </tbody>
            </table>
          </div>
            <label className="opname-notes">Catatan<textarea value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
            <div className="opname-save-bar">
              <div className="opname-save-summary"><strong>{opnameCount} item terisi</strong><span>{differenceCount} selisih</span></div>
              <button type="submit" disabled={saving || stockLoading || !enteredCount}>{saving ? 'Menyimpan…' : stockLoading ? 'Memuat stok…' : 'Tinjau & simpan'}</button>
            </div>
          </>}
        </form>
        {message && <p className="message">{message}</p>}
      </section>
      {reviewOpen && <div className="opname-review-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setReviewOpen(false); }}>
        <section className="opname-review-dialog" role="dialog" aria-modal="true" aria-labelledby="opname-review-title">
          <div className="opname-review-heading">
            <div><span className="eyebrow">TINJAU SEBELUM MENYESUAIKAN STOK</span><h2 id="opname-review-title">Konfirmasi stok opname</h2></div>
            <button type="button" className="secondary opname-review-close" onClick={() => setReviewOpen(false)} disabled={saving} aria-label="Tutup tinjauan">×</button>
          </div>
          <p className="muted">Stok di gudang akan langsung disesuaikan setelah disimpan.</p>
          <div className="opname-review-stats">
            <div><strong>{reviewSummary.counted}</strong><span>produk dihitung</span></div>
            <div><strong>{reviewSummary.differences.length}</strong><span>produk berubah</span></div>
            <div><strong className="positive">+{reviewSummary.surplus}</strong><span>pcs lebih</span></div>
            <div><strong className="negative">-{reviewSummary.shortage}</strong><span>pcs kurang</span></div>
          </div>
          {reviewSummary.differences.length > 0 && <div className="opname-review-list" aria-label="Rincian produk yang disesuaikan">
            {reviewSummary.differences.map((item) => <div key={`${item.product_id}-${item.variant_id || 0}`}>
              <span><strong>{item.name}</strong><small>{opnameProductSubLabel(item)}{item.rack_position ? ` · Rak ${item.rack_position}` : ''}</small></span>
              <span>{item.quantity} → {item.physical_stock} <strong className={item.difference < 0 ? 'negative' : 'positive'}>({item.difference > 0 ? '+' : ''}{item.difference})</strong></span>
            </div>)}
          </div>}
          <div className="opname-review-actions">
            <button type="button" className="secondary" onClick={() => setReviewOpen(false)} disabled={saving}>Kembali ke hitungan</button>
            <button type="button" className="button-link" onClick={() => { setReviewOpen(false); save(); }} disabled={saving}>{saving ? 'Menyimpan…' : 'Terapkan & simpan'}</button>
          </div>
        </section>
      </div>}
      <section className="panel opname-history">
        <div className="opname-history-heading">
          <div>
            <h2>Riwayat stok opname</h2>
            <p className="muted">Daftar pemeriksaan fisik dan selisih stok di gudang yang dipilih.</p>
          </div>
          <button type="button" className="button-secondary" onClick={() => loadHistory()} disabled={historyLoading || !warehouse}>
            {historyLoading ? 'Memuat…' : 'Muat ulang'}
          </button>
        </div>
        {historyLoading && <p className="muted">Memuat riwayat…</p>}
        {!warehouse && <p className="opname-history-empty">Pilih toko dan gudang untuk melihat riwayat opname.</p>}
        {warehouse && !historyLoading && !history.length && <p className="opname-history-empty">Belum ada riwayat opname untuk gudang ini.</p>}
        {!historyLoading && history.length > 0 && <div className="opname-history-list">
          {history.map((row) => (
            <details key={row.id} className="opname-history-item">
              <summary>
                <span className="opname-history-main">
                  <strong>{String(row.opname_date || '').slice(0, 10)}</strong>
                  <span>{row.warehouse_name}{row.branch_name ? ` · ${row.branch_name}` : ''}</span>
                  <small>{row.created_by_name || 'Sistem'} · {row.item_count || row.total_items} produk</small>
                </span>
                <span className={`opname-difference ${Number(row.total_selisih) < 0 ? 'negative' : Number(row.total_selisih) > 0 ? 'positive' : 'neutral'}`}>
                  {Number(row.total_selisih) > 0 ? '+' : ''}{row.total_selisih || 0}
                </span>
              </summary>
              <div className="opname-history-detail">
                <div className="opname-history-meta">
                  <span>Status: {statusLabels[row.status] || row.status}</span>
                  <span>Total item: {row.total_items}</span>
                  {row.notes && <span>Catatan: {row.notes}</span>}
                </div>
                {(row.items || []).map((item) => (
                  <div key={`${row.id}-${item.product_id}-${item.variant_id || 0}`} className="opname-history-line">
                    <span><strong>{item.product_name}</strong><small>{item.product_sku}{item.variant_color ? ` · ${item.variant_color}` : ''}{item.variant_size ? ` · ${item.variant_size}` : ''}</small></span>
                    <span>{item.system_stock} → {item.physical_stock} <b className={Number(item.selisih) < 0 ? 'negative' : Number(item.selisih) > 0 ? 'positive' : ''}>({Number(item.selisih) > 0 ? '+' : ''}{item.selisih})</b></span>
                  </div>
                ))}
              </div>
            </details>
          ))}
        </div>}
      </section>
    </AppShell>
  );
}
