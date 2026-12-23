'use client';
import './users.css';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyRound,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  Save,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import { useAppSession } from '../components/AppStateProvider';
import { createRequestSequence } from '../components/app-state.cjs';
import { roleLabel } from '../lib/roles';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
const emptyForm = { name: '', username: '', email: '', password: '', role: 'kasir', pin: '' };

const ROLE_CLASS = {
  owner: 'role-owner',
  manager: 'role-manager',
  admin: 'role-admin',
  kasir: 'role-kasir',
  gudang: 'role-gudang',
  host: 'role-admin',
};

function userInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function usernameHandle(user) {
  return user.username || (user.email ? user.email.split('@')[0] : 'user');
}

export default function Users() {
  const { user: currentUser } = useAppSession();
  const [users, setUsers] = useState([]);
  const [branches, setBranches] = useState([]);
  const [branch, setBranch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState(null); // { type: 'success' | 'error', text: string }
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'active' | 'inactive'
  const [formMode, setFormMode] = useState(null); // null | 'add' | 'edit'
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState(null);
  const [pwTarget, setPwTarget] = useState(null); // { id, name }
  const [newPassword, setNewPassword] = useState('');
  const [modalError, setModalError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [openMenuId, setOpenMenuId] = useState(null);
  const requestSeq = useRef(null);
  if (!requestSeq.current) requestSeq.current = createRequestSequence();

  const headers = () => ({ 'Content-Type': 'application/json' });

  async function load(branchId) {
    const seq = requestSeq.current.next();
    setLoading(true);
    setLoadError('');
    try {
      const suffix = branchId ? '?branch_id=' + branchId : '';
      const res = await fetch(api + '/users' + suffix, { headers: headers() });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message || 'Gagal memuat daftar pengguna.');
      if (!requestSeq.current.isCurrent(seq)) return;
      setUsers(Array.isArray(body.data) ? body.data : []);
    } catch (e) {
      if (!requestSeq.current.isCurrent(seq)) return;
      setLoadError(e.message || 'Periksa koneksi lalu coba lagi.');
    } finally {
      if (requestSeq.current.isCurrent(seq)) setLoading(false);
    }
  }

  useEffect(() => {
    const seq = requestSeq.current.next();
    setLoading(true);
    setLoadError('');
    Promise.all([
      fetch(api + '/users/branches', { headers: headers() }).then((r) => r.json()),
      fetch(api + '/users', { headers: headers() }).then((r) => r.json()),
    ])
      .then(([b, u]) => {
        if (!requestSeq.current.isCurrent(seq)) return;
        if (!b.success || !u.success) throw new Error(b.message || u.message || 'Gagal memuat data tim.');
        const branchList = Array.isArray(b.data) ? b.data : [];
        const userList = Array.isArray(u.data) ? u.data : [];
        setBranches(branchList);
        const selected = userList[0]?.branch_id || branchList[0]?.id || '';
        setBranch(String(selected));
        setUsers(userList);
      })
      .catch((e) => {
        if (!requestSeq.current.isCurrent(seq)) return;
        setLoadError(e.message || 'Periksa koneksi lalu coba lagi.');
      })
      .finally(() => {
        if (requestSeq.current.isCurrent(seq)) setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (openMenuId === null) return undefined;
    const onPointerDown = (event) => {
      if (event.target?.closest?.('[data-user-menu-root="true"]')) return;
      setOpenMenuId(null);
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpenMenuId(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenuId]);

  useEffect(() => {
    if (!formMode && !pwTarget) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !submitting) {
        setFormMode(null);
        setPwTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [formMode, pwTarget, submitting]);

  const counts = useMemo(() => {
    const total = users.length;
    const active = users.filter((u) => Boolean(u.is_active)).length;
    return { total, active, inactive: total - active };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      const isActive = Boolean(u.is_active);
      if (statusFilter === 'active' && !isActive) return false;
      if (statusFilter === 'inactive' && isActive) return false;
      if (!q) return true;
      const haystack = `${u.name || ''} ${usernameHandle(u)} ${u.email || ''} ${roleLabel(u.role)}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [users, search, statusFilter]);

  const activeMenuUser = useMemo(
    () => users.find((u) => u.id === openMenuId) || null,
    [users, openMenuId],
  );

  function changeBranch(id) {
    setBranch(id);
    setOpenMenuId(null);
    setMessage(null);
    load(id);
  }

  function openAddModal() {
    setFormMode('add');
    setEditingId(null);
    setForm(emptyForm);
    setModalError('');
    setOpenMenuId(null);
  }

  function openEditModal(u) {
    setFormMode('edit');
    setEditingId(u.id);
    setForm({
      name: u.name || '',
      username: u.username || '',
      email: u.email || '',
      password: '',
      role: u.role || 'kasir',
      pin: '',
    });
    setModalError('');
    setOpenMenuId(null);
  }

  function openPasswordModal(u) {
    setPwTarget({ id: u.id, name: u.name });
    setNewPassword('');
    setModalError('');
    setOpenMenuId(null);
  }

  async function submitUserForm(e) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setModalError('');
    try {
      const isEdit = formMode === 'edit';
      const url = isEdit ? `${api}/users/${editingId}` : `${api}/users`;
      const method = isEdit ? 'PUT' : 'POST';
      const payload = isEdit
        ? {
          name: form.name.trim(),
          username: form.username.trim(),
          email: form.email.trim(),
          role: form.role,
          pin: form.pin.trim() || undefined,
        }
        : {
          name: form.name.trim(),
          username: form.username.trim(),
          email: form.email.trim(),
          password: form.password,
          role: form.role,
          pin: form.pin.trim() || undefined,
          branch_id: Number(branch),
        };
      const res = await fetch(url, { method, headers: headers(), body: JSON.stringify(payload) });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message || 'Gagal menyimpan pengguna.');
      setFormMode(null);
      setForm(emptyForm);
      setMessage({ type: 'success', text: isEdit ? 'Pengguna diperbarui.' : 'Pengguna ditambahkan.' });
      await load(branch);
    } catch (e) {
      setModalError(e.message || 'Gagal menyimpan pengguna.');
    } finally {
      setSubmitting(false);
    }
  }

  async function savePassword(e) {
    e.preventDefault();
    if (submitting || !pwTarget) return;
    setSubmitting(true);
    setModalError('');
    try {
      const res = await fetch(`${api}/users/${pwTarget.id}/password`, {
        method: 'PUT',
        headers: headers(),
        body: JSON.stringify({ new_password: newPassword }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message || 'Gagal mengganti password.');
      setMessage({ type: 'success', text: `Password ${pwTarget.name} diperbarui.` });
      setPwTarget(null);
      setNewPassword('');
    } catch (e) {
      setModalError(e.message || 'Gagal mengganti password.');
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleActive(u) {
    if (submitting) return;
    setOpenMenuId(null);
    setSubmitting(true);
    setMessage(null);
    try {
      const res = await fetch(`${api}/users/${u.id}/toggle-active`, { method: 'PUT', headers: headers() });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message || 'Gagal mengubah status pengguna.');
      setMessage({
        type: 'success',
        text: u.is_active ? `${u.name} dinonaktifkan.` : `${u.name} diaktifkan kembali.`,
      });
      await load(branch);
    } catch (e) {
      setMessage({ type: 'error', text: e.message || 'Gagal mengubah status pengguna.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function removeUser(u) {
    setOpenMenuId(null);
    if (submitting) return;
    if (!window.confirm(`Hapus pengguna "${u.name}"? Pengguna tanpa riwayat akan dihapus permanen; yang sudah punya riwayat transaksi akan dinonaktifkan.`)) return;
    setSubmitting(true);
    setMessage(null);
    try {
      const res = await fetch(`${api}/users/${u.id}`, { method: 'DELETE', headers: headers() });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message || 'Gagal menghapus pengguna.');
      setMessage({
        type: 'success',
        text: body.data?.message || (body.data?.soft ? 'Pengguna dinonaktifkan (riwayat tersimpan).' : 'Pengguna dihapus permanen.'),
      });
      await load(branch);
    } catch (e) {
      setMessage({ type: 'error', text: e.message || 'Gagal menghapus pengguna.' });
    } finally {
      setSubmitting(false);
    }
  }

  const editingSelf = formMode === 'edit' && currentUser?.id && editingId === currentUser.id;

  return (
    <AppShell
      title="Tim"
      eyebrow="PEGAWAI"
      actions={(
        <button type="button" className="is-primary" onClick={openAddModal}>
          <UserPlus aria-hidden="true" size={16} />
          <span>Tambah Pengguna</span>
        </button>
      )}
    >
      <div className="users-page">
        <section className="panel users-panel">
          <div className="users-head-row">
            <div className="users-head-copy">
              <div className="users-title-line">
                <h2>Pegawai &amp; Hak Akses</h2>
                <span className="users-count-pill">
                  {loading ? 'Memuat...' : `${counts.total} anggota · ${counts.active} aktif`}
                </span>
              </div>
              <p className="users-permission-note">
                Hanya owner yang dapat mengelola pengguna kecuali akunnya sendiri.
              </p>
            </div>
            <button type="button" className="users-inline-add" onClick={openAddModal}>
              <UserPlus aria-hidden="true" size={15} />
              <span>Tambah</span>
            </button>
          </div>

          <div className="users-toolbar">
            <label className="users-branch-field">
              <span>Toko</span>
              <select value={branch} onChange={(e) => changeBranch(e.target.value)} aria-label="Toko yang dikelola" disabled={!branches.length}>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>

            <div className="users-search-field">
              <Search aria-hidden="true" size={15} className="users-search-icon" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama, username, email..."
                aria-label="Cari pegawai"
                autoComplete="off"
              />
            </div>

            <div className="users-status-tabs" role="tablist" aria-label="Filter status pegawai">
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === 'all'}
                className={`users-filter-tab${statusFilter === 'all' ? ' is-active' : ''}`}
                onClick={() => setStatusFilter('all')}
              >
                Semua ({counts.total})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === 'active'}
                className={`users-filter-tab${statusFilter === 'active' ? ' is-active' : ''}`}
                onClick={() => setStatusFilter('active')}
              >
                Aktif ({counts.active})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={statusFilter === 'inactive'}
                className={`users-filter-tab${statusFilter === 'inactive' ? ' is-active' : ''}`}
                onClick={() => setStatusFilter('inactive')}
              >
                Nonaktif ({counts.inactive})
              </button>
            </div>
          </div>

          {message && (
            <div className={`users-feedback message${message.type === 'success' ? ' success' : ''}`} role="status">
              <span>{message.text}</span>
              <button type="button" className="users-msg-close" onClick={() => setMessage(null)} aria-label="Tutup pemberitahuan">
                <X aria-hidden="true" size={14} />
              </button>
            </div>
          )}

          {loading ? (
            <div className="users-state" role="status">Memuat daftar pegawai...</div>
          ) : loadError ? (
            <div className="users-state users-state-error" role="alert">
              <p>{loadError}</p>
              <button type="button" className="secondary" onClick={() => load(branch)}>
                <RotateCcw aria-hidden="true" size={15} />
                Coba lagi
              </button>
            </div>
          ) : !filteredUsers.length ? (
            <div className="users-state">
              <p>{users.length ? 'Tidak ada pengguna yang cocok dengan pencarian atau filter.' : 'Belum ada pengguna di toko ini.'}</p>
              {users.length > 0 ? (
                <button type="button" className="secondary" onClick={() => { setSearch(''); setStatusFilter('all'); }}>
                  Reset filter
                </button>
              ) : (
                <button type="button" onClick={openAddModal}>
                  <UserPlus aria-hidden="true" size={15} />
                  Tambah Pengguna Pertama
                </button>
              )}
            </div>
          ) : (
            <div className="users-table">
              <div className="users-table-head" aria-hidden="true">
                <span>Pegawai</span>
                <span>Peran</span>
                <span>Status</span>
                <span className="users-head-actions">Aksi</span>
              </div>

              <div className="users-list">
                {filteredUsers.map((u, index) => {
                  const isActive = Boolean(u.is_active);
                  const isSelf = Boolean(currentUser?.id && u.id === currentUser.id);
                  const openUp = filteredUsers.length > 3 && index >= filteredUsers.length - 2;
                  const menuOpen = openMenuId === u.id;
                  const roleCls = ROLE_CLASS[u.role] || 'role-admin';

                  return (
                    <article key={u.id} className={`users-row${isActive ? '' : ' is-inactive'}`}>
                      <div className="users-row-identity">
                        <span className="users-avatar" aria-hidden="true">{userInitials(u.name)}</span>
                        <div className="users-identity-copy">
                          <div className="users-name-row">
                            <strong>{u.name}</strong>
                            {isSelf && <span className="users-self-tag">Anda</span>}
                          </div>
                          <div className="users-meta">
                            <span>@{usernameHandle(u)}</span>
                            <span className="users-meta-sep" aria-hidden="true"> · </span>
                            <span className="users-email">{u.email}</span>
                          </div>
                        </div>
                      </div>

                      <div className="users-row-role">
                        <span className={`users-role-badge ${roleCls}`}>{roleLabel(u.role)}</span>
                      </div>

                      <div className="users-row-status">
                        <span className={`status-badge ${isActive ? 'status-active' : 'status-inactive'}`}>
                          {isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </div>

                      <div className="users-row-actions" data-user-menu-root="true">
                        <button type="button" className="users-row-edit" onClick={() => openEditModal(u)}>
                          <Pencil aria-hidden="true" size={14} />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          className="users-row-more"
                          onClick={() => setOpenMenuId(menuOpen ? null : u.id)}
                          aria-label={`Aksi lainnya untuk ${u.name}`}
                          aria-haspopup="menu"
                          aria-expanded={menuOpen}
                        >
                          <MoreHorizontal aria-hidden="true" size={16} />
                        </button>

                        {menuOpen && (
                          <div className={`users-more-menu${openUp ? ' is-up' : ''}`} role="menu">
                            <button type="button" role="menuitem" className="users-more-item" onClick={() => openPasswordModal(u)}>
                              <KeyRound aria-hidden="true" size={14} />
                              <span>Ganti Password</span>
                            </button>
                            {!isSelf && (
                              <button type="button" role="menuitem" className="users-more-item" onClick={() => toggleActive(u)}>
                                {isActive ? <UserX aria-hidden="true" size={14} /> : <UserCheck aria-hidden="true" size={14} />}
                                <span>{isActive ? 'Nonaktifkan Akun' : 'Aktifkan Akun'}</span>
                              </button>
                            )}
                            {!isSelf && (
                              <>
                                <div className="users-more-divider" role="separator" />
                                <button type="button" role="menuitem" className="users-more-item is-danger" onClick={() => removeUser(u)}>
                                  <Trash2 aria-hidden="true" size={14} />
                                  <span>Hapus Pengguna</span>
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </section>

      {activeMenuUser && (
        <div className="users-sheet-backdrop" data-user-menu-root="true" onClick={() => setOpenMenuId(null)}>
          <div className="users-sheet" role="dialog" aria-modal="true" aria-label={`Aksi untuk ${activeMenuUser.name}`} onClick={(e) => e.stopPropagation()}>
            <div className="users-sheet-head">
              <div className="users-sheet-user">
                <span className="users-avatar" aria-hidden="true">{userInitials(activeMenuUser.name)}</span>
                <div>
                  <strong>{activeMenuUser.name}</strong>
                  <span>@{usernameHandle(activeMenuUser)} · {roleLabel(activeMenuUser.role)}</span>
                </div>
              </div>
              <button type="button" className="users-modal-close" onClick={() => setOpenMenuId(null)} aria-label="Tutup menu">
                <X aria-hidden="true" size={18} />
              </button>
            </div>
            <div className="users-sheet-body">
              <button type="button" className="users-sheet-item" onClick={() => openEditModal(activeMenuUser)}>
                <Pencil aria-hidden="true" size={16} />
                <span>Edit Pengguna</span>
              </button>
              <button type="button" className="users-sheet-item" onClick={() => openPasswordModal(activeMenuUser)}>
                <KeyRound aria-hidden="true" size={16} />
                <span>Ganti Password</span>
              </button>
              {!(currentUser?.id && activeMenuUser.id === currentUser.id) && (
                <>
                  <button type="button" className="users-sheet-item" onClick={() => toggleActive(activeMenuUser)}>
                    {activeMenuUser.is_active ? <UserX aria-hidden="true" size={16} /> : <UserCheck aria-hidden="true" size={16} />}
                    <span>{activeMenuUser.is_active ? 'Nonaktifkan Akun' : 'Aktifkan Akun'}</span>
                  </button>
                  <button type="button" className="users-sheet-item is-danger" onClick={() => removeUser(activeMenuUser)}>
                    <Trash2 aria-hidden="true" size={16} />
                    <span>Hapus Pengguna</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {formMode && (
        <div className="modal-backdrop" onClick={() => { if (!submitting) setFormMode(null); }}>
          <form className="panel modal-card users-modal-card" role="dialog" aria-modal="true" onSubmit={submitUserForm} onClick={(e) => e.stopPropagation()}>
            <div className="users-modal-head">
              <h2>{formMode === 'edit' ? 'Edit Pengguna' : 'Tambah Pengguna'}</h2>
              <button type="button" className="users-modal-close" disabled={submitting} onClick={() => setFormMode(null)} aria-label="Tutup dialog">
                <X aria-hidden="true" size={18} />
              </button>
            </div>

            {modalError && <p className="message" role="alert">{modalError}</p>}

            <label>Nama
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>

            <div className="users-modal-row">
              <label>Username
                <input required minLength={3} maxLength={50} pattern="[a-zA-Z0-9._-]+" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
              </label>
              <label>{formMode === 'edit' ? 'PIN baru (opsional)' : 'PIN (opsional)'}
                <input pattern="[0-9]{6}" inputMode="numeric" placeholder="6 digit angka" value={form.pin} onChange={(e) => setForm({ ...form, pin: e.target.value })} />
              </label>
            </div>

            <label>Email
              <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </label>

            {formMode === 'add' && (
              <label>Password
                <input required minLength={8} type="password" autoComplete="new-password" placeholder="Minimal 8 karakter" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
              </label>
            )}

            <label>Peran
              <select
                value={form.role}
                disabled={editingSelf}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
              >
                {formMode === 'edit' && <option value="owner">Owner</option>}
                <option value="manager">Manager: operasional &amp; laporan toko</option>
                <option value="admin">Admin: produk, stok &amp; pengaturan toko</option>
                <option value="kasir">Kasir: POS, pelanggan &amp; retur</option>
                <option value="gudang">Admin Gudang: stok, opname, transfer &amp; kelola gudang</option>
              </select>
            </label>
            {editingSelf && <p className="muted users-modal-hint">Peran akun sendiri tidak dapat diubah.</p>}

            <div className="modal-actions users-modal-actions">
              <button type="button" className="secondary" disabled={submitting} onClick={() => setFormMode(null)}>Batal</button>
              <button type="submit" disabled={submitting}>
                <Save aria-hidden="true" size={16} />
                {submitting ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {pwTarget && (
        <div className="modal-backdrop" onClick={() => { if (!submitting) setPwTarget(null); }}>
          <form className="panel modal-card users-modal-card" role="dialog" aria-modal="true" onSubmit={savePassword} onClick={(e) => e.stopPropagation()}>
            <div className="users-modal-head">
              <h2>Ganti Password: {pwTarget.name}</h2>
              <button type="button" className="users-modal-close" disabled={submitting} onClick={() => setPwTarget(null)} aria-label="Tutup dialog">
                <X aria-hidden="true" size={18} />
              </button>
            </div>

            {modalError && <p className="message" role="alert">{modalError}</p>}

            <label>Password baru
              <input required minLength={8} type="password" autoComplete="new-password" placeholder="Minimal 8 karakter" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </label>

            <div className="modal-actions users-modal-actions">
              <button type="button" className="secondary" disabled={submitting} onClick={() => setPwTarget(null)}>Batal</button>
              <button type="submit" disabled={submitting}>
                <Save aria-hidden="true" size={16} />
                {submitting ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        </div>
      )}
      </div>
    </AppShell>
  );
}
