const MOTION_MODES = ['full', 'reduced', 'off'];

// Preferensi gerak: pilihan eksplisit pengguna (pos_motion) menang; kalau belum
// dipilih, ikuti setelan sistem (prefers-reduced-motion).
function prefersReducedMotion() {
  try {
    return typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function resolveMotion(stored) {
  // Daftar ditulis di dalam fungsi supaya ikut terserialisasi ke preferencesScript.
  if (['full', 'reduced', 'off'].includes(stored)) return stored;
  return prefersReducedMotion() ? 'reduced' : 'full';
}

function readPreferences(storage) {
  try {
    const brand = storage.getItem('pos_brand_theme');
    return {
      collapsed: storage.getItem('pos_sidebar_collapsed') === 'true',
      theme: storage.getItem('pos_theme') === 'dark' ? 'dark' : 'light',
      brandTheme: ['blue', 'ocean', 'cyan', 'teal', 'green', 'olive', 'indigo', 'purple', 'rose', 'crimson', 'sunset', 'amber', 'mocha', 'slate', 'custom'].includes(brand) ? brand : '',
      motion: resolveMotion(storage.getItem('pos_motion')),
    };
  } catch {
    return { collapsed: false, theme: 'light', brandTheme: '', motion: resolveMotion('') };
  }
}

function readBrandAppearance(storage) {
  const validHex = (val) => typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim()) ? val.trim().toLowerCase() : '';
  try {
    const sidebarStyle = storage.getItem('pos_brand_sidebar_style') === 'solid' ? 'solid' : 'gradient';
    const rawScale = Number(storage.getItem('pos_brand_font_scale'));
    const fontScale = Number.isFinite(rawScale) && rawScale >= 85 && rawScale <= 125 ? Math.round(rawScale) : 100;
    let custom = null;
    const rawCustom = storage.getItem('pos_brand_custom');
    if (rawCustom) {
      const parsed = JSON.parse(rawCustom);
      if (parsed && typeof parsed === 'object') {
        const button = validHex(parsed.button);
        const sidebarTop = validHex(parsed.sidebarTop);
        const sidebarBottom = validHex(parsed.sidebarBottom);
        if (button || sidebarTop || sidebarBottom) custom = { button, sidebarTop, sidebarBottom };
      }
    }
    return { sidebarStyle, fontScale, custom };
  } catch {
    return { sidebarStyle: 'gradient', fontScale: 100, custom: null };
  }
}

function applyPreferences(preferences, element) {
  element.dataset.posCollapsed = String(preferences.collapsed);
  element.classList.toggle('dark', preferences.theme === 'dark');
  element.style.colorScheme = preferences.theme;
  element.dataset.motion = preferences.motion;
  if (preferences.brandTheme) element.dataset.theme = preferences.brandTheme;
}

function applyBrandAppearance(appearance, element) {
  if (!element) return;
  element.dataset.sidebarStyle = appearance?.sidebarStyle === 'solid' ? 'solid' : 'gradient';
  const rawScale = Number(appearance?.fontScale);
  const fontScale = Number.isFinite(rawScale) && rawScale >= 85 && rawScale <= 125 ? Math.round(rawScale) : 100;
  const custom = appearance?.custom;
  if (element.style && typeof element.style.setProperty === 'function') {
    if (fontScale !== 100) element.style.setProperty('--font-scale', String(fontScale / 100));
    else element.style.removeProperty('--font-scale');
    if (custom?.button) element.style.setProperty('--custom-action-bg', custom.button);
    else element.style.removeProperty('--custom-action-bg');
    if (custom?.sidebarTop) element.style.setProperty('--custom-sidebar-top', custom.sidebarTop);
    else element.style.removeProperty('--custom-sidebar-top');
    if (custom?.sidebarBottom) element.style.setProperty('--custom-sidebar-bottom', custom.sidebarBottom);
    else element.style.removeProperty('--custom-sidebar-bottom');
  }
}

// Same validated defaults during HTML parsing and hydration. No user data is
// interpolated into this script and storage failure must not block rendering.
// Helper ikut diserialisasi karena readPreferences memakainya.
const preferencesScript = `try{const prefersReducedMotion=${prefersReducedMotion.toString()};const resolveMotion=${resolveMotion.toString()};const readPreferences=${readPreferences.toString()};const readBrandAppearance=${readBrandAppearance.toString()};const applyPreferences=${applyPreferences.toString()};const applyBrandAppearance=${applyBrandAppearance.toString()};applyPreferences(readPreferences(localStorage),document.documentElement);applyBrandAppearance(readBrandAppearance(localStorage),document.documentElement)}catch(e){}`;

function createSessionLoader(fetchSession) {
  let pending;
  let cached;
  let generation = 0;
  return {
    load() {
      if (cached !== undefined) return Promise.resolve(cached);
      if (pending) return pending;
      const current = generation;
      pending = Promise.resolve().then(fetchSession).then((value) => {
        if (current === generation) cached = value;
        return value;
      }).finally(() => { if (current === generation) pending = undefined; });
      return pending;
    },
    reset() { generation += 1; cached = undefined; pending = undefined; },
  };
}

function createRequestSequence() {
  let sequence = 0;
  return {
    next() { sequence += 1; return sequence; },
    isCurrent(requestId) { return requestId === sequence; },
  };
}

function normalizeActiveBranchId(value, fallback = 'all') {
  const normalize = (candidate) => {
    if (candidate === 'all') return 'all';
    const numeric = Number(candidate);
    return Number.isSafeInteger(numeric) && numeric > 0 ? String(numeric) : null;
  };
  return normalize(value) || normalize(fallback) || 'all';
}

function createBranchQuery(role, activeBranchId) {
  return role === 'owner' ? { branch_id: normalizeActiveBranchId(activeBranchId) } : {};
}

function createUnsavedWorkRegistry() {
  const sources = new Map();
  return {
    register(key, isDirty) {
      sources.set(key, isDirty);
      return () => { if (sources.get(key) === isDirty) sources.delete(key); };
    },
    hasUnsavedWork() {
      for (const isDirty of sources.values()) {
        try { if (isDirty()) return true; } catch { /* A broken observer must not block switching. */ }
      }
      return false;
    },
  };
}

function readActiveBranchId(storage, fallback = 'all') {
  try { return normalizeActiveBranchId(storage.getItem('pos_active_branch_id'), fallback); }
  catch { return normalizeActiveBranchId(fallback); }
}

module.exports = {
  MOTION_MODES,
  resolveMotion,
  readPreferences,
  readBrandAppearance,
  applyPreferences,
  applyBrandAppearance,
  preferencesScript,
  createSessionLoader,
  createRequestSequence,
  normalizeActiveBranchId,
  createBranchQuery,
  createUnsavedWorkRegistry,
  readActiveBranchId,
};
