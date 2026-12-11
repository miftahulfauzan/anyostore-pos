'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Barcode, Copy, History, MoreVertical, Pencil, Trash2 } from 'lucide-react';
import AppShell from '../components/AppShell';
import BarcodeLabel from '../components/BarcodeLabel';
import CategoryManager from '../components/CategoryManager';
import { getBarcodeValue, printBarcodeItems } from '../components/barcode-print.cjs';
import { getProductSelectionPlacement } from './view-utils.cjs';
import { productsQuery, productBranchQuery, bulkDeleteProducts } from './catalog-state.cjs';
import { formatRackLocationLabels } from './rack-location-labels.cjs';
import { resolveVariantDotColor } from './variant-colors.cjs';
import { dominantImageColor } from '../catalog/dominant-color';
import { useAppSession } from '../components/AppStateProvider';
import categoryStyles from './product-categories.module.css';

const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

function ProductRackLocations({ product, includeBranchName }) {
  const labels = formatRackLocationLabels(product.rack_locations, { includeBranchName });
  if (!labels.length) {
    return <div className="product-rack-locations product-card__locations is-empty" role="group" aria-label={`Posisi rak ${product.name}`}>
      <span>Rak belum diatur</span>
    </div>;
  }

  return <div className="product-rack-locations product-card__locations" role="group" aria-label={`Posisi rak ${product.name}`}>
    <strong>Rak:</strong>
    <div className="product-rack-location-list">
      {labels.map((label, index) => {
        const location = product.rack_locations[index];
        return <span className="product-rack-location" key={`${location?.warehouse_id || 'warehouse'}-${location?.variant_id || 'product'}-${index}`}>{label}</span>;
      })}
    </div>
  </div>;
}

function ProductVariantSummary({ product, photoSrc }) {
  const variantCount = Number(product.variant_count) || 0;
  const [inView, setInView] = useState(false);
  const [primaryColor, setPrimaryColor] = useState('');
  const summaryRef = useRef(null);

  useEffect(() => {
    if (variantCount > 0 || !photoSrc) return undefined;
    const element = summaryRef.current;
    if (!element) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return undefined;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setInView(true);
        observer.disconnect();
      }
    }, { rootMargin: '320px' });
    observer.observe(element);
    return () => observer.disconnect();
  }, [variantCount, photoSrc]);

  useEffect(() => {
    if (variantCount > 0 || !photoSrc || !inView) return undefined;
    let active = true;
    dominantImageColor(photoSrc).then((color) => {
      if (active && color) setPrimaryColor(color);
    });
    return () => { active = false; };
  }, [variantCount, photoSrc, inView]);

  if (variantCount > 0) {
    const colors = String(product.variant_colors || '').split('|').filter(Boolean);
    const shown = colors.slice(0, 4);
    const extra = Math.max(0, variantCount - shown.length);
    return <div className="variant-summary" aria-label={`${variantCount} varian`}>
      <span>{variantCount} varian</span>
      <div className="variant-summary-dots">
        {shown.map((color) => <i key={color} className="variant-dot" style={{ background: resolveVariantDotColor(color) }} title={color} aria-label={color} />)}
        {extra > 0 && <em className="variant-dot-more">+{extra}</em>}
      </div>
    </div>;
  }

  if (!photoSrc) return null;

  return <div ref={summaryRef} className="variant-summary" aria-label="Warna utama produk">
    <span>Tanpa varian</span>
    <div className="variant-summary-dots">
      <i className="variant-dot" style={{ background: primaryColor || '#8292a1' }} title="Warna utama produk" aria-label="Warna utama produk" />
    </div>
  </div>;
}

