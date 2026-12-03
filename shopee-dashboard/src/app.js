import { buildRecommendations, recommendTitles, parseKeywordCsv, trendLabel, inventoryAlerts, recommendCampaigns } from './recommendations.js';

const keywordData = [
  { keyword: 'kaos oversize pria', volume: 16200 },
  { keyword: 'kaos pria', volume: 11900 },
  { keyword: 'kaos cotton combed', volume: 8700 },
  { keyword: 'kaos hitam pria', volume: 5200 },
  { keyword: 'kaos wanita', volume: 14800 },
  { keyword: 'celana cargo pria', volume: 9300 },
];

const products = [
  { id: 'p1', name: 'Kaos Oversize Basic', productName: 'Kaos Oversize Basic', category: 'Kaos Pria', title: 'Kaos', attributes: ['Cotton Combed', 'Hitam'], stock: 0, orders7d: 0, ordersPrevious7d: 8, margin: 0.3, keywords: keywordData },
  { id: 'p2', name: 'Kemeja Linen Santai', productName: 'Kemeja Linen Santai', category: 'Kemeja Pria', title: 'Kemeja Linen Santai Pria', attributes: ['Lengan Pendek', 'Cream'], stock: 14, orders7d: 4, ordersPrevious7d: 7, margin: 0.28, keywords: keywordData },
  { id: 'p3', name: 'Celana Cargo Relaxed', productName: 'Celana Cargo Relaxed', category: 'Celana Pria', title: 'Celana Cargo Pria Relaxed Fit', attributes: ['Hitam', 'Multi Pocket'], stock: 32, orders7d: 12, ordersPrevious7d: 10, margin: 0.35, keywords: keywordData },
  { id: 'p4', name: 'Vest Rajut Casual', productName: 'Vest Rajut Casual', category: 'Vest Wanita', title: 'Vest Rajut', attributes: ['Oversize', 'Moka'], stock: 3, orders7d: 1, ordersPrevious7d: 3, margin: 0.22, keywords: keywordData },
];

const state = {
  products: structuredClone(products),
  keywords: [...keywordData],
  selectedProduct: products[0].id,
  connected: false,
  shops: [],
  activeShopId: '',
  days: 7,
  from: '',
  to: '',
  finance: { grossRevenue: 0, escrowTotal: 0, totalFees: 0, totalHpp: 0, adSpend: 0, adGmv: 0, roas: 0, acos: 0, netProfit: 0, netMarginPct: 0 },
  dailyTrend: [],
  orderSummary: { all: 0, unpaid: 0, toShip: 0, shipped: 0, completed: 0, cancelled: 0, toReturn: 0 },
  orders: [],
  hppMap: {},
  adsEntries: [],
  opex: { dailyFixedCost: 0, packingPerOrder: 0 },
  role: 'owner',
  productSearch: '',
  productFilter: '',
  orderSearch: '',
  orderStatusFilter: '',
};

const format = (value) => Number(value || 0).toLocaleString('id-ID');
const rupiah = (value) => `Rp${format(Math.round(Number(value || 0)))}`;
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);

function renderStats() {
  const totalOrders = state.products.reduce((sum, product) => sum + product.orders7d, 0);
  const previousOrders = state.products.reduce((sum, product) => sum + product.ordersPrevious7d, 0);
  const change = previousOrders ? Math.round(((totalOrders - previousOrders) / previousOrders) * 100) : 0;
  $('#orders-value').textContent = format(totalOrders);
  $('#orders-change').textContent = `${change}% vs minggu lalu`;
  $('#stock-value').textContent = state.products.filter((product) => product.stock <= 0).length;
  $('#keyword-value').textContent = format(state.keywords.reduce((sum, item) => sum + item.volume, 0));
  $('#product-value').textContent = state.products.length;
}

function renderRecommendations() {
  const recommendations = buildRecommendations(state.products).slice(0, 4);
  $('#recommendation-list').innerHTML = recommendations.map((item) => `
    <article class="recommendation-row">
      <div class="priority priority-${item.priority.toLowerCase()}">${item.priority}</div>
      <div class="recommendation-copy">
        <strong>${escapeHtml(item.productName)}</strong>
        <span>${escapeHtml(item.reasons[0])}</span>
      </div>
      <div class="score"><b>${item.value}</b><small>/100</small></div>
    </article>
  `).join('');
}

function filteredProducts() {
  const q = (state.productSearch || '').trim().toLowerCase();
  const filter = state.productFilter || '';
  return (state.products || []).filter((product) => {
    if (q && !`${product.name} ${product.sku || ''} ${product.id}`.toLowerCase().includes(q)) return false;
    if (filter === 'empty') return product.stock <= 0;
    if (filter === 'low') return product.stock > 0 && product.stock <= 5;
    if (filter === 'slow') return Boolean(product.slowMoving);
    if (filter === 'abc-a') return product.abcClass === 'A';
    if (filter === 'diff') return product.stockDiff !== null && product.stockDiff !== undefined && product.stockDiff !== 0;
    return true;
  });
}

