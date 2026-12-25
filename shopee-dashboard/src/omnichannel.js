const $ = (selector) => document.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

let loading = false;
let pendingReload = false;
let scheduleTimer = null;
let periodFallbackTimer = null;
let hasLoadedOnce = false;
let appShopeeEvent = null;
let orderChannelFilter = 'all';
let shopeeCache = null;
let latest = {
  shopeeStatus: null,
  tiktokStatus: null,
  shopee: null,
  tiktok: null,
  syncStatus: null,
  shopeeStatusError: '',
  tiktokStatusError: '',
  shopeeError: '',
  tiktokError: '',
  period: { days: 7 },
};

function isOwnerUser() {
  return !document.body.classList.contains('role-staff');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function rupiah(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return '—';
  return `Rp${Math.round(parsed).toLocaleString('id-ID')}`;
}

function number(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatCount(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toLocaleString('id-ID') : '—';
}

function formatMoney(currency, value) {
  return !currency || currency === 'IDR' ? rupiah(value) : `${currency} ${formatCount(value)}`;
}

function formatTimeMs(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value <= 0) return '—';
  const iso = new Date(value + 7 * 3600 * 1000).toISOString();
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 13)}.${iso.slice(14, 16)}`;
}

function orderTimeMs(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return parsed > 1e12 ? parsed : parsed * 1000;
}

function formatTime(unixSeconds) {
  const ms = orderTimeMs(unixSeconds);
  return ms ? formatTimeMs(ms) : '—';
}

function formatUpdatedAt(iso) {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  return formatTimeMs(ms).split(' ')[1] || '';
}

function formatRelativeTime(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value <= 0) return '';
  const diff = Date.now() - value;
  if (diff < 60_000) return 'baru saja';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} menit lalu`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} jam lalu`;
  return new Date(value).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
}

function formatClock(date = new Date()) {
  return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }).replace(/:/g, '.');
}

function trendHtml(pct) {
  if (pct === null || pct === undefined || pct === '') return '';
  const value = Number(pct);
  if (!Number.isFinite(value)) return '';
  if (Math.abs(value) < 0.05) return ' <span class="trend trend-stabil">tetap</span>';
  const up = value > 0;
  const label = Math.abs(value).toLocaleString('id-ID', { maximumFractionDigits: 1 });
  return ` <span class="trend ${up ? 'trend-naik' : 'trend-turun'}" title="Dibanding periode sebelumnya">${up ? '▲' : '▼'} ${label}%</span>`;
}

function setText(selector, text) {
  const el = $(selector);
  if (el) el.textContent = text;
}

function setHtml(selector, html) {
  const el = $(selector);
  if (el) el.innerHTML = html;
}

function setBadge(selector, text, state) {
  const el = $(selector);
  if (!el) return;
  el.textContent = text;
  el.dataset.state = state;
}

async function getJson(url) {
  try {
    const response = await fetch(url, { headers: { accept: 'application/json' } });
    const payload = await response.json().catch(() => ({}));
    if (response.status === 401) {
      window.dispatchEvent(new CustomEvent('pos-session-expired'));
      return { __error: payload.error || 'Sesi berakhir. Silakan masuk kembali.' };
    }
    if (!response.ok) return { __error: payload.error || `HTTP ${response.status}` };
    return payload;
  } catch (error) {
    return { __error: error.message || 'Gagal memuat data.' };
  }
}

function currentView() {
  return document.querySelector('.sidebar .nav-item.active[data-view]')?.dataset.view || 'tasks';
}

function isOmnichannelActive() {
  return currentView() === 'omnichannel';
}

function goToView(view) {
  if (!view) return;
  if (view === 'tiktok' && !isOwnerUser()) return;
  const nav = document.querySelector(`.sidebar .nav-item[data-view="${view}"]`);
  if (nav) {
    const more = nav.closest('details.nav-more');
    if (more) more.open = true;
    nav.click();
    return;
  }
  if (view === 'overview') {
    $('#channel-status-strip')?.scrollIntoView({ block: 'nearest' });
  }
}

function setActiveChannelTab(view) {
  document.querySelectorAll('.channel-tab').forEach((tab) => {
    const active = (view === 'omnichannel' && tab.dataset.channelView === 'omnichannel')
      || (view === 'overview' && tab.dataset.channelView === 'overview')
      || (view === 'tiktok' && tab.dataset.channelView === 'tiktok');
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', active ? 'true' : 'false');
  });
}

function renderChannelStatusStrip(shopeeRaw, tiktokRaw) {
  const container = $('#channel-status-strip');
  if (!container) return;
  const badge = (label, raw, view) => {
    const error = raw?.__error;
    const status = raw && !error ? raw : null;
    const connected = Boolean(status?.connected);
    const configured = status?.configured !== false;
    const state = error ? 'error' : connected ? 'on' : (status?.configured === false ? 'warn' : 'off');
    const text = error
      ? 'gagal dimuat'
      : connected ? `${(status?.shops || []).length} toko`
        : configured ? 'belum terhubung' : 'belum dikonfigurasi';
    return `<button type="button" class="channel-state" data-state="${state}" data-channel-jump="${view}" title="Buka ${escapeHtml(label)}"><span class="channel-state-dot" aria-hidden="true"></span><strong>${escapeHtml(label)}</strong><span>${escapeHtml(text)}</span></button>`;
  };
  const parts = [badge('Shopee', shopeeRaw, 'overview')];
  if (isOwnerUser()) parts.push(badge('TikTok Shop', tiktokRaw, 'tiktok'));
  container.innerHTML = parts.join('');
}

async function syncChannelStatus() {
  const [shopeeRaw, tiktokRaw] = await Promise.all([
    getJson('/api/status'),
    isOwnerUser() ? getJson('/api/tiktok/status') : Promise.resolve(null),
  ]);
  renderChannelStatusStrip(shopeeRaw, tiktokRaw);
  return { shopeeStatus: shopeeRaw?.__error ? null : shopeeRaw, tiktokStatus: tiktokRaw?.__error ? null : tiktokRaw };
}

function periodKey(period) {
  const from = period?.from ?? '';
  const to = period?.to ?? '';
  if (from && to) return `${from}|${to}`;
  return `days:${Number(period?.days || 7)}`;
}

function readPeriod() {
  const activeChip = document.querySelector('.period-chips .chip.active');
  if (activeChip) return { days: Number(activeChip.dataset.days || 7) };
  const from = $('#date-from')?.value;
  const to = $('#date-to')?.value;
  if (from && to && from <= to) return { from, to };
  return { days: 7 };
}

function periodLabel(period) {
  if (period.from && period.to) {
    const fmt = (iso) => new Date(`${iso}T00:00:00+07:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' });
    return `${fmt(period.from)} – ${fmt(period.to)}`;
  }
  const days = Number(period.days || 7);
  return days === 1 ? 'Hari ini' : `${days} hari terakhir`;
}