export default function ProductsPage() {
  const [products, setProducts] = useState([]);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({ search: '', sort: 'name', status: 'active', branchId: '', categoryIds: [], page: 1 });
  const { search, sort, status, branchId, categoryIds, page } = filters;
  const [view, setView] = useState('grid');
  const [branches, setBranches] = useState([]);
  const [categories, setCategories] = useState([]);
  const { user, resolved, activeBranchId } = useAppSession();
  const isOwner = user?.role === 'owner';
  const isGudang = user?.role === 'gudang';
  const [barcodeProduct, setBarcodeProduct] = useState(null);
  const [barcodeCopies, setBarcodeCopies] = useState(1);
  const [barcodePortalTarget, setBarcodePortalTarget] = useState(null);
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [categoryPortalTarget, setCategoryPortalTarget] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const loadSeq = useRef(0);
  const [reload, setReload] = useState(0);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [mutating, setMutating] = useState(false);
  const mutationLock = useRef(false);
  const [failures, setFailures] = useState([]);
  const [openActionMenuId, setOpenActionMenuId] = useState(null);

  useEffect(() => {
    if (openActionMenuId === null) return undefined;
    const onPointerDown = (event) => {
      if (!event.target?.closest?.('.product-more-wrap')) setOpenActionMenuId(null);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpenActionMenuId(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openActionMenuId]);

  useEffect(() => {
    setBarcodePortalTarget(document.body);
    setCategoryPortalTarget(document.body);
  }, []);

  useEffect(() => {
    if (!categoryOpen) return undefined;
    const onKeyDown = (event) => { if (event.key === 'Escape') setCategoryOpen(false); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [categoryOpen]);

  function changeFilter(key, value) {
    ++loadSeq.current;
    setLoading(true);
    setProducts([]);
    setSelected(new Set());
    setFailures([]);
    setMessage('');
    setFilters((current) => ({ ...current, [key]: value, ...(key !== 'page' ? { page: 1 } : {}) }));
  }

  useEffect(() => {
    if (!resolved) return;
    const seq = ++loadSeq.current;
    const controller = new AbortController();
    setLoading(true);
    setProducts([]);
    const timer = window.setTimeout(async () => {
      try {
        const queryFilters = { ...filters, branchId: isOwner ? activeBranchId || 'all' : branchId };
        const response = await fetch(`${apiUrl}/products?${productsQuery(queryFilters, { includeRackLocations: true })}`, { signal: controller.signal });
        const body = await response.json();
        if (seq !== loadSeq.current) return;
        if (!response.ok) throw new Error(body.message || 'Gagal memuat produk');
        const pages = Math.max(1, Number(body.totalPages) || 1);
        setProducts(body.data || []);
        setTotal(Number(body.total) || 0);
        setTotalPages(pages);
        if (filters.page > pages) setFilters((current) => ({ ...current, page: pages }));
      } catch (error) {
        if (seq === loadSeq.current && error.name !== 'AbortError') { setMessage(error.message); setTotal(0); }
      } finally {
        if (seq === loadSeq.current) setLoading(false);
      }
    }, 260);
    return () => { ++loadSeq.current; window.clearTimeout(timer); controller.abort(); };
  }, [filters, reload, resolved, isOwner, activeBranchId, branchId]);

  useEffect(() => {
    if (!resolved) return;
    const controller = new AbortController();
    fetch(`${apiUrl}/products/categories`, { signal: controller.signal })
      .then((response) => response.json())
      .then(({ data }) => {
        if (!Array.isArray(data)) return;
        setCategories(data);
        const activeIds = new Set(data.map(({ id }) => Number(id)));
        setFilters((current) => {
          const activeSelection = current.categoryIds.filter((id) => activeIds.has(id));
          return activeSelection.length === current.categoryIds.length
            ? current
            : { ...current, categoryIds: activeSelection, page: 1 };
        });
      })
      .catch(() => {});
    return () => controller.abort();
  }, [resolved, reload]);

  useEffect(() => {
    if (!isGudang) return;
    const controller = new AbortController();
    fetch(`${apiUrl}/settings/branches`, { signal: controller.signal })
      .then((r) => r.json())
      .then((b) => {
        const list = (b.data || []).filter((br) => br.is_active);
        setBranches(list.filter((br) => br.type === 'gudang'));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [isGudang]);

  const effectiveBranchId = isOwner ? activeBranchId : branchId;

  const mediaUrl = (photoPath) => photoPath ? `${apiUrl.replace('/api', '')}${photoPath}` : '';

  async function copyProduct(product) {
    if (mutationLock.current || loading || !product.capabilities?.copy) return;
    if (!window.confirm(`Salin "${product.name}"? Varian, harga grosir, dan foto ikut disalin (stok mulai 0).`)) return;
    mutationLock.current = true;
    setMutating(true);
    try {
      const r = await fetch(`${apiUrl}/products/${product.id}/copy${productBranchQuery(product)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const b = await r.json();
      if (!r.ok) throw new Error(b.message);
      setMessage('Produk disalin. Periksa daftar untuk mengedit SKU/barcode.');
      setReload((value) => value + 1);
    } catch (e) { setMessage(e.message); }
    finally { mutationLock.current = false; setMutating(false); }
  }

  async function deleteProduct(product) {
    if (mutationLock.current || loading || !product.capabilities?.delete) return;
    if (!window.confirm(`Hapus "${product.name}"? Produk dengan stok tersisa tidak dapat dihapus. Produk stok nol yang memiliki riwayat akan dinonaktifkan; produk kosong tanpa riwayat dihapus permanen.`)) return;
    mutationLock.current = true;
    setMutating(true);
    try {
      const r = await fetch(`${apiUrl}/products/${product.id}${productBranchQuery(product)}`, { method: 'DELETE', headers: {} });
      const b = await r.json();
      if (!r.ok) throw new Error(b.message);
      setMessage(b.data.message);
      setSelected((previous) => new Set([...previous].filter((id) => id !== product.id)));
      setReload((value) => value + 1);
    } catch (e) { setMessage(e.message); }
    finally { mutationLock.current = false; setMutating(false); }
  }

  function toggleSelect(id) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    setSelected((prev) => (deletableProducts.every((row) => prev.has(row.id)) ? new Set() : new Set(deletableProducts.map((p) => p.id))));
  }

  async function deleteSelected() {
    if (!selected.size || loading || mutationLock.current) return;
    if (selected.size > 200) { setMessage('Maksimal 200 produk dalam satu kali hapus. Kurangi pilihan dulu.'); return; }
    const count = selected.size;
    if (!window.confirm(`Hapus ${count} produk terpilih? Produk dengan stok tersisa ditolak. Produk stok nol dengan riwayat dinonaktifkan; produk kosong tanpa riwayat dihapus permanen.`)) return;
    mutationLock.current = true;
    setMutating(true);
    try {
      const result = await bulkDeleteProducts(products, [...selected], async (payload) => {
        const r = await fetch(`${apiUrl}/products/bulk-delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
        const b = await r.json();
        if (!r.ok && !Array.isArray(b.data?.failed)) throw Object.assign(new Error(b.message || 'Gagal menghapus produk'), { status: r.status });
        return b.data;
      });
      setMessage(`${result.deleted} produk dihapus, ${result.deactivated} dinonaktifkan, ${result.failedIds.length} gagal.`);
      setFailures(result.failures.map((failure) => ({ ...failure, name: products.find((product) => product.id === failure.id)?.name || `Produk #${failure.id}` })));
      setSelected(new Set(result.failedIds));
      setReload((value) => value + 1);
    } catch (e) { setMessage(e.message); }
    finally { mutationLock.current = false; setMutating(false); }
  }

  function printProductBarcode() {
    if (!barcodeProduct) return;
    try {
      printBarcodeItems([{
        ...barcodeProduct,
        barcode_value: getBarcodeValue(barcodeProduct),
        variant_color: '',
        copies: Math.max(1, Math.min(99, Number.parseInt(barcodeCopies, 10) || 1)),
      }]);
    } catch (error) {
      setMessage(error.message || 'Lembar barcode gagal disiapkan.');
    }
  }

  const barcodePreview = barcodeProduct ? {
    ...barcodeProduct,
    barcode_value: getBarcodeValue(barcodeProduct),
    variant_color: '',
  } : null;
  const selectionPlacement = getProductSelectionPlacement(view);
  const deletableProducts = products.filter((product) => product.capabilities?.delete);

  return <AppShell title="Produk & Inventori" eyebrow="KATALOG PRODUK" actions={<><button type="button" className="button-link" onClick={() => setCategoryOpen(true)}>Kelola Kategori</button><a className="button-link" href="/inventory/barcodes">Cetak Barcode</a><a className="button-link" href="/products/photos">Upload Foto Massal</a><a className="button-link" href="/products/excel">Excel Massal</a><a className="button-link" href="/products/new">Tambah Produk</a></>}>
    <section className="panel catalog-panel">
      <div className="section-heading" style={{ alignItems: 'center', marginBottom: 14 }}>
        <div><h2>Daftar Produk</h2><p>Cari nama, SKU, atau barcode. Kelola foto, video, varian, dan cetak barcode dari daftar ini.</p></div>
        <div className="catalog-view-controls">
          <span className="item-count">{loading ? 'Memuat…' : `${total} produk · ${products.length} ditampilkan`}</span>
          <select value={status} disabled={mutating} onChange={(event) => changeFilter('status', event.target.value)} aria-label="Filter status produk" style={{ minHeight: 36, padding: '0 .6rem', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--background)', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>
            <option value="active">Produk aktif</option>
            <option value="inactive">Nonaktif / Hidden</option>
            <option value="all">Semua status</option>
          </select>
          <select value={sort} disabled={mutating} onChange={(event) => changeFilter('sort', event.target.value)} aria-label="Urutkan produk" style={{ minHeight: 36, padding: '0 .6rem', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--background)', fontSize: 'var(--fs-sm)', fontWeight: 600 }}>
            <option value="name">Nama A-Z</option><option value="name_desc">Nama Z-A</option><option value="newest">Terbaru</option><option value="oldest">Terlama</option><option value="price_asc">Harga termurah</option><option value="price_desc">Harga termahal</option><option value="stock_asc">Stok terendah</option><option value="stock_desc">Stok tertinggi</option>
          </select>
          <div className="view-segmented">
            <button type="button" className={view === 'grid' ? 'view-button selected' : 'view-button'} onClick={() => setView('grid')} aria-pressed={view === 'grid'}>Grid</button>
            <button type="button" className={view === 'list' ? 'view-button selected' : 'view-button'} onClick={() => setView('list')} aria-pressed={view === 'list'}>Daftar</button>
          </div>
        </div>
      </div>
      <div className="catalog-toolbar">
        <label style={{ alignSelf: 'start' }}>Cari produk<input type="search" value={search} disabled={mutating} onChange={(event) => changeFilter('search', event.target.value)} placeholder="Nama, SKU, atau barcode" autoComplete="off" /></label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <div className={categoryStyles.filter} role="group" aria-label="Filter kategori">
            <span>Kategori</span>
            <details className={categoryStyles.additional}>
              <summary>{categoryIds.length ? `${categoryIds.length} kategori dipilih` : 'Semua kategori'}</summary>
              <div className={categoryStyles.options}>
                {categories.map(({ id, name }) => {
                  const value = Number(id);
                  return <label key={id}>
                    <input type="checkbox" checked={categoryIds.includes(value)} disabled={mutating} onChange={(event) => changeFilter('categoryIds', event.target.checked
                      ? [...categoryIds, value]
                      : categoryIds.filter((selectedId) => selectedId !== value))} />
                    {name}
                  </label>;
                })}
                {!categories.length && <span>Kategori belum tersedia</span>}
              </div>
              {categoryIds.length > 0 && <button type="button" className={`secondary ${categoryStyles.reset}`} disabled={mutating} onClick={() => changeFilter('categoryIds', [])}>Reset kategori</button>}
            </details>
          </div>
          {isGudang && (
            <label style={{ flex: '1 1 140px' }}>Gudang / Cabang<select value={branchId} disabled={mutating} onChange={(event) => changeFilter('branchId', event.target.value)}>
              <option value="">Gudang saya</option>
              <option value="all">Semua Gudang</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select></label>
          )}
        </div>
      </div>
      <div className={selected.size > 0 ? 'selection-toolbar active' : 'selection-toolbar'}>
        <label style={{ display: 'inline-flex', gap: '.5rem', alignItems: 'center', fontSize: 'var(--fs-sm)', fontWeight: 600, cursor: 'pointer', minHeight: 36 }}>
          <input type="checkbox" disabled={loading || mutating || !deletableProducts.length} checked={deletableProducts.length > 0 && deletableProducts.every((row) => selected.has(row.id))} onChange={toggleSelectAll} style={{ width: 20, height: 20, accentColor: 'var(--primary)', cursor: 'pointer' }} />
          Pilih semua di halaman ini ({deletableProducts.length})
        </label>
        <span className="spacer" />
        {selected.size > 0 && (
          <>
          <span style={{ padding: '.32rem .65rem', borderRadius: 999, background: 'var(--primary)', color: '#fff', fontWeight: 700, fontSize: 'var(--fs-sm)', whiteSpace: 'nowrap' }}>
            {selected.size} dipilih
          </span>
          <button type="button" className="small secondary" disabled={mutating} onClick={() => { setSelected(new Set()); setFailures([]); }} style={{ minHeight: 34 }}>Batalkan</button>
          <button type="button" className="small" disabled={loading || mutating} onClick={deleteSelected} style={{ minHeight: 34, background: '#dc2626', borderColor: '#dc2626', color: '#fff' }}>{mutating ? 'Memproses…' : 'Hapus terpilih'}</button>
          </>
        )}
      </div>
      {message && <p className="message" role="status">{message}</p>}
      {failures.length > 0 && <div className="catalog-failures" role="alert"><strong>Produk gagal tetap dipilih untuk dicoba lagi.</strong><ul>{failures.map((failure) => <li key={failure.id}>{failure.name}: {failure.message}{failure.status ? ` (${failure.status})` : ''}</li>)}</ul></div>}
      {loading ? <p>Memuat produk…</p> : <div className={`product-list ${view === 'grid' ? 'grid-view' : ''}`}>{products.map((product) => <article key={product.id} className="product-row product-card" style={selected.has(product.id) ? { outline: '2px solid var(--primary)', outlineOffset: 2, borderRadius: 12 } : undefined}>
        {selectionPlacement === 'column' && <label className="product-select-control product-select-control--list">
          <input type="checkbox" disabled={mutating || !product.capabilities?.delete} checked={selected.has(product.id)} onChange={() => toggleSelect(product.id)} aria-label={`Pilih ${product.name}`} />
        </label>}
        <div className="product-photo" style={{ position: 'relative' }}>{product.photo_path ? <img src={mediaUrl(product.photo_path)} alt={`Foto ${product.name}`} loading="lazy" style={product.photo_transform ? (()=>{const t=(product.photo_transform||'').split(',').map(Number); return {objectFit:'cover',objectPosition:'center',transform:`translate(${t[1]||0}%,${t[2]||0}%) scale(${t[0]})`,width:'100%',height:'100%'};})():{}} /> : <span>Tanpa foto</span>}
          {selectionPlacement === 'thumbnail' && <label className="product-select-control">
            <input type="checkbox" disabled={mutating || !product.capabilities?.delete} checked={selected.has(product.id)} onChange={() => toggleSelect(product.id)} aria-label={`Pilih ${product.name}`} />
          </label>}</div>
        <div className="product-description product-card__content">
          <div className="product-card__identity">
            <strong>{product.name}{(product.is_active === false || Number(product.is_active) === 0) && <span className="tag" style={{ marginLeft: 6, background: '#fee2e2', color: '#991b1b' }}>Nonaktif</span>}</strong>
            <span>{product.categories?.map(({ name }) => name).join(', ') || product.category_name || 'Tanpa kategori'}</span>
          </div>
          <ProductRackLocations product={product} includeBranchName={effectiveBranchId === 'all'} />
          <ProductVariantSummary product={product} photoSrc={mediaUrl(product.photo_path)} />
          <div className="product-actions">
            <button type="button" className="icon-action" title="Cetak barcode" aria-label={`Cetak barcode ${product.name}`} onClick={() => { setOpenActionMenuId(null); setBarcodeProduct(product); setBarcodeCopies(1); }}><Barcode size={15} /></button>
            {product.capabilities?.edit && !mutating ? <a className="icon-action" title="Kelola produk" aria-label={`Kelola ${product.name}`} href={`/products/${product.id}/edit${productBranchQuery(product)}`}><Pencil size={15} /></a> : <button type="button" className="icon-action" disabled aria-label={`Kelola ${product.name}`} title="Tidak memiliki izin edit di cabang produk ini"><Pencil size={15} /></button>}
            <button type="button" className="icon-action danger" aria-label={`Hapus ${product.name}`} disabled={mutating || !product.capabilities?.delete} title={product.capabilities?.delete ? 'Hapus produk' : 'Tidak memiliki izin hapus di cabang produk ini'} onClick={() => { setOpenActionMenuId(null); deleteProduct(product); }}><Trash2 size={15} /></button>
            <div className="product-more-wrap">
              <button
                type="button"
                className="icon-action product-more-trigger"
                title="Aksi lainnya"
                aria-label={`Aksi lainnya untuk ${product.name}`}
                aria-haspopup="menu"
                aria-expanded={openActionMenuId === product.id}
                onClick={() => setOpenActionMenuId((current) => (current === product.id ? null : product.id))}
              >
                <MoreVertical size={15} />
              </button>
              {openActionMenuId === product.id && (
                <div className="product-more-menu" role="menu" aria-label={`Menu aksi ${product.name}`}>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={mutating || !product.capabilities?.copy}
                    onClick={() => { setOpenActionMenuId(null); copyProduct(product); }}
                  >
                    <Copy size={14} aria-hidden="true" />
                    <span>Salin produk</span>
                  </button>
                  <a
                    role="menuitem"
                    href={`/products/${product.id}/history${productBranchQuery(product)}`}
                    onClick={() => setOpenActionMenuId(null)}
                  >
                    <History size={14} aria-hidden="true" />
                    <span>Riwayat stok</span>
                  </a>
                </div>
              )}
            </div>
          </div>
          {(!product.capabilities?.edit || !product.capabilities?.copy || !product.capabilities?.delete) && <small className="product-permissions">Aksi yang redup tidak diizinkan untuk akun Anda di cabang produk ini.</small>}
        </div>
        <div className="product-card__inventory">
          <strong>Rp{Number(product.price).toLocaleString('id-ID')}</strong>
          <span className={`product-stock-pill ${Number(product.stock) <= 0 ? 'is-empty' : Number(product.stock) <= Number(product.min_stock || 5) ? 'is-low' : 'is-ok'}`}>Stok {product.stock}</span>
        </div>
      </article>)}{!products.length && <div className="empty-state"><strong>Produk tidak ditemukan.</strong><span>Coba kata kunci lain atau tambahkan produk baru.</span><a href="/products/new">Tambah produk</a></div>}</div>}
      <nav className="catalog-pagination" aria-label="Paginasi produk">
        <button type="button" className="secondary" disabled={loading || mutating || page <= 1} onClick={() => changeFilter('page', page - 1)}>Sebelumnya</button>
        <span>Halaman {page} dari {totalPages}</span>
        <button type="button" className="secondary" disabled={loading || mutating || page >= totalPages} onClick={() => changeFilter('page', page + 1)}>Berikutnya</button>
      </nav>
    </section>

    {barcodeProduct && barcodePortalTarget && createPortal((
      <div onClick={() => setBarcodeProduct(null)} className="barcode-print-dialog-overlay" role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,.55)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflowY: 'auto', overscrollBehavior: 'contain', zIndex: 100, padding: 20 }}>
        <div onClick={(e) => e.stopPropagation()} className="barcode-print-dialog" style={{ background: 'var(--card, #fff)', color: 'var(--foreground, #0f172a)', border: '1px solid var(--border, #e2e8f0)', borderRadius: 14, padding: 20, maxWidth: 420, width: '100%', boxShadow: '0 24px 60px rgba(15,23,42,.3)' }}>
          <div className="barcode-print-dialog-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <strong style={{ fontSize: 15 }}>Cetak Barcode: {barcodeProduct.name}</strong>
            <button type="button" onClick={() => setBarcodeProduct(null)} aria-label="Tutup" style={{ width: 30, height: 30, borderRadius: 8, border: 'none', background: 'var(--muted, #f1f5f9)', fontSize: 16, cursor: 'pointer', color: 'var(--muted-foreground, #475569)' }}>×</button>
          </div>
          <p style={{ margin: '0 0 8px', color: 'var(--muted-foreground, #475569)', fontSize: 'var(--fs-sm)' }}>Pratinjau satu label. Cetak akan mengulang salinan pada lembar A6, 24 label per halaman.</p>
          {barcodePreview?.barcode_value ? <div className="barcode-print-area" aria-label="Pratinjau label barcode" style={{ display: 'flex', justifyContent: 'center' }}>
            <BarcodeLabel item={barcodePreview} />
          </div> : <p role="status" style={{ margin: '12px 0', color: 'var(--muted-foreground, #475569)' }}>Produk ini belum memiliki barcode atau SKU. Tambahkan salah satunya sebelum mencetak.</p>}
          <div className="barcode-print-dialog-actions" style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 14 }}>
            <label style={{ flex: 1 }}>Jumlah salinan<input type="number" min="1" max="99" value={barcodeCopies} onChange={(e) => setBarcodeCopies(e.target.value)} /></label>
            <button type="button" onClick={printProductBarcode} disabled={!barcodePreview?.barcode_value} style={{ flex: 1, minHeight: 42, borderRadius: 8, border: 'none', background: '#1e3a5f', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Cetak {Math.max(1, Math.min(99, Number.parseInt(barcodeCopies, 10) || 1))} label</button>
          </div>
        </div>
      </div>
    ), barcodePortalTarget)}

    {categoryOpen && categoryPortalTarget && createPortal((
      <div className="modal-backdrop" role="presentation" onClick={() => setCategoryOpen(false)}>
        <section
          className="panel"
          role="dialog"
          aria-modal="true"
          aria-labelledby="category-manager-title"
          onClick={(event) => event.stopPropagation()}
          style={{ width: '100%', maxWidth: 760, maxHeight: '90vh', overflowY: 'auto', margin: 0 }}
        >
          <div className="section-heading" style={{ alignItems: 'flex-start', marginBottom: 12 }}>
            <div>
              <h2 id="category-manager-title" style={{ margin: 0 }}>Kelola Kategori</h2>
              <p className="muted" style={{ margin: '.25rem 0 0', fontSize: 'var(--fs-sm)' }}>Tambah, ubah, hapus, dan atur urutan kategori. Urutan ini dipakai filter katalog dan landing page.</p>
            </div>
            <button type="button" className="icon-action" aria-label="Tutup kelola kategori" onClick={() => setCategoryOpen(false)}>×</button>
          </div>
          <CategoryManager
            api={apiUrl}
            headers={() => ({ 'Content-Type': 'application/json' })}
            embedded
            onChange={() => setReload((value) => value + 1)}
          />
        </section>
      </div>
    ), categoryPortalTarget)}
  </AppShell>;
}
