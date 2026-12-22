'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Info, LoaderCircle, X, XCircle } from 'lucide-react';
import { isExpectedRequestAbort } from './fetch-error-policy.cjs';
import { actionLabel, appendNotificationHistory, pageLabel } from './notification-history.cjs';

const ERROR_WORDS = /gagal|error|kesalahan|tidak dapat|tidak valid|wajib|pilih minimal|maksimal|ditolak|habis|kurang|token/i;
const SUCCESS_WORDS = /berhasil|tersimpan|disimpan|dibuat|diperbarui|ditambahkan|dibuka|ditutup|disetujui|dibayar|selesai/i;

function notificationType(message) {
  if (ERROR_WORDS.test(message)) return 'error';
  if (SUCCESS_WORDS.test(message)) return 'success';
  return 'info';
}

function responseMessage(body, fallback) {
  if (!body || typeof body !== 'object') return fallback;
  return body.message || body.error || body.errors?.[0]?.message || fallback;
}

// Saat sebuah request ditolak (403/404), sebutkan endpoint-nya supaya pesan
// "Akses ditolak" tidak ambigu: pengguna bisa melaporkan halaman/endpoint yang
// memicu tanpa harus membuka DevTools.
function requestDetail(url, method, status) {
  if (status !== 403 && status !== 404) return '';
  try {
    const parsed = new URL(String(url), window.location.origin);
    const path = parsed.pathname.replace(/^\/api/, '');
    return ` · ${method} ${path} (${status})`;
  } catch {
    return '';
  }
}

function isCompactPosRoute() {
  return typeof window !== 'undefined'
    && window.location.pathname === '/pos'
    && window.matchMedia('(max-width: 820px)').matches;
}

