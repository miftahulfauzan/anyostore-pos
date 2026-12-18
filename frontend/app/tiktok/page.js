'use client';

import { useCallback, useEffect, useState } from 'react';
import AppShell from '../components/AppShell';
import { useAppSession } from '../components/AppStateProvider';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

export default function TikTokStudioPage() {
  const { user } = useAppSession();
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [clientKey, setClientKey] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [savingConfig, setSavingConfig] = useState(false);

  const [title, setTitle] = useState('');
  const [publishMode, setPublishMode] = useState('INBOX_DRAFT');
  const [privacyLevel, setPrivacyLevel] = useState('SELF_ONLY');
  const [videoFile, setVideoFile] = useState(null);
  const [publishing, setPublishing] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${api}/tiktok/status`, { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Gagal memuat status TikTok');
      setStatus(json.data);
      setClientKey(json.data?.clientKey || '');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadStatus(); }, [loadStatus]);

  async function handleConnect() {
    setError('');
    setMessage('');
    try {
      const res = await fetch(`${api}/tiktok/auth-url`, { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data?.url) throw new Error(json.message || 'Gagal membuat tautan login TikTok');
      window.location.href = json.data.url;
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDisconnect() {
    setError('');
    setMessage('');
    try {
      const res = await fetch(`${api}/tiktok/disconnect`, { method: 'POST', credentials: 'include' });
      if (!res.ok) throw new Error('Gagal memutus koneksi TikTok');
      setMessage('Akun TikTok diputuskan.');
      await loadStatus();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSaveConfig(event) {
    event.preventDefault();
    setSavingConfig(true);
    setError('');
    setMessage('');
    try {
      const res = await fetch(`${api}/tiktok/config`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientKey, clientSecret }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Gagal menyimpan konfigurasi TikTok');
      setClientSecret('');
      setMessage('Konfigurasi Client Key TikTok disimpan.');
      await loadStatus();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingConfig(false);
    }
  }

  async function handlePublish(event) {
    event.preventDefault();
    if (!videoFile) {
      setError('Pilih file video MP4 atau MOV terlebih dahulu.');
      return;
    }
    setPublishing(true);
    setError('');
    setMessage('');
    try {
      const formData = new FormData();
      formData.append('video', videoFile);
      formData.append('title', title);
      formData.append('publishMode', publishMode);
      formData.append('privacyLevel', privacyLevel);
      const res = await fetch(`${api}/tiktok/publish`, {
        method: 'POST',
        credentials: 'include',
        body: formData,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Gagal mengunggah video ke TikTok');
      setMessage(
        publishMode === 'INBOX_DRAFT'
          ? `Video berhasil dikirim ke Draf / Inbox TikTok (Status: ${json.data?.status || 'PROCESSING_UPLOAD'}). Cek notifikasi Inbox di aplikasi TikTok.`
          : `Video berhasil dikirim ke TikTok (Status: ${json.data?.status || 'PROCESSING_UPLOAD'}).`
      );
      setTitle('');
      setVideoFile(null);
      await loadStatus();
    } catch (err) {
      setError(err.message);
    } finally {
      setPublishing(false);
    }
  }

  const profile = status?.profile;
  const videos = status?.videos || [];

  return (
    <AppShell
      title="Anyostore TikTok Studio"
      subtitle="Hubungkan akun TikTok resmi Anyostore dan publikasikan video promosi langsung dari sistem."
      actions={
        <div className="header-action-links">
          <button type="button" className="secondary" onClick={loadStatus} disabled={loading}>
            {loading ? 'Memuat...' : 'Refresh'}
          </button>
          {status?.connected ? (
            <button type="button" className="secondary" onClick={handleDisconnect}>
              Putuskan Akun
            </button>
          ) : (
            <button type="button" onClick={handleConnect} disabled={loading}>
              Hubungkan Akun TikTok
            </button>
          )}
        </div>
      }
    >
      {error && <div className="panel" style={{ borderColor: 'var(--danger, #dc2626)', color: 'var(--danger, #dc2626)', marginBottom: 16 }}>{error}</div>}
      {message && <div className="panel" style={{ borderColor: 'var(--success, #16a34a)', marginBottom: 16 }}>{message}</div>}

      <section className="panel" style={{ marginBottom: 16 }}>
        <h2 style={{ marginTop: 0 }}>Akun TikTok Terhubung</h2>
        {!status?.connected || !profile ? (
          <div>
            <p style={{ marginBottom: 12 }}>Belum ada akun TikTok yang terhubung ke Anyostore TikTok Studio.</p>
            <button type="button" onClick={handleConnect} disabled={loading}>
              Hubungkan Akun TikTok
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
            {profile.avatar_url && (
              <img
                src={profile.avatar_url}
                alt={profile.display_name || 'TikTok Avatar'}
                width={64}
                height={64}
                style={{ borderRadius: '50%', objectFit: 'cover' }}
              />
            )}
            <div>
              <strong style={{ display: 'block', fontSize: 16 }}>{profile.display_name || 'Akun TikTok'}</strong>
              <span style={{ opacity: 0.8, fontSize: 13 }}>
                Followers: {Number(profile.follower_count || 0).toLocaleString('id-ID')} · Likes: {Number(profile.likes_count || 0).toLocaleString('id-ID')} · Video: {Number(profile.video_count || 0).toLocaleString('id-ID')}
              </span>
            </div>
          </div>
        )}
      </section>

      <section className="panel" style={{ marginBottom: 16 }}>
        <h2 style={{ marginTop: 0 }}>Upload &amp; Publish Video ke TikTok</h2>
        <form onSubmit={handlePublish} style={{ display: 'grid', gap: 12, maxWidth: 560 }}>
          <label style={{ display: 'grid', gap: 6 }}>
            <span>File Video (MP4 / MOV, maks 50 MB)</span>
            <input
              type="file"
              accept="video/mp4,video/quicktime,video/webm"
              onChange={(e) => setVideoFile(e.target.files?.[0] || null)}
              required
            />
          </label>
          <label style={{ display: 'grid', gap: 6 }}>
            <span>Caption / Judul Video</span>
            <textarea
              rows={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Koleksi Kemeja Denim Wanita Anyostore terbaru..."
              maxLength={2200}
              required
            />
          </label>
          <label style={{ display: 'grid', gap: 6 }}>
            <span>Mode Pengiriman</span>
            <select value={publishMode} onChange={(e) => setPublishMode(e.target.value)}>
              <option value="INBOX_DRAFT">Kirim ke Draf / Inbox TikTok (Disarankan / Sandbox)</option>
              <option value="DIRECT_POST">Publish Langsung (Direct Post)</option>
            </select>
          </label>
          {publishMode === 'DIRECT_POST' && (
            <label style={{ display: 'grid', gap: 6 }}>
              <span>Privasi Posting</span>
              <select value={privacyLevel} onChange={(e) => setPrivacyLevel(e.target.value)}>
                <option value="SELF_ONLY">Hanya Saya (Private / Sandbox)</option>
                <option value="PUBLIC_TO_EVERYONE">Publik (Semua Orang)</option>
                <option value="MUTUAL_FOLLOW_FRIENDS">Teman Saling Ikuti</option>
              </select>
            </label>
          )}
          <div>
            <button type="submit" disabled={publishing || !status?.connected}>
              {publishing ? 'Mengunggah ke TikTok...' : (publishMode === 'INBOX_DRAFT' ? 'Kirim ke Draf TikTok' : 'Publish ke TikTok')}
            </button>
          </div>
        </form>
      </section>

      <section className="panel" style={{ marginBottom: 16 }}>
        <h2 style={{ marginTop: 0 }}>Video Terbaru di Akun TikTok</h2>
        {videos.length === 0 ? (
          <p style={{ opacity: 0.75 }}>Belum ada daftar video yang ditampilkan.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Judul</th>
                  <th>Views</th>
                  <th>Likes</th>
                  <th>Komentar</th>
                  <th>Share</th>
                </tr>
              </thead>
              <tbody>
                {videos.map((v) => (
                  <tr key={v.id}>
                    <td>{v.title || v.video_description || v.id}</td>
                    <td>{Number(v.view_count || 0).toLocaleString('id-ID')}</td>
                    <td>{Number(v.like_count || 0).toLocaleString('id-ID')}</td>
                    <td>{Number(v.comment_count || 0).toLocaleString('id-ID')}</td>
                    <td>{Number(v.share_count || 0).toLocaleString('id-ID')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {user?.role === 'owner' && (
        <section className="panel">
          <h2 style={{ marginTop: 0 }}>Pengaturan API TikTok (Owner)</h2>
          <p style={{ fontSize: 13, opacity: 0.8 }}>
            Redirect URI OAuth: <code>{status?.redirectUri || 'https://anyostore.id/tiktok/callback'}</code>
          </p>
          <form onSubmit={handleSaveConfig} style={{ display: 'grid', gap: 10, maxWidth: 460 }}>
            <label style={{ display: 'grid', gap: 4 }}>
              <span>Client Key</span>
              <input value={clientKey} onChange={(e) => setClientKey(e.target.value)} required />
            </label>
            <label style={{ display: 'grid', gap: 4 }}>
              <span>Client Secret {status?.hasClientSecret ? '(kosongkan jika tidak diubah)' : ''}</span>
              <input
                type="password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={status?.hasClientSecret ? '••••••••' : 'Masukkan Client Secret'}
              />
            </label>
            <div>
              <button type="submit" className="secondary" disabled={savingConfig}>
                {savingConfig ? 'Menyimpan...' : 'Simpan Pengaturan'}
              </button>
            </div>
          </form>
        </section>
      )}
    </AppShell>
  );
}