function buildShopeeQuery(period) {
  const params = new URLSearchParams();
  const shopId = $('#shop-select')?.value;
  if (shopId) params.set('shopId', shopId);
  if (period.from && period.to) {
    params.set('from', period.from);
    params.set('to', period.to);
  } else {
    params.set('days', String(period.days || 7));
  }
  return params.toString();
}

function buildTikTokQuery(period) {
  const params = new URLSearchParams();
  if (period.from && period.to) {
    params.set('start_date', period.from);
    params.set('end_date', period.to);
  } else {
    params.set('days', String(period.days || 7));
  }
  params.set('page_size', '100');
  params.set('product_page_size', '100');
  return params.toString();
}

function tiktokOrdersOf(payload) {
  const data = payload?.orders;
  if (Array.isArray(data?.orders)) return data.orders;
  if (Array.isArray(data)) return data;
  return [];
}

function tiktokProductsOf(payload) {
  const data = payload?.products;
  if (Array.isArray(data?.products)) return data.products;
  if (Array.isArray(data)) return data;
  return [];
}

const STATUS_LABELS = {
  UNPAID: 'Belum bayar',
  ON_HOLD: 'Ditahan',
  READY_TO_SHIP: 'Perlu dikirim',
  AWAITING_SHIPMENT: 'Perlu dikirim',
  PROCESSED: 'Diproses',
  RETRY_SHIP: 'Kirim ulang',
  PARTIALLY_SHIPPING: 'Sebagian dikirim',
  AWAITING_COLLECTION: 'Menunggu pickup',
  SHIPPED: 'Dikirim',
  IN_TRANSIT: 'Dalam pengiriman',
  TO_CONFIRM_RECEIVE: 'Menunggu diterima',
  DELIVERED: 'Terkirim',
  COMPLETED: 'Selesai',
  CANCELLED: 'Dibatalkan',
  IN_CANCEL: 'Proses batal',
  TO_RETURN: 'Retur',
};

function translateStatus(raw) {
  const key = String(raw || '').toUpperCase();
  if (STATUS_LABELS[key]) return STATUS_LABELS[key];
  if (!key) return '—';
  return key.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (char) => char.toUpperCase());
}

function statusTone(raw) {
  const key = String(raw || '').toUpperCase();
  if (['UNPAID', 'ON_HOLD', 'IN_CANCEL'].includes(key)) return 'warn';
  if (['READY_TO_SHIP', 'AWAITING_SHIPMENT', 'PROCESSED', 'RETRY_SHIP', 'PARTIALLY_SHIPPING', 'AWAITING_COLLECTION'].includes(key)) return 'info';
  if (['SHIPPED', 'IN_TRANSIT', 'TO_CONFIRM_RECEIVE'].includes(key)) return 'info';
  if (['DELIVERED', 'COMPLETED'].includes(key)) return 'ok';
  if (['CANCELLED', 'TO_RETURN'].includes(key)) return 'danger';
  return 'muted';
}

function buildOrderRows() {
  const rows = [];
  if (latest.shopeeStatus?.connected && latest.shopee) {
    for (const order of latest.shopee.orders || []) {
      rows.push({
        channel: 'Shopee',
        channelKey: 'shopee',
        id: order.orderSn || order.order_sn || '—',
        status: order.status || '',
        total: order.totalAmount ?? order.total_amount,
        currency: 'IDR',
        time: order.createTime || order.create_time,
      });
    }
  }
  if (isOwnerUser() && latest.tiktokStatus?.connected && latest.tiktok) {
    for (const order of tiktokOrdersOf(latest.tiktok)) {
      rows.push({
        channel: 'TikTok',
        channelKey: 'tiktok',
        id: order.id || order.order_id || '—',
        status: order.status || order.order_status || '',
        total: order.payment?.total_amount ?? order.total_amount,
        currency: order.payment?.currency || 'IDR',
        time: order.create_time || order.createTime,
      });
    }
  }
  rows.sort((a, b) => orderTimeMs(b.time) - orderTimeMs(a.time));
  return rows;
}