async function openProductDetailModal(product) {
  $('#detail-modal-title').textContent = product.name;
  $('#detail-modal-body').innerHTML = '<p class="empty-state">Memuat variasi &amp; ulasan dari Shopee...</p>';
  $('#product-detail-modal').hidden = false;
  const shopQuery = product.shopId ? `?shopId=${encodeURIComponent(product.shopId)}` : '';
  const [modelsRes, commentsRes] = await Promise.all([
    fetch(`/api/products/${encodeURIComponent(product.id)}/models${shopQuery}`),
    fetch(`/api/products/${encodeURIComponent(product.id)}/comments${shopQuery}`),
  ]);
  const modelsData = modelsRes.ok ? await modelsRes.json().catch(() => ({})) : { models: [] };
  const commentsData = commentsRes.ok ? await commentsRes.json().catch(() => ({})) : { comments: [] };
  const modelsHtml = modelsData.models?.length
    ? `<table><thead><tr><th>Variasi</th><th>SKU</th><th>Stok</th><th>Harga</th></tr></thead><tbody>${modelsData.models.map((m) => `<tr><td>${escapeHtml(m.name)}</td><td>${escapeHtml(m.sku || '—')}</td><td>${format(m.stock)}</td><td>${rupiah(m.price)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="empty-state">Tidak ada variasi atau toko belum terhubung.</p>';
  const commentsHtml = commentsData.comments?.length
    ? `<ul class="signal-list">${commentsData.comments.slice(0, 10).map((c) => `<li><div><strong>${escapeHtml(c.user)} · ★${c.rating}</strong><small>${escapeHtml(c.comment || '(Tanpa komentar)')}</small></div></li>`).join('')}</ul>`
    : '<p class="empty-state">Belum ada ulasan pembeli.</p>';
  $('#detail-modal-body').innerHTML = `<h3>Variasi (Warna / Ukuran)</h3><div class="table-wrap">${modelsHtml}</div><h3 style="margin-top:16px">Ulasan Terbaru</h3>${commentsHtml}`;
}

function renderProductTable() {
  const isOwner = state.role === 'owner';
  const rows = filteredProducts();
  $('#product-table-body').innerHTML = rows.length ? rows.map((product) => {
    const recommendation = buildRecommendations([product])[0];
    const hppValue = state.hppMap[product.id] ?? state.hppMap[product.sku] ?? product.hppUnit ?? '';
    const posNote = product.posStock !== null && product.posStock !== undefined
      ? `POS: ${product.posStock}${product.stockDiff ? ` (${product.stockDiff > 0 ? '+' : ''}${product.stockDiff})` : ''}`
      : 'POS: —';
    const estProfit = Number(product.estProfit || 0);
    const profitClass = estProfit >= 0 ? 'profit-pos' : 'profit-neg';
    const badgeTag = product.slowMoving ? ' · Slow' : (product.abcClass === 'A' ? ' · Top A' : '');
    return `<tr><td><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.category)}${product.sku ? ` · ${escapeHtml(product.sku)}` : ''}${badgeTag}</small></td><td><strong>${product.stock}</strong><small>${escapeHtml(posNote)}</small></td><td>${product.orders7d}</td>${isOwner ? `<td>${rupiah(product.revenue)}</td><td><input class="hpp-input" type="number" min="0" step="100" data-hpp-id="${escapeHtml(product.id)}" value="${escapeHtml(hppValue)}" placeholder="0" /></td><td><strong class="${profitClass}">${rupiah(estProfit)}</strong><small>${product.marginPct || 0}%</small></td>` : ''}<td><span class="status status-${recommendation.priority.toLowerCase()}">${escapeHtml(recommendation.priority)}</span></td><td><div class="inline-actions"><button class="link-button" data-detail-id="${escapeHtml(product.id)}">Variasi</button><button class="link-button" data-product="${escapeHtml(product.id)}">Optimalkan</button></div></td></tr>`;
  }).join('') : '<tr><td colspan="8" class="empty-state">Tidak ada produk yang cocok.</td></tr>';
  document.querySelectorAll('[data-detail-id]').forEach((button) => button.addEventListener('click', () => {
    const target = state.products.find((p) => p.id === button.dataset.detailId);
    if (target) openProductDetailModal(target);
  }));
  document.querySelectorAll('[data-product]').forEach((button) => button.addEventListener('click', () => {
    state.selectedProduct = button.dataset.product;
    renderTitleSuggestions();
    setActiveView('titles');
    $('#titles')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
}

function renderFinanceChart(rows) {
  const container = $('#finance-chart');
  if (!rows.length) {
    container.innerHTML = '<p class="empty-state">Grafik tren akan muncul setelah ada transaksi.</p>';
    return;
  }
  const maxVal = Math.max(1, ...rows.map((r) => Math.max(Number(r.grossRevenue || 0), Math.abs(Number(r.netProfit || 0)))));
  container.innerHTML = rows.slice(-14).map((row) => {
    const grossH = Math.max(4, Math.round((Number(row.grossRevenue || 0) / maxVal) * 82));
    const profitH = Math.max(4, Math.round((Math.abs(Number(row.netProfit || 0)) / maxVal) * 82));
    const profitCls = Number(row.netProfit || 0) >= 0 ? 'chart-bar-profit' : 'chart-bar-loss';
    const shortDate = String(row.date || '').slice(5);
    return `<div class="chart-col" title="${escapeHtml(row.date)} · Omzet ${rupiah(row.grossRevenue)} · Laba ${rupiah(row.netProfit)}"><div class="chart-bars"><span class="chart-bar chart-bar-gross" style="height:${grossH}px"></span><span class="chart-bar ${profitCls}" style="height:${profitH}px"></span></div><span class="chart-label">${escapeHtml(shortDate)}</span></div>`;
  }).join('');
}

function renderFinance() {
  if (state.role !== 'owner' || !state.finance) return;
  const fin = state.finance || {};
  $('#fin-gross').textContent = rupiah(fin.grossRevenue);
  const grossChangeEl = $('#fin-gross-change');
  if (fin.grossChangePct !== null && fin.grossChangePct !== undefined) {
    grossChangeEl.textContent = `${fin.grossChangePct > 0 ? '+' : ''}${fin.grossChangePct}% vs periode lalu`;
    grossChangeEl.className = fin.grossChangePct >= 0 ? 'profit-pos' : 'profit-neg';
  } else {
    grossChangeEl.textContent = 'Total belanja pembeli';
    grossChangeEl.className = '';
  }
  $('#fin-escrow').textContent = rupiah(fin.escrowTotal);
  $('#fin-fees').textContent = `Potongan: ${rupiah(fin.totalFees)}`;
  $('#fin-cost').textContent = rupiah((fin.totalHpp || 0) + (fin.opexTotal || 0) + (fin.adSpend || 0));
  $('#fin-cost-detail').textContent = `HPP: ${rupiah(fin.totalHpp)} · Opex: ${rupiah(fin.opexTotal)} · Iklan: ${rupiah(fin.adSpend)}`;
  $('#fin-profit').textContent = rupiah(fin.netProfit);
  $('#fin-profit').className = (fin.netProfit || 0) >= 0 ? 'profit-pos' : 'profit-neg';
  $('#fin-margin').textContent = `Margin: ${fin.netMarginPct || 0}%`;

  const rows = state.dailyTrend || [];
  renderFinanceChart(rows);
  $('#daily-finance-body').innerHTML = rows.length
    ? rows.map((row) => `<tr><td>${escapeHtml(row.date)}</td><td>${format(row.orders)}</td><td>${rupiah(row.grossRevenue)}</td><td>${rupiah(row.escrowTotal)}</td><td>${rupiah(row.fees)}</td><td>${rupiah(row.hpp)}</td><td>${rupiah(row.opex)}</td><td>${rupiah(row.adSpend)}</td><td class="${row.netProfit >= 0 ? 'profit-pos' : 'profit-neg'}">${rupiah(row.netProfit)}</td></tr>`).join('')
    : '<tr><td colspan="9" class="empty-state">Belum ada transaksi pada periode ini.</td></tr>';
}

function renderAds() {
  const fin = state.finance || {};
  $('#ads-spend-total').textContent = rupiah(fin.adSpend);
  $('#ads-gmv-total').textContent = rupiah(fin.adGmv);
  $('#ads-roas').textContent = `${fin.roas || 0}x`;
  $('#ads-bep-roas').textContent = `BEP ROAS: ${fin.bepRoas || 0}x`;
  $('#ads-acos').textContent = `${fin.acos || 0}%`;
  const badge = $('#ads-health-badge');
  badge.textContent = fin.adsStatus || 'Belum ada iklan';
  badge.className = fin.adsStatus?.startsWith('Boncos') ? 'profit-neg' : (fin.adsStatus === 'Sehat' ? 'profit-pos' : '');

  const entries = (state.adsEntries || []).slice(0, 30);
  $('#ads-table-body').innerHTML = entries.length
    ? entries.map((ad) => {
        const roas = ad.spend > 0 ? (ad.gmv / ad.spend).toFixed(2) : '0';
        const acos = ad.gmv > 0 ? ((ad.spend / ad.gmv) * 100).toFixed(1) : '0';
        return `<tr><td>${escapeHtml(ad.date)}</td><td>${rupiah(ad.spend)}</td><td>${rupiah(ad.gmv)}</td><td>${roas}x</td><td>${acos}%</td></tr>`;
      }).join('')
    : '<tr><td colspan="5" class="empty-state">Belum ada data iklan tersimpan.</td></tr>';
}

function renderOrders() {
  const isOwner = state.role === 'owner';
  const s = state.orderSummary || {};
  $('#order-status-badges').innerHTML = [
    `Semua: ${format(s.all)}`,
    `Belum Bayar: ${format(s.unpaid)}`,
    `Perlu Dikirim: ${format(s.toShip)}`,
    `Dikirim: ${format(s.shipped)}`,
    `Selesai: ${format(s.completed)}`,
    `Batal: ${format(s.cancelled)}`,
    `Retur: ${format(s.toReturn)}`,
  ].map((label) => `<span class="order-badge">${label}</span>`).join('');

  const q = (state.orderSearch || '').trim().toLowerCase();
  const statusFilter = state.orderStatusFilter || '';
  const list = (state.orders || []).filter((o) => {
    if (q && !String(o.orderSn || '').toLowerCase().includes(q)) return false;
    if (statusFilter === 'READY_TO_SHIP') return ['READY_TO_SHIP', 'PROCESSED', 'RETRY_SHIP'].includes(o.status);
    if (statusFilter === 'SHIPPED') return ['SHIPPED', 'TO_CONFIRM_RECEIVE'].includes(o.status);
    if (statusFilter === 'CANCELLED') return ['CANCELLED', 'IN_CANCEL'].includes(o.status);
    if (statusFilter) return o.status === statusFilter;
    return true;
  });
  $('#orders-table-body').innerHTML = list.length
    ? list.map((o) => {
        const dueLabel = o.shipByDate ? new Date(o.shipByDate * 1000).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
        const dueCls = o.isUrgentShip ? 'profit-neg' : '';
        const canShip = o.status === 'READY_TO_SHIP';
        const canTrack = ['PROCESSED', 'SHIPPED', 'TO_CONFIRM_RECEIVE', 'COMPLETED'].includes(o.status);
        const actions = [
          canShip ? `<button type="button" class="link-button" data-ship-order="${escapeHtml(o.orderSn)}" data-shop-id="${escapeHtml(o.shopId || '')}">Atur Kirim</button>` : '',
          canTrack ? `<button type="button" class="link-button" data-track-order="${escapeHtml(o.orderSn)}" data-shop-id="${escapeHtml(o.shopId || '')}">Resi</button>` : '',
        ].filter(Boolean).join(' · ') || '—';
        return `<tr><td><strong>${escapeHtml(o.orderSn)}</strong><small>${escapeHtml(o.shopName || '')}</small></td><td>${escapeHtml(o.status)}</td><td class="${dueCls}">${escapeHtml(dueLabel)}${o.isUrgentShip ? ' (!)' : ''}</td><td>${format(o.itemCount)}</td><td>${rupiah(o.totalAmount)}</td>${isOwner ? `<td>${rupiah(o.escrowAmount)}</td><td>${rupiah(o.fees)}</td><td>${rupiah(o.hpp)}</td>` : ''}<td>${actions}</td></tr>`;
      }).join('')
    : '<tr><td colspan="9" class="empty-state">Belum ada pesanan yang cocok.</td></tr>';
  document.querySelectorAll('[data-ship-order]').forEach((btn) => btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = 'Memproses...';
    const res = await fetch(`/api/orders/${encodeURIComponent(btn.dataset.shipOrder)}/ship`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ shopId: btn.dataset.shopId }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      btn.textContent = 'Terkirim';
      if (state.connected) await loadShopData({ refresh: true });
    } else {
      btn.textContent = data.error || 'Gagal';
      btn.disabled = false;
    }
  }));
  document.querySelectorAll('[data-track-order]').forEach((btn) => btn.addEventListener('click', async () => {
    const q = btn.dataset.shopId ? `?shopId=${encodeURIComponent(btn.dataset.shopId)}` : '';
    const res = await fetch(`/api/orders/${encodeURIComponent(btn.dataset.trackOrder)}/tracking${q}`);
    const data = await res.json().catch(() => ({}));
    btn.textContent = res.ok ? (data.trackingNumber || 'Belum terbit') : 'Gagal';
  }));
}

function renderShopSelect() {
  const select = $('#shop-select');
  if (!state.shops.length) {
    select.innerHTML = '<option value="">Mode demo</option>';
    return;
  }
  const options = state.shops.map((shop) => `<option value="${escapeHtml(shop.shopId)}">${escapeHtml(shop.shopName)} (${escapeHtml(shop.shopId)})</option>`);
  if (state.shops.length > 1) {
    options.unshift('<option value="all">Semua Toko (Gabungan)</option>');
  }
  select.innerHTML = options.join('');
  select.value = state.activeShopId || state.shops[0].shopId;
}

function renderTitleSuggestions() {
  const product = state.products.find((item) => item.id === state.selectedProduct);
  if (!product) return;
  const suggestions = recommendTitles({ ...product, keywords: state.keywords });
  $('#title-product').textContent = product.name;
  $('#title-suggestions').innerHTML = suggestions.length ? suggestions.map((item) => `
    <div class="title-suggestion"><div><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.reason)}</span></div><em>${format(item.volume)} volume</em><button class="copy-button" data-title="${escapeHtml(item.title)}">Salin</button></div>
  `).join('') : '<p class="empty-state">Belum ada keyword relevan. Import CSV keyword untuk menghasilkan rekomendasi.</p>';
  document.querySelectorAll('[data-title]').forEach((button) => button.addEventListener('click', async () => {
    await navigator.clipboard?.writeText(button.dataset.title);
    button.textContent = 'Tersalin';
    setTimeout(() => { button.textContent = 'Salin'; }, 1200);
  }));
}

function renderKeywords() {
  $('#keyword-table-body').innerHTML = [...state.keywords].sort((a, b) => b.volume - a.volume).slice(0, 6).map((item, index) => `<tr><td><span class="rank">${index + 1}</span>${escapeHtml(item.keyword)}</td><td>${format(item.volume)}</td><td><span class="keyword-bar"><i style="width:${Math.min(100, item.volume / 180)}%"></i></span></td></tr>`).join('');
}

function renderOperations() {
  const alerts = inventoryAlerts(state.products);
  $('#alert-count').textContent = alerts.length;
  $('#alerts-list').innerHTML = alerts.length ? alerts.map((alert) => `<li><span class="alert-dot alert-${alert.severity.toLowerCase()}"></span><div><strong>${escapeHtml(alert.productName)}</strong><small>${escapeHtml(alert.type)} · perlu ditindaklanjuti</small></div><span class="mini-status">${escapeHtml(alert.severity)}</span></li>`).join('') : '<li class="empty-state">Tidak ada peringatan stok.</li>';

  const campaigns = recommendCampaigns(state.products);
  $('#campaign-count').textContent = campaigns.length;
  $('#campaign-list').innerHTML = campaigns.length ? campaigns.map((campaign) => `<li><div><strong>${escapeHtml(campaign.productName)}</strong><small>${escapeHtml(campaign.reason)}</small></div><span class="budget">Rp${format(campaign.suggestedBudget)}</span></li>`).join('') : '<li class="empty-state">Belum ada produk yang memenuhi kriteria kampanye.</li>';

  const trendRows = state.products.map((product) => ({ ...product, trend: trendLabel(product.orders7d, product.ordersPrevious7d) }));
  $('#trend-table-body').innerHTML = trendRows.map((product) => `<tr><td><strong>${escapeHtml(product.name)}</strong></td><td>${product.orders7d}</td><td>${product.ordersPrevious7d}</td><td><span class="trend trend-${product.trend.toLowerCase()}">${escapeHtml(product.trend)}</span></td></tr>`).join('');
}

async function loadHppAndAds() {
  if (state.role !== 'owner') return;
  const [hppRes, adsRes, opexRes] = await Promise.all([fetch('/api/hpp'), fetch('/api/ads'), fetch('/api/opex')]);
  if (hppRes.ok) state.hppMap = (await hppRes.json()).items || {};
  if (adsRes.ok) state.adsEntries = (await adsRes.json()).entries || [];
  if (opexRes.ok) {
    state.opex = await opexRes.json();
    $('#opex-daily').value = state.opex.dailyFixedCost || '';
    $('#opex-packing').value = state.opex.packingPerOrder || '';
  }
}

async function loadShopData({ refresh = false } = {}) {
  const params = new URLSearchParams();
  if (state.activeShopId) params.set('shopId', state.activeShopId);
  if (state.from && state.to) {
    params.set('from', state.from);
    params.set('to', state.to);
  } else {
    params.set('days', String(state.days || 7));
  }
  if (refresh) params.set('refresh', '1');

  const response = await fetch(`/api/shop/overview?${params}`);
  if (response.status === 401) {
    showLogin('Sesi berakhir. Masuk kembali untuk melihat data toko.');
    throw new Error('Sesi berakhir.');
  }
  if (!response.ok) throw new Error((await response.json()).error || 'Gagal memuat data Shopee.');
  const payload = await response.json();
  if (payload.products?.length) {
    state.products = payload.products;
    state.selectedProduct = state.products[0].id;
  } else {
    state.products = [];
  }
  state.finance = payload.finance || state.finance;
  state.dailyTrend = payload.dailyTrend || [];
  state.orderSummary = payload.orderSummary || state.orderSummary;
  state.orders = payload.orders || [];
  state.connected = true;
  render();
  const periodLabel = payload.period ? ` (${payload.period.from} s/d ${payload.period.to})` : '';
  $('#finance-period-note').textContent = `Periode${periodLabel}`;
  $('#data-source').textContent = `Data Shopee diperbarui ${new Date(payload.fetchedAt).toLocaleString('id-ID')}.`;
}

async function loadConnectionStatus() {
  try {
    const response = await fetch('/api/status');
    if (response.status === 401) return showLogin('Sesi berakhir. Masuk kembali untuk melihat data toko.');
    if (!response.ok) return;
    const status = await response.json();
    state.connected = status.connected;
    state.shops = status.shops || [];
    state.activeShopId = status.activeShopId || status.shopId || '';
    state.role = status.role || 'owner';
    document.body.classList.toggle('role-staff', state.role !== 'owner');
    renderShopSelect();
    $('#connect-button').textContent = status.connected ? '+ Tambah toko' : 'Hubungkan Shopee';
    $('.sidebar-footer strong').textContent = status.connected ? `${state.shops.length} toko terhubung` : 'Mode demo';
    $('.sidebar-footer small').textContent = status.connected ? (state.activeShopId === 'all' ? 'Mode gabungan' : `Shop ID ${state.activeShopId}`) : 'Siap dihubungkan ke API';
    await loadHppAndAds();
    if (status.connected) {
      try {
        await loadShopData();
      } catch (error) {
        $('#data-source').textContent = `Gagal memuat data Shopee: ${error.message}`;
      }
    } else {
      render();
    }
  } catch { /* static file preview tetap memakai data demo */ }
}

function render() {
  renderStats();
  renderFinance();
  renderAds();
  renderOrders();
  renderRecommendations();
  renderProductTable();
  renderKeywords();
  renderOperations();
  renderTitleSuggestions();
}

$('#keyword-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const imported = parseKeywordCsv(await file.text());
  if (imported.length) {
    state.keywords = imported;
    state.products = state.products.map((product) => ({ ...product, keywords: imported }));
    render();
    $('#import-status').textContent = `${imported.length} keyword berhasil diimpor.`;
  } else {
    $('#import-status').textContent = 'CSV tidak memiliki baris keyword yang valid.';
  }
});

