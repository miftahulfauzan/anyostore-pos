'use client';
import '../expenses/expenses.css';
import { localDateString } from '../lib/local-date';
import { useEffect, useRef, useState } from 'react';
import { ArrowDownCircle, ArrowUpCircle, Plus, Save } from 'lucide-react';
import AppShell from '../components/AppShell';
import { useAppSession } from '../components/AppStateProvider';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

const PAYMENT_METHODS = [
  { value: 'cash', label: 'Tunai' },
  { value: 'transfer', label: 'Transfer' },
  { value: 'debit', label: 'Debit' },
];

const blank = (type) => ({ category_id: '', name: '', amount: '', payment_method: 'cash', expense_date: '', notes: '', type });

export default function Finance() {
  const { user, activeBranchId } = useAppSession();
  const [categories, setCategories] = useState([]);
  const [active, setActive] = useState('expense');
  const [form, setForm] = useState(blank('expense'));
  const [newCategory, setNewCategory] = useState({ name: '', account_code: '5-1000', type: 'expense' });
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const loadSequence = useRef(0);
  const headers = () => ({ 'Content-Type': 'application/json'});

  async function load() {
    const requestId = ++loadSequence.current;
    const catRes = await fetch(api + '/finance/expense-categories', { headers: headers() });
    const c = await catRes.json();
    if (!catRes.ok) throw new Error(c.message || 'Kategori tidak dapat dimuat.');
    if (requestId !== loadSequence.current) return;
    setCategories(c.data);
  }
  useEffect(() => {
    if (!user) return;
    let current = true;
    setMessage('');
    load().catch((error) => { if (current) setMessage(error.message); });
    return () => { current = false; };
  }, [activeBranchId, user?.role]);
  useEffect(() => {
    setForm({ ...blank(active), expense_date: localDateString() });
    setNewCategory({ name: '', account_code: active === 'income' ? '4-2000' : '5-1000', type: active });
  }, [active]);

  function categoryOptions(type) {
    return categories.filter((c) => c.type === type || (type === 'expense' && !c.type) || (type === 'income' && c.type === 'income'));
  }
  async function addCategory(e) {
    e.preventDefault();
    try {
      const r = await fetch(api + '/finance/expense-categories', { method: 'POST', headers: headers(), body: JSON.stringify(newCategory) });
      const b = await r.json();
      if (!r.ok) throw new Error(b.message);
      setNewCategory({ name: '', account_code: active === 'income' ? '4-2000' : '5-1000', type: active });
      setMessage('Kategori disimpan.');
      load();
    } catch (e) { setMessage(e.message); }
  }
  async function submit(e) {
    e.preventDefault();
    try {
      if (user?.role === 'owner' && activeBranchId === 'all') throw new Error('Pilih satu toko di menu atas sebelum menyimpan.');
      if (!form.category_id) throw new Error('Pilih kategori terlebih dahulu.');
      setSaving(true);
      const r = await fetch(api + '/finance/expenses', { method: 'POST', headers: headers(), body: JSON.stringify({ ...form, category_id: Number(form.category_id), amount: Number(form.amount), type: active, ...(user?.role === 'owner' ? { branch_id: activeBranchId } : {}) }) });
      const b = await r.json();
      if (!r.ok) throw new Error(b.message);
      setMessage(`${active === 'income' ? 'Pemasukan' : 'Pengeluaran'} berhasil disimpan.`);
      setForm({ ...blank(active), expense_date: localDateString() });
      await load();
    } catch (e) { setMessage(e.message); } finally { setSaving(false); }
  }
  return (
    <AppShell title="Keuangan" eyebrow="BISNIS & KEUANGAN" actions={<a className="button-link" href="/expenses">Riwayat Keuangan</a>}>
      <div className="finance-segmented" role="tablist" aria-label="Jenis transaksi keuangan">
        <button type="button" role="tab" aria-selected={active === 'expense'} className={active === 'expense' ? 'is-active' : ''} onClick={() => setActive('expense')}><ArrowUpCircle aria-hidden="true" size={15} />Pengeluaran</button>
        <button type="button" role="tab" aria-selected={active === 'income'} className={active === 'income' ? 'is-active' : ''} onClick={() => setActive('income')}><ArrowDownCircle aria-hidden="true" size={15} />Pemasukan</button>
      </div>

      <section className="finance-entry-panel">
        {user?.role === 'owner' && activeBranchId === 'all' && <p className="finance-branch-hint panel">Riwayat menggabungkan semua toko. Pilih satu toko di menu atas untuk mencatat pemasukan atau pengeluaran.</p>}
        <form className="finance-entry-form" onSubmit={submit}>
          <div className="finance-hero-card">
            <label className="finance-hero-amount">
              <span className="finance-field-label">Jumlah {active === 'income' ? 'pemasukan' : 'pengeluaran'}</span>
              <div className="finance-amount-input">
                <span aria-hidden="true">Rp</span>
                <input
                  required
                  min="0"
                  type="number"
                  inputMode="numeric"
                  placeholder="0"
                  value={form.amount}
                  onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                />
              </div>
            </label>
            <div className="finance-method-group" role="group" aria-label="Pilih metode pembayaran">
              {PAYMENT_METHODS.map((m) => {
                const selected = form.payment_method === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    className={`finance-chip${selected ? ' is-active' : ''}`}
                    aria-pressed={selected}
                    onClick={() => setForm((f) => ({ ...f, payment_method: m.value }))}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="finance-grouped-card">
            <label className="finance-group-row">
              <span className="finance-field-label">Kategori</span>
              <select required value={form.category_id} onChange={(e) => setForm((f) => ({ ...f, category_id: e.target.value }))}>
                <option value="">Pilih kategori</option>
                {categoryOptions(active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="finance-group-row">
              <span className="finance-field-label">Tanggal</span>
              <input required type="date" value={form.expense_date} onChange={(e) => setForm((f) => ({ ...f, expense_date: e.target.value }))} />
            </label>
            <label className="finance-group-row">
              <span className="finance-field-label">Keterangan (opsional)</span>
              <input placeholder={active === 'income' ? 'Contoh: Setoran modal' : 'Contoh: Token listrik toko'} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </label>
            <label className="finance-group-row finance-notes">
              <span className="finance-field-label">Catatan</span>
              <textarea rows={2} placeholder="Tambahkan detail bila perlu..." value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
            </label>
          </div>

          <button className="finance-submit-btn" type="submit" disabled={saving || (user?.role === 'owner' && activeBranchId === 'all')}>
            <Save aria-hidden="true" size={16} />
            {saving ? 'Menyimpan…' : 'Simpan ' + (active === 'income' ? 'Pemasukan' : 'Pengeluaran')}
          </button>
        </form>
        {message && <p className="message" role="status">{message}</p>}
      </section>
      <section className="panel">
        <h2>Kategori {active === 'income' ? 'Pemasukan' : 'Pengeluaran'} Baru</h2>
        <form className="finance-entry-form" onSubmit={addCategory}>
          <div className="finance-grouped-card">
            <label className="finance-group-row">
              <span className="finance-field-label">Nama</span>
              <input required placeholder="Contoh: Listrik &amp; Air" value={newCategory.name} onChange={(e) => setNewCategory((n) => ({ ...n, name: e.target.value }))} />
            </label>
            <label className="finance-group-row">
              <span className="finance-field-label">Kode Akun</span>
              <input required value={newCategory.account_code} onChange={(e) => setNewCategory((n) => ({ ...n, account_code: e.target.value }))} />
            </label>
          </div>
          <button type="submit"><Plus aria-hidden="true" size={15} />Tambah Kategori</button>
        </form>
      </section>
      <section className="panel finance-history-callout">
        <div className="finance-history-callout-content">
          <div>
            <p className="eyebrow">HISTORI KEUANGAN</p>
            <h2>Riwayat keuangan</h2>
            <p className="muted">Gunakan filter periode, jenis, kategori, metode pembayaran, dan pencarian agar data lebih mudah ditelusuri.</p>
          </div>
          <a className="button-link secondary" href="/expenses">Buka riwayat</a>
        </div>
      </section>
    </AppShell>
  );
}