function renderOrders() {
  const body = $('#omni-orders-body');
  if (!body) return;
  const allRows = buildOrderRows();
  const rows = orderChannelFilter === 'all' ? allRows : allRows.filter((row) => row.channelKey === orderChannelFilter);
  setText('#omni-order-count', formatCount(rows.length));

  const desc = $('#omni-orders-desc');
  if (desc) {
    desc.textContent = orderChannelFilter === 'all' ? 'Gabungan Shopee dan TikTok Shop' : orderChannelFilter === 'shopee' ? 'Khusus Shopee' : 'Khusus TikTok Shop';
  }

  const connectedKeys = [];
  if (latest.shopeeStatus?.connected) connectedKeys.push('shopee');
  if (isOwnerUser() && latest.tiktokStatus?.connected) connectedKeys.push('tiktok');
  const errorChannels = [];
  if (latest.shopeeError) errorChannels.push('Shopee');
  if (latest.tiktokError) errorChannels.push('TikTok Shop');

  const note = $('#omni-orders-note');
  if (!allRows.length) {
    let message = 'Belum ada pesanan pada periode ini.';
    if (!connectedKeys.length) message = 'Hubungkan kanal untuk melihat pesanan terbaru.';
    else if (errorChannels.length) message = `Gagal memuat pesanan ${errorChannels.join(' & ')}. Coba perbarui data.`;
    else if (orderChannelFilter !== 'all' && !connectedKeys.includes(orderChannelFilter)) {
      message = `${orderChannelFilter === 'tiktok' ? 'TikTok Shop' : 'Shopee'} belum terhubung.`;
    }
    body.innerHTML = `<tr><td colspan="5" class="empty-state">${escapeHtml(message)}</td></tr>`;
    if (note) note.textContent = '';
    return;
  }

  const limit = 15;
  const shown = rows.slice(0, limit);
  if (!shown.length) {
    const label = orderChannelFilter === 'tiktok' ? 'TikTok Shop' : 'Shopee';
    body.innerHTML = `<tr><td colspan="5" class="empty-state">Tidak ada pesanan ${label} pada periode ini.</td></tr>`;
    if (note) note.textContent = `Total ${formatCount(allRows.length)} pesanan dari semua kanal.`;
    return;
  }

  body.innerHTML = shown.map((row) => `
    <tr>
      <td data-label="Kanal"><span class="channel-chip channel-chip-${row.channelKey}">${escapeHtml(row.channel)}</span></td>
      <td data-label="Order"><strong class="omni-order-id" title="${escapeHtml(row.id)}">${escapeHtml(row.id)}</strong></td>
      <td data-label="Status"><span class="status-pill status-pill-${statusTone(row.status)}">${escapeHtml(translateStatus(row.status))}</span></td>
      <td data-label="Total" class="num">${escapeHtml(formatMoney(row.currency, row.total))}</td>
      <td data-label="Waktu" class="num">${escapeHtml(formatTime(row.time))}</td>
    </tr>`).join('');

  if (note) {
    const filterLabel = orderChannelFilter === 'all' ? '' : ` ${orderChannelFilter === 'tiktok' ? 'TikTok Shop' : 'Shopee'}`;
    note.textContent = rows.length > limit
      ? `Menampilkan ${limit} dari ${formatCount(rows.length)} pesanan${filterLabel} terbaru.`
      : `${formatCount(rows.length)} pesanan${filterLabel} pada periode ini.`;
  }
}

