'use client';
import './notification-history.css';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, CheckCircle2, Info, Trash2, X, XCircle } from 'lucide-react';
import { anchoredPopoverStyle } from '../lib/anchored-popover';
import {
  clearNotificationHistory,
  markAllNotificationsRead,
  readNotificationHistory,
} from './notification-history.cjs';

export default function NotificationHistoryButton() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [panelStyle, setPanelStyle] = useState(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    setItems(readNotificationHistory());
    const onUpdate = (event) => {
      setItems(Array.isArray(event.detail) ? event.detail : readNotificationHistory());
    };
    const onStorage = (event) => {
      if (event.key === 'pos_notification_history') {
        setItems(readNotificationHistory());
      }
    };
    window.addEventListener('pos:notification-history-change', onUpdate);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('pos:notification-history-change', onUpdate);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const updatePanel = () => setPanelStyle(anchoredPopoverStyle(triggerRef.current, { width: 320 }));
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    updatePanel();
    window.addEventListener('resize', updatePanel);
    window.addEventListener('scroll', updatePanel, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', updatePanel);
      window.removeEventListener('scroll', updatePanel, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const unreadCount = items.filter((item) => !item.read).length;

  const toggleOpen = () => {
    const next = !open;
    if (next) {
      setPanelStyle(anchoredPopoverStyle(triggerRef.current, { width: 320 }));
      setItems(markAllNotificationsRead());
    }
    setOpen(next);
  };

  return (
    <div className="notification-history-wrap">
      <button
        ref={triggerRef}
        type="button"
        className="notification-history-trigger"
        onClick={toggleOpen}
        aria-label="Riwayat notifikasi"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Riwayat notifikasi"
      >
        <Bell aria-hidden="true" size={18} />
        {unreadCount > 0 && (
          <span className="notification-history-badge" aria-label={`${unreadCount} notifikasi belum dibaca`}>
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && typeof document !== 'undefined' && createPortal(
        <>
          <button type="button" className="notification-history-backdrop" aria-label="Tutup riwayat notifikasi" onClick={() => setOpen(false)} />
          <section className="notification-history-popover" style={panelStyle || undefined} role="dialog" aria-label="Riwayat notifikasi">
          <header className="notification-history-head">
            <strong>Riwayat Notifikasi</strong>
            <div className="notification-history-head-actions">
              {items.length > 0 && (
                <button
                  type="button"
                  className="notification-history-clear"
                  onClick={() => setItems(clearNotificationHistory())}
                  title="Hapus semua riwayat"
                >
                  <Trash2 aria-hidden="true" size={14} />
                  <span>Hapus</span>
                </button>
              )}
              <button
                type="button"
                className="notification-history-close"
                onClick={() => setOpen(false)}
                aria-label="Tutup riwayat notifikasi"
              >
                <X aria-hidden="true" size={16} />
              </button>
            </div>
          </header>

          {items.length ? (
            <ul className="notification-history-list">
              {items.map((item) => {
                const Icon = item.type === 'success' ? CheckCircle2 : item.type === 'error' ? XCircle : Info;
                return (
                  <li key={item.id} className={`notification-history-item is-${item.type}`}>
                    <span className="notification-history-item-icon" aria-hidden="true">
                      <Icon size={15} />
                    </span>
                    <div className="notification-history-item-body">
                      <span>{item.message}</span>
                      {(item.source || item.timeLabel) && (
                        <small className="font-mono-num">
                          {item.source ? `${item.source} · ` : ''}{item.timeLabel} WIB
                        </small>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="notification-history-empty">Belum ada riwayat notifikasi.</p>
          )}
          </section>
        </>,
        document.body,
      )}
    </div>
  );
}