export default function NotificationCenter() {
  const [notice, setNotice] = useState(null);
  const [closing, setClosing] = useState(false);
  const pendingRequests = useRef(new Set());
  const requestSequence = useRef(0);
  const inlineMessageAt = useRef(0);
  const dismissTimer = useRef(null);
  const exitTimer = useRef(null);
  const successTimer = useRef(null);
  const lastNotice = useRef({ message: '', at: 0 });
  const lastMutation = useRef('');

  const clearTimers = useCallback(() => {
    window.clearTimeout(dismissTimer.current);
    window.clearTimeout(exitTimer.current);
    window.clearTimeout(successTimer.current);
  }, []);

  const dismissSmoothly = useCallback(() => {
    window.clearTimeout(dismissTimer.current);
    window.clearTimeout(exitTimer.current);
    setClosing(true);
    exitTimer.current = window.setTimeout(() => {
      setNotice(null);
      setClosing(false);
    }, 160);
  }, []);

  const show = useCallback((type, message, options = {}) => {
    const cleanMessage = String(message || '').trim();
    if (!cleanMessage) return;

    const now = Date.now();
    if (type !== 'loading' && lastNotice.current.message === cleanMessage && now - lastNotice.current.at < 900) return;
    if (type !== 'loading') {
      lastNotice.current = { message: cleanMessage, at: now };
      appendNotificationHistory({ type, message: cleanMessage, source: pageLabel(window.location.pathname), createdAt: now });
    }

    if (isCompactPosRoute() && (type === 'loading' || type === 'success')) {
      if (type === 'success') setNotice((current) => current?.type === 'loading' ? null : current);
      return;
    }

    window.clearTimeout(dismissTimer.current);
    window.clearTimeout(exitTimer.current);
    setClosing(false);
    setNotice({ type, message: cleanMessage });

    if (type !== 'loading') {
      dismissTimer.current = window.setTimeout(() => dismissSmoothly(), options.duration || (type === 'error' ? 4500 : 2400));
    }
  }, [dismissSmoothly]);

  const close = useCallback(() => {
    if (notice?.type === 'loading') return;
    dismissSmoothly();
  }, [dismissSmoothly, notice]);

  useEffect(() => {
    const originalFetch = window.fetch.bind(window);

    window.posNotify = {
      loading: (message = 'Sedang memproses…') => show('loading', message),
      success: (message) => show('success', message),
      error: (message) => show('error', message),
      info: (message) => show('info', message),
      close: () => setNotice(null)
    };

    const apiBase = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

    let inFlightRefresh = null;
    const tryRefresh = () => {
      if (!inFlightRefresh) {
        inFlightRefresh = originalFetch(`${apiBase}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        })
          .then((response) => response.ok)
          .catch(() => false)
          .finally(() => { inFlightRefresh = null; });
      }
      return inFlightRefresh;
    };

    const wrappedFetch = async (input, init = {}) => {
      const method = String(init.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
      const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(method);
      const requestId = ++requestSequence.current;
      const startedAt = Date.now();
      let completedSuccessfully = false;

      if (isMutation) {
        window.clearTimeout(successTimer.current);
        pendingRequests.current.add(requestId);
        lastMutation.current = actionLabel(method);
        show('loading', 'Sedang memproses data…');
      }

      try {
        let response = await originalFetch(input, init);
        const url = input instanceof Request ? input.url : String(input);
        if (response.status === 401 && !/auth\/(login|login-pin|refresh)/.test(url)) {
          const refreshed = await tryRefresh();
          if (refreshed) {
            response = await originalFetch(input, init);
          } else {
            localStorage.removeItem('pos_access_token');
            localStorage.removeItem('pos_refresh_token');
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Hard reload clears in-memory auth state after 401.
            if (window.location.pathname !== '/login') window.location.assign('/');
          }
        }
        completedSuccessfully = response.ok;
        const expectedLoginSessionCheck = response.status === 401
          && window.location.pathname === '/login'
          && /auth\/me(?:[?#]|$)/.test(url);
        if (!response.ok && !expectedLoginSessionCheck) {
          let body = null;
          try { body = await response.clone().json(); } catch { /* Respons tidak selalu berupa JSON. */ }
          const detail = requestDetail(url, method, response.status);
          const message = responseMessage(body, `Proses gagal (${response.status}). Silakan coba lagi.`) + detail;
          show('error', message);
          window.dispatchEvent(new CustomEvent('pos:request-error', {
            detail: { url, method, status: response.status, message },
          }));
        }
        return response;
      } catch (error) {
        const requestSignal = init.signal || (
          typeof Request !== 'undefined' && input instanceof Request ? input.signal : undefined
        );
        const expectedAbort = isExpectedRequestAbort(error, requestSignal);
        if (expectedAbort) {
          if (isMutation && pendingRequests.current.size === 1) {
            setNotice((current) => current?.type === 'loading' ? null : current);
          }
        } else {
          show('error', error?.message === 'Failed to fetch'
            ? 'Tidak dapat terhubung ke server. Periksa koneksi lalu coba lagi.'
            : error?.message || 'Terjadi kesalahan. Silakan coba lagi.');
        }
        throw error;
      } finally {
        if (isMutation) {
          pendingRequests.current.delete(requestId);
          if (completedSuccessfully && pendingRequests.current.size === 0) {
            successTimer.current = window.setTimeout(() => {
              if (inlineMessageAt.current <= startedAt && lastNotice.current.at <= startedAt + 50) {
                show('success', lastMutation.current ? `Proses berhasil. ${lastMutation.current}.` : 'Proses berhasil diselesaikan.');
              }
            }, 320);
          }
        }
      }
    };

    window.fetch = wrappedFetch;

    const forwardInlineMessages = () => {
      document.querySelectorAll('.message').forEach((element) => {
        const message = element.textContent?.trim();
        if (!message || element.dataset.popupForwarded === message) return;
        element.dataset.popupForwarded = message;
        element.classList.add('notification-inline-hidden');
        inlineMessageAt.current = Date.now();
        show(notificationType(message), message);
      });
    };

    const observer = new MutationObserver(forwardInlineMessages);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    forwardInlineMessages();

    return () => {
      observer.disconnect();
      if (window.fetch === wrappedFetch) window.fetch = originalFetch;
      delete window.posNotify;
      clearTimers();
    };
  }, [clearTimers, show]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && notice?.type !== 'loading') close();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [close, notice]);

  if (!notice) return null;

  const Icon = notice.type === 'success' ? CheckCircle2 : notice.type === 'error' ? XCircle : notice.type === 'info' ? Info : LoaderCircle;
  const title = notice.type === 'success' ? 'Berhasil' : notice.type === 'error' ? 'Gagal' : notice.type === 'info' ? 'Info' : 'Memproses';

  return (
    <div className={`notification-layer ${notice.type === 'loading' ? 'is-loading' : ''}`} aria-live={notice.type === 'error' ? 'assertive' : 'polite'}>
      <section className={`notification-popup ${notice.type}${closing ? ' is-closing' : ''}`} role={notice.type === 'error' ? 'alert' : 'status'} aria-atomic="true">
        <span className="notification-icon" aria-hidden="true"><Icon size={20} /></span>
        <div className="notification-body">
          <strong className="notification-title">{title}</strong>
          <span className="notification-message">{notice.message}</span>
        </div>
        {notice.type !== 'loading' && <button type="button" className="notification-close" onClick={close} aria-label="Tutup notifikasi"><X size={16} /></button>}
      </section>
    </div>
  );
}