function buildHealthItems() {
  const { shopeeStatus, tiktokStatus, shopee, tiktok, syncStatus } = latest;
  const items = [];
  const add = (level, title, detail, action = '', actionLabel = 'Buka') => items.push({ level, title, detail, action, actionLabel });
  const owner = isOwnerUser();

  if (latest.shopeeStatusError) {
    add('high', 'Status Shopee gagal dimuat', latest.shopeeStatusError, '', '');
  } else if (shopeeStatus?.connected) {
    if (latest.shopeeError) {
      add('high', 'Gagal memuat ringkasan Shopee', latest.shopeeError, '', '');
    } else if (shopee) {
      const summary = shopee.orderSummary || {};
      const urgent = number(summary.urgentShip);
      const toShip = number(summary.toShip);
      if (urgent > 0) add('high', `${formatCount(urgent)} pesanan mendekati batas kirim`, 'Segera proses pengiriman sebelum batas waktu Shopee.', 'orders', 'Lihat pesanan');
      else if (toShip > 0) add('medium', `${formatCount(toShip)} pesanan perlu dikirim`, 'Pesanan sudah dibayar dan menunggu diproses.', 'orders', 'Lihat pesanan');
      const unpaid = number(summary.unpaid);
      if (unpaid > 0) add('medium', `${formatCount(unpaid)} pesanan belum dibayar`, 'Pantau atau follow-up pembeli sebelum batas waktu.', 'orders', 'Lihat pesanan');
      const toReturn = number(summary.toReturn);
      if (toReturn > 0) add('medium', `${formatCount(toReturn)} pesanan retur`, 'Cek detail retur dan tindak lanjuti.', 'orders', 'Lihat pesanan');

      const lowStock = (shopee.products || []).filter((product) => Number(product.stock) <= 5);
      if (lowStock.length) {
        const names = lowStock.slice(0, 3).map((product) => product.name).filter(Boolean);
        const more = lowStock.length > 3 ? `, +${lowStock.length - 3} lainnya` : '';
        add('high', `${formatCount(lowStock.length)} produk stok menipis (≤ 5)`, `${names.join(', ')}${more}`, 'products', 'Atur stok');
      } else {
        add('low', 'Stok Shopee aman', 'Tidak ada produk dengan stok ≤ 5.', 'products', 'Lihat produk');
      }

      if (shopee.audit?.score !== undefined) {
        const score = number(shopee.audit.score);
        add(score >= 70 ? 'low' : 'medium', `Skor toko Shopee ${score}/100`, `Grade ${shopee.audit.grade || '-'}, ${shopee.audit.issues?.length || 0} temuan`, 'overview', 'Buka audit');
      }

      if (owner && shopee.finance?.adsStatus) {
        const boncos = String(shopee.finance.adsStatus).startsWith('Boncos');
        add(boncos ? 'high' : 'low', `Iklan Shopee: ${shopee.finance.adsStatus}`, `ROAS ${shopee.finance.roas || 0}x, BEP ${shopee.finance.bepRoas || 0}x, biaya ${rupiah(shopee.finance.adSpend)}`, 'ads', 'Buka iklan');
      }
    }
  } else if (shopeeStatus) {
    const configured = shopeeStatus.configured !== false;
    add('medium', 'Shopee belum terhubung', configured ? 'Hubungkan toko untuk memantau pesanan, iklan, dan stok Shopee.' : 'Integrasi Shopee belum dikonfigurasi di server.', configured ? 'overview' : '', configured ? 'Buka Shopee' : '');
  }

  if (owner) {
    if (latest.tiktokStatusError) {
      add('high', 'Status TikTok Shop gagal dimuat', latest.tiktokStatusError, 'tiktok', 'Buka TikTok Shop');
    } else if (tiktokStatus?.connected) {
      if (latest.tiktokError) {
        add('high', 'Gagal memuat ringkasan TikTok Shop', latest.tiktokError, 'tiktok', 'Buka TikTok Shop');
      } else {
        const summary = syncStatus?.lastSummary;
        if (summary) {
          add(summary.errorCount ? 'medium' : 'low', `Sinkron POS TikTok: ${summary.matched}/${summary.scanned} produk cocok`, `Harga ${summary.priceUpdated || 0}, stok ${summary.stockUpdated || 0}, error ${summary.errorCount || 0}`, 'tiktok', 'Buka sync');
        } else {
          add('low', 'TikTok Shop terhubung', syncStatus?.mappedProducts ? `${formatCount(syncStatus.mappedProducts)} produk sudah terpetakan ke POS.` : 'Belum ada sinkronisasi produk dari POS.', 'tiktok', 'Buka TikTok Shop');
        }
        const toShip = tiktokOrdersOf(tiktok).filter((order) => ['AWAITING_SHIPMENT', 'AWAITING_COLLECTION'].includes(String(order.status || order.order_status || '').toUpperCase())).length;
        if (toShip) add('medium', `${formatCount(toShip)} pesanan TikTok perlu dikirim`, 'Proses pengiriman di TikTok Shop atau tarik pesanan ke POS.', 'tiktok', 'Lihat pesanan');
      }
    } else if (tiktokStatus) {
      const configured = tiktokStatus.configured !== false;
      add('medium', 'TikTok Shop belum terhubung', configured ? 'Hubungkan toko lewat menu TikTok Shop.' : 'Konfigurasi TikTok Shop belum lengkap di server.', configured ? 'tiktok' : '', configured ? 'Buka TikTok Shop' : '');
    }
  }

  const levelOrder = { high: 0, medium: 1, low: 2 };
  return items.sort((a, b) => levelOrder[a.level] - levelOrder[b.level]);
}

function renderHealth() {
  const list = $('#omni-health-list');
  if (!list) return;
  const items = buildHealthItems();
  const attention = items.filter((item) => item.level === 'high' || item.level === 'medium');
  const count = $('#omni-health-count');
  if (count) {
    count.textContent = attention.length ? `${attention.length} perlu perhatian` : 'Semua aman';
    count.dataset.tone = attention.length ? 'warn' : 'ok';
  }
  const summary = $('#omni-health-summary');
  if (summary) summary.textContent = attention.length ? `${attention.length} hal perlu ditindaklanjuti` : 'Tidak ada hal mendesak';
  if (!items.length) {
    list.innerHTML = '<li class="empty-state">Belum ada data operasional.</li>';
    return;
  }
  const tags = { high: 'Tinggi', medium: 'Perhatian', low: 'Aman' };
  const tone = { high: 'danger', medium: 'warn', low: 'ok' };
  list.innerHTML = items.map((item) => `
    <li class="omni-health-item" data-level="${item.level}">
      <span class="alert-dot alert-${item.level}" aria-hidden="true"></span>
      <div class="omni-health-copy"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.detail)}</small></div>
      <div class="omni-health-side">
        <span class="status-pill status-pill-${tone[item.level]}">${tags[item.level]}</span>
        ${item.action ? `<button type="button" class="link-button" data-channel-jump="${escapeHtml(item.action)}">${escapeHtml(item.actionLabel)}</button>` : ''}
      </div>
    </li>`).join('');
}

