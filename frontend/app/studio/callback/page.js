'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

function CallbackRunner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [statusText, setStatusText] = useState('Completing TikTok authorization...');
  const [error, setError] = useState('');

  useEffect(() => {
    const code = searchParams.get('code');
    const state = searchParams.get('state');
    const errDesc = searchParams.get('error_description') || searchParams.get('error');
    const dashPath = typeof window !== 'undefined' && window.location.hostname.startsWith('studio.') ? '/dashboard' : '/studio/dashboard';
    if (errDesc) {
      setError(`TikTok authorization canceled: ${errDesc}`);
      return;
    }
    if (!code || !state) {
      setError('Missing TikTok authorization parameters.');
      return;
    }
    (async () => {
      try {
        const res = await fetch(`${api}/studio/tiktok/callback`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, state }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.message || 'Failed to connect TikTok account');
        setStatusText('TikTok account connected! Redirecting...');
        router.replace(dashPath);
      } catch (err) {
        setError(err.message);
      }
    })();
  }, [router, searchParams]);

  return (
    <section style={{ maxWidth: 420, width: '100%', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 28, textAlign: 'center' }}>
      <strong style={{ display: 'block', color: '#1e3a5f', fontSize: 18, marginBottom: 12 }}>Anyo Studio</strong>
      {error ? (
        <>
          <p style={{ color: '#dc2626', fontSize: 14 }}>{error}</p>
          <button
            type="button"
            onClick={() => router.replace(typeof window !== 'undefined' && window.location.hostname.startsWith('studio.') ? '/dashboard' : '/studio/dashboard')}
            style={{ background: '#1e3a5f', color: '#fff', border: 0, borderRadius: 8, padding: '10px 16px', fontWeight: 600, cursor: 'pointer' }}
          >
            Back to Dashboard
          </button>
        </>
      ) : (
        <p style={{ color: '#475569', fontSize: 14 }}>{statusText}</p>
      )}
    </section>
  );
}

export default function StudioCallbackPage() {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f8fafc', padding: 24, fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <Suspense fallback={<p>Processing authorization...</p>}>
        <CallbackRunner />
      </Suspense>
    </main>
  );
}
