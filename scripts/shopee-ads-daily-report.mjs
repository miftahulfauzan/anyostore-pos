#!/usr/bin/env node
/**
 * Laporan harian iklan Shopee → PDF (A4) + ringkasan Markdown.
 *
 * Mengambil data FULL DAY tanggal kemarin (WIB) dari dashboard shopee.anyostore.id
 * memakai kredensial di ~/.config/anyostore/shopee-dashboard.env (mode 600, di luar repo),
 * lalu menulis:
 *   reports/laporan-iklan-shopee-<YYYY-MM-DD>.pdf
 *   reports/laporan-iklan-shopee-<YYYY-MM-DD>.md
 *
 * Pemakaian:
 *   node scripts/shopee-ads-daily-report.mjs                 # default: kemarin (WIB)
 *   node scripts/shopee-ads-daily-report.mjs --date=2026-12-24
 *   node scripts/shopee-ads-daily-report.mjs --no-pdf        # hanya md + json
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');
const envPath = process.env.SHOPEE_DASHBOARD_ENV || path.join(process.env.HOME || '', '.config/anyostore/shopee-dashboard.env');

function loadEnv(file) {
  try {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
loadEnv(envPath);

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));

// Tanggal laporan (WIB). Default kemarin karena laporan jalan pagi hari.
function wibDateString(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const by = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${by.year}-${by.month}-${by.day}`;
}
function addDays(iso, delta) {
  const d = new Date(`${iso}T00:00:00+07:00`);
  d.setUTCDate(d.getUTCDate() + delta);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
const todayWib = wibDateString();
const reportDate = typeof args.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.date) ? args.date : addDays(todayWib, -1);
const [Y, M, D] = reportDate.split('-');
const shopeeDate = `${D}-${M}-${Y}`; // DD-MM-YYYY untuk API Shopee
const start7 = addDays(reportDate, -6);
const [Y7, M7, D7] = start7.split('-');
const shopeeStart7 = `${D7}-${M7}-${Y7}`;
const monthNames = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const prettyDate = `${Number(D)} ${monthNames[Number(M) - 1]} ${Y}`;

const BASE = (process.env.SHOPEE_DASHBOARD_URL || 'https://shopee.anyostore.id').replace(/\/+$/, '');
const origin = new URL(BASE).origin;
const username = process.env.SHOPEE_DASHBOARD_USERNAME || '';
const password = process.env.SHOPEE_DASHBOARD_PASSWORD || '';

async function login() {
  if (!username || !password) throw new Error('Kredensial dashboard belum diatur di SHOPEE_DASHBOARD_USERNAME/PASSWORD.');
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({ username, password, remember: false }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Login dashboard gagal (${res.status}): ${body.error || 'tidak diketahui'}`);
  const cookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [res.headers.get('set-cookie')].filter(Boolean);
  return cookies.map((c) => String(c).split(';')[0]).filter(Boolean).join('; ');
}

async function getJson(cookie, urlPath) {
  const res = await fetch(`${BASE}${urlPath}`, { headers: { accept: 'application/json', cookie } });
  const body = await res.json().catch(() => ({}));
  if (res.status === 401) throw new Error('Sesi dashboard ditolak (401). Periksa kredensial.');
  if (!res.ok) throw new Error(`${urlPath} gagal (${res.status}): ${body.error || ''}`);
  return body;
}

async function fetchAll() {
  const cookie = await login();
  const [status, overviewToday, overview7, campaignsTodayAll, campaigns7, hourly, recommendations] = await Promise.all([
    getJson(cookie, '/api/status'),
    getJson(cookie, `/api/ads/overview?start_date=${shopeeDate}&end_date=${shopeeDate}`),
    getJson(cookie, `/api/ads/overview?start_date=${shopeeStart7}&end_date=${shopeeDate}`),
    getJson(cookie, `/api/ads/campaigns?start_date=${shopeeDate}&end_date=${shopeeDate}&include_all=1`),
    getJson(cookie, `/api/ads/campaigns?start_date=${shopeeStart7}&end_date=${shopeeDate}`),
    getJson(cookie, `/api/ads/hourly?performance_date=${shopeeDate}`),
    getJson(cookie, '/api/ads/recommendations'),
  ]);
  return { generatedAt: new Date().toISOString(), reportDate, status, overviewToday, overview7, campaignsTodayAll, campaigns7, hourly, recommendations };
}

// ---------- PPN 11% ----------
// Dashboard production sudah mengirim expense termasuk PPN (ditandai expense_includes_ppn /
// expenseIncludesPpn). Jika API masih mengirim angka sebelum PPN (mis. sebelum deploy),
// laporan tetap menghitung PPN 11% agar akurat.
const ADS_PPN_RATE = 0.11;
const ADS_PPN_FACTOR = 1 + ADS_PPN_RATE;
const applyPpn = (value) => Math.round(Number(value || 0) * ADS_PPN_FACTOR);

function normalizeAdsPpn(data) {
  const normalizeRow = (row) => {
    if (!row || typeof row !== 'object') return row;
    if (row.expense_includes_ppn || row.expenseIncludesPpn) return row;
    const next = { ...row };
    if (row.expense !== undefined) next.expense = applyPpn(row.expense);
    if (row.cost !== undefined) next.cost = applyPpn(row.cost);
    if (row.cost_per_conversion !== undefined) next.cost_per_conversion = Number((Number(row.cost_per_conversion || 0) * ADS_PPN_FACTOR).toFixed(2));
    const costBase = Number(next.expense ?? next.cost ?? 0);
    if (costBase > 0) {
      if (row.broad_gmv !== undefined) next.broad_roas = Number((Number(row.broad_gmv || 0) / costBase).toFixed(2));
      if (row.direct_gmv !== undefined) next.direct_roas = Number((Number(row.direct_gmv || 0) / costBase).toFixed(2));
    } else if (row.broad_gmv !== undefined || row.direct_gmv !== undefined) {
      next.broad_roas = 0;
      next.direct_roas = 0;
    }
    next.expense_includes_ppn = true;
    return next;
  };
  const normalizePerf = (perf) => {
    if (!perf || typeof perf !== 'object' || perf.expenseIncludesPpn) return perf;
    const expenseExPpn = Math.round(Number(perf.expense || 0));
    const expense = applyPpn(expenseExPpn);
    return {
      ...perf,
      expense,
      expenseExPpn,
      ppnAmount: Math.round(expense - expenseExPpn),
      expenseIncludesPpn: true,
      broadRoas: expense > 0 ? Number((Number(perf.broadGmv || 0) / expense).toFixed(2)) : 0,
      directRoas: expense > 0 ? Number((Number(perf.directGmv || 0) / expense).toFixed(2)) : 0,
    };
  };
  const mapDaily = (container) => {
    if (!container) return;
    if (Array.isArray(container.data)) container.data = container.data.map(normalizeRow);
    else if (Array.isArray(container.data?.data)) container.data.data = container.data.data.map(normalizeRow);
  };
  mapDaily(data.overviewToday?.dailyPerformance);
  mapDaily(data.overview7?.dailyPerformance);
  if (Array.isArray(data.hourly?.response)) data.hourly.response = data.hourly.response.map(normalizeRow);
  for (const key of ['campaignsTodayAll', 'campaigns7']) {
    for (const campaign of data[key]?.campaigns || []) {
      campaign.performance = normalizePerf(campaign.performance);
    }
  }
  return data;
}

// ---------- formatting ----------
const rupiah = (n) => `Rp${Math.round(Number(n || 0)).toLocaleString('id-ID')}`;
const num = (n, digits = 0) => Number(n || 0).toLocaleString('id-ID', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pct = (n) => `${num(Number(n || 0) * 100, 2)}%`;
const wibTime = (date) => date.toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }).replace('.', ':');
const wibDateTime = (date) => `${date.toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric' })} ${wibTime(date)}`;

function shortLabel(campaign) {
  const known = {
    471111367: ['AT65', 'Tunik Kemeja Jumbo'],
    476763682: ['A105', 'Kemeja Cheongsam'],
    431028281: ['AT67', 'Kemeja Oversize Saku'],
    315110333: ['AB12', 'Kemeja Stripe Jumbo'],
    321582812: ['A100', 'Kemeja Lengan Panjang'],
    473534932: ['AB83', 'Kemeja Bordir Jumbo'],
    497692879: ['A108', 'Blouse Ruffle'],
    471111369: ['AC07', 'Celana Barrel'],
    450611783: ['AT92', 'Tunik Kemeja'],
    497962633: ['A102', 'Blouse Peplum'],
    471111374: ['AT36', 'Tunik Retro Grey'],
  };
  if (known[campaign.campaignId]) return known[campaign.campaignId];
  const match = String(campaign.name || '').match(/\b([A-Z]{1,2}\d{2,3})\b/);
  const code = match ? match[1] : `#${campaign.campaignId}`;
  const name = String(campaign.name || '').replace(/Anyostore\s*/i, '').replace(/\s*\|.*$/, '').replace(new RegExp(`\\s*${code}.*$`), '').trim();
  return [code, name || 'Campaign'];
}