function renderOmnichannel() {
  const { shopeeStatus, tiktokStatus, shopee, tiktok, syncStatus, period } = latest;
  const owner = isOwnerUser();
  const shopeeConnected = Boolean(shopeeStatus?.connected);
  const tiktokConnected = owner && Boolean(tiktokStatus?.connected);
  const shopeeReady = shopeeConnected && Boolean(shopee);
  const tiktokReady = tiktokConnected && Boolean(tiktok);
  const shopeeFinance = shopee?.finance || null;
  const shopeeOrders = Array.isArray(shopee?.orders) ? shopee.orders : [];
  const shopeeOrderSummary = shopee?.orderSummary || {};
  const tiktokOrders = tiktokReady ? tiktokOrdersOf(tiktok) : [];
  const tiktokProducts = tiktokReady ? tiktokProductsOf(tiktok) : [];
  const shopeeProducts = Array.isArray(shopee?.products) ? shopee.products : [];
  const lowStock = shopeeProducts.filter((product) => Number(product.stock) <= 5);

  const tiktokCurrency = tiktokOrders[0]?.payment?.currency || 'IDR';
  const tiktokRevenue = tiktokOrders.reduce((sum, order) => sum + number(order.payment?.total_amount ?? order.total_amount), 0);
  const shopeeRevenue = number(shopeeFinance?.grossRevenue ?? shopeeOrderSummary.grossRevenue);
  const shopeeOrderCount = number(shopeeOrderSummary.all ?? shopeeOrders.length);
  const statusError = Boolean(latest.shopeeStatusError || (owner && latest.tiktokStatusError));
  const noChannel = !shopeeConnected && !tiktokConnected && !statusError && hasLoadedOnce;
  const hasAnyReady = shopeeReady || tiktokReady;
  const combinedCurrencyIsIdr = tiktokCurrency === 'IDR' || tiktokRevenue === 0;

  const empty = $('#omni-empty');
  if (empty) empty.hidden = !noChannel;
  const kpi = $('#omni-kpi-grid');
  if (kpi) kpi.hidden = noChannel;
  const lower = $('#omni-lower-grid');
  if (lower) lower.hidden = noChannel;

  const emptyShopee = $('#omni-empty-connect-shopee');
  if (emptyShopee) emptyShopee.hidden = shopeeStatus?.configured === false;
  const emptyTiktok = $('#omni-empty-connect-tiktok');
  if (emptyTiktok) emptyTiktok.hidden = !owner || tiktokStatus?.configured === false;

  const updatedEl = $('#omni-updated-at');
  if (updatedEl) {
    const stamps = [shopee?.fetchedAt, tiktok?.fetchedAt].map((iso) => (iso ? Date.parse(iso) : 0)).filter((value) => Number.isFinite(value) && value > 0);
    const stamp = stamps.length ? Math.max(...stamps) : 0;
    if (noChannel) updatedEl.textContent = 'Belum ada kanal terhubung';
    else if (!hasAnyReady && statusError) updatedEl.textContent = `Periode ${periodLabel(period)} · status kanal gagal dimuat`;
    else updatedEl.textContent = `Periode ${periodLabel(period)} · Diperbarui ${stamp ? formatTimeMs(stamp).split(' ')[1] : formatClock()} WIB`;
  }

  let combinedRevenueText = '—';
  if (hasAnyReady) {
    if (shopeeReady && tiktokReady) {
      combinedRevenueText = combinedCurrencyIsIdr ? rupiah(shopeeRevenue + tiktokRevenue) : `${rupiah(shopeeRevenue)} + ${formatMoney(tiktokCurrency, tiktokRevenue)}`;
    } else if (shopeeReady) combinedRevenueText = rupiah(shopeeRevenue);
    else combinedRevenueText = formatMoney(tiktokCurrency, tiktokRevenue);
  }
  setText('#omni-revenue', combinedRevenueText);
  const revenueParts = [];
  if (shopeeReady) revenueParts.push(`Shopee ${rupiah(shopeeRevenue)}${trendHtml(shopeeFinance?.grossChangePct)}`);
  if (tiktokReady) revenueParts.push(`TikTok ${formatMoney(tiktokCurrency, tiktokRevenue)}`);
  if (!revenueParts.length) {
    setText('#omni-revenue-sub', noChannel ? 'Belum ada kanal terhubung' : statusError ? 'Gagal memuat status kanal' : 'Gagal memuat data kanal');
  } else {
    setHtml('#omni-revenue-sub', revenueParts.join(' · '));
  }

  let totalOrdersText = '—';
  if (hasAnyReady) totalOrdersText = formatCount((shopeeReady ? shopeeOrderCount : 0) + (tiktokReady ? tiktokOrders.length : 0));
  setText('#omni-orders', totalOrdersText);
  const orderParts = [];
  if (shopeeReady) orderParts.push(`Shopee ${formatCount(shopeeOrderCount)}${trendHtml(shopeeFinance?.ordersChangePct)}`);
  if (tiktokReady) orderParts.push(`TikTok ${formatCount(tiktokOrders.length)}`);
  if (!orderParts.length) {
    setText('#omni-orders-sub', noChannel ? 'Hubungkan Shopee atau TikTok Shop' : statusError ? 'Gagal memuat status kanal' : 'Gagal memuat data kanal');
  } else {
    setHtml('#omni-orders-sub', orderParts.join(' · '));
  }

  const profitEl = $('#omni-profit');
  if (profitEl) {
    if (shopeeReady && shopeeFinance) {
      profitEl.textContent = rupiah(shopeeFinance.netProfit);
      profitEl.classList.toggle('profit-pos', number(shopeeFinance.netProfit) >= 0);
      profitEl.classList.toggle('profit-neg', number(shopeeFinance.netProfit) < 0);
      setText('#omni-profit-sub', `Margin ${shopeeFinance.netMarginPct || 0}% · iklan ${rupiah(shopeeFinance.adSpend || 0)}`);
    } else {
      profitEl.textContent = '—';
      profitEl.classList.remove('profit-pos', 'profit-neg');
      if (!shopeeConnected) setText('#omni-profit-sub', shopeeStatus ? 'Hubungkan Shopee untuk melihat laba' : 'Status Shopee belum tersedia');
      else if (latest.shopeeStatusError) setText('#omni-profit-sub', 'Gagal memuat status Shopee');
      else if (latest.shopeeError) setText('#omni-profit-sub', 'Gagal memuat data keuangan');
      else if (shopeeStatus?.role && shopeeStatus.role !== 'owner') setText('#omni-profit-sub', 'Hanya untuk owner');
      else setText('#omni-profit-sub', 'Memuat data keuangan...');
    }
  }

  const stockValue = shopeeReady ? lowStock.length : null;
  setText('#omni-stock', stockValue === null ? '—' : formatCount(stockValue));
  const stockCard = $('#omni-stock-card');
  if (stockCard) stockCard.dataset.tone = stockValue === null ? 'muted' : (stockValue > 0 ? 'danger' : 'ok');
  if (stockValue === null) {
    setText('#omni-stock-sub', !shopeeConnected ? (shopeeStatus ? 'Hubungkan Shopee untuk cek stok' : 'Status Shopee belum tersedia') : 'Gagal memuat data stok');
  } else {
    setText('#omni-stock-sub', stockValue > 0 ? `${formatCount(stockValue)} produk Shopee perlu restock` : 'Semua stok Shopee aman (≤ 5)');
  }

  // Shopee channel card
  const shopeeState = latest.shopeeStatusError ? 'error' : shopeeConnected ? 'on' : (shopeeStatus?.configured === false ? 'warn' : 'off');
  setBadge('#omni-shopee-badge', latest.shopeeStatusError ? 'Gagal dimuat' : shopeeConnected ? 'Terhubung' : (shopeeStatus?.configured === false ? 'Belum dikonfigurasi' : 'Belum terhubung'), shopeeState);
  const shopeeShops = shopeeStatus?.shops || [];
  const shopeeActiveId = shopeeStatus?.activeShopId || shopeeStatus?.shopId || '';
  const activeShopee = shopeeShops.find((shop) => String(shop.shopId) === String(shopeeActiveId));
  setText('#omni-shopee-meta', shopeeConnected
    ? `${formatCount(shopeeShops.length)} toko · ${shopeeActiveId === 'all' ? 'gabungan semua toko' : (activeShopee?.shopName || `Shop ID ${shopeeActiveId || '-'}`)}`
    : latest.shopeeStatusError ? 'Status toko tidak tersedia' : shopeeStatus?.configured === false ? 'Integrasi Shopee belum dikonfigurasi' : 'Belum ada toko Shopee terhubung');
  setText('#omni-shopee-orders', shopeeReady ? formatCount(shopeeOrderCount) : '—');
  setText('#omni-shopee-revenue', shopeeReady ? rupiah(shopeeRevenue) : '—');
  setText('#omni-shopee-profit', shopeeReady && shopeeFinance ? rupiah(shopeeFinance.netProfit) : '—');
  setText('#omni-shopee-roas', shopeeReady && shopeeFinance ? `${shopeeFinance.roas || 0}x` : '—');
  setText('#omni-shopee-note', latest.shopeeError
    ? `Gagal memuat: ${latest.shopeeError}`
    : latest.shopeeStatusError
      ? 'Status Shopee tidak tersedia. Coba perbarui.'
      : !shopeeConnected
        ? (shopeeStatus?.configured === false ? 'Lengkapi konfigurasi Shopee di server.' : 'Hubungkan toko Shopee untuk mulai memantau.')
        : shopee?.fetchedAt ? `Diperbarui ${formatUpdatedAt(shopee.fetchedAt)} WIB` : 'Pilih periode lalu muat ulang data.');
  const shopeeConnect = $('#omni-shopee-connect');
  if (shopeeConnect) shopeeConnect.hidden = shopeeConnected || shopeeStatus?.configured === false || Boolean(latest.shopeeStatusError);
  const shopeeOpen = $('#omni-shopee-open');
  if (shopeeOpen) shopeeOpen.hidden = !shopeeConnected;

  // TikTok channel card
  const tiktokState = latest.tiktokStatusError ? 'error' : tiktokConnected ? 'on' : (tiktokStatus?.configured === false ? 'warn' : 'off');
  setBadge('#omni-tiktok-badge', latest.tiktokStatusError ? 'Gagal dimuat' : tiktokConnected ? 'Terhubung' : (tiktokStatus?.configured === false ? 'Belum dikonfigurasi' : 'Belum terhubung'), tiktokState);
  const tiktokShops = tiktokStatus?.shops || [];
  const activeTiktokShop = tiktokShops.find((shop) => shop.active) || tiktokShops.find((shop) => String(shop.id) === String(tiktokStatus?.activeShopId));
  setText('#omni-tiktok-meta', tiktokConnected
    ? `${tiktokStatus.sellerName || 'Seller'} · ${activeTiktokShop?.name || `Toko ${tiktokStatus.activeShopId || '-'}`}`
    : latest.tiktokStatusError ? 'Status toko tidak tersedia' : tiktokStatus?.configured === false ? 'Konfigurasi TikTok Shop belum lengkap' : 'Belum ada toko TikTok Shop terhubung');
  setText('#omni-tiktok-orders', tiktokReady ? formatCount(tiktokOrders.length) : '—');
  setText('#omni-tiktok-revenue', tiktokReady ? formatMoney(tiktokCurrency, tiktokRevenue) : '—');
  setText('#omni-tiktok-products', tiktokReady ? formatCount(tiktokProducts.length) : '—');
  const mappedProducts = number(syncStatus?.mappedProducts);
  setText('#omni-tiktok-sync', tiktokReady ? (mappedProducts ? `${formatCount(mappedProducts)} produk` : 'Belum sync') : '—');
  setText('#omni-tiktok-note', latest.tiktokError
    ? `Gagal memuat: ${latest.tiktokError}`
    : latest.tiktokStatusError
      ? 'Status TikTok Shop tidak tersedia. Coba perbarui.'
      : !tiktokConnected
        ? (tiktokStatus?.configured === false
          ? ((tiktokStatus.missing || []).length ? `Lengkapi konfigurasi: ${tiktokStatus.missing.join(', ')}.` : 'Lengkapi konfigurasi TikTok Shop di server.')
          : 'Hubungkan toko TikTok Shop untuk mulai memantau.')
        : syncStatus?.lastSyncAt
          ? `Sinkron POS terakhir ${formatRelativeTime(syncStatus.lastSyncAt)}`
          : tiktok?.fetchedAt ? `Diperbarui ${formatUpdatedAt(tiktok.fetchedAt)} WIB` : 'Siap memuat data TikTok.');
  const tiktokConnect = $('#omni-tiktok-connect');
  if (tiktokConnect) tiktokConnect.hidden = !(owner && tiktokStatus && !tiktokConnected && tiktokStatus.configured !== false);
  const tiktokOpen = $('#omni-tiktok-open');
  if (tiktokOpen) tiktokOpen.hidden = !tiktokConnected;

  renderOrders();
  renderHealth();
}

