const $ = (selector) => document.querySelector(selector);

let loading = false;
let pendingReload = false;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function rupiah(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '-';
  return `Rp${Math.round(number).toLocaleString('id-ID')}`;
}

function number(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatCount(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed.toLocaleString('id-ID') : '-';
}

function formatTime(unixSeconds) {
  const value = Number(unixSeconds);
  if (!Number.isFinite(value) || value <= 0) return '—';
  const date = new Date((value + 7 * 3600) * 1000).toISOString();
  return `${date.slice(8, 10)}/${date.slice(5, 7)} ${date.slice(11, 13)}.${date.slice(14, 16)}`;
}

function formatUpdatedAt(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
}

async function getJson(url) {
  try {
    const response = await fetch(url, { headers: { accept: 'application/json' } });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) return { __error: payload.error || `HTTP ${response.status}` };
    return payload;
  } catch (error) {
    return { __error: error.message || 'Gagal memuat data.' };
  }
}

function currentView() {
  return document.querySelector('.sidebar .nav-item.active[data-view]')?.dataset.view || 'omnichannel';
}

function isOmnichannelActive() {
  return currentView() === 'omnichannel';
}

function goToView(view) {
  const nav = document.querySelector(`.sidebar .nav-item[data-view="${view}"]`);
  if (nav) {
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

function renderChannelStatusStrip(shopeeStatus, tiktokStatus) {
  const container = $('#channel-status-strip');
  if (!container) return;
  const badge = (label, status) => {
    const connected = Boolean(status?.connected);
    const configured = status?.configured !== false;
    const text = connected
      ? `${status.shops?.length || 0} toko`
      : configured ? 'belum terhubung' : 'belum dikonfigurasi';
    return `<span class="channel-state"><strong>${escapeHtml(label)}</strong> ${escapeHtml(text)}</span>`;
  };
  container.innerHTML = `${badge('Shopee', shopeeStatus)}${badge('TikTok Shop', tiktokStatus)}`;
}

async function syncChannelStatus() {
  const [shopeeStatus, tiktokStatus] = await Promise.all([
    getJson('/api/status'),
    getJson('/api/tiktok/status'),
  ]);
  renderChannelStatusStrip(shopeeStatus?.__error ? null : shopeeStatus, tiktokStatus?.__error ? null : tiktokStatus);
  return { shopeeStatus, tiktokStatus };
}

function readPeriod() {
  const activeChip = document.querySelector('.period-chips .chip.active');
  if (activeChip) return { days: Number(activeChip.dataset.days || 7) };
  const from = $('#date-from')?.value;
  const to = $('#date-to')?.value;
  if (from && to) return { from, to };
  return { days: 7 };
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

function setBadge(selector, text, state) {
  const el = $(selector);
  if (!el) return;
  el.textContent = text;
  el.dataset.state = state;
}

function setText(selector, text) {
  const el = $(selector);
  if (el) el.textContent = text;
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

function translateStatus(raw) {
  const key = String(raw || '').toUpperCase();
  const labels = {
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
  if (labels[key]) return labels[key];
  if (!key) return '—';
  return key.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (char) => char.toUpperCase());
}

function renderOrders(shopeeOrders, tiktokOrders) {
  const rows = [];
  for (const order of shopeeOrders || []) {
    rows.push({
      channel: 'Shopee',
      id: order.orderSn || order.order_sn || '—',
      status: order.status || '',
      total: order.totalAmount ?? order.total_amount,
      currency: 'IDR',
      time: order.createTime || order.create_time,
    });
  }
  for (const order of tiktokOrders || []) {
    rows.push({
      channel: 'TikTok',
      id: order.id || order.order_id || '—',
      status: order.status || order.order_status || '',
      total: order.payment?.total_amount ?? order.total_amount,
      currency: order.payment?.currency || 'IDR',
      time: order.create_time || order.createTime,
    });
  }
  rows.sort((a, b) => number(b.time) - number(a.time));
  const badge = $('#omni-order-count');
  if (badge) badge.textContent = formatCount(rows.length);
  const body = $('#omni-orders-body');
  if (!body) return;
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="5" class="empty-state">Belum ada pesanan pada periode ini.</td></tr>';
    return;
  }
  body.innerHTML = rows.slice(0, 15).map((row) => `
    <tr>
      <td><span class="channel-chip channel-chip-${row.channel === 'Shopee' ? 'shopee' : 'tiktok'}">${escapeHtml(row.channel)}</span></td>
      <td><strong>${escapeHtml(row.id)}</strong></td>
      <td>${escapeHtml(translateStatus(row.status))}</td>
      <td>${escapeHtml(row.currency === 'IDR' ? rupiah(row.total) : `${row.currency} ${formatCount(row.total)}`)}</td>
      <td>${escapeHtml(formatTime(row.time))}</td>
    </tr>`).join('');
}

function renderHealth({ shopeeStatus, tiktokStatus, shopee, tiktok, syncStatus, tiktokOrders, lowStock, shopeeFinance }) {
  const list = $('#omni-health-list');
  if (!list) return;
  const items = [];
  const add = (level, title, detail, tag) => items.push({ level, title, detail, tag });

  if (shopeeStatus?.connected) {
    if (lowStock.length) {
      add('high', `${lowStock.length} produk stok menipis (≤ 5)`, lowStock.slice(0, 4).map((product) => product.name).join(', '), 'Tinggi');
    } else {
      add('low', 'Stok Shopee aman', 'Tidak ada produk dengan stok ≤ 5.', 'Aman');
    }
    if (shopee?.__error) {
      add('medium', 'Gagal memuat ringkasan Shopee', shopee.__error, 'Perhatian');
    } else if (shopee?.audit?.score !== undefined) {
      add(shopee.audit.score >= 70 ? 'low' : 'medium', `Skor toko Shopee ${shopee.audit.score}/100`, `Grade ${shopee.audit.grade || '-'}, ${shopee.audit.issues?.length || 0} temuan`, shopee.audit.grade || '-');
    }
    if (shopeeFinance?.adsStatus) {
      add(shopeeFinance.adsStatus.startsWith('Boncos') ? 'high' : 'low', `Iklan Shopee: ${shopeeFinance.adsStatus}`, `ROAS ${shopeeFinance.roas || 0}x, BEP ${shopeeFinance.bepRoas || 0}x, biaya ${rupiah(shopeeFinance.adSpend)}`, shopeeFinance.adsStatus.startsWith('Boncos') ? 'Perhatian' : 'Info');
    }
  } else {
    add('medium', 'Shopee belum terhubung', shopeeStatus?.__error || 'Hubungkan toko Shopee dari tombol di kanan atas.', 'Perhatian');
  }

  if (tiktokStatus?.connected) {
    const summary = syncStatus?.lastSummary;
    if (summary) {
      add(summary.errorCount ? 'medium' : 'low', `Sinkron POS TikTok: ${summary.matched}/${summary.scanned} produk cocok`,
        `Harga ${summary.priceUpdated || 0}, stok ${summary.stockUpdated || 0}, error ${summary.errorCount || 0}`,
        summary.errorCount ? 'Perhatian' : 'Info');
    } else {
      add('low', 'TikTok Shop terhubung', syncStatus?.mappedProducts
        ? `${syncStatus.mappedProducts} produk sudah terpetakan ke POS.`
        : 'Belum ada sinkronisasi produk dari POS.', 'Info');
    }
    const toShip = (tiktokOrders || []).filter((order) => ['AWAITING_SHIPMENT', 'AWAITING_COLLECTION'].includes(String(order.status || order.order_status || '').toUpperCase())).length;
    if (toShip) add('medium', `${toShip} pesanan TikTok perlu dikirim`, 'Buka menu TikTok Shop untuk melihat daftar pesanan.', 'Perhatian');
    if (tiktok?.__error) add('medium', 'Gagal memuat ringkasan TikTok', tiktok.__error, 'Perhatian');
  } else {
    add('medium', 'TikTok Shop belum terhubung', tiktokStatus?.__error || 'Buka menu TikTok Shop untuk menghubungkan toko.', 'Perhatian');
  }

  list.innerHTML = items.length
    ? items.map((item) => `<li><div><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.detail)}</small></div><span class="mini-status">${escapeHtml(item.tag)}</span></li>`).join('')
    : '<li class="empty-state">Belum ada data operasional.</li>';
}

function renderOmnichannel({ shopeeStatus, tiktokStatus, shopee, tiktok, syncStatus }) {
  const shopeeConnected = Boolean(shopeeStatus?.connected);
  const tiktokConnected = Boolean(tiktokStatus?.connected);
  const shopeeFinance = shopee?.finance || null;
  const shopeeOrders = Array.isArray(shopee?.orders) ? shopee.orders : [];
  const shopeeOrderSummary = shopee?.orderSummary || {};
  const tiktokOrders = tiktokOrdersOf(tiktok);
  const tiktokProducts = tiktokProductsOf(tiktok);
  const shopeeProducts = Array.isArray(shopee?.products) ? shopee.products : [];
  const lowStock = shopeeProducts.filter((product) => Number(product.stock) <= 5);

  const tiktokCurrency = tiktokOrders[0]?.payment?.currency || 'IDR';
  const tiktokRevenue = tiktokOrders.reduce((sum, order) => sum + number(order.payment?.total_amount ?? order.total_amount), 0);
  const shopeeRevenue = shopeeFinance ? number(shopeeFinance.grossRevenue) : number(shopeeOrderSummary.grossRevenue);
  const shopeeOrderCount = number(shopeeOrderSummary.all ?? shopeeOrders.length);
  const combinedCurrencyIsIdr = tiktokCurrency === 'IDR' || tiktokRevenue === 0;
  const noChannel = !shopeeConnected && !tiktokConnected;

  setText('#omni-revenue', noChannel ? '-' : (combinedCurrencyIsIdr ? rupiah(shopeeRevenue + tiktokRevenue) : `${rupiah(shopeeRevenue)} + ${tiktokCurrency} ${formatCount(tiktokRevenue)}`));
  setText('#omni-revenue-sub', noChannel ? 'Belum ada kanal terhubung' : `Shopee ${rupiah(shopeeRevenue)}, TikTok ${tiktokCurrency === 'IDR' ? rupiah(tiktokRevenue) : `${tiktokCurrency} ${formatCount(tiktokRevenue)}`}`);
  setText('#omni-orders', noChannel ? '-' : formatCount(shopeeOrderCount + tiktokOrders.length));
  setText('#omni-orders-sub', noChannel ? 'Hubungkan Shopee atau TikTok Shop' : `Shopee ${formatCount(shopeeOrderCount)}, TikTok ${formatCount(tiktokOrders.length)}`);

  const profitEl = $('#omni-profit');
  if (profitEl) {
    if (shopeeFinance) {
      profitEl.textContent = rupiah(shopeeFinance.netProfit);
      profitEl.classList.toggle('profit-pos', number(shopeeFinance.netProfit) >= 0);
      profitEl.classList.toggle('profit-neg', number(shopeeFinance.netProfit) < 0);
      setText('#omni-profit-sub', `Margin ${shopeeFinance.netMarginPct || 0}%, Shopee`);
    } else {
      profitEl.textContent = '-';
      setText('#omni-profit-sub', !shopeeConnected ? 'Belum terhubung' : (shopeeStatus?.role === 'owner' ? 'Memuat data keuangan...' : 'Hanya untuk owner'));
    }
  }
  setText('#omni-stock', shopeeConnected && shopee && !shopee.__error ? formatCount(lowStock.length) : '-');
  setText('#omni-stock-sub', shopeeConnected ? 'Produk stok ≤ 5' : 'Hubungkan Shopee untuk cek stok');

  // Shopee channel card
  setBadge('#omni-shopee-badge', shopeeConnected ? 'Terhubung' : (shopeeStatus?.configured === false ? 'Belum dikonfigurasi' : 'Belum terhubung'), shopeeConnected ? 'on' : (shopeeStatus?.configured === false ? 'warn' : 'off'));
  setText('#omni-shopee-meta', shopeeConnected
    ? `${shopeeStatus.shops?.length || 0} toko, ${shopeeStatus.activeShopId === 'all' ? 'gabungan semua toko' : `Shop ID ${shopeeStatus.activeShopId || '-'}`}`
    : 'Belum ada toko Shopee terhubung');
  setText('#omni-shopee-orders', shopeeConnected && shopee && !shopee.__error ? formatCount(shopeeOrderCount) : '-');
  setText('#omni-shopee-revenue', shopeeConnected && shopee && !shopee.__error ? rupiah(shopeeRevenue) : '-');
  setText('#omni-shopee-profit', shopeeFinance ? rupiah(shopeeFinance.netProfit) : '-');
  setText('#omni-shopee-roas', shopeeFinance ? `${shopeeFinance.roas || 0}x` : '-');
  setText('#omni-shopee-note', shopee?.__error
    ? `Gagal memuat: ${shopee.__error}`
    : shopee?.fetchedAt ? `Diperbarui ${formatUpdatedAt(shopee.fetchedAt)} WIB` : 'Pilih periode lalu muat ulang data.');
  const shopeeConnect = $('#omni-shopee-connect');
  if (shopeeConnect) shopeeConnect.hidden = shopeeConnected;

  // TikTok channel card
  setBadge('#omni-tiktok-badge', tiktokConnected ? 'Terhubung' : (tiktokStatus?.configured === false ? 'Belum dikonfigurasi' : 'Belum terhubung'), tiktokConnected ? 'on' : (tiktokStatus?.configured === false ? 'warn' : 'off'));
  setText('#omni-tiktok-meta', tiktokConnected
    ? `${tiktokStatus.sellerName || 'Seller'}, toko ${tiktokStatus.activeShopId || '-'}`
    : 'Belum ada toko TikTok Shop terhubung');
  setText('#omni-tiktok-orders', tiktokConnected && tiktok && !tiktok.__error ? formatCount(tiktokOrders.length) : '-');
  setText('#omni-tiktok-revenue', tiktokConnected && tiktok && !tiktok.__error
    ? (tiktokCurrency === 'IDR' ? rupiah(tiktokRevenue) : `${tiktokCurrency} ${formatCount(tiktokRevenue)}`)
    : '-');
  setText('#omni-tiktok-products', tiktokConnected && tiktok && !tiktok.__error ? formatCount(tiktokProducts.length) : '-');
  const mappedProducts = number(syncStatus?.mappedProducts);
  setText('#omni-tiktok-sync', tiktokConnected ? (mappedProducts ? `${formatCount(mappedProducts)} produk` : 'Belum sync') : '-');
  const tiktokNote = tiktok?.__error
    ? `Gagal memuat: ${tiktok.__error}`
    : syncStatus?.lastSyncAt
      ? `Sinkron POS terakhir ${new Date(syncStatus.lastSyncAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })}`
      : tiktokConnected
        ? (tiktok?.fetchedAt ? `Diperbarui ${formatUpdatedAt(tiktok.fetchedAt)} WIB` : 'Siap memuat data TikTok.')
        : 'Hubungkan toko lewat menu TikTok Shop.';
  setText('#omni-tiktok-note', tiktokNote);

  renderOrders(shopeeOrders, tiktokOrders);
  renderHealth({ shopeeStatus, tiktokStatus, shopee, tiktok, syncStatus, tiktokOrders, lowStock, shopeeFinance });
}

async function loadOmnichannel() {
  if (loading) {
    pendingReload = true;
    return;
  }
  loading = true;
  try {
    const [shopeeStatus, tiktokStatus] = await Promise.all([
      getJson('/api/status'),
      getJson('/api/tiktok/status'),
    ]);
    const safeShopeeStatus = shopeeStatus?.__error ? null : shopeeStatus;
    const safeTiktokStatus = tiktokStatus?.__error ? null : tiktokStatus;
    renderChannelStatusStrip(safeShopeeStatus, safeTiktokStatus);

    const period = readPeriod();
    const [shopee, tiktok, syncStatus] = await Promise.all([
      safeShopeeStatus?.connected ? getJson(`/api/shop/overview?${buildShopeeQuery(period)}`) : Promise.resolve(null),
      safeTiktokStatus?.connected ? getJson(`/api/tiktok/shop/overview?${buildTikTokQuery(period)}`) : Promise.resolve(null),
      getJson('/api/tiktok/pos/status').then((payload) => (payload?.__error ? null : payload)),
    ]);

    renderOmnichannel({
      shopeeStatus: safeShopeeStatus,
      tiktokStatus: safeTiktokStatus,
      shopee,
      tiktok,
      syncStatus,
    });
  } finally {
    loading = false;
    if (pendingReload) {
      pendingReload = false;
      loadOmnichannel();
    }
  }
}

document.querySelectorAll('.channel-tab').forEach((tab) => {
  tab.addEventListener('click', () => goToView(tab.dataset.channelView));
});

document.addEventListener('click', (event) => {
  const jump = event.target.closest('[data-channel-jump]');
  if (jump) {
    goToView(jump.dataset.channelJump);
    return;
  }
  if (event.target.closest('#omni-shopee-connect')) {
    $('#connect-button')?.click();
  }
});

window.addEventListener('pos-view-change', (event) => {
  const view = event.detail;
  setActiveChannelTab(view);
  if (view === 'omnichannel') loadOmnichannel();
  else syncChannelStatus();
});

window.addEventListener('pos-period-change', () => {
  if (isOmnichannelActive()) loadOmnichannel();
});

window.addEventListener('pos-data-refreshed', () => {
  if (isOmnichannelActive()) loadOmnichannel();
});

window.addEventListener('pos-dashboard-shown', () => {
  setActiveChannelTab(currentView());
  if (isOmnichannelActive()) loadOmnichannel();
  else syncChannelStatus();
});

const initialView = currentView();
setActiveChannelTab(initialView);
if (initialView === 'omnichannel') loadOmnichannel();
else syncChannelStatus();
