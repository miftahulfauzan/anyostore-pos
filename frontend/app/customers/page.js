'use client';
import { useEffect, useRef, useState } from 'react';
import { Pencil, RotateCcw, Save, Trash2 } from 'lucide-react';
import AppShell from '../components/AppShell';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

export default function CustomersPage() {
  const [customers, setCustomers] = useState([]);
  const [message, setMessage] = useState('');
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: '', phone: '', email: '', address: '', expedition: '', price_tier: 'reguler' });
  const [submitting, setSubmitting] = useState(false);
  const listRequest = useRef(0);
  const h = () => ({ 'Content-Type': 'application/json'});

  async function load(q = '') {
    const requestId = ++listRequest.current;
    setListLoading(true);
    setListError('');
    try {
      const r = await fetch(api + '/customers?limit=200&search=' + encodeURIComponent(q), { headers: h() });
      const b = await r.json();
      if (!r.ok) throw new Error(b.message || 'Permintaan tidak berhasil.');
      if (requestId === listRequest.current) setCustomers(Array.isArray(b.data) ? b.data : []);
    } catch (error) {
      if (requestId === listRequest.current) {
        setListError(error.message || 'Periksa koneksi lalu coba lagi.');
      }
    } finally {
      if (requestId === listRequest.current) setListLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, []);

  function startEdit(c) {
    setEditing(c.id);
    setForm({ name: c.name || '', phone: c.phone || '', email: c.email || '', address: c.address || '', expedition: c.expedition || '', price_tier: c.price_tier || 'reguler' });
  }
  function reset() {
    setEditing(null);
    setForm({ name: '', phone: '', email: '', address: '', expedition: '', price_tier: 'reguler' });
  }
  async function submit(e) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const url = editing ? `${api}/customers/${editing}` : api + '/customers';
      const method = editing ? 'PUT' : 'POST';
      const r = await fetch(url, { method, headers: h(), body: JSON.stringify(form) });
      const b = await r.json();
      if (!r.ok) throw new Error(b.message);
      setMessage(editing ? 'Pelanggan diperbarui.' : 'Pelanggan tersimpan.');
      reset();
      await load(search);
    } catch (e) { setMessage(e.message); } finally { setSubmitting(false); }
  }
  async function remove(id) {
    if (submitting || !confirm('Hapus pelanggan ini?')) return;
    setSubmitting(true);
    try {
      const r = await fetch(`${api}/customers/${id}`, { method: 'DELETE', headers: h() });
      const b = await r.json();
      if (!r.ok) throw new Error(b.message);
      setMessage('Pelanggan dihapus.');
      await load(search);
    } catch (e) { setMessage(e.message); } finally { setSubmitting(false); }
  }

  return (
    <AppShell title="Pelanggan" eyebrow="CRM" actions={<a className="button-link" href="/pos">Kembali ke POS</a>}>
      <section className="product-grid">
        <form className="panel" onSubmit={submit}>
          <h2>{editing ? 'Edit Pelanggan' : 'Tambah Pelanggan'}</h2>
          <label>Nama<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label>Telepon<input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
          <label>Email<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          <label>Alamat<textarea rows={2} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Jalan, nomor, kelurahan, kota" /></label>
          <label>Ekspedisi
            <input list="customer-expedition-options" value={form.expedition} onChange={(e) => setForm({ ...form, expedition: e.target.value })} placeholder="JNE / J&T / SiCepat / Ambil di toko" />
            <datalist id="customer-expedition-options">
              <option value="JNE" />
              <option value="J&T" />
              <option value="SiCepat" />
              <option value="AnterAja" />
              <option value="POS Indonesia" />
              <option value="Ambil di toko" />
            </datalist>
          </label>
          <label>Tipe Harga
            <select value={form.price_tier} onChange={(e) => setForm({ ...form, price_tier: e.target.value })}>
              <option value="reguler">Reguler</option>
              <option value="semi_grosir">Semi Grosir</option>
              <option value="grosir_seri">Grosir Seri</option>
            </select>
          </label>
          <div className="form-actions">
            <button type="submit"><Save aria-hidden="true" size={16} />{editing ? 'Simpan Perubahan' : 'Simpan'}</button>
            {editing && <button type="button" className="secondary" onClick={reset}>Batal</button>}
          </div>
          {message && <p className="message">{message}</p>}
        </form>
        <section className="panel">
          <h2>Daftar Pelanggan</h2>
          <input type="text" className="customer-search" aria-label="Cari pelanggan berdasarkan nama atau telepon" placeholder="Cari nama / telepon…" value={search} onChange={(e) => { setSearch(e.target.value); load(e.target.value); }} />
          <div className="product-list customer-list" aria-live="polite" aria-busy={listLoading}>
            {listLoading ? <p role="status">Memuat daftar pelanggan…</p> : listError ? (
              <div className="empty-state" role="alert">
                <p>Gagal memuat daftar pelanggan. {listError}</p>
                <button type="button" className="secondary" onClick={() => load(search)}><RotateCcw aria-hidden="true" size={15} />Coba lagi</button>
              </div>
            ) : !customers.length ? <p className="empty-state">Belum ada pelanggan.</p> : customers.map((c) => (
              <article key={c.id}>
                <div>
                  <strong>{c.name}</strong>
                  <span>{c.phone || c.email || 'Tanpa kontak'}</span>
                  {c.address ? <span className="customer-address">{c.address}</span> : null}
                  {c.expedition ? <span className="customer-expedition">Ekspedisi · {c.expedition}</span> : null}
                  <span className={`tier-badge ${c.price_tier || 'retail'}`}>
                    {c.price_tier === 'semi_grosir' ? 'Semi Grosir' : c.price_tier === 'grosir_seri' ? 'Grosir Seri' : 'Reguler'}
                  </span>
                </div>
                <div className="actions">
                  <button type="button" onClick={() => startEdit(c)}><Pencil aria-hidden="true" size={15} />Edit</button>
                  <button type="button" className="danger" onClick={() => remove(c.id)}><Trash2 aria-hidden="true" size={15} />Hapus</button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </section>
    </AppShell>
  );
}
