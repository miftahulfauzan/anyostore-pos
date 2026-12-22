'use client';
import './opname.css';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileSpreadsheet } from 'lucide-react';
import AppShell from '../../components/AppShell';
import SafeImage from '../../components/SafeImage';
import { useAppSession, useUnsavedWork } from '../../components/AppStateProvider';
import { formatDisplayDate } from '../../lib/local-date';
import { createRequestSequence } from '../../components/app-state.cjs';
import { countedOpnameItems, createOpnameRows, mergeOpnameRows, opnameProductSubLabel } from './opname-state.cjs';
import styles from './opname.module.css';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
const mediaUrl = (path) => (path ? api.replace('/api', '') + path : '');

function opnameItemKey(item) {
  return `${item.product_id}:${item.variant_id ?? 0}`;
}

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
  const [sort, setSort] = useState('name_asc');
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const [opnameDate, setOpnameDate] = useState('');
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
  useUnsavedWork('stock-opname', selectedKeys.size > 0 || stock.some((item) => String(item.physical_stock ?? '').trim() !== ''));

  useEffect(() => {
    setOpnameDate(new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta', day: '2-digit', month: '2-digit', year: 'numeric',
    }).format(new Date()));
  }, []);

  async function load(id, { preservePhysical = false, signal } = {}) {
    const selectedWarehouse = warehouses.find((item) => String(item.id) === String(id));
    const query = new URLSearchParams({ warehouse_id: String(id) });
    if (role === 'owner' && selectedWarehouse?.branch_id) query.set('branch_id', String(selectedWarehouse.branch_id));
    const response = await fetch(`${api}/inventory/stock?${query}`, { headers: headers(), signal });
    const body = await response.json();
    if (!response.ok) throw Error(body.message);
    if (signal?.aborted) return;
    if (preservePhysical) {
      const freshKeys = new Set(body.data.map(opnameItemKey));
      setSelectedKeys((current) => new Set([...current].filter((key) => freshKeys.has(key))));
    }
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
    setSelectedKeys(new Set());
  }, [activeBranchId, isOwner]);

  useEffect(() => {
    if (!isOwner || !branchId || !visibleWarehouses.length) return;
    if (visibleWarehouses.some((item) => String(item.id) === String(warehouse))) return;
    const preferred = visibleWarehouses.find((item) => item.type === 'utama') || visibleWarehouses[0];
    setWarehouse(String(preferred?.id || ''));
  }, [isOwner, branchId, visibleWarehouses, warehouse]);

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
    const filtered = stock.filter((item) => !query || `${item.name || ''} ${item.sku || ''} ${item.rack_position || ''}`.toLowerCase().includes(query));
    if (sort === 'name_desc') filtered.sort((a, b) => String(b.name || '').localeCompare(String(a.name || '')));
    else if (sort === 'sku') filtered.sort((a, b) => String(a.sku || '').localeCompare(String(b.sku || '')));
    else filtered.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    return filtered;
  }, [search, sort, stock]);

  const selectedStock = useMemo(() => stock.filter((item) => selectedKeys.has(opnameItemKey(item))), [selectedKeys, stock]);
  const opnameCount = selectedStock.filter((item) => opnameCountState(item).valid).length;
  const differenceCount = selectedStock.filter((item) => {
    const state = opnameCountState(item);
    return state.valid && state.difference !== 0;
  }).length;
  const canReview = selectedStock.length > 0 && opnameCount === selectedStock.length;
  const reviewSummary = useMemo(() => {
    const counted = selectedStock.filter((item) => opnameCountState(item).valid);
    const differences = counted
      .map((item) => ({ ...item, difference: opnameCountState(item).difference }))
      .filter((item) => item.difference !== 0);
    return {
      counted: counted.length,
      differences,
      surplus: differences.reduce((total, item) => total + Math.max(0, item.difference), 0),
      shortage: differences.reduce((total, item) => total + Math.max(0, -item.difference), 0),
    };
  }, [selectedStock]);

  function toggleSelection(item) {
    const key = opnameItemKey(item);
    const removing = selectedKeys.has(key);
    setSelectedKeys((current) => {
      const next = new Set(current);
      if (removing) next.delete(key);
      else next.add(key);
      return next;
    });
    if (removing) {
      setStock((rows) => rows.map((row) => opnameItemKey(row) === key ? { ...row, physical_stock: '' } : row));
    }
    setMessage('');
  }

  function updatePhysicalStock(item, value) {
    const key = opnameItemKey(item);
    setStock((rows) => rows.map((row) => opnameItemKey(row) === key ? { ...row, physical_stock: value } : row));
  }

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
    try {
      if (!selectedStock.length) throw new Error('Pilih minimal satu produk untuk opname.');
      if (!canReview) throw new Error('Isi stok fisik semua produk terpilih sebelum menyimpan.');
      countedOpnameItems(selectedStock);
    } catch (error) {
      setMessage(error.message);
      return;
    }
    setMessage('');
    setReviewOpen(true);
  }

  const savingRef = useRef(false);

  async function save() {
    if (saving || savingRef.current) return;
    let items;
    try {
      if (!selectedStock.length) throw new Error('Pilih minimal satu produk untuk opname.');
      if (!canReview) throw new Error('Isi stok fisik semua produk terpilih sebelum menyimpan.');
      items = countedOpnameItems(selectedStock);
    } catch (error) {
      setMessage(error.message);
      return;
    }
    savingRef.current = true;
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
      setSelectedKeys(new Set());
      setStock((rows) => rows.map((row) => ({ ...row, physical_stock: '' })));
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
      savingRef.current = false;
      setSaving(false);
    }
  }

  function changeBranch(event) {
    const id = event.target.value;
    if (!id || !requestActiveBranchChange(id)) return;
    setBranchId(id === 'all' ? '' : id);
    setWarehouse('');
    setSearch('');
    setSelectedKeys(new Set());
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
    if (id !== warehouse && selectedKeys.size && !window.confirm('Produk terpilih dan hitungan fisik akan dikosongkan karena gudang berubah. Lanjutkan?')) return;
    setWarehouse(id);
    setSearch('');
    setSelectedKeys(new Set());
    setStock([]);
    setHistory([]);
  }

  const statusLabels = { approved: 'Disetujui', pending_approval: 'Menunggu persetujuan', rejected: 'Ditolak', draft: 'Draft' };

  return (
    <AppShell title="Stok Opname" eyebrow="PRODUK & INVENTORI" actions={<a className="button-link" href="/inventory">Lihat Stok</a>}>
      <form className={styles.form} onSubmit={reviewSave}>
        <section className={`panel opname-panel ${styles.infoPanel}`}>
          <h2>Informasi Opname</h2>
          <div className={styles.infoGrid}>
            <label>Tanggal opname
              <div className={styles.readOnlyField}><strong>{opnameDate || '-'}</strong><small>Otomatis</small></div>
            </label>
            {isOwner ? <label>Toko / Cabang
              <select className="input" value={branchId || (activeBranchId === 'all' ? 'all' : '')} onChange={changeBranch} aria-label="Pilih toko atau gudang untuk opname">
                <option value="" disabled>Pilih toko/gudang</option>
                <option value="all">Semua toko/gudang (pilih satu lokasi untuk opname)</option>
                {branchOptions.map((branch) => <option key={branch.id} value={branch.id}>{branch.type === 'gudang' ? 'Gudang' : 'Toko'} · {branch.name}</option>)}
              </select>
            </label> : <label>Toko / Cabang
              <input className="input" readOnly value={warehouses.find((item) => String(item.id) === String(warehouse))?.branch_name || 'Cabang akun'} />
            </label>}
            <label>Gudang
              <select className="input" value={warehouse} onChange={changeWarehouse} disabled={isOwner && !branchId} aria-label="Pilih gudang untuk opname">
                <option value="">{isOwner && !branchId ? 'Pilih toko terlebih dahulu' : 'Pilih gudang'}</option>
                {visibleWarehouses.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label>Catatan
              <input className="input" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Contoh: hitung rak A–C…" />
            </label>
          </div>
        </section>

        {warehouse ? <div className={styles.selectionLayout}>
          <section className={`panel ${styles.catalogPanel}`}>
            <div className={styles.catalogToolbar}>
              <label className={styles.searchField}>
                <span className={styles.visuallyHidden}>Cari produk</span>
                <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault(); }} placeholder="Cari nama / kode produk…" aria-label="Cari produk berdasarkan nama atau SKU" disabled={!warehouse} />
              </label>
              <label className={styles.sortField}>
                <span className={styles.visuallyHidden}>Urutkan produk</span>
                <select className="input" value={sort} onChange={(event) => setSort(event.target.value)} aria-label="Urutkan produk">
                  <option value="name_asc">Abjad A-Z</option>
                  <option value="name_desc">Abjad Z-A</option>
                  <option value="sku">Kode produk</option>
                </select>
              </label>
            </div>
            <p className={`muted ${styles.catalogHint}`}>Pilih produk yang akan dihitung. Produk yang tidak dipilih tidak ikut disesuaikan.</p>
            <div className="opname-toolbar">
              <div className="opname-search-meta" aria-live="polite">
                {search.trim() ? `${visibleStock.length} dari ${stock.length} item stok` : `${stock.length} item stok`}
              </div>
              <button type="button" className="secondary" onClick={exportOpname} disabled={exporting || stockLoading}>
                <FileSpreadsheet aria-hidden="true" size={16} />{exporting ? 'Menyiapkan…' : 'Ekspor Excel'}
              </button>
            </div>
            {stockLoading ? <p className={`muted ${styles.empty}`}>Memuat daftar produk…</p> : visibleStock.length ? <div className={`stock-picker-grid ${styles.productGrid}`}>
              {visibleStock.map((item) => {
                const selected = selectedKeys.has(opnameItemKey(item));
                return <button
                  key={opnameItemKey(item)}
                  type="button"
                  className={`stock-picker-card ${styles.opnameProductCard}${selected ? ` ${styles.selectedProduct}` : ''}`}
                  aria-pressed={selected}
                  onClick={() => toggleSelection(item)}
                  disabled={saving}
                >
                  <div className={`stock-picker-media ${styles.productMedia}`}>
                    {item.photo_path ? <SafeImage src={mediaUrl(item.photo_path)} alt={item.name} /> : <div className="stock-picker-ph">Tanpa foto</div>}
                    {selected && <span className={styles.selectedMark} aria-hidden="true">✓</span>}
                  </div>
                  <div className={styles.productInfo}>
                    <strong>{item.name}</strong>
                    <span className={styles.productSku}>{item.sku || 'Tanpa SKU'}</span>
                    <span className="stock-picker-badge">Stok: {Number(item.quantity || 0)}</span>
                    {item.rack_position && <span className={styles.productRack}>Posisi Rak: {item.rack_position}</span>}
                    <span className={styles.productAction}>{selected ? '✓ Sudah dipilih' : '+ Tambahkan ke opname'}</span>
                  </div>
                </button>;
              })}
            </div> : <p className={`muted ${styles.empty}`}>{search.trim() ? 'Produk tidak ditemukan.' : 'Belum ada produk di gudang ini.'}</p>}
          </section>

          <aside className={`panel ${styles.cart}`} aria-label="Keranjang opname">
            <div className={styles.cartHeader}>
              <h2>Produk yang Diopname</h2>
              <span className={styles.selectedCount}>{selectedStock.length} produk</span>
            </div>
            <p className={`muted ${styles.cartIntro}`}>Masukkan stok fisik untuk produk yang dipilih.</p>
            <div className={styles.cartList}>
              {!selectedStock.length ? <p className={styles.cartEmpty}>Belum ada produk di keranjang.<br />Pilih produk dari daftar sebelah kiri.</p> : selectedStock.map((item) => {
                const countState = opnameCountState(item);
                const itemKey = opnameItemKey(item);
                return <article className={styles.cartItem} key={itemKey}>
                  <div className={styles.cartItemHeader}>
                    <div className={styles.cartItemInfo}>
                      <strong>{item.name}</strong>
                      <span>{opnameProductSubLabel(item) || 'Tanpa SKU'}{item.rack_position ? ` · Rak ${item.rack_position}` : ''}</span>
                    </div>
                    <button type="button" className={styles.removeButton} onClick={() => toggleSelection(item)} aria-label={`Hapus ${item.name} dari opname`} disabled={saving}>×</button>
                  </div>
                  <div className={styles.cartItemValues}>
                    <div><span>Stok sistem</span><strong>{Number(item.quantity || 0)} pcs</strong></div>
                    <label>Stok fisik
                      <input type="number" min="0" step="1" inputMode="numeric" value={item.physical_stock} onChange={(event) => updatePhysicalStock(item, event.target.value)} aria-label={`Stok fisik ${item.name}`} disabled={saving} />
                    </label>
                  </div>
                  <div className={styles.cartDifference}>
                    <span>{!countState.entered ? 'Belum dihitung' : !countState.valid ? 'Jumlah tidak valid' : countState.difference === 0 ? 'Sesuai sistem' : 'Selisih'}</span>
                    {countState.valid && <strong className={countState.difference === 0 ? styles.neutralDifference : countState.difference > 0 ? styles.positiveDifference : styles.negativeDifference}>{countState.difference > 0 ? '+' : ''}{countState.difference} pcs</strong>}
                  </div>
                </article>;
              })}
            </div>
            <div className={styles.cartSummary}>
              <div><strong>{selectedStock.length}</strong><span>produk dipilih</span></div>
              <div><strong>{opnameCount}</strong><span>sudah dihitung</span></div>
              <div><strong>{differenceCount}</strong><span>ada selisih</span></div>
            </div>
            <p className={styles.cartNotice}>
              {!selectedStock.length ? 'Produk yang tidak dipilih tidak akan masuk opname.' : opnameCount < selectedStock.length ? `${selectedStock.length - opnameCount} produk belum dihitung. Lengkapi semua produk untuk lanjut.` : 'Hanya produk di keranjang ini yang akan disimpan; produk lainnya tetap seperti semula.'}
            </p>
            <button className={styles.saveButton} type="submit" disabled={saving || stockLoading || !canReview}>
              {saving ? 'Menyimpan…' : stockLoading ? 'Memuat stok…' : `Tinjau & simpan ${selectedStock.length} produk`}
            </button>
          </aside>
        </div> : <p className={`muted ${styles.locationHint}`}>Pilih toko dan gudang untuk mulai memilih produk opname.</p>}
        {message && <p className="message" role="status">{message}</p>}
      </form>
      {reviewOpen && typeof document !== 'undefined' && createPortal(
        <div className="opname-review-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setReviewOpen(false); }}>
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
        </div>,
        document.body
      )}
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
                  <strong>{formatDisplayDate(row.opname_date)}</strong>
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
