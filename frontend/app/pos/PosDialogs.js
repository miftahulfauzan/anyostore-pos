'use client';

import { ArrowLeft, ArrowUpRight, Printer, Trash2, X } from 'lucide-react';

export default function PosDialogs({
  draftsOpen,
  setDraftsOpen,
  draftsLoading,
  draftsError,
  drafts,
  resumeDraft,
  deleteDraft,
  priceEditItem,
  setPriceEditItem,
  priceEditValue,
  setPriceEditValue,
  savePriceEditor,
  paymentSheetOpen,
  setPaymentSheetOpen,
  total,
  renderPaymentControls,
  message,
  submitting,
  cartLength,
  discountExceedsSubtotal,
  checkout,
  printPrompt,
  finishPayment,
  rupiah,
}) {
  return (
    <>
      {draftsOpen && (
        <div className="pos-drafts-backdrop" role="presentation" onMouseDown={() => setDraftsOpen(false)}>
          <section className="pos-drafts-dialog" role="dialog" aria-modal="true" aria-labelledby="pos-drafts-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="pos-drafts-heading">
              <div><strong id="pos-drafts-title">Draft</strong><span>Pilih transaksi yang ingin dilanjutkan</span></div>
              <button type="button" onClick={() => setDraftsOpen(false)} aria-label="Tutup Draft"><X aria-hidden="true" size={19} /></button>
            </div>
            {draftsLoading && <p className="pos-drafts-state">Memuat Draft…</p>}
            {draftsError && <p className="message" role="alert">{draftsError}</p>}
            {!draftsLoading && !draftsError && !drafts.length && <p className="pos-drafts-state">Belum ada Draft untuk toko ini.</p>}
            {!draftsLoading && drafts.length > 0 && (
              <div className="pos-drafts-list">
                {drafts.map((draft) => {
                  const itemCount = Array.isArray(draft.items) ? draft.items.length : 0;
                  const heldLabel = draft.held_at ? new Date(draft.held_at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }) : 'Waktu tidak tersedia';
                  return (
                    <div className="pos-draft-entry" key={draft.id}>
                      <button type="button" className="pos-draft-row" onClick={() => resumeDraft(draft.id)}>
                        <span className="pos-draft-count">{itemCount}</span>
                        <span><strong>{itemCount} item · {rupiah(draft.subtotal)}</strong><small>Draft {heldLabel}</small></span>
                        <ArrowUpRight aria-hidden="true" size={18} />
                      </button>
                      <button type="button" className="pos-draft-delete" onClick={() => deleteDraft(draft.id)} aria-label="Hapus draft" title="Hapus draft"><Trash2 aria-hidden="true" size={16} /></button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {priceEditItem && (
        <div className="pos-price-dialog-backdrop" role="presentation" onMouseDown={() => setPriceEditItem(null)}>
          <form className="pos-price-dialog" role="dialog" aria-modal="true" aria-labelledby="pos-price-title" onMouseDown={(event) => event.stopPropagation()} onSubmit={(event) => { event.preventDefault(); savePriceEditor(); }}>
            <div className="pos-drafts-heading">
              <div><strong id="pos-price-title">Ubah harga</strong><span>{priceEditItem.name}</span></div>
              <button type="button" onClick={() => setPriceEditItem(null)} aria-label="Tutup ubah harga"><X aria-hidden="true" size={19} /></button>
            </div>
            <label htmlFor="pos-price-editor">
              Harga satuan
              <input id="pos-price-editor" type="number" min="0" inputMode="numeric" value={priceEditValue} onChange={(event) => setPriceEditValue(event.target.value)} autoFocus />
            </label>
            <div className="pos-price-dialog-actions">
              <button type="button" className="secondary" onClick={() => setPriceEditItem(null)}>Batal</button>
              <button type="submit">Simpan</button>
            </div>
          </form>
        </div>
      )}

      {paymentSheetOpen && (
        <div className="pos-payment-sheet-backdrop" role="presentation" onMouseDown={() => setPaymentSheetOpen(false)}>
          <section className="pos-payment-sheet" role="dialog" aria-modal="true" aria-labelledby="pos-payment-title" onMouseDown={(event) => event.stopPropagation()}>
            <header className="pos-payment-sheet-header">
              <button type="button" onClick={() => setPaymentSheetOpen(false)} aria-label="Kembali ke keranjang"><ArrowLeft aria-hidden="true" size={21} /></button>
              <div><strong id="pos-payment-title">Pembayaran</strong><span>Total pembayaran</span></div>
              <button type="button" onClick={() => setPaymentSheetOpen(false)} aria-label="Tutup pembayaran"><X aria-hidden="true" size={19} /></button>
            </header>
            <div className="pos-payment-sheet-body">
              <div className="pos-payment-total">{rupiah(total)}</div>
              {renderPaymentControls('pos-payment-controls')}
              {message && <p className="message" role="status">{message}</p>}
            </div>
            <footer className="pos-payment-sheet-footer">
              <button type="button" disabled={submitting || !cartLength || discountExceedsSubtotal} onClick={checkout}>{submitting ? 'Memproses…' : 'Selesaikan pembayaran'}</button>
              <button type="button" className="secondary" onClick={() => setPaymentSheetOpen(false)}>Kembali ke keranjang</button>
            </footer>
          </section>
        </div>
      )}

      {printPrompt && (
        <div className="pos-variant-modal-backdrop" role="presentation" onMouseDown={() => finishPayment(false)}>
          <section className="pos-print-modal" role="dialog" aria-modal="true" aria-labelledby="print-dialog-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="pos-variant-heading">
              <div><strong id="print-dialog-title">Transaksi berhasil</strong><span>{printPrompt.invoice_no}</span></div>
              <button type="button" onClick={() => finishPayment(false)} aria-label="Tutup tanpa mencetak"><X aria-hidden="true" size={16} /></button>
            </div>
            <p>Transaksi sudah disimpan. Apakah struk ingin dicetak sekarang?</p>
            <strong className="print-prompt-total">{rupiah(printPrompt.grand_total)}</strong>
            <div className="print-prompt-actions">
              <button type="button" className="secondary" onClick={() => finishPayment(false)}>Tidak, selesai</button>
              <button type="button" onClick={() => finishPayment(true)}><Printer aria-hidden="true" size={16} />Cetak struk</button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