$('#refresh-button').addEventListener('click', () => {
  if (!state.connected) return;
  loadShopData({ refresh: true }).then(() => {
    $('#refresh-button').textContent = 'Diperbarui';
    setTimeout(() => { $('#refresh-button').textContent = 'Perbarui analisis'; }, 1200);
  }).catch((error) => { $('#data-source').textContent = error.message; });
});

$('#shop-select').addEventListener('change', async (event) => {
  const shopId = event.target.value;
  if (!shopId) return;
  state.activeShopId = shopId;
  await fetch('/api/shops/select', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ shopId }),
  });
  $('.sidebar-footer small').textContent = shopId === 'all' ? 'Mode gabungan' : `Shop ID ${shopId}`;
  await loadShopData();
});

document.querySelectorAll('.period-chips .chip').forEach((chip) => {
  chip.addEventListener('click', async () => {
    document.querySelectorAll('.period-chips .chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    state.days = Number(chip.dataset.days || 7);
    state.from = '';
    state.to = '';
    if (state.connected) await loadShopData();
  });
});

$('#apply-date-button').addEventListener('click', async () => {
  const from = $('#date-from').value;
  const to = $('#date-to').value;
  if (!from || !to) return;
  document.querySelectorAll('.period-chips .chip').forEach((c) => c.classList.remove('active'));
  state.from = from;
  state.to = to;
  if (state.connected) await loadShopData();
});

$('#save-hpp-button').addEventListener('click', async () => {
  const items = {};
  document.querySelectorAll('[data-hpp-id]').forEach((input) => {
    const val = Number(input.value);
    if (input.value !== '' && Number.isFinite(val) && val >= 0) {
      items[input.dataset.hppId] = Math.round(val);
    }
  });
  const response = await fetch('/api/hpp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ items }),
  });
  if (response.ok) {
    state.hppMap = (await response.json()).items || {};
    $('#hpp-status').textContent = 'HPP tersimpan.';
    if (state.connected) await loadShopData({ refresh: true });
  }
});

