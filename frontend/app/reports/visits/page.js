'use client';
import '../reports-analytics.css';

import { useEffect, useRef, useState } from 'react';
import { Download, Eye, RotateCcw, Store, ShoppingBag } from 'lucide-react';
import AppShell from '../../components/AppShell';
import { useAppSession } from '../../components/AppStateProvider';
import DateRangePresets from '../../components/DateRangePresets';
import { localDateString } from '../../lib/local-date';

const api = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';
const fmtInt = (n) => Number(n || 0).toLocaleString('id-ID');

export default function CatalogVisitsPage() {
  const { user } = useAppSession();
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [preset, setPreset] = useState('today');
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [message, setMessage] = useState('');
  const [productTab, setProductTab] = useState('grosir');
  const [trafficTab, setTrafficTab] = useState('all');
  const fetchAbortRef = useRef(null);

  useEffect(() => {
    const today = localDateString();
    setStart((current) => current || today);
    setEnd((current) => current || today);
  }, []);

  async function loadStats(range = { start, end }) {
    if (!range.start || !range.end || range.start > range.end) return;
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    setLoading(true);
    setMessage('');
    try {
      const res = await fetch(`${api}/reports/catalog-visits?start=${range.start}&end=${range.end}`, {
        credentials: 'include',
        signal: controller.signal,
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message || 'Gagal memuat statistik kunjungan');
      if (!controller.signal.aborted) setStats(body.data || null);
    } catch (e) {
      if (e?.name !== 'AbortError') setMessage(e.message || 'Gagal memuat statistik kunjungan');
    } finally {
      if (fetchAbortRef.current === controller) setLoading(false);
    }
  }

  useEffect(() => {
    if (!start || !end || start > end) return undefined;
    const timer = setTimeout(() => { loadStats({ start, end }); }, 350);
    return () => clearTimeout(timer);
  }, [start, end]);

  async function handleReset() {
    if (!window.confirm('Reset seluruh data statistik kunjungan Grosir dan Reseller? Tindakan ini tidak dapat dibatalkan.')) return;
    setResetting(true);
    setMessage('');
    try {
      const res = await fetch(`${api}/reports/catalog-visits/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ site: 'all' }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.message || 'Gagal mereset statistik');
      await loadStats({ start, end });
    } catch (e) {
      setMessage(e.message || 'Gagal mereset statistik');
    } finally {
      setResetting(false);
    }
  }

  function exportCsv() {
    if (!stats) return;
    const rows = [
      ['Statistik Kunjungan Katalog', `${stats.start} s/d ${stats.end}`],
      ['Periode Grosir', stats.period?.grosir || 0],
      ['Periode Reseller', stats.period?.reseller || 0],
      ['Periode Total', stats.period?.total || 0],
      ['Sepanjang Waktu Grosir', stats.all_time?.grosir || 0],
      ['Sepanjang Waktu Reseller', stats.all_time?.reseller || 0],
      [],
      ['Tanggal', 'Grosir', 'Reseller', 'Total'],
      ...(stats.daily || []).map((d) => [d.date, d.grosir, d.reseller, d.total]),
      [],
      ['Produk Terbanyak Dilihat (Grosir)', 'Views'],
      ...(stats.top_products?.grosir || []).map((p) => [p.product_name, p.views]),
      [],
      ['Produk Terbanyak Dilihat (Reseller)', 'Views'],
      ...(stats.top_products?.reseller || []).map((p) => [p.product_name, p.views]),
      [],
      ['Sumber Traffic (Grosir)', 'Medium', 'Views'],
      ...(stats.traffic_sources?.grosir || []).map((t) => [t.source, t.medium, t.views]),
      [],
      ['Sumber Traffic (Reseller)', 'Medium', 'Views'],
      ...(stats.traffic_sources?.reseller || []).map((t) => [t.source, t.medium, t.views]),
    ];
    const csv = rows
      .map((r) => r.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `statistik-kunjungan-${stats.start}-${stats.end}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const dailyList = stats?.daily || [];
  const maxDailyTotal = Math.max(1, ...dailyList.map((d) => Number(d.total || 0)));
  const topList = productTab === 'reseller' ? (stats?.top_products?.reseller || []) : (stats?.top_products?.grosir || []);
  const maxProductViews = Math.max(1, ...topList.map((p) => Number(p.views || 0)));

  const trafficList = (() => {
    const g = stats?.traffic_sources?.grosir || [];
    const r = stats?.traffic_sources?.reseller || [];
    if (trafficTab === 'grosir') return g;
    if (trafficTab === 'reseller') return r;
    const merged = new Map();
    for (const item of [...g, ...r]) {
      const key = `${item.source}::${item.medium}`;
      const existing = merged.get(key);
      if (existing) existing.views += Number(item.views || 0);
      else merged.set(key, { source: item.source, medium: item.medium, views: Number(item.views || 0) });
    }
    return [...merged.values()].sort((a, b) => b.views - a.views);
  })();
  const totalTrafficViews = trafficList.reduce((s, item) => s + Number(item.views || 0), 0);
  const maxTrafficViews = Math.max(1, ...trafficList.map((item) => Number(item.views || 0)));

  const actions = (
    <>
      <button type="button" className="secondary" onClick={exportCsv} disabled={!stats} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <Download style={{ width: 15, height: 15 }} /> Unduh CSV
      </button>
      {user?.role === 'owner' && (
        <button type="button" className="secondary" onClick={handleReset} disabled={resetting} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <RotateCcw style={{ width: 15, height: 15 }} /> {resetting ? 'Mereset…' : 'Reset'}
        </button>
      )}
    </>
  );

  return (
    <AppShell title="Statistik Kunjungan" eyebrow="BISNIS" actions={actions}>
      <section className="form-page" style={{ display: 'grid', gap: '1rem' }}>
        <div className="panel">
          <div className="tax-report-filter">
            <div className="tax-report-presets">
              <DateRangePresets
                active={preset}
                onPick={(key, range) => {
                  setPreset(key);
                  if (range) {
                    setStart(range.start);
                    setEnd(range.end);
                  }
                }}
              />
            </div>
            <div className="tax-report-date-fields">
              <label>
                Dari
                <input
                  type="date"
                  value={start}
                  onChange={(e) => { setPreset('custom'); setStart(e.target.value); }}
                />
              </label>
              <span aria-hidden="true">s/d</span>
              <label>
                Sampai
                <input
                  type="date"
                  value={end}
                  onChange={(e) => { setPreset('custom'); setEnd(e.target.value); }}
                />
              </label>
              <span className="period-filter-loading" role="status">
                {loading ? 'Memuat…' : 'Perubahan periode langsung diterapkan.'}
              </span>
            </div>
          </div>
          {message && (
            <p style={{ margin: '0.75rem 0 0', color: 'var(--danger, #b91c1c)', fontSize: 'var(--fs-sm)' }}>{message}</p>
          )}
        </div>

        <div style={{ display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
          <div className="panel" style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', margin: 0 }}>
            <span style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(30,58,95,0.1)', color: 'var(--primary, #1e3a5f)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Store style={{ width: 22, height: 22 }} />
            </span>
            <div>
              <div className="muted" style={{ fontSize: 'var(--fs-sm)' }}>Kunjungan Grosir</div>
              <div style={{ fontSize: 'var(--fs-xl)', fontWeight: 800, lineHeight: 1.15 }}>{fmtInt(stats?.period?.grosir)}</div>
              <div className="muted" style={{ fontSize: 'var(--fs-xs)', marginTop: 2 }}>
                Hari ini: {fmtInt(stats?.today_totals?.grosir)} · Total: {fmtInt(stats?.all_time?.grosir)}
              </div>
            </div>
          </div>

          <div className="panel" style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', margin: 0 }}>
            <span style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(15,118,110,0.12)', color: '#0f766e', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <ShoppingBag style={{ width: 22, height: 22 }} />
            </span>
            <div>
              <div className="muted" style={{ fontSize: 'var(--fs-sm)' }}>Kunjungan Reseller</div>
              <div style={{ fontSize: 'var(--fs-xl)', fontWeight: 800, lineHeight: 1.15 }}>{fmtInt(stats?.period?.reseller)}</div>
              <div className="muted" style={{ fontSize: 'var(--fs-xs)', marginTop: 2 }}>
                Hari ini: {fmtInt(stats?.today_totals?.reseller)} · Total: {fmtInt(stats?.all_time?.reseller)}
              </div>
            </div>
          </div>

          <div className="panel" style={{ display: 'flex', alignItems: 'center', gap: '0.9rem', margin: 0 }}>
            <span style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(37,99,235,0.1)', color: '#2563eb', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Eye style={{ width: 22, height: 22 }} />
            </span>
            <div>
              <div className="muted" style={{ fontSize: 'var(--fs-sm)' }}>Total Kunjungan</div>
              <div style={{ fontSize: 'var(--fs-xl)', fontWeight: 800, lineHeight: 1.15 }}>{fmtInt(stats?.period?.total)}</div>
              <div className="muted" style={{ fontSize: 'var(--fs-xs)', marginTop: 2 }}>
                Hari ini: {fmtInt(stats?.today_totals?.total)} · Total: {fmtInt(stats?.all_time?.total)}
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: 'grid', gap: '1rem', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
          <div className="panel" style={{ margin: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 'var(--fs-lg)' }}>Kunjungan Harian</h2>
              <div style={{ display: 'flex', gap: '0.75rem', fontSize: 'var(--fs-xs)' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 3, background: '#1e3a5f', display: 'inline-block' }} /> Grosir
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 3, background: '#0f766e', display: 'inline-block' }} /> Reseller
                </span>
              </div>
            </div>

            {dailyList.length === 0 ? (
              <p className="muted" style={{ fontSize: 'var(--fs-sm)', margin: 0 }}>Belum ada data kunjungan pada periode ini.</p>
            ) : (
              <div style={{ display: 'grid', gap: '0.45rem', maxHeight: 420, overflowY: 'auto' }}>
                {[...dailyList].reverse().map((d) => {
                  const grosirPct = Math.round((d.grosir / maxDailyTotal) * 100);
                  const resellerPct = Math.round((d.reseller / maxDailyTotal) * 100);
                  return (
                    <div key={d.date} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: 'var(--fs-sm)' }}>
                      <span style={{ width: 88, flexShrink: 0, color: 'var(--muted-foreground)' }}>{d.date}</span>
                      <div style={{ flex: 1, height: 16, borderRadius: 6, background: 'var(--muted, #e2e8f0)', overflow: 'hidden', display: 'flex' }}>
                        {grosirPct > 0 && (
                          <div title={`Grosir: ${d.grosir}`} style={{ width: `${grosirPct}%`, height: '100%', background: '#1e3a5f' }} />
                        )}
                        {resellerPct > 0 && (
                          <div title={`Reseller: ${d.reseller}`} style={{ width: `${resellerPct}%`, height: '100%', background: '#0f766e' }} />
                        )}
                      </div>
                      <span style={{ width: 92, textAlign: 'right', flexShrink: 0, fontVariantNumeric: 'tabular-nums', fontSize: 'var(--fs-xs)' }}>
                        <strong>{fmtInt(d.total)}</strong> <span className="muted">({d.grosir}/{d.reseller})</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="panel" style={{ margin: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h2 style={{ margin: 0, fontSize: 'var(--fs-lg)' }}>Produk Paling Dilihat</h2>
              <div className="tabs" style={{ margin: 0 }}>
                <button type="button" className={productTab === 'grosir' ? 'active' : ''} onClick={() => setProductTab('grosir')}>Grosir</button>
                <button type="button" className={productTab === 'reseller' ? 'active' : ''} onClick={() => setProductTab('reseller')}>Reseller</button>
              </div>
            </div>

            {topList.length === 0 ? (
              <p className="muted" style={{ fontSize: 'var(--fs-sm)', margin: 0 }}>
                Belum ada data detail produk yang dilihat untuk {productTab === 'reseller' ? 'Reseller' : 'Grosir'}.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: '0.45rem' }}>
                {topList.map((p, idx) => (
                  <div key={`${productTab}-${p.product_id}`} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: 'var(--fs-sm)' }}>
                    <span style={{ width: 22, flexShrink: 0, color: 'var(--muted-foreground)', fontWeight: 700 }}>{idx + 1}.</span>
                    <span style={{ flex: '0 0 42%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={p.product_name}>
                      {p.product_name}
                    </span>
                    <div style={{ flex: 1, height: 14, borderRadius: 6, background: 'var(--muted, #e2e8f0)', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.round((p.views / maxProductViews) * 100)}%`,
                          height: '100%',
                          borderRadius: 6,
                          background: productTab === 'reseller' ? '#0f766e' : '#1e3a5f',
                        }}
                      />
                    </div>
                    <strong style={{ width: 42, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtInt(p.views)}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="panel" style={{ margin: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', gap: '0.5rem', flexWrap: 'wrap' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 'var(--fs-lg)' }}>Sumber Traffic</h2>
              <p className="muted" style={{ margin: '2px 0 0', fontSize: 'var(--fs-xs)' }}>
                Berdasarkan referrer browser & parameter <code>utm_source</code> (jika dipakai pada tautan).
              </p>
            </div>
            <div className="tabs" style={{ margin: 0 }}>
              <button type="button" className={trafficTab === 'all' ? 'active' : ''} onClick={() => setTrafficTab('all')}>Semua</button>
              <button type="button" className={trafficTab === 'grosir' ? 'active' : ''} onClick={() => setTrafficTab('grosir')}>Grosir</button>
              <button type="button" className={trafficTab === 'reseller' ? 'active' : ''} onClick={() => setTrafficTab('reseller')}>Reseller</button>
            </div>
          </div>

          {trafficList.length === 0 ? (
            <p className="muted" style={{ fontSize: 'var(--fs-sm)', margin: 0 }}>
              Belum ada data sumber traffic pada periode ini.
            </p>
          ) : (
            <div style={{ display: 'grid', gap: '0.5rem' }}>
              {trafficList.map((item) => {
                const share = totalTrafficViews > 0 ? Math.round((item.views / totalTrafficViews) * 100) : 0;
                return (
                  <div key={`${item.source}-${item.medium}`} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontSize: 'var(--fs-sm)' }}>
                    <div style={{ flex: '0 0 38%', minWidth: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }} title={item.source}>
                        {item.source}
                      </span>
                      <span className="muted" style={{ fontSize: 'var(--fs-2xs)', flexShrink: 0 }}>({item.medium})</span>
                    </div>
                    <div style={{ flex: 1, height: 14, borderRadius: 6, background: 'var(--muted, #e2e8f0)', overflow: 'hidden' }}>
                      <div
                        style={{
                          width: `${Math.round((item.views / maxTrafficViews) * 100)}%`,
                          height: '100%',
                          borderRadius: 6,
                          background: trafficTab === 'reseller' ? '#0f766e' : '#1e3a5f',
                        }}
                      />
                    </div>
                    <span style={{ width: 88, textAlign: 'right', flexShrink: 0, fontVariantNumeric: 'tabular-nums', fontSize: 'var(--fs-xs)' }}>
                      <strong>{fmtInt(item.views)}</strong> <span className="muted">({share}%)</span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </AppShell>
  );
}
