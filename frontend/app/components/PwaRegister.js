'use client';

import { useEffect } from 'react';

const ASSET_RELOAD_KEY = 'anyostore_asset_reload_at';
const ASSET_RELOAD_COOLDOWN_MS = 15000;

function triggerSingleAssetReload() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  try {
    const now = Date.now();
    const last = Number(window.sessionStorage.getItem(ASSET_RELOAD_KEY) || '0');
    if (last && now - last < ASSET_RELOAD_COOLDOWN_MS) return;
    window.sessionStorage.setItem(ASSET_RELOAD_KEY, String(now));
  } catch {
    // Abaikan kegagalan sessionStorage di mode privat ketat.
  }
  window.location.reload();
}

function hasBrokenStaticStylesheet() {
  const links = document.querySelectorAll('link[rel="stylesheet"]');
  for (const link of links) {
    const href = String(link.href || '');
    if (!href.includes('/_next/static/')) continue;
    try {
      if (link.sheet === null) return true;
    } catch {
      // Abaikan jika akses stylesheet diblokir.
    }
  }
  return false;
}

export default function PwaRegister() {
  useEffect(() => {
    const onAssetError = (event) => {
      const target = event?.target;
      if (!target || typeof target !== 'object') return;
      const tag = String(target.tagName || '').toUpperCase();
      if (tag === 'LINK' && target.rel === 'stylesheet' && String(target.href || '').includes('/_next/static/')) {
        triggerSingleAssetReload();
      } else if (tag === 'SCRIPT' && String(target.src || '').includes('/_next/static/')) {
        triggerSingleAssetReload();
      }
    };
    window.addEventListener('error', onAssetError, true);

    const onLoad = () => {
      if (hasBrokenStaticStylesheet()) {
        triggerSingleAssetReload();
        return;
      }
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(() => {});
      }
    };

    if (document.readyState === 'complete') onLoad();
    else window.addEventListener('load', onLoad, { once: true });

    return () => {
      window.removeEventListener('error', onAssetError, true);
      window.removeEventListener('load', onLoad);
    };
  }, []);

  return null;
}
