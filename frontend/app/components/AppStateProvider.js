'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  applyPreferences,
  applyBrandAppearance,
  readBrandAppearance,
  createSessionLoader,
  createUnsavedWorkRegistry,
  normalizeActiveBranchId,
  readActiveBranchId,
  readPreferences,
} from './app-state.cjs';

const AppStateContext = createContext(null);
const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

export default function AppStateProvider({ children }) {
  const pathname = usePathname();
  const [preferences, setPreferences] = useState({ collapsed: false, theme: 'light', brandTheme: '' });
  const [session, setSession] = useState({ user: null, resolved: false });
  const [activeBranchId, setActiveBranchId] = useState('');
  const [activeBranchName, setActiveBranchName] = useState('');
  const [openGroups, setOpenGroups] = useState({});
  const generation = useRef(0);
  const loader = useRef(null);
  const unsavedWork = useRef(null);
  if (!unsavedWork.current) unsavedWork.current = createUnsavedWorkRegistry();
  if (!loader.current) loader.current = createSessionLoader(async () => {
    const response = await fetch(`${api}/auth/me`);
    if (!response.ok) throw new Error('Sesi tidak tersedia');
    const body = await response.json();
    return body.data || null;
  });
  const settingsLoaded = useRef(false);
  const registerUnsavedWork = useCallback((key, isDirty) => unsavedWork.current.register(key, isDirty), []);
  const hasUnsavedWork = useCallback(() => unsavedWork.current.hasUnsavedWork(), []);

  useEffect(() => {
    const warnBeforeLeaving = (event) => {
      if (!hasUnsavedWork()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warnBeforeLeaving);
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving);
  }, [hasUnsavedWork]);

  useEffect(() => {
    const user = session.user;
    if (!user) return;
    if (user.role !== 'owner') {
      setActiveBranchId(user.branch_id ? String(user.branch_id) : '');
      setActiveBranchName(user.branch_name || '');
      return;
    }
    const fallback = user.branch_id ? String(user.branch_id) : 'all';
    let next = fallback;
    try { next = readActiveBranchId(window.localStorage, fallback); } catch { /* The account branch is a safe default. */ }
    setActiveBranchId(next);
    try { window.localStorage.setItem('pos_active_branch_id', next); } catch { /* Context remains available for this session. */ }
  }, [session.user]);

  useEffect(() => {
    function syncPreferences() {
      let next;
      try { next = readPreferences(window.localStorage); } catch { next = readPreferences(null); }
      applyPreferences(next, document.documentElement);
      setPreferences(next);
    }
    syncPreferences();
    window.addEventListener('storage', syncPreferences);
    return () => window.removeEventListener('storage', syncPreferences);
  }, []);

  useEffect(() => {
    const updateOrigin = (target) => {
      const trigger = target?.closest?.('button, a, [role="button"]');
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      if (!rect.width && !rect.height) return;
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const vx = window.innerWidth / 2;
      const vy = window.innerHeight / 2;
      const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
      const dx = Math.round(clamp((cx - vx) * 0.28, -120, 120));
      const dy = Math.round(clamp((cy - vy) * 0.28, -90, 90));
      const rootStyle = document.documentElement.style;
      rootStyle.setProperty('--m-origin-dx', `${dx}px`);
      rootStyle.setProperty('--m-origin-dy', `${dy}px`);
    };
    const onPointerDown = (event) => updateOrigin(event.target);
    const onKeyDown = (event) => {
      if (event.key === 'Enter' || event.key === ' ') updateOrigin(event.target);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, []);

  useEffect(() => {
    if (session.user?.role !== 'owner') return undefined;
    function syncActiveBranch(event) {
      if (event.key !== 'pos_active_branch_id' && event.key !== null) return;
      const fallback = session.user.branch_id ? String(session.user.branch_id) : 'all';
      let next = fallback;
      try { next = readActiveBranchId(window.localStorage, fallback); } catch { /* Keep a safe branch context. */ }
      if (next === activeBranchId) return;
      if (hasUnsavedWork() && !window.confirm('Toko aktif berubah di tab lain. Pekerjaan yang belum disimpan akan dikosongkan. Lanjutkan?')) {
        try { window.localStorage.setItem('pos_active_branch_id', activeBranchId || fallback); } catch { /* Keep this tab's current context. */ }
        return;
      }
      setActiveBranchId(next);
    }
    window.addEventListener('storage', syncActiveBranch);
    return () => window.removeEventListener('storage', syncActiveBranch);
  }, [activeBranchId, hasUnsavedWork, session.user]);

  const clearSession = useCallback(() => {
    generation.current += 1;
    loader.current.reset();
    settingsLoaded.current = false;
    setSession({ user: null, resolved: false });
    setOpenGroups({});
  }, []);

  useEffect(() => {
    // Halaman publik root tetap mengosongkan konteks staf. Halaman /login TIDAK
    // lagi dikosongkan: LoginPage memeriksa /auth/me untuk mengarahkan pengguna
    // yang sesinya masih sah, dan form login sekaligus menyiapkan sesi baru.
    if (pathname === '/') clearSession();
  }, [pathname, clearSession]);

  const ensureSession = useCallback(async () => {
    const current = generation.current;
    try {
      const user = await loader.current.load();
      if (current !== generation.current) return;
      setSession({ user, resolved: true });
      if (user && !settingsLoaded.current) {
        settingsLoaded.current = true;
        fetch(`${api}/settings`).then((r) => r.ok ? r.json() : null).then((body) => {
          if (current !== generation.current) return;
          const settingsData = body?.data || {};
          const brandTheme = settingsData.theme;
          const sidebarStyle = settingsData.theme_sidebar_style === 'solid' ? 'solid' : 'gradient';
          const rawFontScale = Number(settingsData.theme_font_scale);
          const fontScale = Number.isFinite(rawFontScale) && rawFontScale >= 85 && rawFontScale <= 125 ? Math.round(rawFontScale) : 100;
          const custom = {
            button: /^#[0-9a-fA-F]{6}$/.test(String(settingsData.theme_custom_button || '')) ? String(settingsData.theme_custom_button).toLowerCase() : '',
            sidebarTop: /^#[0-9a-fA-F]{6}$/.test(String(settingsData.theme_custom_sidebar_top || '')) ? String(settingsData.theme_custom_sidebar_top).toLowerCase() : '',
            sidebarBottom: /^#[0-9a-fA-F]{6}$/.test(String(settingsData.theme_custom_sidebar_bottom || '')) ? String(settingsData.theme_custom_sidebar_bottom).toLowerCase() : '',
          };
          applyBrandAppearance({ sidebarStyle, fontScale, custom }, document.documentElement);
          try {
            localStorage.setItem('pos_brand_sidebar_style', sidebarStyle);
            localStorage.setItem('pos_brand_font_scale', String(fontScale));
            localStorage.setItem('pos_brand_custom', JSON.stringify(custom));
          } catch { /* Storage is optional. */ }
          if (!['blue', 'ocean', 'cyan', 'teal', 'green', 'olive', 'indigo', 'purple', 'rose', 'crimson', 'sunset', 'amber', 'mocha', 'slate', 'custom'].includes(brandTheme)) return;
          document.documentElement.dataset.theme = brandTheme;
          try { localStorage.setItem('pos_brand_theme', brandTheme); } catch { /* Storage is optional. */ }
          setPreferences((previous) => ({ ...previous, brandTheme }));
        }).catch(() => {});
      }
    } catch {
      if (current === generation.current) setSession({ user: null, resolved: true });
    }
  }, []);

  const requestActiveBranchChange = useCallback((value) => {
    if (session.user?.role !== 'owner') return false;
    const next = normalizeActiveBranchId(value, activeBranchId || 'all');
    if (next === activeBranchId) return true;
    if (hasUnsavedWork() && !window.confirm('Ada transaksi atau keranjang yang belum disimpan. Berpindah toko akan mengosongkan pekerjaan tersebut. Lanjutkan?')) return false;
    setActiveBranchId(next);
    try { window.localStorage.setItem('pos_active_branch_id', next); } catch { /* Context remains available for this session. */ }
    return true;
  }, [activeBranchId, hasUnsavedWork, session.user]);

  function updatePreference(key, value) {
    const next = { ...preferences, [key]: value };
    applyPreferences(next, document.documentElement);
    setPreferences(next);
    try { localStorage.setItem(key === 'collapsed' ? 'pos_sidebar_collapsed' : 'pos_theme', String(value)); } catch { /* Preferences still work without storage. */ }
  }

  return <AppStateContext.Provider value={{
    ...preferences, ...session, activeBranchId, activeBranchName, setActiveBranchName, requestActiveBranchChange,
    registerUnsavedWork, hasUnsavedWork, ensureSession, clearSession, openGroups, setOpenGroups,
    toggleCollapse: () => updatePreference('collapsed', !preferences.collapsed),
    toggleTheme: () => updatePreference('theme', preferences.theme === 'dark' ? 'light' : 'dark'),
  }}>{children}</AppStateContext.Provider>;
}

export function useAppSession() {
  const state = useContext(AppStateContext);
  if (!state) throw new Error('AppStateProvider is required');
  const { ensureSession } = state;
  useEffect(() => { ensureSession(); }, [ensureSession]);
  return state;
}

export function useUnsavedWork(key, isDirty) {
  const { registerUnsavedWork } = useAppSession();
  const dirtyRef = useRef(Boolean(isDirty));
  dirtyRef.current = Boolean(isDirty);
  useEffect(() => registerUnsavedWork(key, () => dirtyRef.current), [key, registerUnsavedWork]);
}