function renderErrorBanner(errors) {
  const banner = $('#omni-error');
  const text = $('#omni-error-text');
  if (!banner || !text) return;
  const messages = (errors || []).filter(Boolean);
  if (!messages.length) {
    banner.hidden = true;
    text.textContent = '';
    return;
  }
  text.textContent = messages.join(' · ');
  banner.hidden = false;
}

function setOmniBusy(busy, firstLoad = false, error = '') {
  window.dispatchEvent(new CustomEvent('pos-loading-state', { detail: { source: 'omnichannel', busy: Boolean(busy), error: busy ? '' : error } }));
  const section = $('#omnichannel');
  if (section) section.setAttribute('aria-busy', busy ? 'true' : 'false');
  const button = $('#omni-refresh-button');
  if (button) {
    button.disabled = busy;
    button.textContent = busy ? 'Memuat...' : 'Perbarui data';
  }
  const retry = $('#omni-retry-button');
  if (retry) retry.disabled = busy;
  const updated = $('#omni-updated-at');
  if (busy && updated) updated.textContent = 'Memuat data...';
  if (busy && firstLoad) {
    const body = $('#omni-orders-body');
    if (body && !body.querySelector('tr:not(.skeleton-row)')) body.innerHTML = Array.from({ length: 4 }, () => '<tr class="skeleton-row"><td colspan="5"><span class="skeleton-bar"></span></td></tr>').join('');
    const list = $('#omni-health-list');
    if (list && !list.querySelector('li:not(.skeleton-row)')) list.innerHTML = Array.from({ length: 3 }, () => '<li class="skeleton-row"><span class="skeleton-bar"></span></li>').join('');
  }
}

