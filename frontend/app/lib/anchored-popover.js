'use client';

// Hitung posisi popover yang menempel di bawah tombol pemicu. Dipakai oleh
// menu Aksi halaman, pemilih toko, dan riwayat notifikasi supaya ketiganya
// tampil dengan pola yang sama di HP maupun desktop.
export function anchoredPopoverStyle(trigger, { width = 320, gap = 10, margin = 12 } = {}) {
  if (typeof window === 'undefined' || !trigger) return null;
  const rect = trigger.getBoundingClientRect();
  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const panelWidth = Math.max(240, Math.min(width, viewportWidth - margin * 2));
  const left = Math.round(Math.max(margin, Math.min(rect.right - panelWidth, viewportWidth - panelWidth - margin)));
  const top = Math.round(rect.bottom + gap);
  const caretX = Math.round(Math.max(20, Math.min(panelWidth - 20, rect.left + rect.width / 2 - left)));
  const maxHeight = Math.max(180, Math.round(viewportHeight - top - margin));
  return {
    position: 'fixed',
    top,
    left,
    right: 'auto',
    width: panelWidth,
    maxHeight: `min(70vh, ${maxHeight}px)`,
    '--caret-x': `${caretX}px`,
    transformOrigin: `${caretX}px -8px`,
  };
}