$('#hpp-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const lines = (await file.text()).split(/\r?\n/).slice(1);
  const items = {};
  for (const line of lines) {
    const [id, cost] = line.split(',').map((part) => part?.trim());
    const num = Number(cost);
    if (id && Number.isFinite(num) && num >= 0) items[id] = Math.round(num);
  }
  const response = await fetch('/api/hpp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ items }),
  });
  if (response.ok) {
    state.hppMap = (await response.json()).items || {};
    $('#hpp-status').textContent = `${Object.keys(items).length} HPP diimpor.`;
    if (state.connected) await loadShopData({ refresh: true });
  }
});

$('#ads-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const entry = {
    shopId: state.activeShopId || 'all',
    date: $('#ads-date').value,
    spend: Number($('#ads-spend').value || 0),
    gmv: Number($('#ads-gmv').value || 0),
  };
  const response = await fetch('/api/ads', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(entry),
  });
  if (response.ok) {
    state.adsEntries = (await response.json()).entries || [];
    $('#ads-form').reset();
    $('#ads-status').textContent = `Data iklan ${entry.date} tersimpan.`;
    if (state.connected) await loadShopData({ refresh: true });
    else renderAds();
  }
});

$('#ads-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const lines = (await file.text()).split(/\r?\n/).slice(1);
  const entries = [];
  for (const line of lines) {
    const [date, spend, gmv] = line.split(',').map((part) => part?.trim());
    if (/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
      entries.push({ shopId: state.activeShopId || 'all', date, spend: Number(spend || 0), gmv: Number(gmv || 0) });
    }
  }
  const response = await fetch('/api/ads', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ entries }),
  });
  if (response.ok) {
    state.adsEntries = (await response.json()).entries || [];
    $('#ads-status').textContent = `${entries.length} baris iklan diimpor.`;
    if (state.connected) await loadShopData({ refresh: true });
    else renderAds();
  }
});

