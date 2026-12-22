'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

export default function StudioLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch(`${api}/studio/login`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Email atau password salah');
      const isStudioHost = typeof window !== 'undefined' && window.location.hostname.startsWith('studio.');
      router.replace(isStudioHost ? '/dashboard' : '/studio/dashboard');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f8fafc', padding: 24, fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <section style={{ width: '100%', maxWidth: 420, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 28 }}>
        <Link href="/" style={{ fontSize: 18, fontWeight: 800, color: '#1e3a5f', textDecoration: 'none' }}>Anyo Studio</Link>
        <h1 style={{ fontSize: 24, margin: '16px 0 6px', color: '#0f172a' }}>Sign In</h1>
        <p style={{ fontSize: 14, color: '#64748b', margin: '0 0 20px' }}>Access your Anyo Studio creator workspace.</p>
        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 12 }}>
          <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 600 }}>
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 14 }} />
          </label>
          <label style={{ display: 'grid', gap: 4, fontSize: 13, fontWeight: 600 }}>
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 14 }} />
          </label>
          {error && <p style={{ color: '#dc2626', fontSize: 13, margin: 0 }}>{error}</p>}
          <button type="submit" disabled={loading} style={{ background: '#1e3a5f', color: '#fff', border: 0, borderRadius: 9, padding: '12px 16px', fontWeight: 600, fontSize: 14, cursor: 'pointer', marginTop: 4 }}>
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
        <p style={{ fontSize: 13, color: '#64748b', marginTop: 18, marginBottom: 0 }}>
          Don&rsquo;t have an account? <Link href="/register" style={{ color: '#1e3a5f', fontWeight: 600 }}>Create Free Account</Link>
        </p>
      </section>
    </main>
  );
}
