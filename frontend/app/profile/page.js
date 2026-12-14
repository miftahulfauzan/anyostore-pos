'use client';
import { localDateString } from '../lib/local-date';

import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import AppShell from '../components/AppShell';
import DateRangePresets from '../components/DateRangePresets';
import { MOTION_CHOICES, currentMotionChoice, setMotionChoice } from '../lib/motion';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
const rp = (n) => `Rp${Number(n || 0).toLocaleString('id-ID')}`;

const todayStr = () => localDateString();

export default function MyAccount() {
  const [profile, setProfile] = useState(null);
  const [commission, setCommission] = useState(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [current, setCurrent] = useState('');
  const [newPass, setNewPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPin, setSavingPin] = useState(false);
  const [range, setRange] = useState({ start: '', end: '' });
  const [preset, setPreset] = useState('');
  const [loadingComm, setLoadingComm] = useState(false);
  const [motionChoice, setMotionChoiceState] = useState('');

  const headers = () => ({ 'Content-Type': 'application/json'});

  async function safeJson(r) {
    try { return await r.json(); } catch { return { success: false, message: `HTTP ${r.status}` }; }
  }

  async function fetchCommission(start, end) {
    setLoadingComm(true);
    try {
      const qs = new URLSearchParams({ start, end }).toString();
      const r = await fetch(`${api}/commissions/mine?${qs}`, { headers: {} });
      const b = await safeJson(r);
      if (!r.ok) {
        setCommission({ live: { period_start: start, period_end: end, total_sales: 0, total_transactions: 0, estimated: 0, rules: [] }, applicable_rules: [] });
        return;
      }
      setCommission(b.data);
    } catch {
      setCommission({ live: { period_start: start, period_end: end, total_sales: 0, total_transactions: 0, estimated: 0, rules: [] }, applicable_rules: [] });
    } finally { setLoadingComm(false); }
  }

  useEffect(() => {
    setRange({ start: todayStr(), end: todayStr() });
    setMotionChoiceState(currentMotionChoice());
  }, []);
  useEffect(() => {
    fetch(`${api}/auth/me`, { headers: {} })
      .then(async (r) => {
        const b = await safeJson(r);
        if (!r.ok) throw new Error(b.message || `Gagal ambil profil (${r.status})`);
        setProfile(b.data);
        setName(b.data?.name || '');
        setEmail(b.data?.email || '');
      })
      .catch((e) => setMessage(e.message || String(e)));
  }, []);
  // Tanggal diganti → komisi dihitung ulang otomatis setelah jeda singkat.
  useEffect(() => {
    if (!range.start || !range.end || range.start > range.end) return undefined;
    const timer = setTimeout(() => fetchCommission(range.start, range.end), 350);
    return () => clearTimeout(timer);
  }, [range.start, range.end]);

  async function saveProfile(e) {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return setMessage('Nama dan email wajib diisi');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setMessage('Format email tidak valid');
    setSavingProfile(true);
    try {
      const r = await fetch(`${api}/users/profile`, { method: 'PUT', headers: headers(), body: JSON.stringify({ name: name.trim(), email: email.trim().toLowerCase() }) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.message || `Gagal simpan profil (${r.status})`);
      setProfile((p) => ({ ...p, name: name.trim(), email: email.trim().toLowerCase() }));
      setMessage('Profil berhasil diperbarui.');
    } catch (e2) { setMessage(e2.message); }
    finally { setSavingProfile(false); }
  }

  async function changePassword(e) {
    e.preventDefault();
    if (!current || !newPass) return setMessage('Password lama dan baru wajib diisi');
    if (newPass.length < 8) return setMessage('Password baru minimal 8 karakter');
    if (newPass !== confirm) return setMessage('Konfirmasi password tidak cocok');
    setLoading(true);
    try {
      const r = await fetch(`${api}/users/profile/password`, { method: 'PUT', headers: headers(), body: JSON.stringify({ current_password: current, new_password: newPass }) });
      const b = await r.json();
      if (!r.ok) throw new Error(b.message);
      setMessage('Password berhasil diubah.');
      setCurrent(''); setNewPass(''); setConfirm('');
    } catch (e) { setMessage(e.message); } finally { setLoading(false); }
  }

  async function changePin(e) {
    e.preventDefault();
    if (profile?.has_pin && !/^\d{6}$/.test(currentPin)) return setMessage('PIN saat ini harus enam digit');
    if (!/^\d{6}$/.test(newPin)) return setMessage('PIN baru harus enam digit');
    if (newPin !== confirmPin) return setMessage('Konfirmasi PIN tidak cocok');
    setSavingPin(true);
    try {
      const body = { pin: newPin };
      if (profile?.has_pin) body.current_pin = currentPin;
      const r = await fetch(`${api}/users/${profile.id}/pin`, { method: 'PUT', headers: headers(), body: JSON.stringify(body) });
      const b = await safeJson(r);
      if (!r.ok) throw new Error(b.message || `Gagal mengubah PIN (${r.status})`);
      setProfile((p) => ({ ...p, has_pin: true }));
      setCurrentPin(''); setNewPin(''); setConfirmPin('');
      setMessage('PIN berhasil diubah. Silakan login kembali dengan PIN baru.');
    } catch (e2) { setMessage(e2.message); }
    finally { setSavingPin(false); }
  }

  const live = commission?.live;
  const rules = commission?.applicable_rules || [];

  return (
    <AppShell title="Akun Saya" eyebrow="PROFIL">
      {message && <p className="message" role="status">{message}</p>}
      <div className="profile-layout">
        <section className="panel">
          <h2>Profil</h2>
          {profile ? (
            <>
              <div style={{ display: 'flex', gap: '.75rem', marginBottom: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="tag">{profile.role}</span>
                <span className="muted" style={{ fontSize: 'var(--fs-sm)' }}>{profile.branch_name || `#${profile.branch_id}`}</span>
              </div>
              <form onSubmit={saveProfile} style={{ display: 'grid', gap: '.75rem' }}>
                <label>Nama<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
                <label>Email login<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
                <button type="submit" disabled={savingProfile}><Save aria-hidden="true" size={16} />{savingProfile ? 'Menyimpan…' : 'Simpan Profil'}</button>
              </form>
            </>
          ) : <p>Memuat profil…</p>}
        </section>

        <section className="panel">
          <h2>Tampilan</h2>
          <p className="muted" style={{ marginTop: 0, fontSize: 'var(--fs-sm)' }}>
            Atur seberapa banyak animasi di antarmuka. Tersimpan di perangkat ini saja.
          </p>
          <label>Animasi antarmuka
            <select
              value={motionChoice}
              onChange={(e) => { setMotionChoiceState(e.target.value); setMotionChoice(e.target.value); }}
            >
              {MOTION_CHOICES.map((choice) => (
                <option key={choice.value} value={choice.value}>{choice.label}</option>
              ))}
            </select>
          </label>
          <p className="muted" style={{ marginBottom: 0, fontSize: 'var(--fs-sm)' }}>
            “Sederhana” hanya memakai fade singkat; “Nonaktif” mematikan semua animasi. Jika setelan sistem
            meminta kurangi gerak, animasi tetap dimatikan.
          </p>
        </section>

        <section className="panel">
          <h2>Ubah Password</h2>
          <form onSubmit={changePassword} style={{ display: 'grid', gap: '.75rem' }}>
            <label>Password lama<input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></label>
            <label>Password baru<input type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} required minLength={8} /></label>
            <label>Konfirmasi<input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required /></label>
            <button type="submit" className="secondary" disabled={loading}><Save aria-hidden="true" size={16} />{loading ? 'Menyimpan…' : 'Simpan Password'}</button>
          </form>
        </section>

        <section className="panel">
          <h2>Ubah PIN</h2>
          <p className="muted" style={{ margin: 0 }}>
            {profile?.has_pin ? 'Masukkan PIN lama, lalu buat PIN baru 6 digit.' : 'Akun ini belum memiliki PIN. Buat PIN baru 6 digit.'}
          </p>
          <form onSubmit={changePin} style={{ display: 'grid', gap: '.75rem' }}>
            {profile?.has_pin && (
              <label>PIN saat ini<input type="password" inputMode="numeric" autoComplete="off" value={currentPin} onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 6))} required pattern="[0-9]{6}" maxLength={6} /></label>
            )}
            <label>PIN baru<input type="password" inputMode="numeric" autoComplete="new-password" value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))} required pattern="[0-9]{6}" maxLength={6} /></label>
            <label>Konfirmasi PIN baru<input type="password" inputMode="numeric" autoComplete="new-password" value={confirmPin} onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6))} required pattern="[0-9]{6}" maxLength={6} /></label>
            <button type="submit" className="secondary" disabled={savingPin}><Save aria-hidden="true" size={16} />{savingPin ? 'Menyimpan…' : 'Simpan PIN'}</button>
          </form>
        </section>

        {profile?.role && profile.role !== 'owner' && profile.role !== 'gudang' && (
          <section className="panel" style={{ gridColumn: '1 / -1' }}>
            <div className="section-heading">
              <div>
                <h2>Komisi Saya</h2>
                <p>Data langsung dari transaksi. Pilih rentang tanggal.</p>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap', alignItems: 'end', marginBottom: '1rem' }}>
              <DateRangePresets active={preset} onPick={(key, nextRange) => { setPreset(key); setRange(nextRange); }} label="Pilih rentang komisi saya" />
              <label style={{ minWidth: 0, flex: '1 1 140px' }}>Dari<input type="date" value={range.start} onChange={(e) => { setPreset('custom'); setRange({ ...range, start: e.target.value }); }} /></label>
              <label style={{ minWidth: 0, flex: '1 1 140px' }}>Sampai<input type="date" value={range.end} onChange={(e) => { setPreset('custom'); setRange({ ...range, end: e.target.value }); }} /></label>
              <span className="muted" style={{ alignSelf: 'center', fontSize: 'var(--fs-sm)' }}>{live?.period_start} → {live?.period_end}</span>
            </div>

            {!commission && <p>Memuat komisi…</p>}

            {commission && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.75rem', marginBottom: '1rem' }}>
                  <div style={{ display: 'grid', placeItems: 'center', gap: '.35rem', padding: '1rem', border: '1px solid var(--border)', borderRadius: '.5rem', background: 'var(--card)', textAlign: 'center' }}>
                    <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--muted-foreground)', fontWeight: 600, textTransform: 'uppercase' }}>Penjualan</span>
                    <strong style={{ fontSize: '1.05rem' }}>{rp(live?.total_sales)}</strong>
                  </div>
                  <div style={{ display: 'grid', placeItems: 'center', gap: '.35rem', padding: '1rem', border: '1px solid var(--border)', borderRadius: '.5rem', background: 'var(--card)', textAlign: 'center' }}>
                    <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--muted-foreground)', fontWeight: 600, textTransform: 'uppercase' }}>Transaksi</span>
                    <strong style={{ fontSize: '1.2rem' }}>{live?.total_transactions}</strong>
                  </div>
                  <div className="message success" style={{ display: 'grid', placeItems: 'center', gap: '.35rem', padding: '1rem', borderRadius: '.5rem', textAlign: 'center' }}>
                    <span style={{ fontSize: 'var(--fs-xs)', fontWeight: 700, textTransform: 'uppercase' }}>Estimasi Komisi</span>
                    <strong style={{ fontSize: '1.15rem' }}>{rp(live?.estimated)}</strong>
                  </div>
                  <div style={{ display: 'grid', placeItems: 'center', gap: '.2rem', padding: '.75rem', border: '1px solid var(--border)', borderRadius: '.5rem', background: 'var(--card)', textAlign: 'center' }}>
                    <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--muted-foreground)', fontWeight: 600 }}>Total pcs</span>
                    <strong>{(live?.qty_reguler || 0) + (live?.qty_grosir_seri || 0)}</strong>
                    <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--muted-foreground)' }}>Reg {live?.qty_reguler || 0} • Grosir {live?.qty_grosir_seri || 0}</span>
                  </div>
                  <div style={{ display: 'grid', placeItems: 'center', gap: '.35rem', padding: '1rem', border: '1px solid var(--border)', borderRadius: '.5rem', background: 'var(--card)', textAlign: 'center' }}>
                    <span style={{ fontSize: 'var(--fs-xs)', color: 'var(--muted-foreground)', fontWeight: 600, textTransform: 'uppercase' }}>Aturan</span>
                    <strong style={{ fontSize: '1.2rem' }}>{live?.rules?.length || 0}</strong>
                  </div>
                </div>

                {live?.rules?.length ? (
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Aturan</th><th>Tipe</th><th>Detail per pcs</th><th>Komisi</th></tr></thead>
                      <tbody>
                        {live.rules.map((r) => (
                          <tr key={r.rule_id}>
                            <td>{r.name}</td>
                            <td><span className="tag" style={{ fontSize: 'var(--fs-xs)' }}>{r.type}</span></td>
                            <td style={{ fontSize: 'var(--fs-sm)' }}>
                              {r.type === 'per_pcs_customer_tier'
                                ? <>Reg {rp(r.commission_reguler_per_pcs)}/pcs • Grosir {rp(r.commission_grosir_seri_per_pcs)}/pcs (Reg {r.qty_breakdown?.reguler || 0} • Grosir {r.qty_breakdown?.grosir_seri || 0} pcs)</>
                                : r.type?.includes('percentage') ? `${r.percentage}%` : rp(r.flat_amount)
                              }
                            </td>
                            <td><strong>{rp(r.commission)}</strong></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="panel commission-empty-note">
                    <p style={{ margin: 0 }}>
                      {rules.length === 0
                        ? <>Belum ada aturan komisi untuk role <strong>{profile?.role}</strong>. Owner buat di <a href="/commissions">Komisi Staf</a> → Berlaku untuk = Semua / role {profile?.role}.</>
                        : <>Penjualan / transaksi di rentang ini belum memenuhi min. target aturan atau tidak ada transaksi.</>}
                    </p>
                  </div>
                )}
              </>
            )}
          </section>
        )}
      </div>
    </AppShell>
  );
}