// ---------- analysis ----------
function analyze(data) {
  const today = data.overviewToday.dailyPerformance?.data?.[0] || null;
  const days = data.overview7.dailyPerformance?.data || [];
  const balance = data.overviewToday.balance?.data || {};
  const hours = (data.hourly?.response || []).filter((h) => h.date === shopeeDate);
  const allCampaigns = data.campaignsTodayAll.campaigns || [];
  const camp7 = data.campaigns7.campaigns || [];
  const editHistory = data.campaignsTodayAll.editHistory || {};
  const recs = data.recommendations.response || [];

  const todayById = new Map(allCampaigns.map((c) => [Number(c.campaignId), c]));
  const ongoing7 = camp7.filter((c) => String(c.status || '').toLowerCase() === 'ongoing');
  const campaignRows = ongoing7.map((c) => {
    const t = todayById.get(Number(c.campaignId)) || {};
    const p7 = c.performance || {};
    const pT = t.performance || {};
    const [code, label] = shortLabel(c);
    return {
      id: c.campaignId, code, label, fullName: c.name, status: t.status || c.status,
      budget: c.budget, roasTarget: c.roasTarget,
      spend7: p7.expense || 0, gmv7: p7.broadGmv || 0, orders7: p7.broadOrder || 0, roas7: p7.broadRoas || 0, clicks7: p7.clicks || 0,
      spendToday: pT.expense || 0, ordersToday: pT.broadOrder || 0, roasToday: pT.broadRoas || 0, gmvToday: pT.broadGmv || 0,
      lastEdit: editHistory[String(c.campaignId)] || null,
    };
  }).sort((a, b) => b.spend7 - a.spend7);

  const totals = days.reduce((a, d) => {
    a.expense += Number(d.expense || 0); a.gmv += Number(d.broad_gmv || 0); a.orders += Number(d.broad_order || 0);
    a.clicks += Number(d.clicks || 0); a.impressions += Number(d.impression || 0); a.directGmv += Number(d.direct_gmv || 0);
    a.directOrders += Number(d.direct_order || 0); return a;
  }, { expense: 0, gmv: 0, orders: 0, clicks: 0, impressions: 0, directGmv: 0, directOrders: 0 });
  const avgRoas7 = totals.expense ? totals.gmv / totals.expense : 0;
  const prior6 = days.slice(0, -1);
  const p6Expense = prior6.reduce((a, d) => a + Number(d.expense || 0), 0);
  const p6Gmv = prior6.reduce((a, d) => a + Number(d.broad_gmv || 0), 0);
  const p6Orders = prior6.reduce((a, d) => a + Number(d.broad_order || 0), 0);
  const prior6Roas = p6Expense ? p6Gmv / p6Expense : 0;

  const night = hours.filter((h) => h.hour <= 8);
  const nightSpend = night.reduce((a, h) => a + Number(h.expense || 0), 0);
  const zeroSpendHours = hours.filter((h) => Number(h.expense || 0) > 0 && Number(h.broad_order || 0) === 0);
  const zeroSpendTotal = zeroSpendHours.reduce((a, h) => a + Number(h.expense || 0), 0);
  const topHours = hours.filter((h) => Number(h.broad_order || 0) > 0).sort((a, b) => Number(b.broad_roas || 0) - Number(a.broad_roas || 0)).slice(0, 3);
  const zeroOrderCampaigns = campaignRows.filter((c) => c.spend7 > 0 && c.orders7 === 0);
  const zeroOrderSpend7 = zeroOrderCampaigns.reduce((a, c) => a + c.spend7, 0);
  const campaignSpendToday = allCampaigns.reduce((a, c) => a + Number(c.performance?.expense || 0), 0);
  const pausedToday = allCampaigns.filter((c) => String(c.status || '').toLowerCase() === 'paused' && Number(c.performance?.expense || 0) > 0);
  const recoTags = {};
  for (const r of recs) { const key = (r.sku_tag_list || []).join('+') || 'none'; recoTags[key] = (recoTags[key] || 0) + 1; }
  const recoStatuses = {};
  for (const r of recs) { const key = (r.item_status_list || []).join('+') || 'none'; recoStatuses[key] = (recoStatuses[key] || 0) + 1; }

  const advice = campaignRows.map((c) => {
    const editRecent = c.lastEdit && Date.now() - Number(c.lastEdit.lastEditAt) < 7 * 86400000;
    if (editRecent && c.lastEdit.lastAction === 'resume') return { tone: 'info', label: 'Jangan sentuh', note: `Baru resume ${c.lastEdit.lastEditDate} — fase belajar 7 hari.` };
    if (c.orders7 === 0 && c.spend7 >= 9000) return { tone: 'danger', label: 'Pause', note: `${rupiah(c.spend7)} 7h tanpa order.` };
    if (c.orders7 === 0 && c.spend7 > 0) return { tone: 'muted', label: 'Kumpulkan data', note: `Spend kecil (${rupiah(c.spend7)} 7h); evaluasi setelah 7 hari.` };
    if (c.roasTarget && c.roas7 < c.roasTarget * 0.5) return { tone: 'danger', label: 'Evaluasi / pause', note: `ROAS 7h ${num(c.roas7, 2)}x vs target ${num(c.roasTarget, 1)}x.` };
    if (c.roasTarget && c.roas7 < c.roasTarget * 0.85) return { tone: 'warn', label: 'Perbaiki listing/harga', note: `ROAS 7h ${num(c.roas7, 2)}x vs target ${num(c.roasTarget, 1)}x.` };
    return { tone: 'ok', label: 'Pertahankan', note: `ROAS 7h ${num(c.roas7, 2)}x${c.roasTarget ? ` vs target ${num(c.roasTarget, 1)}x` : ''}.` };
  });
  campaignRows.forEach((c, i) => { c.advice = advice[i]; });

  return { today, days, balance, hours, campaignRows, totals, avgRoas7, prior6Roas, prior6: { expense: p6Expense, gmv: p6Gmv, orders: p6Orders }, nightSpend, zeroSpendHours, zeroSpendTotal, topHours, zeroOrderCampaigns, zeroOrderSpend7, campaignSpendToday, pausedToday, recs, recoTags, recoStatuses, editHistory };
}

