'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { Building2, Check, ChevronDown, Store, X } from 'lucide-react';
import { useAppSession } from './AppStateProvider';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

function branchLabel(branch) {
  return `${branch.type === 'gudang' ? 'Gudang' : 'Toko'} · ${branch.name}`;
}

function branchLogoUrl(branch) {
  const raw = String(branch?.store_logo || '').trim();
  if (!raw) return '';
  if (/^(https?:)?\/\//i.test(raw) || raw.startsWith('data:')) return raw;
  const base = api.replace(/\/api\/?$/, '');
  return `${base}${raw.startsWith('/') ? '' : '/'}${raw}`;
}

export default function BranchSwitcher() {
  const pathname = usePathname();
  const storesOnly = pathname === '/pos';
  const { user, activeBranchId, setActiveBranchName, requestActiveBranchChange } = useAppSession();
  const [allBranches, setAllBranches] = useState([]);
  const [open, setOpen] = useState(false);
  const [panelStyle, setPanelStyle] = useState(null);
  const [message, setMessage] = useState('');
  const [failedLogos, setFailedLogos] = useState({});
  const trigger = useRef(null);
  const panel = useRef(null);

  useEffect(() => {
    if (user?.role !== 'owner') return undefined;
    let active = true;
    fetch(`${api}/settings/branches`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body.message || 'Daftar toko tidak dapat dimuat.');
        return (body.data || []).filter((branch) => branch.is_active === undefined || ![false, 0, '0'].includes(branch.is_active));
      })
      .then((items) => { if (active) setAllBranches(items); })
      .catch((error) => { if (active) setMessage(error.message); });
    return () => { active = false; };
  }, [user?.role]);

  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => panel.current?.querySelector('button:not(:disabled)')?.focus());
    function onKeyDown(event) {
      if (event.key === 'Escape') setOpen(false);
      if (event.key !== 'Tab') return;
      const focusable = [...(panel.current?.querySelectorAll('button:not(:disabled)') || [])]
        .filter((element) => element.getClientRects().length > 0);
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open]);

  // Panel di-portal ke <body>, jadi posisinya harus dihitung dari tombol
  // pemicu. Tanpa ini, `position: absolute` menempel ke body dan panel
  // muncul jauh di bawah halaman (di desktop terlihat seperti tidak berfungsi).
  useEffect(() => {
    if (!open) return undefined;
    const update = () => {
      const rect = trigger.current?.getBoundingClientRect();
      if (!rect || !window.matchMedia('(min-width: 821px)').matches) { setPanelStyle(null); return; }
      const width = Math.min(360, window.innerWidth - 32);
      const left = Math.round(Math.max(16, Math.min(rect.right - width, window.innerWidth - width - 16)));
      const originX = Math.round(Math.max(16, Math.min(width - 16, rect.left + rect.width / 2 - left)));
      setPanelStyle({
        position: 'fixed',
        top: Math.round(rect.bottom + 8),
        left,
        right: 'auto',
        width,
        maxHeight: `min(70vh, ${Math.max(240, window.innerHeight - rect.bottom - 24)}px)`,
        transformOrigin: `${originX}px -8px`,
      });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open]);

  const branches = storesOnly ? allBranches.filter((branch) => branch.type !== 'gudang') : allBranches;
  const selected = allBranches.find((branch) => String(branch.id) === String(activeBranchId));
  const selectedLogo = branchLogoUrl(selected);
  const currentLabel = activeBranchId === 'all' ? 'Semua Toko/Gudang' : selected ? branchLabel(selected) : 'Memuat toko…';

  useEffect(() => {
    if (user?.role !== 'owner') return;
    if (activeBranchId === 'all') setActiveBranchName('Semua Toko');
    else setActiveBranchName(selected?.name || '');
  }, [activeBranchId, selected?.name, setActiveBranchName, user?.role]);

  if (user?.role !== 'owner') return null;

  function markLogoFailed(url) {
    if (!url) return;
    setFailedLogos((current) => (current[url] ? current : { ...current, [url]: true }));
  }

  function choose(value) {
    setMessage('');
    if (requestActiveBranchChange(value)) setOpen(false);
  }

  return (
    <div className={`branch-switcher${open ? ' is-open' : ''}`}>
      <button
        ref={trigger}
        type="button"
        className="branch-switcher-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Toko aktif: ${currentLabel}. Ganti toko`}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="branch-switcher-avatar" aria-hidden="true">
          {activeBranchId === 'all'
            ? <Building2 size={15} />
            : (selectedLogo && !failedLogos[selectedLogo]
              ? <img src={selectedLogo} alt="" className="branch-switcher-logo" onError={() => markLogoFailed(selectedLogo)} />
              : (selected?.name || 'A').trim().charAt(0).toUpperCase())}
        </span>
        <span className="branch-switcher-copy">
          <strong className="branch-switcher-name">{activeBranchId === 'all' ? 'Semua Toko' : selected?.name || currentLabel}</strong>
          {selected?.address ? <small className="branch-switcher-address">{selected.address}</small> : null}
        </span>
        <ChevronDown aria-hidden="true" size={15} className="branch-switcher-chevron" />
      </button>
      {open && typeof document !== 'undefined' && createPortal(<>
        <button type="button" className="branch-switcher-backdrop" aria-label="Tutup pilihan toko" onClick={() => setOpen(false)} />
        <section ref={panel} className="branch-switcher-panel" style={panelStyle || undefined} role="dialog" aria-modal="true" aria-label={storesOnly ? 'Pilih toko' : 'Pilih toko atau gudang'}>
          <header className="branch-switcher-heading">
            <div><strong>{storesOnly ? 'Pilih toko' : 'Pilih toko / gudang'}</strong><small>{storesOnly ? 'Pilih toko aktif untuk transaksi POS.' : 'Filter berlaku di halaman yang mendukung konteks ini.'}</small></div>
            <button type="button" className="branch-switcher-close" aria-label="Tutup pilihan toko" onClick={() => setOpen(false)}><X aria-hidden="true" size={18} /></button>
          </header>
          {message && <p className="branch-switcher-error" role="alert">{message}</p>}
          <div className="branch-switcher-options">
            {!storesOnly && (
              <button type="button" className={`branch-option${activeBranchId === 'all' ? ' selected' : ''}`} onClick={() => choose('all')}>
                <span className="branch-switcher-option-icon"><Building2 aria-hidden="true" size={17} /></span>
                <span><strong>Semua Toko/Gudang</strong><small>Agregat untuk halaman yang mendukung</small></span>
                {activeBranchId === 'all' && <Check aria-hidden="true" size={17} />}
              </button>
            )}
            {branches.map((branch) => {
              const logoUrl = branchLogoUrl(branch);
              return (
                <button type="button" key={branch.id} className={`branch-option${String(activeBranchId) === String(branch.id) ? ' selected' : ''}`} onClick={() => choose(String(branch.id))}>
                  <span className="branch-switcher-option-icon">
                    {logoUrl && !failedLogos[logoUrl]
                      ? <img src={logoUrl} alt="" className="branch-switcher-logo" onError={() => markLogoFailed(logoUrl)} />
                      : (branch.type === 'gudang' ? <Building2 aria-hidden="true" size={17} /> : <Store aria-hidden="true" size={17} />)}
                  </span>
                  <span><strong>{branchLabel(branch)}</strong>{branch.address && <small>{branch.address}</small>}</span>
                  {String(activeBranchId) === String(branch.id) && <Check aria-hidden="true" size={17} />}
                </button>
              );
            })}
            {!branches.length && !message && <p className="branch-switcher-loading">Memuat daftar toko…</p>}
          </div>
        </section>
      </>, document.body)}
    </div>
  );
}