function downloadCsv(filename, headers, rows) {
  const escapeCsv = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(escapeCsv).join(','), ...rows.map((row) => row.map(escapeCsv).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

$('#export-finance-button').addEventListener('click', () => {
  const rows = (state.dailyTrend || []).map((r) => [r.date, r.orders, r.grossRevenue, r.escrowTotal, r.fees, r.hpp, r.opex || 0, r.adSpend, r.netProfit]);
  downloadCsv('keuangan-shopee.csv', ['Tanggal', 'Order', 'Omzet Kotor', 'Escrow Bersih', 'Potongan Shopee', 'HPP', 'Biaya Operasional', 'Biaya Iklan', 'Laba Bersih'], rows);
});

$('#export-products-button').addEventListener('click', () => {
  const rows = (state.products || []).map((p) => [p.id, p.sku || '', p.name, p.stock, p.posStock ?? '', p.orders7d, p.revenue || 0, p.hppUnit || 0, p.estProfit || 0, p.marginPct || 0]);
  downloadCsv('laba-produk-shopee.csv', ['Item ID', 'SKU', 'Nama Produk', 'Stok Shopee', 'Stok POS', 'Terjual', 'Omzet', 'HPP Satuan', 'Est Laba', 'Margin %'], rows);
});

$('#product-search').addEventListener('input', (event) => {
  state.productSearch = event.target.value;
  renderProductTable();
});
$('#product-filter').addEventListener('change', (event) => {
  state.productFilter = event.target.value;
  renderProductTable();
});
$('#order-search').addEventListener('input', (event) => {
  state.orderSearch = event.target.value;
  renderOrders();
});
$('#order-status-filter').addEventListener('change', (event) => {
  state.orderStatusFilter = event.target.value;
  renderOrders();
});

$('#opex-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const payload = {
    dailyFixedCost: Number($('#opex-daily').value || 0),
    packingPerOrder: Number($('#opex-packing').value || 0),
  };
  const res = await fetch('/api/opex', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (res.ok) {
    state.opex = await res.json();
    $('#opex-status').textContent = 'Biaya operasional tersimpan.';
    if (state.connected) await loadShopData({ refresh: true });
  }
});

$('#sync-ads-button').addEventListener('click', async () => {
  const button = $('#sync-ads-button');
  button.disabled = true;
  $('#ads-status').textContent = 'Mengambil data dari Shopee Ads API...';
  try {
    const res = await fetch('/api/ads/sync', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      $('#ads-status').textContent = data.error || 'Gagal menarik data Shopee Ads.';
      return;
    }
    state.adsEntries = data.entries || [];
    $('#ads-status').textContent = `${data.synced || 0} hari iklan disinkronkan dari Shopee Ads.`;
    if (state.connected) await loadShopData({ refresh: true });
    else renderAds();
  } finally {
    button.disabled = false;
  }
});

$('#detail-modal-close').addEventListener('click', () => { $('#product-detail-modal').hidden = true; });
$('#product-detail-modal').addEventListener('click', (e) => { if (e.target === $('#product-detail-modal')) $('#product-detail-modal').hidden = true; });

function renderUsersTable(users) {
  $('#users-table-body').innerHTML = users.map((u) => `<tr><td><strong>${escapeHtml(u.username)}</strong>${u.primary ? '<small>Akun utama</small>' : ''}</td><td>${escapeHtml(u.role)}</td><td>${u.primary ? '—' : `<button type="button" class="link-button" data-del-user="${escapeHtml(u.username)}">Hapus</button>`}</td></tr>`).join('');
  document.querySelectorAll('[data-del-user]').forEach((btn) => btn.addEventListener('click', async () => {
    const res = await fetch(`/api/users/${encodeURIComponent(btn.dataset.delUser)}`, { method: 'DELETE' });
    if (res.ok) renderUsersTable((await res.json()).users || []);
  }));
}

$('#users-button').addEventListener('click', async () => {
  $('#users-feedback').hidden = true;
  $('#users-modal').hidden = false;
  const res = await fetch('/api/users');
  if (res.ok) renderUsersTable((await res.json()).users || []);
});
$('#users-modal-close').addEventListener('click', () => { $('#users-modal').hidden = true; });
$('#users-modal').addEventListener('click', (e) => { if (e.target === $('#users-modal')) $('#users-modal').hidden = true; });
$('#users-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const feedback = $('#users-feedback');
  feedback.hidden = true;
  feedback.classList.remove('login-success');
  const res = await fetch('/api/users', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      username: $('#new-user-name').value.trim(),
      password: $('#new-user-pass').value,
      role: $('#new-user-role').value,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    feedback.textContent = data.error || 'Gagal menambah pengguna.';
    feedback.hidden = false;
    return;
  }
  $('#users-form').reset();
  renderUsersTable(data.users || []);
  feedback.textContent = 'Pengguna tersimpan.';
  feedback.classList.add('login-success');
  feedback.hidden = false;
});

