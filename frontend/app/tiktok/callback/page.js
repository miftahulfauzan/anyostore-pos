'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import AppShell from '../../components/AppShell';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

function CallbackRunner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [statusText, setStatusText] = useState('Menyelesaikan otorisasi TikTok...');
  const [error, setError] = useState('');

  useEffect(() => {
    const code = searchParams.get('code');
    const state = searchParams.get('state');
    const errDesc = searchParams.get('error_description') || searchParams.get('error');
    if (errDesc) {
      setError(`Otorisasi TikTok dibatalkan: ${errDesc}`);
      return;
    }
    if (!code || !state) {
      setError('Parameter otorisasi TikTok tidak lengkap.');
      return;
    }

    (async () => {
      try {
        const res = await fetch(`${api}/tiktok/callback`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, state }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json.message || 'Gagal menghubungkan akun TikTok');
        setStatusText('Akun TikTok berhasil dihubungkan! Mengalihkan...');
        router.replace('/tiktok');
      } catch (err) {
        setError(err.message);
      }
    })();
  }, [router, searchParams]);

  return (
    <div className="panel">
      {error ? (
        <div>
          <p style={{ color: 'var(--danger, #dc2626)' }}>{error}</p>
          <button type="button" onClick={() => router.replace('/tiktok')}>
            Kembali ke Anyostore TikTok Studio
          </button>
        </div>
      ) : (
        <p>{statusText}</p>
      )}
    </div>
  );
}

export default function TikTokCallbackPage() {
  return (
    <AppShell title="Otorisasi TikTok" subtitle="Menghubungkan akun TikTok ke Anyostore.">
      <Suspense fallback={<div className="panel"><p>Memproses otorisasi...</p></div>}>
        <CallbackRunner />
      </Suspense>
    </AppShell>
  );
}