function buildPriorities(a) {
  const list = [];
  if (a.balance.total_balance !== undefined && a.balance.total_balance < a.today.expense) {
    list.push({ p: 'P0', tone: 'danger', title: 'Saldo iklan lebih kecil dari spend harian', body: `Saldo tersisa <strong>${rupiah(a.balance.total_balance)}</strong>, sedangkan spend tanggal laporan ${rupiah(a.today.expense)}. Segera top-up minimal ±Rp150–250rb atau pause campaign boncos.` });
  }
  const pauseCandidates = a.campaignRows.filter((c) => c.advice.label === 'Pause' || c.advice.label === 'Evaluasi / pause');
  if (pauseCandidates.length) {
    list.push({ p: 'P1', tone: 'danger', title: 'Pause / evaluasi campaign dengan 0 order atau ROAS rendah', body: `<strong>${pauseCandidates.map((c) => `${c.code} (${rupiah(c.spend7)}, ROAS ${num(c.roas7, 2)}x)`).join(' · ')}</strong>. Total pemborosan 7 hari campaign 0 order = <strong>${rupiah(a.zeroOrderSpend7)}</strong>. Pause 1× saja, jangan on/off berulang.` });
  }
  const reenable = a.campaignRows.filter((c) => c.lastEdit && c.lastEdit.lastAction === 'resume' && Date.now() - Number(c.lastEdit.lastEditAt) < 7 * 86400000);
  if (reenable.length) {
    list.push({ p: 'P2', tone: 'info', title: `Jangan sentuh campaign dalam fase belajar`, body: reenable.map((c) => `<strong>${c.code}</strong> baru di-resume ${c.lastEdit.lastEditDate}; biarkan minimal 7 hari sebelum mengubah setting.`).join(' ') });
  }
  const roasGap = a.campaignRows.filter((c) => c.advice.label === 'Perbaiki listing/harga' || c.advice.label === 'Evaluasi target ROAS');
  if (roasGap.length) {
    list.push({ p: 'P2', tone: 'warn', title: 'Sesuaikan target / perbaiki listing', body: roasGap.map((c) => `<strong>${c.code}</strong> ROAS 7h ${num(c.roas7, 2)}x vs target ${num(c.roasTarget, 1)}x — turunkan target 10–20% sekali atau perbaiki listing/harga, jangan ubah budget bersamaan.`).join(' ') });
  }
  const best = a.campaignRows.filter((c) => c.advice.label === 'Pertahankan').slice(0, 3);
  if (best.length) {
    list.push({ p: 'P2', tone: 'ok', title: 'Pertahankan campaign sehat', body: best.map((c) => `<strong>${c.code}</strong> (${c.orders7} order 7h, ROAS ${num(c.roas7, 2)}x)`).join(' · ') + '. Evaluasi 3–7 hari; jangan ubah karena sudah dekat/di atas target.' });
  }
  if (a.zeroSpendHours.length) {
    list.push({ p: 'P3', tone: 'muted', title: 'Evaluasi jam belanja tanpa konversi', body: `Jam tanpa order: ${a.zeroSpendHours.map((h) => `jam ${h.hour}`).join(', ')} — total ${rupiah(a.zeroSpendTotal)} spend tanpa order. Jam terbaik: ${a.topHours.map((h) => `jam ${h.hour} (ROAS ${num(h.broad_roas, 2)}x, ${h.broad_order} order)`).join(', ')}. Geser jam/bid bertahap setelah tren 3–7 hari konsisten.` });
  }
  if (a.pausedToday.length) {
    list.push({ p: 'P3', tone: 'info', title: 'Campaign dipause hari ini', body: a.pausedToday.map((c) => `<strong>${shortLabel(c)[0]}</strong> (${rupiah(c.performance?.expense || 0)} spend sebelum pause)`).join(' · ') + '. Jangan di-resume hari yang sama; tunggu stok/listing siap.' });
  }
  if (a.recs.length) {
    const unlisted = Object.values(a.recoStatuses).reduce((s, n) => s + n, 0);
    list.push({ p: 'P3', tone: 'muted', title: 'Rekomendasi produk Ads belum bisa dipakai', body: `${a.recs.length} item direkomendasikan (${a.recs.filter((r) => (r.sku_tag_list || []).includes('high_potential')).length} high_potential), tetapi berstatus ${Object.keys(a.recoStatuses).join(', ')}. Tidak ada yang siap diiklankan sampai listing aktif dan stok tersedia.` });
  }
  return list;
}