$('#notify-button').addEventListener('click', async () => {
  const feedback = $('#notify-feedback');
  feedback.hidden = true;
  feedback.classList.remove('login-success');
  $('#notify-modal').hidden = false;
  const res = await fetch('/api/notifications');
  if (res.ok) {
    const cfg = await res.json();
    $('#notify-enabled').checked = Boolean(cfg.enabled);
    $('#notify-chat-id').value = cfg.telegramChatId || '';
    $('#notify-hour').value = cfg.dailyHourWib ?? 21;
    $('#notify-token').placeholder = cfg.hasToken ? 'Sudah tersimpan (isi untuk mengganti)' : '123456:ABC-DEF...';
  }
});
$('#notify-modal-close').addEventListener('click', () => { $('#notify-modal').hidden = true; });
$('#notify-modal').addEventListener('click', (e) => { if (e.target === $('#notify-modal')) $('#notify-modal').hidden = true; });
$('#notify-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const feedback = $('#notify-feedback');
  feedback.hidden = true;
  feedback.classList.remove('login-success');
  const res = await fetch('/api/notifications', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      enabled: $('#notify-enabled').checked,
      telegramBotToken: $('#notify-token').value.trim(),
      telegramChatId: $('#notify-chat-id').value.trim(),
      dailyHourWib: Number($('#notify-hour').value || 21),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    feedback.textContent = data.error || 'Gagal menyimpan notifikasi.';
    feedback.hidden = false;
    return;
  }
  $('#notify-token').value = '';
  feedback.textContent = 'Pengaturan notifikasi tersimpan.';
  feedback.classList.add('login-success');
  feedback.hidden = false;
});
$('#notify-test-button').addEventListener('click', async () => {
  const feedback = $('#notify-feedback');
  feedback.hidden = true;
  feedback.classList.remove('login-success');
  const res = await fetch('/api/notifications/test', { method: 'POST' });
  const data = await res.json().catch(() => ({}));
  feedback.textContent = res.ok ? 'Laporan tes terkirim ke Telegram.' : (data.error || 'Gagal mengirim tes.');
  if (res.ok) feedback.classList.add('login-success');
  feedback.hidden = false;
});