function cachedShopeeFor(period) {
  if (!shopeeCache) return null;
  const shopValue = $('#shop-select')?.value || '';
  const metaShop = shopeeCache.meta?.shopId || '';
  if (shopeeCache.meta?.periodKey !== periodKey(period)) return null;
  if (shopValue && metaShop && String(shopValue) !== String(metaShop)) return null;
  if (Date.now() - shopeeCache.at > 60_000) return null;
  return shopeeCache;
}

async function loadOmnichannel({ force = false } = {}) {
  const shell = $('#dashboard-shell');
  if (shell?.hidden) return;
  if (loading) {
    pendingReload = true;
    return;
  }
  // Tunggu app.js selesai memuat /api/shop/overview pertama kali agar tidak dobel fetch.
  if (!force && window.__shopeeBootLoading && !appShopeeEvent && !hasLoadedOnce) {
    setTimeout(() => { if (isOmnichannelActive()) scheduleLoad(); }, 800);
    return;
  }
  loading = true;
  const firstLoad = !hasLoadedOnce;
  setOmniBusy(true, firstLoad);
  let errors = [];
  try {
    const [shopeeStatusRaw, tiktokStatusRaw] = await Promise.all([
      getJson('/api/status'),
      isOwnerUser() ? getJson('/api/tiktok/status') : Promise.resolve(null),
    ]);
    const shopeeStatusError = shopeeStatusRaw?.__error || '';
    const tiktokStatusError = tiktokStatusRaw?.__error || '';
    const shopeeStatus = shopeeStatusError ? null : shopeeStatusRaw;
    const tiktokStatus = tiktokStatusRaw && !tiktokStatusError ? tiktokStatusRaw : null;
    renderChannelStatusStrip(shopeeStatusRaw, tiktokStatusRaw);

    const period = readPeriod();
    const pKey = periodKey(period);
    const cache = force ? null : cachedShopeeFor(period);
    const appData = !force && appShopeeEvent && appShopeeEvent.meta?.periodKey === pKey && appShopeeEvent.shopId === ($('#shop-select')?.value || '')
      ? appShopeeEvent
      : null;
    const useShopee = Boolean(shopeeStatus?.connected);
    let shopeePromise = Promise.resolve(null);
    if (useShopee) {
      if (cache?.payload) shopeePromise = Promise.resolve(cache.payload);
      else if (cache?.error) shopeePromise = Promise.resolve({ __error: cache.error });
      else if (appData) shopeePromise = Promise.resolve(appData.shopee ? appData.shopee : { __error: appData.error || 'Gagal memuat data Shopee.' });
      else {
        const params = new URLSearchParams(buildShopeeQuery(period));
        if (force) params.set('refresh', '1');
        shopeePromise = getJson(`/api/shop/overview?${params.toString()}`);
      }
    }
    const [shopeeRaw, tiktokRaw, syncStatusRaw] = await Promise.all([
      shopeePromise,
      tiktokStatus?.connected && isOwnerUser() ? getJson(`/api/tiktok/shop/overview?${buildTikTokQuery(period)}`) : Promise.resolve(null),
      isOwnerUser() ? getJson('/api/tiktok/pos/status') : Promise.resolve(null),
    ]);
    const shopeeError = shopeeRaw?.__error || '';
    const tiktokError = tiktokRaw?.__error || '';
    const shopee = shopeeRaw && !shopeeError ? shopeeRaw : null;
    const tiktok = tiktokRaw && !tiktokError ? tiktokRaw : null;
    const syncStatus = syncStatusRaw && !syncStatusRaw.__error ? syncStatusRaw : null;

    if ((shopee || shopeeError) && !cache) {
      shopeeCache = {
        payload: shopee,
        error: shopeeError || '',
        meta: { periodKey: pKey, shopId: $('#shop-select')?.value || '' },
        at: Date.now(),
      };
    }

    errors = [];
    if (shopeeStatusError) errors.push(`Status Shopee: ${shopeeStatusError}`);
    if (tiktokStatusError) errors.push(`Status TikTok Shop: ${tiktokStatusError}`);
    if (shopeeError) errors.push(`Ringkasan Shopee: ${shopeeError}`);
    if (tiktokError) errors.push(`Ringkasan TikTok Shop: ${tiktokError}`);

    latest = { shopeeStatus, tiktokStatus, shopee, tiktok, syncStatus, shopeeStatusError, tiktokStatusError, shopeeError, tiktokError, period };
    hasLoadedOnce = true;
  } catch (error) {
    errors = [error.message || 'Gagal memuat data omnichannel.'];
  } finally {
    loading = false;
    setOmniBusy(false, false, errors.join('; '));
    if (hasLoadedOnce) renderOmnichannel();
    renderErrorBanner(errors);
    if (pendingReload) {
      pendingReload = false;
      loadOmnichannel();
    }
  }
}