// ---------- markdown summary ----------
function buildMarkdown(data, a, priorities) {
  const lines = [];
  lines.push(`# Laporan Iklan Shopee — ${prettyDate}`);
  lines.push('');
  lines.push(`Data full day ${prettyDate} (WIB) · ditarik ${wibDateTime(new Date(data.generatedAt))} WIB · toko ${data.status?.shopId || '-'}`);
  lines.push('');
  lines.push('## Ringkasan');
  lines.push('_Semua angka biaya iklan sudah termasuk PPN 11%._');
  lines.push(`- **Biaya iklan (incl. PPN 11%):** ${rupiah(a.today?.expense)}`);
  lines.push(`- **GMV broad / direct:** ${rupiah(a.today?.broad_gmv)} / ${rupiah(a.today?.direct_gmv)}`);
  lines.push(`- **ROAS broad / direct:** ${num(a.today?.broad_roas, 2)}x / ${num(a.today?.direct_roas, 2)}x`);
  lines.push(`- **Order broad / direct:** ${num(a.today?.broad_order)} / ${num(a.today?.direct_order)} · ${num(a.today?.broad_item_sold)} item`);
  lines.push(`- **Klik / impresi / CTR:** ${num(a.today?.clicks)} / ${num(a.today?.impression)} / ${pct(a.today?.ctr)}`);
  lines.push(`- **Biaya per order broad:** ${rupiah(a.today?.cost_per_conversion)}`);
  lines.push(`- **Saldo iklan:** ${rupiah(a.balance.total_balance)}`);
  lines.push('');
  lines.push('## Campaign ongoing (urut spend 7 hari)');
  lines.push('| Campaign | Budget / Target | Spend 7h (incl. PPN) | GMV 7h | Order 7h | ROAS 7h | Saran |');
  lines.push('|---|---:|---:|---:|---:|---:|---|');
  for (const c of a.campaignRows) {
    lines.push(`| ${c.code} — ${c.label} | ${rupiah(c.budget)} / ${c.roasTarget ? num(c.roasTarget, 1) + 'x' : '—'} | ${rupiah(c.spend7)} | ${rupiah(c.gmv7)} | ${c.orders7} | ${num(c.roas7, 2)}x | ${c.advice.label}: ${c.advice.note} |`);
  }
  lines.push('');
  lines.push('## Saran perbaikan');
  for (const p of priorities) {
    lines.push(`- **${p.p} — ${p.title}:** ${p.body.replace(/<[^>]+>/g, '')}`);
  }
  lines.push('');
  lines.push('> Prinsip: jangan sentuh campaign <7 hari setelah diubah · evaluasi 3–7 hari · maks 1× perubahan/hari 10–20% · jangan on/off berulang · campaign 0 order jangan dinaikkan budget/target.');
  return lines.join('\n') + '\n';
}