function openPosModal() {
  const feedback = $('#pos-sync-feedback');
  feedback.hidden = true;
  feedback.classList.remove('login-success');
  $('#pos-sync-modal').hidden = false;
  $('#pos-email').focus();
}

function closePosModal() {
  $('#pos-sync-modal').hidden = true;
  $('#pos-password').value = '';
}

$('#pos-sync-button').addEventListener('click', openPosModal);
$('#pos-modal-close').addEventListener('click', closePosModal);
$('#pos-cancel-button').addEventListener('click', closePosModal);
$('#pos-sync-modal').addEventListener('click', (event) => {
  if (event.target === $('#pos-sync-modal')) closePosModal();
});

$('#pos-sync-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const feedback = $('#pos-sync-feedback');
  const button = $('#pos-save-button');
  feedback.hidden = true;
  feedback.classList.remove('login-success');
  button.disabled = true;
  try {
    const response = await fetch('/api/pos/sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        posUrl: $('#pos-url').value.trim(),
        email: $('#pos-email').value.trim(),
        password: $('#pos-password').value,
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      feedback.textContent = payload.error || 'Sinkronisasi POS gagal.';
      feedback.hidden = false;
      return;
    }
    feedback.textContent = `Sinkron berhasil: ${payload.syncedProducts} produk POS, ${payload.hppUpdated} HPP diperbarui.`;
    feedback.classList.add('login-success');
    feedback.hidden = false;
    await loadHppAndAds();
    if (state.connected) await loadShopData({ refresh: true });
    setTimeout(closePosModal, 1200);
  } catch {
    feedback.textContent = 'Tidak dapat menghubungi server. Coba lagi.';
    feedback.hidden = false;
  } finally {
    button.disabled = false;
  }
});