function scheduleLoad(delay = 80) {
  clearTimeout(scheduleTimer);
  scheduleTimer = setTimeout(() => {
    scheduleTimer = null;
    loadOmnichannel();
  }, delay);
}

document.querySelectorAll('.channel-tab').forEach((tab) => {
  tab.addEventListener('click', () => goToView(tab.dataset.channelView));
});

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  if (target.closest('#omni-shopee-connect') || target.closest('#omni-empty-connect-shopee')) {
    window.location.href = '/api/auth/start';
    return;
  }
  if (target.closest('#omni-tiktok-connect') || target.closest('#omni-empty-connect-tiktok')) {
    window.location.href = '/api/tiktok/auth/start';
    return;
  }
  if (target.closest('#omni-retry-button')) {
    loadOmnichannel({ force: true });
    return;
  }
  if (target.closest('#omni-refresh-button')) {
    loadOmnichannel({ force: true });
    return;
  }
  const filterButton = target.closest('[data-omni-order-filter]');
  if (filterButton) {
    orderChannelFilter = filterButton.dataset.omniOrderFilter || 'all';
    $$('[data-omni-order-filter]').forEach((button) => {
      const active = button === filterButton;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    if (hasLoadedOnce) renderOrders();
    return;
  }
  const jump = target.closest('[data-channel-jump]');
  if (jump) {
    goToView(jump.dataset.channelJump);
  }
});

window.addEventListener('pos-view-change', (event) => {
  const view = event.detail;
  setActiveChannelTab(view);
  if (view === 'omnichannel') scheduleLoad();
  else if (view === 'overview' || view === 'tiktok') syncChannelStatus();
});

window.addEventListener('pos-period-change', () => {
  if (!isOmnichannelActive()) return;
  if (latest.shopeeStatus?.connected) {
    // Shopee akan dikirim lewat pos-data-refreshed setelah loadShopData selesai.
    clearTimeout(periodFallbackTimer);
    periodFallbackTimer = setTimeout(() => {
      periodFallbackTimer = null;
      scheduleLoad();
    }, 12_000);
  } else {
    scheduleLoad();
  }
});

window.addEventListener('pos-data-refreshed', (event) => {
  const detail = event.detail || {};
  if (detail.shopee || detail.error) {
    const meta = detail.meta || {};
    shopeeCache = {
      payload: detail.shopee || null,
      error: detail.error || '',
      meta: { periodKey: meta.periodKey || '', shopId: meta.shopId || '' },
      at: Date.now(),
    };
    appShopeeEvent = {
      shopee: detail.shopee || null,
      error: detail.error || '',
      meta: { periodKey: meta.periodKey || '', shopId: meta.shopId || '' },
      shopId: meta.shopId || '',
    };
  }
  if (!isOmnichannelActive()) return;
  clearTimeout(periodFallbackTimer);
  periodFallbackTimer = null;
  scheduleLoad();
});

window.addEventListener('pos-data-refresh-requested', () => {
  if (isOmnichannelActive()) scheduleLoad();
});

window.addEventListener('pos-role-change', () => {
  if (isOmnichannelActive()) scheduleLoad();
  else if (currentView() === 'overview' || currentView() === 'tiktok') syncChannelStatus();
});

window.addEventListener('pos-dashboard-shown', () => {
  setActiveChannelTab(currentView());
  if (isOmnichannelActive()) scheduleLoad();
  else syncChannelStatus();
});

window.addEventListener('pos-connection-checked', () => {
  setActiveChannelTab(currentView());
  if (isOmnichannelActive()) scheduleLoad();
  else if (currentView() === 'overview' || currentView() === 'tiktok') syncChannelStatus();
});

window.addEventListener('pos-session-expired', () => {
  // app.js menangani tampilan login.
});

const initialView = currentView();
setActiveChannelTab(initialView);
if (document.querySelector('#dashboard-shell') && !document.querySelector('#dashboard-shell').hidden) {
  if (initialView === 'omnichannel') scheduleLoad(0);
  else if (initialView === 'overview' || initialView === 'tiktok') syncChannelStatus();
}