// ---------- HTML/PDF ----------
function buildHtml(data, a, priorities, fontBase64) {
  const maxDayRoas = Math.max(...a.days.map((d) => Number(d.broad_roas || 0)), 1);
  const maxHourSpend = Math.max(...a.hours.map((h) => Number(h.expense || 0)), 1);
  const dayRows = a.days.map((d) => {
    const isReport = String(d.date) === shopeeDate;
    const width = Math.max(4, Math.round((Number(d.broad_roas || 0) / maxDayRoas) * 100));
    return `<tr class="${isReport ? 'row-today' : ''}">
      <td>${String(d.date).split('-').reverse().slice(0, 2).join('/')}${isReport ? ' <span class="tag tag-info">hari laporan</span>' : ''}</td>
      <td class="num">${rupiah(d.expense)}<small>incl. PPN</small></td><td class="num">${rupiah(d.broad_gmv)}</td><td class="num">${num(d.broad_order)}</td>
      <td><div class="roas-bar-cell"><span class="roas-bar" style="width:${width}%"></span><b>${num(d.broad_roas, 2)}x</b></div></td>
      <td class="num">${num(d.clicks)}</td><td class="num">${pct(d.ctr)}</td></tr>`;
  }).join('');
  const hourBars = a.hours.map((h) => {
    const spend = Number(h.expense || 0);
    const orders = Number(h.broad_order || 0);
    const height = Math.max(spend > 0 ? 4 : 0, Math.round((spend / maxHourSpend) * 100));
    const tone = orders > 0 ? 'good' : spend > 0 ? 'waste' : 'none';
    return `<div class="hour-col" title="Jam ${String(h.hour).padStart(2, '0')}:00 · Spend ${rupiah(spend)} · ${orders} order"><div class="hour-bar-wrap"><span class="hour-bar ${tone}" style="height:${height}%"></span></div><span class="hour-label">${h.hour}</span></div>`;
  }).join('');
  const campaignRowsHtml = a.campaignRows.map((c) => `<tr>
    <td><strong>${c.code}</strong><small>${c.label}</small></td>
    <td class="num">${rupiah(c.budget)}<small>target ${c.roasTarget ? `${num(c.roasTarget, 1)}x` : '—'}</small></td>
    <td class="num">${rupiah(c.spend7)}</td><td class="num">${rupiah(c.gmv7)}</td><td class="num">${num(c.orders7)}</td>
    <td class="num"><strong>${c.roas7 ? `${num(c.roas7, 2)}x` : '0x'}</strong></td>
    <td class="num">${rupiah(c.spendToday)}<small>${c.ordersToday} order · ${c.roasToday ? `${num(c.roasToday, 2)}x` : '0x'}</small></td>
    <td><span class="tag tag-${c.advice.tone}">${c.advice.label}</span><small>${c.advice.note}</small></td></tr>`).join('');
  const priorityHtml = priorities.map((item) => `<div class="priority"><div class="pcode pcode-${item.tone}">${item.p}</div><div><div class="ptitle">${item.title}</div><div class="pbody">${item.body}</div></div></div>`).join('');

  const alertTop = [];
  if (a.balance.total_balance !== undefined && a.balance.total_balance < a.today.expense) {
    alertTop.push(`<div class="alert danger"><strong>Perhatian saldo:</strong> saldo tersisa ${rupiah(a.balance.total_balance)} per ${wibDateTime(new Date(Number(a.balance.data_timestamp) * 1000))}, lebih kecil dari spend tanggal laporan ${rupiah(a.today.expense)}. Segera top-up atau pause campaign boncos.</div>`);
  }
  if (a.pausedToday.length) {
    alertTop.push(`<div class="alert info"><strong>Catatan campaign dipause:</strong> ${a.pausedToday.map((c) => `${shortLabel(c)[0]}${c.performance?.expense ? ` (${rupiah(c.performance.expense)} spend sebelum pause)` : ''}`).join(' · ')}.</div>`);
  }

  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Laporan Iklan Shopee — ${prettyDate}</title><style>
@font-face { font-family: "Plus Jakarta Sans"; src: url(data:font/woff2;base64,${fontBase64}) format("woff2"); font-weight: 200 800; font-style: normal; }
@page { size: A4; margin: 13mm 12mm 14mm; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif; color: #171a1f; font-size: 9.2pt; line-height: 1.45; background: #fff; }
:root { --ink:#171a1f; --ink2:#3b4048; --muted:#6a6f78; --line:#dfdbd1; --line2:#c9c4b8; --paper:#f6f5f1; --soft:#f2f0ea; --accent:#1f3a5f; --ok:#177a53; --ok-soft:#e9f3ee; --warn:#945800; --warn-soft:#fbf1e2; --danger:#b3261e; --danger-soft:#faeae8; --info-soft:#eceff3; }
.hero { background: var(--accent); color: #fff; border-radius: 10px; padding: 16px 18px; display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; margin-bottom: 12px; }
.hero .brand { display: flex; align-items: center; gap: 10px; } .hero .mark { width: 30px; height: 30px; border-radius: 7px; background: rgba(255,255,255,.16); display: grid; place-items: center; font-weight: 800; font-size: 13px; }
.hero h1 { margin: 0; font-size: 18pt; letter-spacing: -0.02em; line-height: 1.15; } .hero .kicker { font-size: 8pt; text-transform: uppercase; letter-spacing: .08em; opacity: .78; margin-bottom: 2px; } .hero .sub { margin-top: 6px; font-size: 8.6pt; opacity: .86; }
.hero .meta { text-align: right; font-size: 8.4pt; opacity: .92; white-space: nowrap; } .hero .meta b { display: block; font-size: 10.5pt; font-weight: 700; }
.section { margin-top: 14px; } .section h2 { font-size: 11.2pt; margin: 0 0 3px; letter-spacing: -0.01em; } .section .desc { font-size: 8.4pt; color: var(--muted); margin: 0 0 8px; }
.grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; } .kpi { border: 1px solid var(--line); border-radius: 7px; padding: 9px 11px; background: #fff; }
.kpi .label { font-size: 7.8pt; color: var(--muted); font-weight: 600; } .kpi .value { font-size: 15pt; font-weight: 750; margin: 2px 0 1px; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; } .kpi .note { font-size: 7.6pt; color: var(--muted); }
.kpi.accent .value { color: var(--accent); } .kpi.danger .value { color: var(--danger); } .kpi.ok .value { color: var(--ok); }
.mini-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; margin-top: 7px; } .mini { background: var(--paper); border-radius: 6px; padding: 6px 8px; } .mini span { display: block; font-size: 7.3pt; color: var(--muted); font-weight: 600; } .mini strong { display: block; font-size: 9.6pt; font-weight: 700; font-variant-numeric: tabular-nums; margin-top: 1px; }
.alert { border-radius: 7px; padding: 9px 11px; margin-top: 9px; font-size: 8.6pt; border-left: 3px solid; } .alert.danger { background: var(--danger-soft); border-color: var(--danger); color: #7d1c16; } .alert.info { background: var(--info-soft); border-color: var(--accent); color: #24364d; }
.table { width: 100%; border-collapse: collapse; font-size: 8.2pt; } .table th { text-align: left; font-size: 7.4pt; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); font-weight: 700; padding: 5px 6px; border-bottom: 1px solid var(--line2); background: var(--soft); }
.table td { padding: 5px 6px; border-bottom: 1px solid var(--line); vertical-align: top; } .table tr:last-child td { border-bottom: 0; } .table td.num, .table th.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.table td small { display: block; color: var(--muted); font-size: 7.2pt; line-height: 1.35; margin-top: 1px; } .table td strong { font-weight: 700; } .row-today td { background: #f4f7fb; }
.table-wrap { border: 1px solid var(--line); border-radius: 7px; overflow: hidden; }
.tag { display: inline-block; font-size: 7pt; font-weight: 700; border-radius: 99px; padding: 1px 6px; white-space: nowrap; } .tag-info { background: var(--info-soft); color: var(--accent); } .tag-ok { background: var(--ok-soft); color: var(--ok); } .tag-warn { background: var(--warn-soft); color: var(--warn); } .tag-danger { background: var(--danger-soft); color: var(--danger); } .tag-muted { background: var(--soft); color: var(--muted); }
.roas-bar-cell { display: flex; align-items: center; gap: 5px; min-width: 76px; } .roas-bar { height: 5px; border-radius: 3px; background: var(--accent); display: inline-block; max-width: 34px; }
.panel { border: 1px solid var(--line); border-radius: 7px; padding: 10px 11px; } .panel h3 { margin: 0 0 6px; font-size: 9.4pt; }
.hours { display: grid; grid-template-columns: repeat(24, 1fr); gap: 2px; align-items: end; height: 78px; padding-top: 4px; } .hour-col { display: flex; flex-direction: column; align-items: center; height: 100%; gap: 2px; } .hour-bar-wrap { flex: 1; width: 100%; display: flex; align-items: flex-end; justify-content: center; } .hour-bar { width: 80%; border-radius: 2px 2px 0 0; display: block; min-height: 2px; } .hour-bar.good { background: var(--ok); } .hour-bar.waste { background: var(--danger); opacity: .78; } .hour-bar.none { background: transparent; } .hour-label { font-size: 5.8pt; color: var(--muted); font-variant-numeric: tabular-nums; }
.legend { display: flex; gap: 12px; font-size: 7.4pt; color: var(--muted); margin-top: 4px; } .legend i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 3px; vertical-align: -1px; } .dot-good { background: var(--ok); } .dot-waste { background: var(--danger); }
.bullets { margin: 6px 0 0; padding-left: 14px; font-size: 8.3pt; color: var(--ink2); } .bullets li { margin-bottom: 3px; }
.priority-list { display: grid; gap: 7px; } .priority { display: grid; grid-template-columns: 30px 1fr; gap: 9px; border: 1px solid var(--line); border-radius: 7px; padding: 8px 10px; break-inside: avoid; }
.priority .pcode { width: 30px; height: 22px; border-radius: 5px; display: grid; place-items: center; font-weight: 750; font-size: 7.6pt; } .priority .ptitle { font-weight: 700; font-size: 8.9pt; margin-bottom: 1px; } .priority .pbody { font-size: 8.2pt; color: var(--ink2); line-height: 1.5; }
.pcode-danger { background: var(--danger-soft); color: var(--danger); } .pcode-warn { background: var(--warn-soft); color: var(--warn); } .pcode-ok { background: var(--ok-soft); color: var(--ok); } .pcode-info { background: var(--info-soft); color: var(--accent); } .pcode-muted { background: var(--soft); color: var(--muted); }
.footer { margin-top: 14px; border-top: 1px solid var(--line); padding-top: 7px; font-size: 7.4pt; color: var(--muted); line-height: 1.5; }
.policy { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 7px; } .policy div { background: var(--paper); border-radius: 6px; padding: 6px 8px; font-size: 7.6pt; color: var(--ink2); } .policy b { display: block; color: var(--ink); margin-bottom: 1px; }
.nowrap { white-space: nowrap; } .page-break { break-before: page; }
</style></head><body>
<header class="hero"><div><div class="brand"><div class="mark">A</div><div><div class="kicker">Anyostore Seller Hub</div><h1>Laporan Iklan Shopee</h1></div></div><div class="sub">Toko ${data.status?.shopId || '-'} · Data full day ${prettyDate} (WIB). Semua angka biaya iklan sudah termasuk PPN 11%.</div></div><div class="meta"><b>${prettyDate}</b>Data ditarik ${wibDateTime(new Date(data.generatedAt))} WIB<br>Saldo: ${rupiah(a.balance.total_balance)}</div></header>
${a.today ? `<section class="section"><h2>Ringkasan tanggal laporan</h2><p class="desc">Data full day ${prettyDate} (00.00–23.59 WIB). Semua biaya iklan sudah termasuk PPN 11%.</p>
<div class="grid-4">
<div class="kpi accent"><div class="label">Biaya Iklan (incl. PPN 11%)</div><div class="value">${rupiah(a.today.expense)}</div><div class="note">${num(a.today.clicks)} klik · ${num(a.today.impression)} impresi</div></div>
<div class="kpi"><div class="label">GMV Broad</div><div class="value">${rupiah(a.today.broad_gmv)}</div><div class="note">Direct ${rupiah(a.today.direct_gmv)}</div></div>
<div class="kpi ok"><div class="label">ROAS Broad / Direct</div><div class="value">${num(a.today.broad_roas, 2)}x</div><div class="note">Direct ${num(a.today.direct_roas, 2)}x · avg 7h ${num(a.avgRoas7, 2)}x</div></div>
<div class="kpi"><div class="label">Order Broad / Direct</div><div class="value">${num(a.today.broad_order)}</div><div class="note">Direct ${num(a.today.direct_order)} · ${num(a.today.broad_item_sold)} item terjual</div></div></div>
<div class="mini-grid"><div class="mini"><span>CTR</span><strong>${pct(a.today.ctr)}</strong></div><div class="mini"><span>Biaya / order broad (incl. PPN)</span><strong>${rupiah(a.today.cost_per_conversion)}</strong></div><div class="mini"><span>Konversi broad</span><strong>${pct(a.today.broad_conversions)}</strong></div><div class="mini"><span>Spend 7 hari</span><strong>${rupiah(a.totals.expense)}</strong></div><div class="mini"><span>ROAS 7 hari</span><strong>${num(a.avgRoas7, 2)}x</strong></div></div>
${alertTop.join('')}</section>` : '<section class="section"><div class="alert danger">Data harian untuk tanggal laporan tidak tersedia dari Shopee Ads.</div></section>'}

<section class="section"><h2>Tren 7 hari (${start7.split('-').reverse().slice(0, 2).join('/')}–${shopeeDate.slice(0, 5)})</h2><p class="desc">Rata-rata 7 hari: spend ${rupiah(a.totals.expense / a.days.length)} · GMV ${rupiah(a.totals.gmv / a.days.length)} · order ${num(a.totals.orders / a.days.length, 1)} · ROAS ${num(a.avgRoas7, 2)}x. 6 hari sebelumnya: ROAS ${num(a.prior6Roas, 2)}x.</p>
<div class="table-wrap"><table class="table"><thead><tr><th>Tanggal</th><th class="num">Biaya</th><th class="num">GMV Broad</th><th class="num">Order</th><th>ROAS</th><th class="num">Klik</th><th class="num">CTR</th></tr></thead><tbody>${dayRows}</tbody></table></div></section>

<section class="section"><div class="panel"><h3>Pola belanja per jam (${prettyDate})</h3><div class="hours">${hourBars}</div><div class="legend"><span><i class="dot-good"></i>Ada order</span><span><i class="dot-waste"></i>Spend tanpa order</span></div>
<ul class="bullets"><li>Jam 0–8: spend ${rupiah(a.nightSpend)}${a.nightSpend ? ' tanpa order' : ''}.</li><li>Jam tanpa order: ${a.zeroSpendHours.length ? a.zeroSpendHours.map((h) => h.hour).join(', ') + ` (total ${rupiah(a.zeroSpendTotal)})` : 'tidak ada'}.</li><li>Jam terbaik: ${a.topHours.length ? a.topHours.map((h) => `jam ${h.hour} (ROAS ${num(h.broad_roas, 2)}x, ${h.broad_order} order)`).join(', ') : 'belum ada order'}.</li></ul></div></section>

<section class="section"><h2>Performa campaign aktif (${a.campaignRows.length} ongoing)</h2><p class="desc">Diurutkan dari spend 7 hari terbesar. Angka 7h = ${start7.split('-').reverse().slice(0, 2).join('/')}–${shopeeDate.slice(0, 5)}; angka tanggal laporan = ${shopeeDate}. Spend campaign product-level tercatat ${rupiah(a.campaignSpendToday)} dari total spend akun ${rupiah(a.today?.expense || 0)}.</p>
<div class="table-wrap"><table class="table"><thead><tr><th>Campaign</th><th class="num">Budget / Target</th><th class="num">Spend 7h (incl. PPN)</th><th class="num">GMV 7h</th><th class="num">Order 7h</th><th class="num">ROAS 7h</th><th class="num">Tanggal laporan (incl. PPN)</th><th>Saran</th></tr></thead><tbody>${campaignRowsHtml || '<tr><td colspan="8" class="empty-state">Tidak ada campaign ongoing.</td></tr>'}</tbody></table></div></section>

<section class="section page-break"><h2>Saran perbaikan berdasarkan aturan Shopee Ads</h2><p class="desc">Prinsip: jangan sentuh campaign &lt;7 hari setelah diubah · evaluasi 3–7 hari · maks 1× perubahan per hari sebesar 10–20% · jangan on/off berulang · campaign 0 order jangan dinaikkan budget/target.</p>
<div class="priority-list">${priorityHtml || '<div class="alert info">Tidak ada tindakan mendesak untuk tanggal laporan ini.</div>'}</div>
<div class="policy"><div><b>Fase belajar 7–14 hari</b>Setiap ubah setting membuat fase belajar mulai ulang dari Hari 0.</div><div><b>Batas perubahan</b>Maksimal 1× per hari per campaign, ±10–20%; beri waktu 7 hari sebelum menilai.</div><div><b>Campaign 0 order</b>Evaluasi produk/harga atau pause — jangan terus menaikkan budget/target ROAS.</div></div></section>

<footer class="footer"><strong>Sumber data:</strong> dashboard Shopee Growth Advisor / MCP Ads (ads/overview, ads/campaigns, ads/hourly, ads/recommendations) — data full day ${prettyDate}, ditarik ${wibDateTime(new Date(data.generatedAt))} WIB. Laporan bukan instruksi eksekusi otomatis — perubahan campaign perlu persetujuan pemilik toko dan mengikuti guardrail di atas.</footer>
</body></html>`;
}

function renderPdf(htmlPath, pdfPath) {
  const candidates = [
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const chrome = candidates.find((c) => fs.existsSync(c));
  if (!chrome) throw new Error('Chrome/Chromium tidak ditemukan untuk render PDF. Set CHROME_BIN atau pakai --no-pdf.');
  execFileSync(chrome, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', '--user-data-dir=/tmp/opencode-ads-report-chrome', `--print-to-pdf=${pdfPath}`, `file://${htmlPath}`], { stdio: 'ignore', timeout: 120000 });
}

const main = async () => {
  const data = normalizeAdsPpn(await fetchAll());
  const analysis = analyze(data);
  const priorities = buildPriorities(analysis);
  const outDir = path.join(repoRoot, 'reports');
  fs.mkdirSync(outDir, { recursive: true });
  const base = path.join(outDir, `laporan-iklan-shopee-${reportDate}`);
  fs.writeFileSync(`${base}.json`, JSON.stringify({ ...data, analysis, priorities }, null, 2));
  fs.writeFileSync(`${base}.md`, buildMarkdown(data, analysis, priorities));
  let pdfPath = null;
  if (!args['no-pdf']) {
    const fontPath = path.join(repoRoot, 'shopee-dashboard/src/fonts/plus-jakarta-sans-latin.woff2');
    const fontBase64 = fs.readFileSync(fontPath).toString('base64');
    const tmpHtml = `/tmp/opencode-ads-report-${reportDate}.html`;
    fs.writeFileSync(tmpHtml, buildHtml(data, analysis, priorities, fontBase64));
    pdfPath = `${base}.pdf`;
    renderPdf(tmpHtml, pdfPath);
    fs.rmSync(tmpHtml, { force: true });
  }
  console.log(JSON.stringify({ reportDate, status: data.status?.shopId, today: analysis.today, avgRoas7: Number(analysis.avgRoas7.toFixed(2)), balance: analysis.balance.total_balance, campaignRows: analysis.campaignRows.length, md: `${base}.md`, pdf: pdfPath }, null, 2));
};

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