const VIEW_META = {
  overview: { title: 'Ringkasan Toko', subtitle: 'Pantau performa, laba bersih, stok, dan prioritas tindakan toko Anda.' },
  finance: { title: 'Keuangan & Laba', subtitle: 'Omzet kotor, potongan escrow Shopee, HPP, biaya iklan, dan laba bersih.' },
  ads: { title: 'Iklan & ROAS', subtitle: 'Pantau biaya iklan, GMV, ROAS, BEP ROAS, dan ACOS.' },
  orders: { title: 'Pesanan & Retur', subtitle: 'Status pesanan, pencairan escrow, dan pemantauan pembatalan/retur.' },
  products: { title: 'Produk & HPP', subtitle: 'Kelola harga modal (HPP), stok Shopee vs POS, dan estimasi laba per produk.' },
  titles: { title: 'Judul & Keyword', subtitle: 'Import keyword pencarian dan optimalkan judul produk.' },
};

function setActiveView(view) {
  const target = VIEW_META[view] ? view : 'overview';
  document.querySelectorAll('.sidebar .nav-item[data-view]').forEach((link) => {
    link.classList.toggle('active', link.dataset.view === target);
  });
  document.querySelectorAll('[data-views]').forEach((section) => {
    const allowed = (section.dataset.views || '').split(/\s+/).filter(Boolean);
    section.hidden = !allowed.includes(target);
  });
  $('#page-title').textContent = VIEW_META[target].title;
  $('#page-subtitle').textContent = VIEW_META[target].subtitle;
}

document.querySelectorAll('.sidebar .nav-item[data-view]').forEach((link) => {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    setActiveView(link.dataset.view);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
});

setActiveView('overview');

$('#connect-button').addEventListener('click', () => { window.location.href = '/api/auth/start'; });

function showLogin(message = '') {
  state.products = structuredClone(products);
  state.keywords = [...keywordData];
  state.selectedProduct = products[0].id;
  state.connected = false;
  render();
  $('#dashboard-shell').hidden = true;
  $('#login-screen').hidden = false;
  $('#login-error').textContent = message;
  $('#login-error').hidden = !message;
}

function showDashboard() {
  $('#login-screen').hidden = true;
  $('#dashboard-shell').hidden = false;
  render();
}

$('#login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = $('#login-button');
  const error = $('#login-error');
  const username = $('#dashboard-username').value.trim();
  const password = $('#dashboard-password').value;
  button.disabled = true;
  error.hidden = true;
  try {
    const response = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      error.textContent = payload.error || 'Login gagal. Coba lagi.';
      error.hidden = false;
      return;
    }
    $('#dashboard-password').value = '';
    showDashboard();
    await loadConnectionStatus();
  } catch {
    error.textContent = 'Tidak dapat menghubungi server. Coba lagi.';
    error.hidden = false;
  } finally {
    button.disabled = false;
  }
});

$('#logout-button').addEventListener('click', async () => {
  const button = $('#logout-button');
  button.disabled = true;
  try {
    const response = await fetch('/api/auth/logout', { method: 'POST' });
    if (!response.ok) throw new Error('logout failed');
    $('#login-form').reset();
    showLogin();
  } catch {
    $('#data-source').textContent = 'Gagal keluar. Periksa koneksi lalu coba lagi.';
  } finally {
    button.disabled = false;
  }
});

function openPasswordModal() {
  $('#password-form').reset();
  const feedback = $('#password-feedback');
  feedback.hidden = true;
  feedback.classList.remove('login-success');
  $('#password-modal').hidden = false;
  $('#current-password').focus();
}

function closePasswordModal() {
  $('#password-modal').hidden = true;
  $('#password-form').reset();
}

$('#change-password-button').addEventListener('click', openPasswordModal);
$('#password-modal-close').addEventListener('click', closePasswordModal);
$('#password-cancel-button').addEventListener('click', closePasswordModal);
$('#password-modal').addEventListener('click', (event) => {
  if (event.target === $('#password-modal')) closePasswordModal();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !$('#password-modal').hidden) closePasswordModal();
});

$('#password-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const currentPassword = $('#current-password').value;
  const newPassword = $('#new-password').value;
  const confirmPassword = $('#confirm-password').value;
  const feedback = $('#password-feedback');
  const saveButton = $('#password-save-button');
  feedback.classList.remove('login-success');
  feedback.hidden = true;

  if (newPassword !== confirmPassword) {
    feedback.textContent = 'Konfirmasi password baru tidak cocok.';
    feedback.hidden = false;
    return;
  }

  saveButton.disabled = true;
  try {
    const response = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const payload = await response.json().catch(() => ({}));
    if (response.status === 401 && !payload.error?.includes('Password saat ini')) {
      closePasswordModal();
      showLogin('Sesi berakhir. Masuk kembali.');
      return;
    }
    if (!response.ok) {
      feedback.textContent = payload.error || 'Gagal mengubah password.';
      feedback.hidden = false;
      return;
    }
    $('#password-form').reset();
    feedback.textContent = 'Password berhasil diperbarui.';
    feedback.classList.add('login-success');
    feedback.hidden = false;
    setTimeout(closePasswordModal, 1000);
  } catch {
    feedback.textContent = 'Tidak dapat menghubungi server. Coba lagi.';
    feedback.hidden = false;
  } finally {
    saveButton.disabled = false;
  }
});

async function initialize() {
  $('#current-date').textContent = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date()).toLocaleUpperCase('id-ID');
  try {
    const response = await fetch('/api/session');
    if (!response.ok) throw new Error('session unavailable');
    const session = await response.json();
    if (!session.authenticated) return showLogin();
    showDashboard();
    await loadConnectionStatus();
  } catch {
    showLogin('Tidak dapat memeriksa sesi. Coba masuk kembali.');
  }
}

initialize();
