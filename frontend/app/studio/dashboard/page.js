'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

const card = { background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 24, marginBottom: 18 };
const btnPrimary = { background: '#1e3a5f', color: '#fff', border: 0, borderRadius: 9, padding: '10px 16px', fontWeight: 600, fontSize: 14, cursor: 'pointer' };
const btnSecondary = { background: '#fff', color: '#1e3a5f', border: '1px solid #cbd5e1', borderRadius: 9, padding: '10px 16px', fontWeight: 600, fontSize: 14, cursor: 'pointer' };

export default function StudioDashboardPage() {
  const router = useRouter();
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const [videoFile, setVideoFile] = useState(null);
  const [title, setTitle] = useState('');
  const [publishMode, setPublishMode] = useState('INBOX_DRAFT');
  const [privacyLevel, setPrivacyLevel] = useState('');
  const [allowComment, setAllowComment] = useState(true);
  const [allowDuet, setAllowDuet] = useState(false);
  const [allowStitch, setAllowStitch] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const loginPath = () => (typeof window !== 'undefined' && window.location.hostname.startsWith('studio.') ? '/login' : '/studio/login');

  const loadMe = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${api}/studio/me`, { credentials: 'include' });
      if (res.status === 401) {
        router.replace(loginPath());
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Gagal memuat akun');
      setMe(json.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => { loadMe(); }, [loadMe]);

  async function handleConnect() {
    setError('');
    setMessage('');
    try {
      const res = await fetch(`${api}/studio/tiktok/auth-url`, { credentials: 'include' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.data?.url) throw new Error(json.message || 'Gagal membuat tautan otorisasi TikTok');
      window.location.href = json.data.url;
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDisconnect() {
    await fetch(`${api}/studio/tiktok/disconnect`, { method: 'POST', credentials: 'include' });
    setMessage('Akun TikTok berhasil diputuskan.');
    await loadMe();
  }

  async function handleLogout() {
    await fetch(`${api}/studio/logout`, { method: 'POST', credentials: 'include' });
    router.replace(loginPath());
  }

  async function handlePublish(e) {
    e.preventDefault();
    if (!videoFile) return setError('Pilih file video MP4, MOV, atau WebM terlebih dahulu.');
    if (publishMode === 'DIRECT_POST' && !privacyLevel) {
      return setError('Pilih tingkat privasi posting terlebih dahulu.');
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
      formData.append('allowComment', String(allowComment));
      formData.append('allowDuet', String(allowDuet));
      formData.append('allowStitch', String(allowStitch));
      const res = await fetch(`${api}/studio/tiktok/publish`, { method: 'POST', credentials: 'include', body: formData });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Gagal mengunggah video ke TikTok');
      setMessage(
        publishMode === 'INBOX_DRAFT'
          ? `Video dikirim ke Draf / Inbox TikTok (Status: ${json.data?.status || 'PROCESSING_UPLOAD'}). Cek notifikasi Inbox di aplikasi TikTok Anda.`
          : `Video dipublikasikan ke TikTok (Status: ${json.data?.status || 'PROCESSING_UPLOAD'}).`
      );
      setTitle('');
      setVideoFile(null);
      await loadMe();
    } catch (err) {
      setError(err.message);
    } finally {
      setPublishing(false);
    }
  }

  const profile = me?.tiktok?.profile;
  const videos = me?.tiktok?.videos || [];

  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', color: '#0f172a', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <div style={{ maxWidth: 960, margin: '0 auto', padding: '0 24px 64px' }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '20px 0', borderBottom: '1px solid #e2e8f0', marginBottom: 24, flexWrap: 'wrap', gap: 12 }}>
          <div>
            <Link href="/" style={{ fontSize: 20, fontWeight: 800, color: '#1e3a5f', textDecoration: 'none' }}>Anyo Studio</Link>
            {me && <span style={{ display: 'block', fontSize: 13, color: '#64748b' }}>Signed in as {me.name} ({me.email})</span>}
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" style={btnSecondary} onClick={loadMe} disabled={loading}>Refresh</button>
            <button type="button" style={btnSecondary} onClick={handleLogout}>Sign Out</button>
          </div>
        </header>

        {error && <div style={{ ...card, borderColor: '#dc2626', color: '#dc2626' }}>{error}</div>}
        {message && <div style={{ ...card, borderColor: '#16a34a', color: '#15803d' }}>{message}</div>}

        <section style={card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 18 }}>Connected TikTok Account</h2>
            {me?.tiktok?.connected ? (
              <button type="button" style={btnSecondary} onClick={handleDisconnect}>Disconnect</button>
            ) : (
              <button type="button" style={btnPrimary} onClick={handleConnect} disabled={loading}>Connect TikTok Account</button>
            )}
          </div>
          {!me?.tiktok?.connected || !profile ? (
            <p style={{ color: '#64748b', marginBottom: 0, marginTop: 12 }}>No TikTok account connected yet. Connect your account to start publishing videos.</p>
          ) : (
            <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginTop: 16, flexWrap: 'wrap' }}>
              {profile.avatar_url && (
                <img src={profile.avatar_url} alt={profile.display_name || 'TikTok Avatar'} width={60} height={60} style={{ borderRadius: '50%', objectFit: 'cover' }} />
              )}
              <div>
                <strong style={{ display: 'block', fontSize: 16 }}>{profile.display_name || 'TikTok User'}</strong>
                <span style={{ fontSize: 13, color: '#64748b' }}>
                  Followers: {Number(profile.follower_count || 0).toLocaleString('en-US')} &middot; Likes: {Number(profile.likes_count || 0).toLocaleString('en-US')} &middot; Videos: {Number(profile.video_count || 0).toLocaleString('en-US')}
                </span>
              </div>
            </div>
          )}
        </section>

        <section style={card}>
          <h2 style={{ margin: '0 0 14px', fontSize: 18 }}>Upload &amp; Publish Video</h2>
          <form onSubmit={handlePublish} style={{ display: 'grid', gap: 14, maxWidth: 560 }}>
            <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600 }}>
              Video File (MP4, MOV, or WebM, max 50 MB)
              <input type="file" accept="video/mp4,video/quicktime,video/webm" onChange={(e) => setVideoFile(e.target.files?.[0] || null)} required />
            </label>
            <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600 }}>
              Caption / Title
              <textarea rows={3} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Write a caption for your video..." maxLength={2200} required style={{ padding: 10, borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 14 }} />
            </label>
            <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600 }}>
              Upload Mode
              <select value={publishMode} onChange={(e) => setPublishMode(e.target.value)} style={{ padding: 10, borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 14 }}>
                <option value="INBOX_DRAFT">Send to TikTok Drafts / Inbox</option>
                <option value="DIRECT_POST">Direct Post to Profile</option>
              </select>
            </label>
            {publishMode === 'DIRECT_POST' && (
              <>
                <label style={{ display: 'grid', gap: 6, fontSize: 13, fontWeight: 600 }}>
                  Who can view this video (required)
                  <select value={privacyLevel} onChange={(e) => setPrivacyLevel(e.target.value)} required style={{ padding: 10, borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 14 }}>
                    <option value="">-- Select privacy level --</option>
                    <option value="SELF_ONLY">Only Me (Private)</option>
                    <option value="MUTUAL_FOLLOW_FRIENDS">Friends (Mutual Follow)</option>
                    <option value="FOLLOWER_OF_CREATOR">Followers</option>
                    <option value="PUBLIC_TO_EVERYONE">Everyone (Public)</option>
                  </select>
                </label>
                <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 13 }}>
                  <label><input type="checkbox" checked={allowComment} onChange={(e) => setAllowComment(e.target.checked)} /> Allow Comments</label>
                  <label><input type="checkbox" checked={allowDuet} onChange={(e) => setAllowDuet(e.target.checked)} /> Allow Duet</label>
                  <label><input type="checkbox" checked={allowStitch} onChange={(e) => setAllowStitch(e.target.checked)} /> Allow Stitch</label>
                </div>
              </>
            )}
            <div>
              <button type="submit" style={btnPrimary} disabled={publishing || !me?.tiktok?.connected}>
                {publishing ? 'Uploading to TikTok...' : (publishMode === 'INBOX_DRAFT' ? 'Send to TikTok Drafts' : 'Publish to TikTok')}
              </button>
            </div>
          </form>
        </section>

        <section style={card}>
          <h2 style={{ margin: '0 0 12px', fontSize: 18 }}>Recent Videos</h2>
          {videos.length === 0 ? (
            <p style={{ color: '#64748b', margin: 0 }}>No videos to display yet.</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: 'left', borderBottom: '1px solid #e2e8f0' }}>
                    <th style={{ padding: '8px 6px' }}>Title</th>
                    <th style={{ padding: '8px 6px' }}>Views</th>
                    <th style={{ padding: '8px 6px' }}>Likes</th>
                    <th style={{ padding: '8px 6px' }}>Comments</th>
                    <th style={{ padding: '8px 6px' }}>Shares</th>
                  </tr>
                </thead>
                <tbody>
                  {videos.map((v) => (
                    <tr key={v.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '10px 6px' }}>{v.title || v.video_description || v.id}</td>
                      <td style={{ padding: '10px 6px' }}>{Number(v.view_count || 0).toLocaleString('en-US')}</td>
                      <td style={{ padding: '10px 6px' }}>{Number(v.like_count || 0).toLocaleString('en-US')}</td>
                      <td style={{ padding: '10px 6px' }}>{Number(v.comment_count || 0).toLocaleString('en-US')}</td>
                      <td style={{ padding: '10px 6px' }}>{Number(v.share_count || 0).toLocaleString('en-US')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <footer style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, fontSize: 12, color: '#64748b' }}>
          <span>Anyo Studio &middot; <a href="mailto:support@anyostore.id" style={{ color: '#1e3a5f' }}>support@anyostore.id</a></span>
          <div style={{ display: 'flex', gap: 14 }}>
            <Link href="/privacy" style={{ color: '#1e3a5f', textDecoration: 'none' }}>Privacy Policy</Link>
            <Link href="/terms" style={{ color: '#1e3a5f', textDecoration: 'none' }}>Terms of Service</Link>
          </div>
        </footer>
      </div>
    </div>
  );
}
