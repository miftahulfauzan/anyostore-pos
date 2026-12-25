import { buildRecommendations, buildStoreAudit, recommendTitles, parseKeywordCsv, trendLabel, inventoryAlerts, recommendCampaigns } from './recommendations.js';
import { uiConfirm, uiPrompt, uiForm, toast, decorateTables } from './ui.js';

const PERIOD_STORAGE_KEY = 'shopee_dashboard_period';
const VIEW_STORAGE_KEY = 'shopee_dashboard_view';


const state = {
  products: [],
  keywords: [],
  selectedProduct: '',
  connected: false,
  shopeeLoaded: false,
  shops: [],
  activeShopId: '',
  days: 7,
  from: '',
  to: '',
  finance: { grossRevenue: 0, escrowTotal: 0, escrowMissingCount: 0, totalFees: 0, totalHpp: 0, adSpend: 0, adGmv: 0, roas: 0, acos: 0, netProfit: 0, netMarginPct: 0 },
  audit: null,
  dailyTrend: [],
  orderSummary: { all: 0, unpaid: 0, toShip: 0, shipped: 0, completed: 0, cancelled: 0, toReturn: 0 },
  orders: [],
  hppMap: {},
  adsEntries: [],
  affiliateEntries: [],
  videoEntries: [],
  opex: { dailyFixedCost: 0, packingPerOrder: 0 },
  role: 'owner',
  productSearch: '',
  productFilter: '',
  orderSearch: '',
  orderStatusFilter: '',
  chatConversations: [],
  chatFilter: 'unread',
  chatSelected: null,
  chatMessages: [],
  chatInboxLoaded: false,
  followupHistory: [],
  quickReplies: [],
  adsCampaigns: [],
  adsEditHistory: {},
  adsCampaignsLoaded: false,
  adsInsightsLoaded: false,
  productHealthLoaded: false,
  productHealthRows: null,
  activeSubtab: { ads: 'ads-overview', products: 'products-list' },
  health: null,
  healthLoaded: false,
  returnsLoaded: false,
  faqState: { rules: [], lastRunAt: 0 },
  followupTemplates: { attempt1: '', attempt2: '' },
  unreadChatCount: 0,
  unreadConversations: [],
  chatSearch: '',
  productSnapshots: [],
  weeklyReport: null,
  adsCampaignPayload: null,
  tasks: [],
  promoData: [],
  promoTab: 'discount',
  promoLoaded: false,
  boostConfig: { enabled: false, itemIds: [], lastRunAt: 0, lastResult: null },
  boostBoosted: [],
  returnList: [],
  reviewItems: [],
  reviewProductName: '',
  auditItems: [],
};

const DEFAULT_QUICK_REPLIES = [
  { label: 'Sapaan', category: 'Umum', text: 'Halo Kak, terima kasih sudah menghubungi Anyostore. Ada yang bisa kami bantu?' },
  { label: 'Cek stok', category: 'Produk', text: 'Halo Kak, stok produk ready ya. Silakan langsung checkout sebelum kehabisan.' },
  { label: 'Ukuran', category: 'Produk', text: 'Halo Kak, ukuran dan lingkar dada ada di deskripsi produk. Kalau masih ragu, boleh kirim tinggi dan berat badan untuk kami rekomendasikan.' },
  { label: 'Estimasi kirim', category: 'Pengiriman', text: 'Pesanan akan kami proses dan kirim hari ini juga ya Kak, maksimal 1x24 jam kerja.' },
  { label: 'Terima kasih', category: 'Umum', text: 'Terima kasih sudah belanja di Anyostore, Kak. Semoga puas dengan produknya!' },
];
const QUICK_REPLY_STORAGE_KEY = 'shopee_quick_replies';
const THEME_STORAGE_KEY = 'shopee_dashboard_theme';

const format = (value) => Number(value || 0).toLocaleString('id-ID');
const rupiah = (value) => `Rp${format(Math.round(Number(value || 0)))}`;
const $ = (selector) => document.querySelector(selector);
const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character]);

const loadingSources = new Map();
let loadingError = '';
let loadingHideTimer = null;

function setDataLoadingControlsDisabled(disabled) {
  // Kontrol filter tetap aktif saat data dimuat; overlay redup sudah dihapus.
  const refresh = $('#refresh-button');
  if (refresh && disabled && !refresh.textContent.includes('Memperbarui')) refresh.setAttribute('aria-busy', 'true');
  if (refresh && !disabled) refresh.removeAttribute('aria-busy');
}

function showTableSkeleton(selector, cols, rows = 4) {
  const body = typeof selector === 'string' ? $(selector) : selector;
  if (!body) return;
  body.innerHTML = Array.from({ length: rows }, () => `<tr class="skeleton-row"><td colspan="${cols}"><span class="skeleton-bar"></span></td></tr>`).join('');
}

function showInitialSkeletons() {
  if (state.shopeeLoaded) return;
  showTableSkeleton('#orders-table-body', 9, 4);
  showTableSkeleton('#product-table-body', 8, 4);
  showTableSkeleton('#daily-finance-body', 9, 4);
}

function renderDataLoadingState() {
  const container = $('#data-loading');
  const text = $('#data-loading-text');
  if (!container || !text) return;
  clearTimeout(loadingHideTimer);
  if (loadingSources.size > 0) {
    const messages = [...loadingSources.values()].filter(Boolean);
    container.hidden = false;
    container.dataset.state = 'loading';
    text.textContent = messages[0] || 'Memuat data...';
    document.body.classList.add('data-loading');
    setDataLoadingControlsDisabled(true);
    return;
  }
  document.body.classList.remove('data-loading');
  setDataLoadingControlsDisabled(false);
  container.hidden = false;
  if (loadingError) {
    container.dataset.state = 'error';
    text.textContent = `Gagal memuat: ${loadingError}`;
    toast(`Gagal memuat: ${loadingError}`, 'error', { duration: 4200 });
    loadingHideTimer = setTimeout(() => { container.hidden = true; }, 6000);
  } else {
    container.dataset.state = 'done';
    const time = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });
    text.textContent = `Selesai, data diperbarui ${time}`;
    loadingHideTimer = setTimeout(() => { container.hidden = true; }, 1800);
  }
  loadingError = '';
}

function setLoadingSource(source, busy, { message = '', error = '' } = {}) {
  if (busy) {
    loadingSources.set(source, message || 'Memuat data...');
    if (loadingSources.size === 1) loadingError = '';
    renderDataLoadingState();
    return;
  }
  const wasBusy = loadingSources.has(source);
  loadingSources.delete(source);
  if (error) loadingError = error;
  if (wasBusy) renderDataLoadingState();
}

window.addEventListener('pos-loading-state', (event) => {
  const detail = event.detail || {};
  if (!detail.source) return;
  setLoadingSource(detail.source, Boolean(detail.busy), { message: detail.message || '', error: detail.error || '' });
});

function waitForOmnichannelCycle() {
  return new Promise((resolve) => {
    let sawBusy = false;
    let finished = false;
    let noStartTimer = null;
    const finish = () => {
      if (finished) return;
      finished = true;
      window.removeEventListener('pos-loading-state', onState);
      clearTimeout(fallbackTimer);
      clearTimeout(noStartTimer);
      resolve();
    };
    const onState = (event) => {
      const detail = event.detail || {};
      if (detail.source !== 'omnichannel') return;
      if (detail.busy) {
        sawBusy = true;
        clearTimeout(noStartTimer);
      } else if (sawBusy) {
        finish();
      }
    };
    const fallbackTimer = setTimeout(finish, 8000);
    noStartTimer = setTimeout(() => { if (!sawBusy) finish(); }, 600);
    window.addEventListener('pos-loading-state', onState);
  });
}

async function reloadForPeriodChange() {
  const omniCycle = state.currentView === 'omnichannel' ? waitForOmnichannelCycle() : null;
  setLoadingSource('period', true, { message: 'Memuat data periode...' });
  let errorMessage = '';
  try {
    window.dispatchEvent(new CustomEvent('pos-period-change'));
    if (state.connected) await loadShopData();
    if (omniCycle) await omniCycle;
    if (state.connected) {
      if (state.role === 'owner') {
        if (state.adsCampaignsLoaded || state.currentView === 'ads') { state.adsCampaignsLoaded = false; await loadAdsCampaigns().catch(() => {}); }
        if (state.currentView === 'health') { state.healthLoaded = false; state.returnsLoaded = false; await ensureHealthLoaded().catch(() => {}); }
      }
      if (state.currentView === 'tasks') renderTaskCenter();
    }
  } catch (error) {
    errorMessage = error.message || 'Gagal memuat data.';
  } finally {
    setLoadingSource('period', false, { error: errorMessage });
  }
}

function renderStats() {
  const totalOrders = state.products.reduce((sum, product) => sum + Number(product.orders7d || 0), 0);
  const previousOrders = state.products.reduce((sum, product) => sum + Number(product.ordersPrevious7d || 0), 0);
  const change = previousOrders ? Math.round(((totalOrders - previousOrders) / previousOrders) * 100) : null;
  $('#orders-value').textContent = format(totalOrders);
  $('#orders-change').textContent = change === null
    ? (state.shopeeLoaded ? 'Belum ada pembanding' : 'Belum ada data Shopee')
    : `${change}% vs minggu lalu`;
  $('#stock-value').textContent = state.products.filter((product) => product.stock <= 0).length;
  $('#keyword-value').textContent = format(state.keywords.reduce((sum, item) => sum + Number(item.volume || 0), 0));
  $('#product-value').textContent = state.products.length;
}

function renderRecommendations() {
  const recommendations = buildRecommendations(state.products).slice(0, 4);
  const listEl = $('#recommendation-list');
  if (!recommendations.length) {
    listEl.innerHTML = '<p class="empty-state">Belum ada rekomendasi. Data produk Shopee belum tersedia.</p>';
    return;
  }
  listEl.innerHTML = recommendations.map((item) => {
    const product = (state.products || []).find((p) => String(p.id) === String(item.productId));
    const shopUrl = product && /^\d+$/.test(String(product.id)) && product.shopId
      ? `https://shopee.co.id/product/${encodeURIComponent(product.shopId)}/${encodeURIComponent(product.id)}`
      : '';
    const stockLabel = state.role === 'owner' ? 'Edit stok & harga' : 'Lihat variasi';
    return `
    <article class="recommendation-row">
      <div class="priority priority-${item.priority.toLowerCase()}">${item.priority}</div>
      <div class="recommendation-copy">
        <strong>${escapeHtml(item.productName)}</strong>
        <span>${escapeHtml(item.reasons[0])}</span>
        <div class="recommendation-actions">
          ${product ? `<button type="button" class="link-button" data-rec-stock="${escapeHtml(product.id)}">${stockLabel}</button>` : ''}
          ${product ? `<button type="button" class="link-button" data-rec-title="${escapeHtml(product.id)}">Optimalkan judul</button>` : ''}
          ${shopUrl ? `<a class="link-button" href="${escapeHtml(shopUrl)}" target="_blank" rel="noopener">Lihat di Shopee</a>` : ''}
        </div>
      </div>
      <div class="score"><b>${item.value}</b><small>/100</small></div>
    </article>`;
  }).join('');
  listEl.querySelectorAll('[data-rec-stock]').forEach((button) => {
    button.addEventListener('click', () => {
      const product = state.products.find((p) => String(p.id) === button.dataset.recStock);
      if (product) openProductDetailModal(product);
    });
  });
  listEl.querySelectorAll('[data-rec-title]').forEach((button) => {
    button.addEventListener('click', () => {
      state.selectedProduct = button.dataset.recTitle;
      renderTitleSuggestions();
      setActiveView('titles');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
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
  const canEdit = state.role === 'owner';
  const models = modelsData.models || [];
  const modelsHtml = models.length
    ? `<table class="model-editor-table"><thead><tr><th>Variasi</th><th>SKU</th><th>Stok</th><th>Harga (Rp)</th>${canEdit ? '<th>Aksi</th>' : ''}</tr></thead><tbody>${models.map((m) => `<tr>
        <td>${escapeHtml(m.name)}</td>
        <td>${escapeHtml(m.sku || '-')}</td>
        <td>${canEdit ? `<input type="number" min="0" step="1" data-model-stock="${escapeHtml(m.modelId)}" value="${Number(m.stock || 0)}" aria-label="Stok ${escapeHtml(m.name)}" />` : format(m.stock)}</td>
        <td>${canEdit ? `<input type="number" min="0" step="100" data-model-price="${escapeHtml(m.modelId)}" value="${Number(m.price || 0)}" aria-label="Harga ${escapeHtml(m.name)}" />` : rupiah(m.price)}</td>
        ${canEdit ? `<td><button type="button" class="link-button" data-model-delete="${escapeHtml(m.modelId)}">Hapus</button></td>` : ''}
      </tr>`).join('')}</tbody></table>
      ${canEdit ? `<div class="model-editor-actions"><span id="model-editor-status" class="import-status"></span><button id="model-editor-save" type="button" class="button button-primary button-small">Simpan stok &amp; harga</button></div>` : ''}`
    : '<p class="empty-state">Tidak ada variasi (produk tanpa varian) atau toko belum terhubung.</p>';
  const commentsHtml = commentsData.comments?.length
    ? `<ul class="signal-list">${commentsData.comments.slice(0, 10).map((c) => `<li><div><strong>${escapeHtml(c.user)} · ★${c.rating}</strong><small>${escapeHtml(c.comment || '(Tanpa komentar)')}</small></div></li>`).join('')}</ul>`
    : '<p class="empty-state">Belum ada ulasan pembeli.</p>';
  $('#detail-modal-body').innerHTML = `<h3>Variasi (Warna / Ukuran)</h3><div class="table-wrap">${modelsHtml}</div><h3 style="margin-top:16px">Ulasan Terbaru</h3>${commentsHtml}`;
  document.querySelectorAll('[data-model-delete]').forEach((button) => {
    button.addEventListener('click', async () => {
      const modelId = Number(button.dataset.modelDelete);
      const okDelete = await uiConfirm({
        title: 'Hapus variasi?',
        message: 'Hapus variasi ini dari produk Shopee? Pastikan stoknya kosong/tidak dijual lagi.',
        confirmText: 'Hapus variasi',
        danger: true,
      });
      if (!okDelete) return;
      button.disabled = true;
      try {
        const res = await fetch('/api/products/model/delete', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ item_id: Number(product.id), model_id: modelId, shopId: product.shopId || (state.activeShopId !== 'all' ? state.activeShopId : '') }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Gagal menghapus variasi.');
        if (state.connected) await loadShopData({ refresh: true });
        await openProductDetailModal(product);
      } catch (error) {
        button.disabled = false;
        const statusEl = $('#model-editor-status');
        if (statusEl) statusEl.textContent = error.message || 'Gagal menghapus variasi.';
      }
    });
  });
  const saveBtn = $('#model-editor-save');
  if (saveBtn) {
    saveBtn.addEventListener('click', async () => {
      const statusEl = $('#model-editor-status');
      const stockList = [];
      const priceList = [];
      const changedStock = [];
      const changedPrice = [];
      document.querySelectorAll('[data-model-stock]').forEach((input) => {
        const modelId = Number(input.dataset.modelStock);
        const value = Math.max(0, Math.round(Number(input.value || 0)));
        const original = models.find((m) => String(m.modelId) === String(modelId));
        if (!original || value === Number(original.stock || 0)) return;
        stockList.push({ model_id: modelId, seller_stock: [{ stock: value }] });
        changedStock.push({ modelId, value });
      });
      document.querySelectorAll('[data-model-price]').forEach((input) => {
        const modelId = Number(input.dataset.modelPrice);
        const value = Math.max(0, Math.round(Number(input.value || 0)));
        const original = models.find((m) => String(m.modelId) === String(modelId));
        if (!original || value === Number(original.price || 0)) return;
        priceList.push({ model_id: modelId, original_price: value });
        changedPrice.push({ modelId, value });
      });
      if (!stockList.length && !priceList.length) {
        statusEl.textContent = 'Tidak ada perubahan.';
        return;
      }
      const okSaveModels = await uiConfirm({
        title: 'Simpan perubahan ke Shopee?',
        message: `Kirim perubahan ${stockList.length ? `${stockList.length} stok` : ''}${stockList.length && priceList.length ? ' dan ' : ''}${priceList.length ? `${priceList.length} harga` : ''} ke toko Shopee.`,
        confirmText: 'Simpan ke Shopee',
      });
      if (!okSaveModels) return;
      saveBtn.disabled = true;
      statusEl.textContent = 'Menyimpan ke Shopee...';
      try {
        const shopId = product.shopId || (state.activeShopId !== 'all' ? state.activeShopId : '');
        if (stockList.length) {
          const res = await fetch('/api/products/stock', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ item_id: Number(product.id), shopId, stock_list: stockList }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'Gagal memperbarui stok.');
        }
        if (priceList.length) {
          const res = await fetch('/api/products/price', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ item_id: Number(product.id), shopId, price_list: priceList }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'Gagal memperbarui harga.');
        }
        statusEl.textContent = 'Perubahan tersimpan. Memuat ulang...';
        if (state.connected) await loadShopData({ refresh: true });
        await openProductDetailModal(product);
      } catch (error) {
        statusEl.textContent = error.message || 'Gagal menyimpan perubahan.';
        saveBtn.disabled = false;
      }
    });
  }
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
  }).join('') : `<tr><td colspan="8" class="empty-state">${state.products.length ? 'Tidak ada produk yang cocok.' : 'Belum ada produk dari toko Shopee. Hubungkan toko untuk memuat data.'}</td></tr>`;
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
  if (!state.shopeeLoaded) {
    for (const selector of ['#fin-gross', '#fin-escrow', '#fin-cost', '#fin-profit']) {
      const element = $(selector);
      if (element) element.textContent = '-';
    }
    $('#fin-gross-change').textContent = 'Belum ada data Shopee';
    $('#fin-gross-change').className = '';
    $('#fin-fees').textContent = 'Hubungkan toko Shopee untuk memuat data';
    $('#fin-cost-detail').textContent = 'HPP, opex, dan iklan belum tersedia';
    $('#fin-profit').className = '';
    $('#fin-margin').textContent = 'Margin: -';
    const compareEl = $('#finance-compare');
    if (compareEl) compareEl.innerHTML = '';
    renderFinanceChart([]);
    $('#daily-finance-body').innerHTML = '<tr><td colspan="9" class="empty-state">Belum ada data Shopee.</td></tr>';
    return;
  }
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
  $('#fin-fees').textContent = fin.escrowMissingCount > 0
    ? `Potongan: ${rupiah(fin.totalFees)} (${fin.escrowMissingCount} pesanan belum final)`
    : `Potongan: ${rupiah(fin.totalFees)}`;
  $('#fin-cost').textContent = rupiah((fin.totalHpp || 0) + (fin.opexTotal || 0) + (fin.adSpend || 0));
  $('#fin-cost-detail').textContent = `HPP: ${rupiah(fin.totalHpp)} · Opex: ${rupiah(fin.opexTotal)} · Iklan: ${rupiah(fin.adSpend)}`;
  $('#fin-profit').textContent = rupiah(fin.netProfit);
  $('#fin-profit').className = (fin.netProfit || 0) >= 0 ? 'profit-pos' : 'profit-neg';
  $('#fin-margin').textContent = `Margin: ${fin.netMarginPct || 0}%`;
  const compareEl = $('#finance-compare');
  if (compareEl) {
    const prevGross = Number(fin.prevGrossRevenue || 0);
    const grossDelta = fin.grossChangePct;
    const ordersDelta = fin.ordersChangePct;
    const totalOrders = state.orderSummary?.all || 0;
    const prevOrdersRaw = ordersDelta !== null && ordersDelta !== undefined ? totalOrders / (1 + ordersDelta / 100) : null;
    const prevOrders = prevOrdersRaw && Number.isFinite(prevOrdersRaw) ? Math.round(prevOrdersRaw) : null;
    const aov = totalOrders > 0 ? Number(fin.grossRevenue || 0) / totalOrders : 0;
    const prevAov = prevOrders && prevOrders > 0 && prevGross > 0 ? prevGross / prevOrders : 0;
    const aovDelta = prevAov > 0 ? (((aov - prevAov) / prevAov) * 100).toFixed(1) : null;
    const fmtDelta = (value) => value === null || value === undefined ? '-' : `${Number(value) >= 0 ? '+' : ''}${Number(value)}%`;
    const prevNet = fin.prevNetProfit !== undefined && fin.prevNetProfit !== null ? Number(fin.prevNetProfit) : null;
    const netDelta = fin.netProfitChangePct;
    compareEl.innerHTML = [
      ['Omzet periode lalu', rupiah(prevGross), `Perubahan ${fmtDelta(grossDelta)}`],
      ['Laba bersih periode lalu', prevNet === null ? '-' : rupiah(prevNet), prevNet === null ? 'Belum ada pembanding' : `Perubahan ${fmtDelta(netDelta)}${fin.prevNetMarginPct !== undefined ? ` · margin ${fin.prevNetMarginPct}%` : ''}`],
      ['Perubahan order', fmtDelta(ordersDelta), `${format(totalOrders)} order periode ini`],
      ['Rata-rata nilai order', rupiah(aov), prevAov ? `Sebelumnya ${rupiah(prevAov)} (${fmtDelta(aovDelta)})` : 'Belum ada pembanding'],
    ].map(([label, value, sub]) => `<div class="metric-chip"><span>${label}</span><strong>${value}</strong><small>${escapeHtml(sub)}</small></div>`).join('');
  }

  const rows = state.dailyTrend || [];
  renderFinanceChart(rows);
  $('#daily-finance-body').innerHTML = rows.length
    ? rows.map((row) => `<tr><td>${escapeHtml(row.date)}</td><td>${format(row.orders)}</td><td>${rupiah(row.grossRevenue)}</td><td>${rupiah(row.escrowTotal)}</td><td>${rupiah(row.fees)}</td><td>${rupiah(row.hpp)}</td><td>${rupiah(row.opex)}</td><td>${rupiah(row.adSpend)}</td><td class="${row.netProfit >= 0 ? 'profit-pos' : 'profit-neg'}">${rupiah(row.netProfit)}</td></tr>`).join('')
    : '<tr><td colspan="9" class="empty-state">Belum ada transaksi pada periode ini.</td></tr>';
}

function renderAds() {
  const fin = state.finance || {};
  const badge = $('#ads-health-badge');
  if (!state.shopeeLoaded) {
    $('#ads-spend-total').textContent = '-';
    $('#ads-gmv-total').textContent = '-';
    $('#ads-roas').textContent = '-';
    $('#ads-bep-roas').textContent = 'BEP: -';
    $('#ads-acos').textContent = '-';
    badge.textContent = 'Belum ada data Shopee';
    badge.className = '';
  } else {
    $('#ads-spend-total').textContent = rupiah(fin.adSpend);
    $('#ads-gmv-total').textContent = rupiah(fin.adGmv);
    $('#ads-roas').textContent = `${fin.roas || 0}x`;
    $('#ads-bep-roas').textContent = `BEP ROAS: ${fin.bepRoas || 0}x`;
    $('#ads-acos').textContent = `${fin.acos || 0}%`;
    badge.textContent = fin.adsStatus || 'Belum ada iklan';
    badge.className = fin.adsStatus?.startsWith('Boncos') ? 'profit-neg' : (fin.adsStatus === 'Sehat' ? 'profit-pos' : '');
  }

  const entries = (state.adsEntries || []).slice(0, 30);
  $('#ads-table-body').innerHTML = entries.length
    ? entries.map((ad) => {
        const spend = ad.expenseIncludesPpn ? Number(ad.spend || 0) : Math.round(Number(ad.spend || 0) * 1.11);
        const roas = spend > 0 ? (ad.gmv / spend).toFixed(2) : '0';
        const acos = ad.gmv > 0 ? ((spend / ad.gmv) * 100).toFixed(1) : '0';
        const ppnNote = ad.ppnAmount ? `<small>PPN 11%: ${rupiah(ad.ppnAmount)}</small>` : '';
        return `<tr><td>${escapeHtml(ad.date)}</td><td>${rupiah(spend)}${ppnNote}</td><td>${rupiah(ad.gmv)}</td><td>${roas}x</td><td>${acos}%</td></tr>`;
      }).join('')
    : '<tr><td colspan="5" class="empty-state">Belum ada data iklan tersimpan.</td></tr>';
  const ppnNoteEl = $('#ads-ppn-note');
  if (ppnNoteEl) ppnNoteEl.textContent = 'Semua angka biaya iklan sudah termasuk PPN 11% (otomatis).';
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
    select.innerHTML = '<option value="">Belum ada toko</option>';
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
  if (!product) {
    $('#title-product').textContent = '-';
    $('#title-suggestions').innerHTML = '<p class="empty-state">Belum ada produk Shopee untuk dianalisis.</p>';
    return;
  }
  const suggestions = recommendTitles({ ...product, keywords: state.keywords });
  const canApplyShopee = state.role === 'owner' && state.shops.length > 0 && /^\d+$/.test(String(product.id));
  $('#title-product').textContent = product.name;
  $('#title-suggestions').innerHTML = suggestions.length ? suggestions.map((item) => `
    <div class="title-suggestion"><div><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.reason)}</span></div><em>${format(item.volume)} volume</em><div class="title-actions"><button class="copy-button" data-title="${escapeHtml(item.title)}">Salin</button>${canApplyShopee ? `<button class="apply-title-button" data-apply-title="${escapeHtml(item.title)}">Terapkan ke Shopee</button>` : ''}</div></div>
  `).join('') : '<p class="empty-state">Belum ada keyword yang cocok dengan kategori produk ini. Import CSV keyword yang sesuai untuk menghasilkan rekomendasi.</p>';
  document.querySelectorAll('[data-title]').forEach((button) => button.addEventListener('click', async () => {
    await navigator.clipboard?.writeText(button.dataset.title);
    button.textContent = 'Tersalin';
    setTimeout(() => { button.textContent = 'Salin'; }, 1200);
  }));
  document.querySelectorAll('[data-apply-title]').forEach((button) => button.addEventListener('click', async () => {
    const newTitle = button.dataset.applyTitle;
    button.disabled = true;
    button.textContent = 'Menyimpan...';
    try {
      const response = await fetch('/api/products/update-title', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          itemId: Number(product.id),
          shopId: product.shopId || (state.activeShopId !== 'all' ? state.activeShopId : ''),
          title: newTitle,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Gagal update judul');
      product.name = newTitle;
      product.title = newTitle;
      product.productName = newTitle;
      $('#title-product').textContent = newTitle;
      button.textContent = 'Diterapkan';
    } catch (error) {
      button.textContent = error.message.slice(0, 32);
      button.disabled = false;
    }
  }));
}

function renderKeywords() {
  const rows = [...state.keywords].sort((a, b) => Number(b.volume || 0) - Number(a.volume || 0)).slice(0, 6);
  $('#keyword-table-body').innerHTML = rows.length
    ? rows.map((item, index) => `<tr><td><span class="rank">${index + 1}</span>${escapeHtml(item.keyword)}</td><td>${format(item.volume)}</td><td><span class="keyword-bar"><i style="width:${Math.min(100, Number(item.volume || 0) / 180)}%"></i></span></td></tr>`).join('')
    : '<tr><td colspan="3" class="empty-state">Belum ada keyword. Import CSV keyword untuk mulai.</td></tr>';
}

function renderOperations() {
  const alerts = inventoryAlerts(state.products);
  $('#alert-count').textContent = alerts.length;
  $('#alerts-list').innerHTML = alerts.length ? alerts.map((alert) => `<li><span class="alert-dot alert-${alert.severity.toLowerCase()}"></span><div><strong>${escapeHtml(alert.productName)}</strong><small>${escapeHtml(alert.type)} · perlu ditindaklanjuti</small></div><span class="mini-status">${escapeHtml(alert.severity)}</span></li>`).join('') : `<li class="empty-state">${state.products.length ? 'Tidak ada peringatan stok.' : 'Belum ada data produk Shopee.'}</li>`;

  const campaigns = recommendCampaigns(state.products);
  $('#campaign-count').textContent = campaigns.length;
  $('#campaign-list').innerHTML = campaigns.length ? campaigns.map((campaign) => `<li><div><strong>${escapeHtml(campaign.productName)}</strong><small>${escapeHtml(campaign.reason)}</small></div><span class="budget">Rp${format(campaign.suggestedBudget)}</span></li>`).join('') : `<li class="empty-state">${state.products.length ? 'Belum ada produk yang memenuhi kriteria kampanye.' : 'Belum ada data produk Shopee.'}</li>`;

  const trendRows = state.products.map((product) => ({ ...product, trend: trendLabel(product.orders7d, product.ordersPrevious7d) }));
  $('#trend-table-body').innerHTML = trendRows.length
    ? trendRows.map((product) => `<tr><td><strong>${escapeHtml(product.name)}</strong></td><td>${product.orders7d}</td><td>${product.ordersPrevious7d}</td><td><span class="trend trend-${product.trend.toLowerCase()}">${escapeHtml(product.trend)}</span></td></tr>`).join('')
    : '<tr><td colspan="4" class="empty-state">Belum ada data produk Shopee.</td></tr>';
}

async function loadHppAndAds() {
  if (state.role !== 'owner') return;
  const [hppRes, adsRes, affRes, vidRes, opexRes] = await Promise.all([
    fetch('/api/hpp'), fetch('/api/ads'), fetch('/api/affiliates'), fetch('/api/videos'), fetch('/api/opex'),
  ]);
  if (hppRes.ok) state.hppMap = (await hppRes.json()).items || {};
  if (adsRes.ok) state.adsEntries = (await adsRes.json()).entries || [];
  if (affRes.ok) state.affiliateEntries = (await affRes.json()).entries || [];
  if (vidRes.ok) state.videoEntries = (await vidRes.json()).entries || [];
  if (opexRes.ok) {
    state.opex = await opexRes.json();
    $('#opex-daily').value = state.opex.dailyFixedCost || '';
    $('#opex-packing').value = state.opex.packingPerOrder || '';
  }
}

function currentShopeePeriodMeta() {
  const periodKey = state.from && state.to ? `${state.from}|${state.to}` : `days:${Number(state.days || 7)}`;
  return { periodKey, shopId: state.activeShopId || '' };
}

async function loadShopData({ refresh = false } = {}) {
  window.dispatchEvent(new CustomEvent('pos-loading-state', { detail: { source: 'shopee', busy: true } }));
  const params = new URLSearchParams();
  if (state.activeShopId) params.set('shopId', state.activeShopId);
  if (state.from && state.to) {
    params.set('from', state.from);
    params.set('to', state.to);
  } else {
    params.set('days', String(state.days || 7));
  }
  if (refresh) params.set('refresh', '1');

  try {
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
      state.selectedProduct = '';
    }
    state.finance = payload.finance || state.finance;
    state.audit = payload.audit || null;
    state.dailyTrend = payload.dailyTrend || [];
    state.orderSummary = payload.orderSummary || state.orderSummary;
    state.orders = payload.orders || [];
    state.connected = true;
    state.shopeeLoaded = true;
    render();
    const periodLabel = payload.period ? ` (${payload.period.from} s/d ${payload.period.to})` : '';
    $('#finance-period-note').textContent = `Periode${periodLabel}`;
    $('#data-source').textContent = `Data Shopee diperbarui ${new Date(payload.fetchedAt).toLocaleString('id-ID')}.`;
    window.dispatchEvent(new CustomEvent('pos-data-refreshed', { detail: { shopee: payload, meta: currentShopeePeriodMeta() } }));
    window.dispatchEvent(new CustomEvent('pos-loading-state', { detail: { source: 'shopee', busy: false } }));
  } catch (error) {
    if (error.message !== 'Sesi berakhir.') {
      window.dispatchEvent(new CustomEvent('pos-data-refreshed', { detail: { error: error.message || 'Gagal memuat data Shopee.', meta: currentShopeePeriodMeta() } }));
    }
    window.dispatchEvent(new CustomEvent('pos-loading-state', { detail: { source: 'shopee', busy: false, error: error.message === 'Sesi berakhir.' ? '' : (error.message || 'Gagal memuat data Shopee.') } }));
    throw error;
  }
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
    const previousRole = state.role;
    state.role = status.role || 'owner';
    document.body.classList.toggle('role-staff', state.role !== 'owner');
    if (previousRole !== state.role) window.dispatchEvent(new CustomEvent('pos-role-change'));
    renderShopSelect();
    $('.sidebar-footer strong').textContent = status.connected ? `${state.shops.length} toko terhubung` : 'Belum terhubung';
    $('.sidebar-footer small').textContent = status.connected ? (state.activeShopId === 'all' ? 'Mode gabungan' : `Shop ID ${state.activeShopId}`) : 'Hubungkan toko Shopee';
    await loadHppAndAds();
    if (state.role === 'owner') {
      await Promise.allSettled([
        fetch('/api/products/boost/config').then((r) => (r.ok ? r.json() : null)).then((data) => { if (data) state.boostConfig = data; }),
        fetch('/api/chat/faq').then((r) => (r.ok ? r.json() : null)).then((data) => { if (data) state.faqState = { ...state.faqState, rules: data.rules || [], lastRunAt: data.lastRunAt || 0 }; }),
      ]);
      renderOnboarding();
    }
    if (status.connected) {
      window.__shopeeBootLoading = true;
      refreshUnreadBadge();
      loadReturns().catch(() => {});
      if (state.role === 'owner') loadAdsCampaigns().catch(() => {});
      try {
        await loadShopData();
      } catch (error) {
        $('#data-source').textContent = `Gagal memuat data Shopee: ${error.message}`;
      } finally {
        window.__shopeeBootLoading = false;
      }
      if (state.currentView === 'tasks') renderTaskCenter();
    } else {
      window.__shopeeBootLoading = false;
      state.shopeeLoaded = false;
      state.products = [];
      state.selectedProduct = '';
      render();
      renderTaskCenter();
    }
  } catch {
    window.__shopeeBootLoading = false;
    $('#data-source').textContent = 'Gagal memuat status toko Shopee.';
  } finally {
    window.dispatchEvent(new CustomEvent('pos-connection-checked'));
  }
}

function renderStoreAudit() {
  const badge = $('#audit-score-badge');
  const summaryEl = $('#audit-summary-text');
  const listEl = $('#audit-issues-list');
  if (!badge || !summaryEl || !listEl) return;
  if (!state.shopeeLoaded || (!state.products.length && !state.audit)) {
    badge.textContent = '-';
    badge.className = 'count-badge';
    summaryEl.textContent = 'Belum ada data toko Shopee. Hubungkan toko untuk melihat audit.';
    listEl.innerHTML = '';
    return;
  }
  const audit = state.audit || buildStoreAudit({
    products: state.products || [],
    finance: state.finance || {},
    orderSummary: state.orderSummary || {},
  });
  badge.textContent = `${audit.score}/100 · ${audit.grade}`;
  badge.className = audit.score >= 80 ? 'count-badge priority-low' : (audit.score >= 55 ? 'count-badge priority-medium' : 'count-badge priority-high');
  if (!audit.issues.length) {
    summaryEl.textContent = 'Tidak ada masalah besar terdeteksi. Pertahankan performa toko.';
    listEl.innerHTML = '';
    return;
  }
  summaryEl.textContent = `Ditemukan ${audit.issues.length} hal yang bisa diperbaiki, diurutkan dari dampak paling besar.`;
  listEl.innerHTML = audit.issues.slice(0, 6).map((item) => {
    const cls = item.severity === 'Tinggi' ? 'high' : (item.severity === 'Sedang' ? 'medium' : 'low');
    return `<article class="recommendation-card"><span class="priority-badge priority-${cls}">${escapeHtml(item.severity)}</span><div><strong>${escapeHtml(item.title)}</strong><p>${escapeHtml(item.detail)} <em>Saran: ${escapeHtml(item.action)}</em></p></div><span class="score">${escapeHtml(item.area)}</span></article>`;
  }).join('');
}

function render() {
  renderStats();
  renderFinance();
  renderStoreAudit();
  renderAds();
  renderAffiliate();
  renderVideo();
  renderOrders();
  renderRecommendations();
  renderProductTable();
  renderKeywords();
  renderOperations();
  renderTitleSuggestions();
  renderStockDiff();
  populateSimProducts();
  populateBundleSelects();
  renderOnboarding();
  renderTaskCenter();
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

$('#refresh-button').addEventListener('click', async () => {
  const button = $('#refresh-button');
  if (button.disabled) return;
  const originalLabel = button.dataset.label || button.textContent;
  button.dataset.label = originalLabel;
  const omniCycle = state.currentView === 'omnichannel' ? waitForOmnichannelCycle() : null;
  setLoadingSource('period', true, { message: 'Memuat ulang data...' });
  let errorMessage = '';
  try {
    button.textContent = 'Memperbarui...';
    if (state.connected) await loadShopData({ refresh: true });
    window.dispatchEvent(new CustomEvent('pos-data-refresh-requested'));
    if (omniCycle) await omniCycle;
    button.textContent = 'Diperbarui';
    setTimeout(() => { button.textContent = originalLabel; }, 1200);
  } catch (error) {
    errorMessage = error.message || 'Gagal memuat data.';
    $('#data-source').textContent = errorMessage;
    button.textContent = originalLabel;
  } finally {
    setLoadingSource('period', false, { error: errorMessage });
    button.disabled = false;
  }
});

$('#shop-select').addEventListener('change', async (event) => {
  const shopId = event.target.value;
  if (!shopId) return;
  const omniCycle = state.currentView === 'omnichannel' ? waitForOmnichannelCycle() : null;
  setLoadingSource('period', true, { message: 'Memuat data toko...' });
  let errorMessage = '';
  try {
    state.activeShopId = shopId;
    await fetch('/api/shops/select', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ shopId }),
    });
    $('.sidebar-footer small').textContent = shopId === 'all' ? 'Mode gabungan' : `Shop ID ${shopId}`;
    state.adsCampaignsLoaded = false;
    state.healthLoaded = false;
    state.returnsLoaded = false;
    await loadShopData();
    if (state.currentView === 'ads') await loadAdsCampaigns();
    if (state.currentView === 'health') await ensureHealthLoaded();
    if (omniCycle) await omniCycle;
  } catch (error) {
    errorMessage = error.message || 'Gagal memuat data.';
    $('#data-source').textContent = errorMessage;
  } finally {
    setLoadingSource('period', false, { error: errorMessage });
  }
});

function savePeriodState() {
  try {
    localStorage.setItem(PERIOD_STORAGE_KEY, JSON.stringify({ days: state.days, from: state.from || '', to: state.to || '' }));
  } catch { /* abaikan */ }
}

function restorePeriodState() {
  try {
    const saved = JSON.parse(localStorage.getItem(PERIOD_STORAGE_KEY) || 'null');
    if (!saved) return;
    if (saved.from && saved.to && saved.from <= saved.to) {
      state.from = saved.from;
      state.to = saved.to;
      const fromInput = $('#date-from');
      const toInput = $('#date-to');
      if (fromInput) fromInput.value = saved.from;
      if (toInput) toInput.value = saved.to;
      document.querySelectorAll('.period-chips .chip').forEach((c) => c.classList.remove('active'));
    } else if (Number(saved.days) > 0) {
      const days = Number(saved.days);
      state.days = days;
      state.from = '';
      state.to = '';
      document.querySelectorAll('.period-chips .chip').forEach((c) => c.classList.toggle('active', Number(c.dataset.days) === days));
    }
  } catch { /* localStorage bisa diblokir */ }
}

function globalPeriodRange() {
  if (state.from && state.to) return { from: state.from, to: state.to };
  const days = Math.max(1, Number(state.days || 7));
  return { from: todayInputDate(-(days - 1)), to: todayInputDate(0) };
}

function syncPeriodPickers() {
  const { from, to } = globalPeriodRange();
  const pairs = [['#ads-camp-start', from], ['#ads-camp-end', to], ['#tiktok-order-start', from], ['#tiktok-order-end', to]];
  for (const [selector, value] of pairs) {
    const input = $(selector);
    if (input) input.value = value;
  }
  const hourly = $('#ads-hourly-date');
  if (hourly) hourly.value = to;
}

async function applyDateRange() {
  const from = $('#date-from')?.value;
  const to = $('#date-to')?.value;
  if (!from || !to) return;
  if (from > to) {
    toast('Tanggal mulai harus sebelum tanggal akhir.', 'error');
    return;
  }
  document.querySelectorAll('.period-chips .chip').forEach((c) => c.classList.remove('active'));
  state.from = from;
  state.to = to;
  savePeriodState();
  syncPeriodPickers();
  await reloadForPeriodChange();
}

let dateApplyTimer = null;
function scheduleDateApply() {
  clearTimeout(dateApplyTimer);
  dateApplyTimer = setTimeout(() => { applyDateRange(); }, 350);
}

document.querySelectorAll('.period-chips .chip').forEach((chip) => {
  chip.addEventListener('click', async () => {
    document.querySelectorAll('.period-chips .chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    state.days = Number(chip.dataset.days || 7);
    state.from = '';
    state.to = '';
    const fromInput = $('#date-from');
    const toInput = $('#date-to');
    if (fromInput) fromInput.value = '';
    if (toInput) toInput.value = '';
    savePeriodState();
    syncPeriodPickers();
    await reloadForPeriodChange();
  });
});

$('#date-from')?.addEventListener('change', scheduleDateApply);
$('#date-to')?.addEventListener('change', scheduleDateApply);
$('#apply-date-button')?.addEventListener('click', applyDateRange);
$('#ads-camp-start')?.addEventListener('change', () => { state.adsCampaignsLoaded = false; if (state.currentView === 'ads') loadAdsCampaigns(); });
$('#ads-camp-end')?.addEventListener('change', () => { state.adsCampaignsLoaded = false; if (state.currentView === 'ads') loadAdsCampaigns(); });
$('#ads-keyword-product')?.addEventListener('change', () => { if (state.currentView === 'ads') loadAdsKeywords(); });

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
  const csv = `\uFEFF${[headers.map(escapeCsv).join(','), ...rows.map((row) => row.map(escapeCsv).join(','))].join('\n')}`;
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
  downloadCsv('keuangan-shopee.csv', ['Tanggal', 'Order', 'Omzet Kotor', 'Escrow Bersih', 'Potongan Shopee', 'HPP', 'Biaya Operasional', 'Biaya Iklan (incl. PPN 11%)', 'Laba Bersih'], rows);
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
  const preview = $('#pos-preview-result');
  if (preview) {
    preview.hidden = true;
    preview.innerHTML = '';
  }
  $('#pos-sync-modal').hidden = false;
  $('#pos-email').focus();
}

function closePosModal() {
  $('#pos-sync-modal').hidden = true;
  $('#pos-password').value = '';
  const preview = $('#pos-preview-result');
  if (preview) {
    preview.hidden = true;
    preview.innerHTML = '';
  }
}

$('#pos-sync-button').addEventListener('click', openPosModal);
$('#pos-modal-close').addEventListener('click', closePosModal);
$('#pos-cancel-button').addEventListener('click', closePosModal);
$('#pos-sync-modal').addEventListener('click', (event) => {
  if (event.target === $('#pos-sync-modal')) closePosModal();
});

$('#pos-preview-button').addEventListener('click', async () => {
  const feedback = $('#pos-sync-feedback');
  const preview = $('#pos-preview-result');
  const button = $('#pos-preview-button');
  feedback.hidden = true;
  feedback.classList.remove('login-success');
  button.disabled = true;
  preview.hidden = false;
  preview.innerHTML = '<p class="empty-state">Mengambil data POS dan membandingkan HPP...</p>';
  try {
    const res = await fetch('/api/pos/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        posUrl: $('#pos-url').value.trim(),
        email: $('#pos-email').value.trim(),
        password: $('#pos-password').value,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal mengambil preview HPP POS.');
    feedback.textContent = `Pratinjau: ${data.scanned} produk POS dipindai, ${data.changed} HPP berbeda, ${data.missing} belum ada di dashboard. Klik "Sinkron sekarang" untuk menerapkan.`;
    feedback.classList.add('login-success');
    feedback.hidden = false;
    const diffs = data.diffs || [];
    preview.innerHTML = diffs.length
      ? `<table><thead><tr><th>SKU</th><th>Produk</th><th>HPP POS</th><th>HPP Dashboard</th><th>Selisih</th></tr></thead><tbody>${diffs.map((item) => `<tr>
          <td>${escapeHtml(item.sku || '-')}</td>
          <td><strong>${escapeHtml(item.name || '-')}</strong></td>
          <td>${rupiah(item.cost)}</td>
          <td>${item.currentHpp === null ? '<em>Belum diisi</em>' : rupiah(item.currentHpp)}</td>
          <td class="${item.diff > 0 ? 'profit-neg' : 'profit-pos'}">${item.diff > 0 ? '+' : ''}${rupiah(item.diff)}</td>
        </tr>`).join('')}</tbody></table>${data.truncated ? '<p class="import-status">Ditampilkan 150 selisih terbesar.</p>' : ''}`
      : '<p class="empty-state">Tidak ada selisih HPP antara POS dan dashboard.</p>';
  } catch (error) {
    feedback.textContent = error.message || 'Gagal mengambil preview HPP POS.';
    feedback.hidden = false;
    preview.hidden = true;
  } finally {
    button.disabled = false;
  }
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
  omnichannel: { title: 'Omnichannel', subtitle: 'Satu layar untuk Shopee dan TikTok Shop: pesanan, chat, iklan, keuangan, dan stok.' },
  overview: { title: 'Ringkasan Shopee', subtitle: 'Pantau performa, laba bersih, stok, dan prioritas tindakan toko Shopee Anda.' },
  tasks: { title: 'Pusat Tugas', subtitle: 'Semua hal yang perlu ditindaklanjuti hari ini dalam satu daftar.' },
  promos: { title: 'Promo & Voucher', subtitle: 'Kelola Promo Toko, Voucher, Bundle Deal, Flash Sale, dan Follow Prize.' },
  finance: { title: 'Keuangan & Laba', subtitle: 'Omzet kotor, potongan escrow Shopee, HPP, biaya iklan, dan laba bersih.' },
  orders: { title: 'Pesanan & Retur', subtitle: 'Status pesanan, pencairan escrow, dan pemantauan pembatalan/retur.' },
  inbox: { title: 'Chat & Follow-up', subtitle: 'Balas chat pembeli, tandai percakapan terbaca, dan kelola follow-up order belum bayar.' },
  ads: { title: 'Iklan & ROAS', subtitle: 'Pantau biaya iklan, GMV, ROAS, BEP ROAS, dan ACOS.' },
  affiliate: { title: 'Shopee Affiliate', subtitle: 'Pantau performa kreator affiliate, order, GMV, dan komisi.' },
  video: { title: 'Shopee Video', subtitle: 'Pantau penayangan, likes, order, dan GMV dari Shopee Video.' },
  tiktok: { title: 'TikTok Shop', subtitle: 'Hubungkan toko TikTok Shop, pilih toko aktif, dan pantau pesanan serta produk.' },
  health: { title: 'Kesehatan & Ulasan', subtitle: 'Pantau metrik kesehatan toko, retur, dan ulasan pembeli.' },
  products: { title: 'Produk & HPP', subtitle: 'Kelola harga modal (HPP), stok Shopee vs POS, dan estimasi laba per produk.' },
  titles: { title: 'Judul & Keyword', subtitle: 'Import keyword pencarian dan optimalkan judul produk.' },
};

const CHAT_TYPE_LABELS = {
  text: 'Teks',
  variation_card: 'Kartu variasi',
  voucher: 'Voucher',
  sticker: 'Stiker',
  image: 'Gambar',
  video: 'Video',
  item: 'Produk',
  bundle_message: 'Pesanan',
  faq_liveagent: 'Chat dengan penjual',
  order: 'Pesanan',
};

function chatTypeLabel(type) {
  return CHAT_TYPE_LABELS[type] || type || 'Pesan';
}

function describeChatMessage(message) {
  const content = message?.content || {};
  if (message.message_type === 'text' || message.message_type === 'faq_liveagent') {
    return String(content.text || '(Pesan kosong)');
  }
  if (message.message_type === 'variation_card') return '[Kartu variasi produk]';
  if (message.message_type === 'voucher') return `[Voucher ${content.voucher_code || ''}]`.trim();
  if (message.message_type === 'sticker') return '[Stiker]';
  if (message.message_type === 'bundle_message') return '[Ringkasan pesan / pesanan]';
  if (content.text) return String(content.text);
  return `[${chatTypeLabel(message.message_type)}]`;
}

function formatChatTime(value, { withDate = true } = {}) {
  const numeric = Number(value || 0);
  if (!numeric) return '';
  const ms = numeric > 1e14 ? numeric / 1e6 : (numeric > 1e11 ? numeric : numeric * 1000);
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('id-ID', withDate
    ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }
    : { hour: '2-digit', minute: '2-digit' });
}

async function refreshUnreadBadge() {
  const badge = $('#chat-nav-badge');
  if (!state.connected) return;
  try {
    const res = await fetch('/api/chat/conversations?type=unread&direction=latest&page_size=50');
    if (!res.ok) return;
    const data = await res.json();
    const convs = data?.response?.conversations || [];
    const total = convs.reduce((sum, c) => sum + Number(c.unread_count || 0), 0);
    state.unreadChatCount = total;
    state.unreadConversations = convs;
    badge.textContent = String(total);
    badge.hidden = total <= 0;
    if (state.currentView === 'tasks') renderTaskCenter();
  } catch { /* badge opsional */ }
}

function renderChatConversations() {
  const listEl = $('#chat-conv-list');
  const statusEl = $('#chat-list-status');
  const badge = $('#chat-unread-count');
  const allConvs = state.chatConversations || [];
  const q = String(state.chatSearch || '').trim().toLowerCase();
  const convs = q ? allConvs.filter((c) => `${c.to_name || ''} ${c.conversation_id || ''}`.toLowerCase().includes(q)) : allConvs;
  const unreadTotal = allConvs.reduce((sum, c) => sum + Number(c.unread_count || 0), 0);
  if (badge) badge.textContent = String(unreadTotal);
  if (statusEl) {
    statusEl.textContent = convs.length
      ? `${convs.length} percakapan · ${unreadTotal} pesan belum dibaca${q ? ' (terfilter)' : ''}`
      : (state.chatFilter === 'unread' ? 'Tidak ada percakapan belum dibaca.' : 'Belum ada percakapan.');
  }
  if (!listEl) return;
  listEl.innerHTML = convs.length ? convs.map((conv) => {
    const active = state.chatSelected?.conversation_id === conv.conversation_id;
    const unread = Number(conv.unread_count || 0);
    return `<li class="chat-conv-item">
      <button type="button" class="chat-conv-button${active ? ' active' : ''}" data-chat-conv="${escapeHtml(conv.conversation_id)}">
        <span class="chat-conv-name">${escapeHtml(conv.to_name || 'Pembeli')}</span>
        <span class="chat-conv-meta">${escapeHtml(formatChatTime(conv.last_message_timestamp))}</span>
        ${unread > 0 ? `<span class="chat-conv-unread">${unread}</span>` : '<span></span>'}
        <span class="chat-conv-preview">${escapeHtml(chatTypeLabel(conv.latest_message_type))}${conv.unread_count ? '' : ''}</span>
      </button>
    </li>`;
  }).join('') : '';
  listEl.querySelectorAll('[data-chat-conv]').forEach((button) => {
    button.addEventListener('click', () => {
      const conv = state.chatConversations.find((c) => String(c.conversation_id) === button.dataset.chatConv);
      if (conv) openChatConversation(conv);
    });
  });
}

function renderChatThread() {
  const conv = state.chatSelected;
  const title = $('#chat-thread-title');
  const meta = $('#chat-thread-meta');
  const body = $('#chat-thread-body');
  const form = $('#chat-reply-form');
  const readBtn = $('#chat-read-button');
  if (!conv) {
    if (title) title.textContent = 'Belum ada percakapan';
    if (meta) meta.textContent = 'Pilih percakapan di daftar kiri untuk membaca dan membalas.';
    if (body) body.innerHTML = '<p class="empty-state">Belum ada percakapan terpilih.</p>';
    if (form) form.hidden = true;
    if (readBtn) readBtn.hidden = true;
    const quickEl = $('#chat-quick-replies');
    if (quickEl) quickEl.innerHTML = '';
    const saveTemplateBtn = $('#chat-save-template-button');
    const resetTemplatesBtn = $('#chat-reset-templates-button');
    if (saveTemplateBtn) saveTemplateBtn.hidden = true;
    if (resetTemplatesBtn) resetTemplatesBtn.hidden = true;
    const pinBtn0 = $('#chat-pin-button');
    const muteBtn0 = $('#chat-mute-button');
    if (pinBtn0) pinBtn0.hidden = true;
    if (muteBtn0) muteBtn0.hidden = true;
    return;
  }
  if (title) title.textContent = conv.to_name || 'Pembeli';
  if (meta) meta.textContent = `${chatTypeLabel(conv.latest_message_type)} · ${formatChatTime(conv.last_message_timestamp)} · ${Number(conv.unread_count || 0)} belum dibaca`;
  if (readBtn) readBtn.hidden = Number(conv.unread_count || 0) <= 0;
  const pinBtn = $('#chat-pin-button');
  const muteBtn = $('#chat-mute-button');
  if (pinBtn) {
    pinBtn.hidden = false;
    pinBtn.textContent = conv.pinned ? 'Unpin' : 'Pin';
  }
  if (muteBtn) {
    muteBtn.hidden = false;
    muteBtn.textContent = conv.mute ? 'Unmute' : 'Mute';
  }
  const messages = state.chatMessages || [];
  if (body) {
    body.innerHTML = messages.length ? messages.map((message) => {
      const out = String(message.from_shop_id || '') === String(conv.shop_id || '');
      return `<div class="chat-msg ${out ? 'chat-msg-out' : 'chat-msg-in'}">
        <div class="chat-msg-text">${escapeHtml(describeChatMessage(message))}</div>
        <div class="chat-msg-meta">${escapeHtml(formatChatTime(message.created_timestamp))}</div>
      </div>`;
    }).join('') : '<p class="empty-state">Belum ada pesan pada percakapan ini.</p>';
    body.scrollTop = body.scrollHeight;
  }
  if (form) form.hidden = false;
  renderQuickReplies();
  const saveTemplateBtn = $('#chat-save-template-button');
  const resetTemplatesBtn = $('#chat-reset-templates-button');
  if (saveTemplateBtn) saveTemplateBtn.hidden = false;
  if (resetTemplatesBtn) resetTemplatesBtn.hidden = false;
}

async function openChatConversation(conv) {
  state.chatSelected = conv;
  state.chatMessages = [];
  renderChatConversations();
  renderChatThread();
  $('#chat-status').textContent = 'Memuat pesan...';
  try {
    const res = await fetch(`/api/chat/messages?conversation_id=${encodeURIComponent(conv.conversation_id)}&page_size=50`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal memuat pesan.');
    state.chatMessages = (data?.response?.messages || []).slice().reverse();
    $('#chat-status').textContent = '';
    renderChatThread();
    if (Number(conv.unread_count || 0) > 0) await markConversationRead(conv, { silent: true });
  } catch (error) {
    $('#chat-status').textContent = error.message || 'Gagal memuat pesan.';
  }
}

async function markConversationRead(conv, { silent = false } = {}) {
  try {
    const res = await fetch('/api/chat/read', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        conversation_id: String(conv.conversation_id),
        last_read_message_id: String(conv.latest_message_id),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal menandai dibaca.');
    conv.unread_count = 0;
    if (!silent) $('#chat-status').textContent = `Percakapan ${conv.to_name || ''} ditandai sudah dibaca.`;
    renderChatConversations();
    renderChatThread();
    refreshUnreadBadge();
  } catch (error) {
    if (!silent) $('#chat-status').textContent = error.message || 'Gagal menandai dibaca.';
  }
}

async function loadChatConversations({ silent = false } = {}) {
  const statusEl = $('#chat-list-status');
  if (!silent && statusEl) statusEl.textContent = 'Memuat percakapan...';
  try {
    const apiType = state.chatFilter === 'read' ? 'all' : state.chatFilter;
    const res = await fetch(`/api/chat/conversations?type=${encodeURIComponent(apiType)}&direction=latest&page_size=50`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal memuat percakapan.');
    let conversations = data?.response?.conversations || [];
    if (state.chatFilter === 'read') conversations = conversations.filter((c) => Number(c.unread_count || 0) === 0);
    state.chatConversations = conversations;
    if (state.chatSelected) {
      const updated = state.chatConversations.find((c) => c.conversation_id === state.chatSelected.conversation_id);
      if (updated) state.chatSelected = updated;
    }
    renderChatConversations();
    renderChatThread();
  } catch (error) {
    if (statusEl) statusEl.textContent = error.message || 'Gagal memuat percakapan.';
  }
}

async function markAllChatsRead() {
  const button = $('#chat-read-all-button');
  const statusEl = $('#chat-status');
  const targets = (state.chatConversations || []).filter((c) => Number(c.unread_count || 0) > 0);
  if (!targets.length) {
    if (statusEl) statusEl.textContent = 'Tidak ada percakapan belum dibaca.';
    return;
  }
  button.disabled = true;
  let done = 0;
  let failed = 0;
  for (const conv of targets) {
    try {
      const res = await fetch('/api/chat/read', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          conversation_id: String(conv.conversation_id),
          last_read_message_id: String(conv.latest_message_id),
        }),
      });
      if (!res.ok) throw new Error('read failed');
      conv.unread_count = 0;
      done++;
    } catch {
      failed++;
    }
    if (statusEl) statusEl.textContent = `Menandai dibaca ${done + failed}/${targets.length}...`;
  }
  button.disabled = false;
  if (statusEl) statusEl.textContent = `${done} percakapan ditandai sudah dibaca${failed ? `, ${failed} gagal` : ''}.`;
  if (state.chatSelected) renderChatThread();
  renderChatConversations();
  refreshUnreadBadge();
  if (state.chatFilter === 'unread') await loadChatConversations({ silent: true });
}

function renderFollowupResult(payload) {
  const summaryEl = $('#followup-summary');
  const resultsEl = $('#followup-results');
  const statusEl = $('#followup-status');
  if (statusEl) {
    const time = new Date().toLocaleString('id-ID');
    statusEl.textContent = payload.dryRun
      ? `Pratinjau ${time} (jam WIB ${payload.wibHour}): ${payload.previewed || 0} siap dikirim, ${payload.skipped || 0} dilewati.`
      : `Dijalankan ${time} (jam WIB ${payload.wibHour}): ${payload.sent || 0} terkirim, ${payload.skipped || 0} dilewati, ${payload.failed || 0} gagal.${payload.note ? ` ${payload.note}` : ''}`;
  }
  if (summaryEl) {
    summaryEl.innerHTML = [
      ['Dipindai', payload.scanned || 0],
      [payload.dryRun ? 'Siap dikirim' : 'Terkirim', payload.dryRun ? (payload.previewed || 0) : (payload.sent || 0)],
      ['Dilewati', payload.skipped || 0],
      ['Gagal', payload.failed || 0],
    ].map(([label, value]) => `<div class="metric-chip"><span>${label}</span><strong>${format(value)}</strong></div>`).join('');
  }
  if (!resultsEl) return;
  const reasonLabels = {
    too_new: 'Baru dibuat (<30 menit)',
    max_attempts_reached: 'Sudah 2x follow-up',
    cooldown: 'Jeda belum 6 jam',
    not_unpaid: 'Sudah dibayar/batal',
    missing_buyer: 'Buyer ID tidak tersedia',
    missing_create_time: 'Waktu order tidak tersedia',
  };
  const rows = payload.results || [];
  resultsEl.innerHTML = rows.length ? rows.map((item) => {
    const action = item.action === 'send' ? 'sent' : item.action;
    const tag = action === 'preview' ? 'Pratinjau' : (action === 'sent' ? 'Terkirim' : (action === 'failed' ? 'Gagal' : 'Dilewati'));
    const detail = item.action === 'skip'
      ? (reasonLabels[item.reason] || item.reason || 'Dilewati')
      : (item.message || item.error || '');
    return `<article class="result-card">
      <div class="result-head">
        <strong>${escapeHtml(item.orderSn || '-')}</strong>
        <span class="result-tag ${escapeHtml(action)}">${tag}${item.attempt ? ` · percobaan ${item.attempt}` : ''}</span>
      </div>
      ${detail ? `<p>${escapeHtml(detail)}</p>` : ''}
    </article>`;
  }).join('') : '<p class="empty-state">Tidak ada order belum bayar dalam 3 hari terakhir.</p>';
}

async function loadFollowupHistory() {
  const container = $('#followup-history');
  if (!container) return;
  try {
    const res = await fetch('/api/orders/unpaid-followup/history');
    if (!res.ok) {
      container.innerHTML = '<p class="empty-state">Riwayat hanya tersedia untuk akun Owner.</p>';
      return;
    }
    const data = await res.json();
    const items = data.items || [];
    state.followupHistory = items;
    container.innerHTML = items.length
      ? `<table><thead><tr><th>No. Pesanan</th><th>Percobaan</th><th>Terakhir dikirim</th></tr></thead><tbody>${items.map((item) => `<tr><td><strong>${escapeHtml(item.orderSn)}</strong></td><td>${format(item.count)}x</td><td>${escapeHtml(item.lastSentAt ? new Date(item.lastSentAt * 1000).toLocaleString('id-ID') : '-')}</td></tr>`).join('')}</tbody></table>`
      : '<p class="empty-state">Belum ada follow-up yang terkirim.</p>';
  } catch {
    container.innerHTML = '<p class="empty-state">Gagal memuat riwayat follow-up.</p>';
  }
}

async function runUnpaidFollowup(dryRun) {
  const statusEl = $('#followup-status');
  const buttons = [$('#followup-dry-button'), $('#followup-run-button')];
  buttons.forEach((btn) => { if (btn) btn.disabled = true; });
  if (statusEl) statusEl.textContent = dryRun ? 'Menyiapkan pratinjau follow-up...' : 'Mengirim follow-up order belum bayar...';
  try {
    const res = await fetch('/api/orders/unpaid-followup', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ dry_run: Boolean(dryRun) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal menjalankan follow-up.');
    renderFollowupResult({ ...data, dryRun: Boolean(dryRun) });
    if (!dryRun) await loadFollowupHistory();
  } catch (error) {
    if (statusEl) statusEl.textContent = error.message || 'Gagal menjalankan follow-up.';
  } finally {
    buttons.forEach((btn) => { if (btn) btn.disabled = false; });
  }
}

async function loadFollowupTemplates() {
  try {
    const res = await fetch('/api/orders/unpaid-followup/templates');
    if (!res.ok) return;
    const data = await res.json();
    state.followupTemplates = { attempt1: data.attempt1 || '', attempt2: data.attempt2 || '' };
    const t1 = $('#followup-template-1');
    const t2 = $('#followup-template-2');
    if (t1) t1.value = state.followupTemplates.attempt1;
    if (t2) t2.value = state.followupTemplates.attempt2;
  } catch { /* template opsional */ }
}

async function loadFaqRules() {
  const statusEl = $('#faq-status');
  try {
    const res = await fetch('/api/chat/faq');
    if (!res.ok) {
      if (statusEl) statusEl.textContent = 'Aturan auto-reply hanya tersedia untuk Owner.';
      return;
    }
    const data = await res.json();
    state.faqState = {
      rules: data.rules || [],
      lastRunAt: data.lastRunAt || 0,
      activeStartHour: data.activeStartHour ?? 8,
      activeEndHour: data.activeEndHour ?? 22,
      maxRepliesPerBuyerPerDay: data.maxRepliesPerBuyerPerDay ?? 2,
    };
    const startEl = $('#faq-start-hour');
    const endEl = $('#faq-end-hour');
    const maxEl = $('#faq-max-buyer');
    if (startEl) startEl.value = state.faqState.activeStartHour;
    if (endEl) endEl.value = state.faqState.activeEndHour;
    if (maxEl) maxEl.value = state.faqState.maxRepliesPerBuyerPerDay;
    renderFaqRules();
    await loadFaqLog();
    if (statusEl) {
      statusEl.textContent = state.faqState.rules.length
        ? `${state.faqState.rules.length} aturan tersimpan. Jam aktif ${state.faqState.activeStartHour}:00-${state.faqState.activeEndHour}:00 WIB.${data.lastRunAt ? ` Terakhir jalan ${new Date(data.lastRunAt * 1000).toLocaleString('id-ID')}.` : ''}`
        : 'Belum ada aturan auto-reply.';
    }
  } catch {
    if (statusEl) statusEl.textContent = 'Gagal memuat aturan auto-reply.';
  }
}

function renderFaqRules() {
  const container = $('#faq-rules-list');
  if (!container) return;
  const rules = state.faqState?.rules || [];
  if (!rules.length) {
    container.innerHTML = '<p class="empty-state">Belum ada aturan. Tambahkan keyword dan balasan di bawah.</p>';
    return;
  }
  container.innerHTML = rules.map((rule, index) => `<div class="faq-rule" data-faq-index="${index}">
    <input type="checkbox" ${rule.enabled !== false ? 'checked' : ''} aria-label="Aktifkan aturan ${escapeHtml(rule.keyword)}" data-faq-enabled />
    <input type="text" value="${escapeHtml(rule.keyword)}" placeholder="Keyword" data-faq-keyword />
    <input type="text" value="${escapeHtml(rule.reply)}" placeholder="Balasan otomatis" data-faq-reply />
    <button type="button" class="link-button" data-faq-delete>Hapus</button>
  </div>`).join('');
  container.querySelectorAll('[data-faq-index]').forEach((row) => {
    const index = Number(row.dataset.faqIndex);
    const rule = state.faqState.rules[index];
    row.querySelector('[data-faq-enabled]').addEventListener('change', (event) => {
      rule.enabled = event.target.checked;
      persistFaqRules();
    });
    row.querySelector('[data-faq-keyword]').addEventListener('change', (event) => {
      rule.keyword = event.target.value.trim();
      persistFaqRules();
    });
    row.querySelector('[data-faq-reply]').addEventListener('change', (event) => {
      rule.reply = event.target.value.trim();
      persistFaqRules();
    });
    row.querySelector('[data-faq-delete]').addEventListener('click', () => {
      state.faqState.rules.splice(index, 1);
      renderFaqRules();
      persistFaqRules();
    });
  });
}

async function persistFaqRules() {
  const statusEl = $('#faq-status');
  const payload = {
    rules: state.faqState.rules,
    activeStartHour: Number($('#faq-start-hour')?.value ?? state.faqState.activeStartHour ?? 8),
    activeEndHour: Number($('#faq-end-hour')?.value ?? state.faqState.activeEndHour ?? 22),
    maxRepliesPerBuyerPerDay: Number($('#faq-max-buyer')?.value ?? state.faqState.maxRepliesPerBuyerPerDay ?? 2),
  };
  try {
    const res = await fetch('/api/chat/faq', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal menyimpan aturan.');
    state.faqState = {
      rules: data.rules || [],
      lastRunAt: data.lastRunAt || state.faqState.lastRunAt || 0,
      activeStartHour: data.activeStartHour ?? payload.activeStartHour,
      activeEndHour: data.activeEndHour ?? payload.activeEndHour,
      maxRepliesPerBuyerPerDay: data.maxRepliesPerBuyerPerDay ?? payload.maxRepliesPerBuyerPerDay,
    };
    if (statusEl) statusEl.textContent = `${state.faqState.rules.length} aturan auto-reply tersimpan. Jam aktif ${state.faqState.activeStartHour}:00-${state.faqState.activeEndHour}:00 WIB, maks ${state.faqState.maxRepliesPerBuyerPerDay}x per pembeli/hari.`;
  } catch (error) {
    if (statusEl) statusEl.textContent = error.message || 'Gagal menyimpan aturan.';
  }
}

async function loadFaqLog() {
  const container = $('#faq-log-list');
  if (!container) return;
  try {
    const res = await fetch('/api/chat/faq/log');
    if (!res.ok) return;
    const data = await res.json();
    const items = data.items || [];
    container.innerHTML = items.length
      ? `<table><thead><tr><th>Waktu</th><th>Pembeli</th><th>Keyword</th><th>Balasan</th><th>Status</th><th></th></tr></thead><tbody>${items.slice(0, 50).map((item) => `<tr>
          <td>${escapeHtml(new Date(Number(item.at || 0)).toLocaleString('id-ID'))}</td>
          <td>${escapeHtml(item.buyer || item.buyerId || '-')}</td>
          <td>${escapeHtml(item.keyword || '-')}</td>
          <td>${escapeHtml(String(item.reply || '').slice(0, 70))}</td>
          <td><span class="result-tag ${item.status === 'sent' ? 'sent' : 'failed'}">${escapeHtml(item.status || '-')}</span></td>
          <td>${item.keyword ? `<button type="button" class="link-button" data-faq-disable-keyword="${escapeHtml(item.keyword)}">Nonaktifkan keyword</button>` : ''}</td>
        </tr>`).join('')}</tbody></table>`
      : '<p class="empty-state">Belum ada riwayat auto-reply.</p>';
    container.querySelectorAll('[data-faq-disable-keyword]').forEach((button) => {
      button.addEventListener('click', async () => {
        const keyword = String(button.dataset.faqDisableKeyword || '').toLowerCase();
        let changed = false;
        for (const rule of state.faqState.rules || []) {
          if (String(rule.keyword || '').trim().toLowerCase() === keyword && rule.enabled !== false) {
            rule.enabled = false;
            changed = true;
          }
        }
        if (!changed) {
          $('#faq-status').textContent = 'Aturan dengan keyword tersebut sudah nonaktif atau sudah dihapus.';
          return;
        }
        renderFaqRules();
        await persistFaqRules();
      });
    });
  } catch { /* riwayat opsional */ }
}

async function ensureInboxLoaded() {
  await Promise.all([
    loadChatConversations(),
    loadFollowupHistory(),
    loadFollowupTemplates(),
    loadFaqRules(),
  ]);
  refreshUnreadBadge();
  state.chatInboxLoaded = true;
}

$('#followup-template-save').addEventListener('click', async () => {
  const statusEl = $('#followup-template-status');
  const button = $('#followup-template-save');
  button.disabled = true;
  try {
    const res = await fetch('/api/orders/unpaid-followup/templates', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        attempt1: $('#followup-template-1').value,
        attempt2: $('#followup-template-2').value,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal menyimpan template.');
    state.followupTemplates = data;
    statusEl.textContent = 'Template follow-up tersimpan.';
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal menyimpan template.';
  } finally {
    button.disabled = false;
  }
});

$('#faq-rule-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const keyword = $('#faq-keyword').value.trim();
  const reply = $('#faq-reply').value.trim();
  if (!keyword || !reply) return;
  state.faqState.rules.push({ id: `rule_${Date.now()}`, keyword, reply, enabled: true });
  $('#faq-rule-form').reset();
  renderFaqRules();
  await persistFaqRules();
});

$('#faq-schedule-save').addEventListener('click', async () => {
  await persistFaqRules();
});

$('#faq-run-button').addEventListener('click', async () => {
  const statusEl = $('#faq-status');
  const button = $('#faq-run-button');
  button.disabled = true;
  statusEl.textContent = 'Menjalankan auto-reply FAQ...';
  try {
    const res = await fetch('/api/chat/faq/run', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal menjalankan auto-reply.');
    statusEl.textContent = data.note || `${data.checked || 0} percakapan diperiksa, ${data.replied || 0} dibalas otomatis.`;
    if (data.lastRunAt) state.faqState.lastRunAt = data.lastRunAt;
    await loadFaqLog();
    if (state.currentView === 'inbox') loadChatConversations({ silent: true });
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal menjalankan auto-reply.';
  } finally {
    button.disabled = false;
  }
});

$('#chat-refresh-button').addEventListener('click', async () => {
  await loadChatConversations();
  refreshUnreadBadge();
});
$('#chat-read-all-button').addEventListener('click', markAllChatsRead);
$('#chat-read-button').addEventListener('click', () => {
  if (state.chatSelected) markConversationRead(state.chatSelected);
});
document.querySelectorAll('[data-chat-filter]').forEach((button) => {
  button.addEventListener('click', async () => {
    document.querySelectorAll('[data-chat-filter]').forEach((b) => b.classList.remove('active'));
    button.classList.add('active');
    state.chatFilter = button.dataset.chatFilter || 'unread';
    await loadChatConversations();
  });
});
$('#chat-search').addEventListener('input', (event) => {
  state.chatSearch = event.target.value;
  renderChatConversations();
});
async function toggleChatFlag(kind) {
  const conv = state.chatSelected;
  if (!conv) return;
  const statusEl = $('#chat-status');
  const currentlyOn = Boolean(conv[kind === 'pin' ? 'pinned' : 'mute']);
  const action = kind === 'pin' ? (currentlyOn ? 'unpin' : 'pin') : (currentlyOn ? 'unmute' : 'mute');
  try {
    const res = await fetch(`/api/chat/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ conversation_id: String(conv.conversation_id), shopId: conv.shop_id }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Gagal ${action} percakapan.`);
    if (kind === 'pin') conv.pinned = !currentlyOn;
    else conv.mute = !currentlyOn;
    statusEl.textContent = kind === 'pin' ? (conv.pinned ? 'Percakapan di-pin.' : 'Pin dilepas.') : (conv.mute ? 'Percakapan di-mute.' : 'Mute dilepas.');
    renderChatThread();
    await loadChatConversations({ silent: true });
  } catch (error) {
    statusEl.textContent = error.message || 'Aksi gagal (mungkin butuh izin API Seller Chat).';
  }
}
$('#chat-pin-button').addEventListener('click', () => toggleChatFlag('pin'));
$('#chat-mute-button').addEventListener('click', () => toggleChatFlag('mute'));
$('#chat-reply-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const conv = state.chatSelected;
  const input = $('#chat-reply-input');
  const button = $('#chat-reply-button');
  const statusEl = $('#chat-status');
  const text = input.value.trim();
  if (!conv || !text) return;
  button.disabled = true;
  try {
    const res = await fetch('/api/chat/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ to_id: Number(conv.to_id), text }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal mengirim pesan.');
    input.value = '';
    statusEl.textContent = 'Pesan terkirim.';
    const messagesRes = await fetch(`/api/chat/messages?conversation_id=${encodeURIComponent(conv.conversation_id)}&page_size=50`);
    if (messagesRes.ok) {
      const payload = await messagesRes.json().catch(() => ({}));
      state.chatMessages = (payload?.response?.messages || []).slice().reverse();
      renderChatThread();
    }
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal mengirim pesan.';
  } finally {
    button.disabled = false;
  }
});
$('#followup-dry-button').addEventListener('click', () => runUnpaidFollowup(true));
$('#followup-run-button').addEventListener('click', () => runUnpaidFollowup(false));
$('#followup-refresh-history-button').addEventListener('click', loadFollowupHistory);

function renderAffiliate() {
  const entries = (state.affiliateEntries || []).slice(0, 50);
  const totalOrders = entries.reduce((sum, item) => sum + Number(item.orders || 0), 0);
  const totalGmv = entries.reduce((sum, item) => sum + Number(item.gmv || 0), 0);
  const totalCommission = entries.reduce((sum, item) => sum + Number(item.commission || 0), 0);
  const avgRate = totalGmv > 0 ? ((totalCommission / totalGmv) * 100).toFixed(1) : '0';
  $('#aff-orders-total').textContent = format(totalOrders);
  $('#aff-gmv-total').textContent = rupiah(totalGmv);
  $('#aff-commission-total').textContent = rupiah(totalCommission);
  $('#aff-rate').textContent = `${avgRate}%`;
  $('#affiliate-table-body').innerHTML = entries.length
    ? entries.map((item) => {
      const rate = item.gmv > 0 ? ((item.commission / item.gmv) * 100).toFixed(1) : '0';
      return `<tr><td>${escapeHtml(item.date)}</td><td><strong>${escapeHtml(item.name || 'Affiliate')}</strong></td><td>${format(item.orders)}</td><td>${rupiah(item.gmv)}</td><td>${rupiah(item.commission)}</td><td>${rate}%</td></tr>`;
    }).join('')
    : '<tr><td colspan="6" class="empty-state">Belum ada data Shopee Affiliate.</td></tr>';
}

function renderVideo() {
  const entries = (state.videoEntries || []).slice(0, 50);
  const totalViews = entries.reduce((sum, item) => sum + Number(item.views || 0), 0);
  const totalOrders = entries.reduce((sum, item) => sum + Number(item.orders || 0), 0);
  const totalGmv = entries.reduce((sum, item) => sum + Number(item.gmv || 0), 0);
  $('#vid-count-total').textContent = format(entries.length);
  $('#vid-views-total').textContent = format(totalViews);
  $('#vid-orders-total').textContent = format(totalOrders);
  $('#vid-gmv-total').textContent = rupiah(totalGmv);
  $('#video-table-body').innerHTML = entries.length
    ? entries.map((item) => `<tr><td>${escapeHtml(item.date)}</td><td><strong>${escapeHtml(item.title || 'Video Shopee')}</strong></td><td>${format(item.views)}</td><td>${format(item.likes || 0)}</td><td>${format(item.orders)}</td><td>${rupiah(item.gmv)}</td></tr>`).join('')
    : '<tr><td colspan="6" class="empty-state">Belum ada data Shopee Video.</td></tr>';
}

$('#affiliate-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const entry = {
    shopId: state.activeShopId || 'all',
    date: $('#aff-date').value,
    name: $('#aff-name').value.trim(),
    orders: Number($('#aff-orders').value || 0),
    gmv: Number($('#aff-gmv').value || 0),
    commission: Number($('#aff-commission').value || 0),
  };
  const response = await fetch('/api/affiliates', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(entry),
  });
  if (response.ok) {
    state.affiliateEntries = (await response.json()).entries || [];
    $('#affiliate-form').reset();
    $('#affiliate-status').textContent = `Data affiliate ${entry.date} tersimpan.`;
    renderAffiliate();
  }
});

$('#affiliate-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const text = await file.text();
  const entries = text.split(/\r?\n/).slice(1).map((line) => {
    const [date, name, orders, gmv, commission] = line.split(',').map((part) => part?.trim());
    return { shopId: state.activeShopId || 'all', date, name, orders: Number(orders || 0), gmv: Number(gmv || 0), commission: Number(commission || 0) };
  }).filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date || ''));
  if (!entries.length) {
    $('#affiliate-status').textContent = 'CSV affiliate tidak memiliki baris tanggal valid (YYYY-MM-DD).';
    return;
  }
  const response = await fetch('/api/affiliates', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ entries }),
  });
  if (response.ok) {
    state.affiliateEntries = (await response.json()).entries || [];
    $('#affiliate-status').textContent = `${entries.length} baris affiliate diimpor.`;
    renderAffiliate();
  }
});

$('#sync-affiliate-button').addEventListener('click', async () => {
  const button = $('#sync-affiliate-button');
  button.disabled = true;
  $('#affiliate-status').textContent = 'Mengambil data dari Shopee Affiliate API...';
  try {
    const res = await fetch('/api/affiliates/sync', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      $('#affiliate-status').textContent = data.error || 'Gagal menarik data Shopee Affiliate.';
      return;
    }
    state.affiliateEntries = data.entries || [];
    $('#affiliate-status').textContent = `${data.synced || 0} data affiliate disinkronkan.`;
    renderAffiliate();
  } catch {
    $('#affiliate-status').textContent = 'Gagal menghubungi server saat sinkronisasi affiliate.';
  } finally {
    button.disabled = false;
  }
});

$('#video-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const entry = {
    shopId: state.activeShopId || 'all',
    date: $('#vid-date').value,
    title: $('#vid-title').value.trim(),
    views: Number($('#vid-views').value || 0),
    likes: 0,
    orders: Number($('#vid-orders').value || 0),
    gmv: Number($('#vid-gmv').value || 0),
  };
  const response = await fetch('/api/videos', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(entry),
  });
  if (response.ok) {
    state.videoEntries = (await response.json()).entries || [];
    $('#video-form').reset();
    $('#video-status').textContent = `Data video ${entry.date} tersimpan.`;
    renderVideo();
  }
});

$('#video-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const text = await file.text();
  const entries = text.split(/\r?\n/).slice(1).map((line) => {
    const [date, title, views, likes, orders, gmv] = line.split(',').map((part) => part?.trim());
    return { shopId: state.activeShopId || 'all', date, title, views: Number(views || 0), likes: Number(likes || 0), orders: Number(orders || 0), gmv: Number(gmv || 0) };
  }).filter((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.date || ''));
  if (!entries.length) {
    $('#video-status').textContent = 'CSV video tidak memiliki baris tanggal valid (YYYY-MM-DD).';
    return;
  }
  const response = await fetch('/api/videos', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ entries }),
  });
  if (response.ok) {
    state.videoEntries = (await response.json()).entries || [];
    $('#video-status').textContent = `${entries.length} baris video diimpor.`;
    renderVideo();
  }
});

$('#sync-video-button').addEventListener('click', async () => {
  const button = $('#sync-video-button');
  button.disabled = true;
  $('#video-status').textContent = 'Mengambil data dari Shopee Video API...';
  try {
    const res = await fetch('/api/videos/sync', { method: 'POST' });
    const data = await res.json();
    if (!res.ok) {
      $('#video-status').textContent = data.error || 'Gagal menarik data Shopee Video.';
      return;
    }
    state.videoEntries = data.entries || [];
    $('#video-status').textContent = `${data.synced || 0} data video disinkronkan.`;
    renderVideo();
  } catch {
    $('#video-status').textContent = 'Gagal menghubungi server saat sinkronisasi video.';
  } finally {
    button.disabled = false;
  }
});

/* Quick replies */
function loadQuickReplies() {
  try {
    const stored = JSON.parse(localStorage.getItem(QUICK_REPLY_STORAGE_KEY) || 'null');
    if (Array.isArray(stored) && stored.length) {
      state.quickReplies = stored.filter((item) => item && item.label && item.text);
      return;
    }
  } catch { /* fallback ke template bawaan */ }
  state.quickReplies = DEFAULT_QUICK_REPLIES.map((item) => ({ ...item }));
}

function saveQuickReplies() {
  try { localStorage.setItem(QUICK_REPLY_STORAGE_KEY, JSON.stringify(state.quickReplies)); } catch { /* storage bisa diblokir */ }
}

function renderQuickReplies() {
  const container = $('#chat-quick-replies');
  if (!container) return;
  const groups = {};
  (state.quickReplies || []).forEach((item, index) => {
    const category = item.category || 'Umum';
    if (!groups[category]) groups[category] = [];
    groups[category].push({ ...item, index });
  });
  container.innerHTML = Object.entries(groups).map(([category, items]) => `<div class="quick-reply-group"><span class="quick-reply-group-label">${escapeHtml(category)}</span>${items.map((item) => `<button type="button" class="quick-reply-chip${item.custom ? ' custom' : ''}" data-quick-reply="${item.index}" title="${escapeHtml(item.text)}">${escapeHtml(item.label)}</button>`).join('')}</div>`).join('');
  container.querySelectorAll('[data-quick-reply]').forEach((button) => {
    button.addEventListener('click', () => {
      const item = state.quickReplies[Number(button.dataset.quickReply)];
      const input = $('#chat-reply-input');
      if (!item || !input) return;
      input.value = item.text;
      input.focus();
    });
  });
}

/* Theme */
let themeMode = 'auto';
const darkMediaQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function resolveTheme(mode) {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return darkMediaQuery?.matches ? 'dark' : 'light';
}

function applyTheme(mode) {
  themeMode = ['light', 'dark', 'auto'].includes(mode) ? mode : 'auto';
  const actual = resolveTheme(themeMode);
  if (actual === 'dark') document.documentElement.dataset.theme = 'dark';
  else delete document.documentElement.dataset.theme;
  try { localStorage.setItem(THEME_STORAGE_KEY, themeMode); } catch { /* abaikan */ }
  const button = $('#theme-toggle-button');
  if (button) button.textContent = `Tema: ${themeMode === 'auto' ? 'Otomatis' : themeMode === 'dark' ? 'Gelap' : 'Terang'}`;
}

if (darkMediaQuery?.addEventListener) {
  darkMediaQuery.addEventListener('change', () => {
    if (themeMode === 'auto') applyTheme('auto');
  });
}

/* Global search */
function buildGlobalSearchResults(query) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const results = [];
  for (const [view, meta] of Object.entries(VIEW_META)) {
    if (meta.title.toLowerCase().includes(q) || meta.subtitle.toLowerCase().includes(q)) {
      results.push({ group: 'Halaman', label: meta.title, sub: meta.subtitle, type: 'page', value: view });
    }
  }
  for (const product of state.products || []) {
    if (`${product.name} ${product.sku || ''} ${product.id}`.toLowerCase().includes(q)) {
      results.push({ group: 'Produk', label: product.name, sub: `Stok ${product.stock} · Terjual ${product.orders7d || 0}`, type: 'product', value: product.name });
    }
  }
  for (const order of state.orders || []) {
    if (String(order.orderSn || '').toLowerCase().includes(q)) {
      results.push({ group: 'Pesanan', label: order.orderSn, sub: `${order.status} · ${rupiah(order.totalAmount)}`, type: 'order', value: order.orderSn });
    }
  }
  for (const item of state.keywords || []) {
    if (String(item.keyword || '').toLowerCase().includes(q)) {
      results.push({ group: 'Keyword', label: item.keyword, sub: `Volume ${format(item.volume)}`, type: 'keyword', value: item.keyword });
    }
  }
  return results.slice(0, 18);
}

function renderGlobalSearch() {
  const input = $('#global-search');
  const panel = $('#global-search-results');
  if (!input || !panel) return;
  const query = input.value.trim();
  if (!query) {
    panel.hidden = true;
    panel.innerHTML = '';
    return;
  }
  const results = buildGlobalSearchResults(query);
  panel.hidden = false;
  if (!results.length) {
    panel.innerHTML = '<p class="search-empty">Tidak ada hasil.</p>';
    return;
  }
  const groups = [];
  let lastGroup = '';
  for (const item of results) {
    if (item.group !== lastGroup) {
      groups.push(`<div class="search-group-label">${escapeHtml(item.group)}</div>`);
      lastGroup = item.group;
    }
    groups.push(`<button type="button" class="search-result" data-search-type="${escapeHtml(item.type)}" data-search-value="${escapeHtml(item.value)}">${escapeHtml(item.label)}<small>${escapeHtml(item.sub || '')}</small></button>`);
  }
  panel.innerHTML = groups.join('');
  panel.querySelectorAll('[data-search-result], [data-search-type]').forEach((button) => {
    button.addEventListener('click', () => {
      const type = button.dataset.searchType;
      const value = button.dataset.searchValue;
      if (type === 'page') setActiveView(value);
      else if (type === 'product') {
        state.productSearch = value;
        const searchInput = $('#product-search');
        if (searchInput) searchInput.value = value;
        renderProductTable();
        state.activeSubtab.products = 'products-list';
        saveSubtabState();
        setActiveView('products');
      } else if (type === 'order') {
        state.orderSearch = value;
        const searchInput = $('#order-search');
        if (searchInput) searchInput.value = value;
        renderOrders();
        setActiveView('orders');
      } else if (type === 'keyword') {
        setActiveView('titles');
      }
      panel.hidden = true;
      input.value = '';
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });
}

/* Ads campaign management */
function toShopeeDateInput(dateValue) {
  const match = String(dateValue || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
}

function todayInputDate(offsetDays = 0) {
  const date = new Date(Date.now() + offsetDays * 86400000);
  return date.toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
}

async function loadAdsCampaigns() {
  const statusEl = $('#ads-campaign-status');
  const button = $('#ads-campaigns-load-button');
  const startInput = $('#ads-camp-start');
  const endInput = $('#ads-camp-end');
  if (startInput && !startInput.value) startInput.value = state.from || todayInputDate(-6);
  if (endInput && !endInput.value) endInput.value = state.to || todayInputDate(0);
  const params = new URLSearchParams();
  if (startInput?.value) params.set('start_date', toShopeeDateInput(startInput.value));
  if (endInput?.value) params.set('end_date', toShopeeDateInput(endInput.value));
  if ($('#ads-camp-all')?.checked) params.set('include_all', '1');
  if (state.activeShopId) params.set('shopId', state.activeShopId);
  if (button) button.disabled = true;
  if (statusEl) statusEl.textContent = 'Memuat campaign iklan...';
  try {
    const res = await fetch(`/api/ads/campaigns?${params.toString()}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal memuat campaign iklan.');
    state.adsCampaigns = data.campaigns || [];
    state.adsEditHistory = data.editHistory || {};
    state.adsCampaignsLoaded = true;
    renderAdsCampaigns(data);
    renderCampaignHistory();
    if (state.currentView === 'tasks') renderTaskCenter();
  } catch (error) {
    if (statusEl) statusEl.textContent = error.message || 'Gagal memuat campaign iklan.';
  } finally {
    if (button) button.disabled = false;
  }
}

function renderAdsCampaigns(data = {}) {
  const statusEl = $('#ads-campaign-status');
  const summaryEl = $('#ads-campaign-summary');
  const tableEl = $('#ads-campaign-table');
  const campaigns = [...(state.adsCampaigns || [])].sort((a, b) => (b.performance?.expense || 0) - (a.performance?.expense || 0));
  const ongoing = campaigns.filter((c) => c.status === 'ongoing');
  const totalBudget = ongoing.reduce((sum, c) => sum + Number(c.budget || 0), 0);
  const totalSpend = campaigns.reduce((sum, c) => sum + Number(c.performance?.expense || 0), 0);
  const totalGmv = campaigns.reduce((sum, c) => sum + Number(c.performance?.broadGmv || 0), 0);
  if (statusEl) {
    const range = data.range ? `${data.range.startDate} s/d ${data.range.endDate}` : '-';
    statusEl.textContent = `${campaigns.length} campaign ditampilkan (${ongoing.length} aktif) · periode ${range}.${campaigns.length > 120 ? ' Menampilkan 120 teratas.' : ''}`;
  }
  if (summaryEl) {
    summaryEl.innerHTML = [
      ['Campaign', format(campaigns.length)],
      ['Aktif', format(ongoing.length)],
      ['Budget aktif/hari', rupiah(totalBudget)],
      ['Spend · GMV (incl. PPN)', `${rupiah(totalSpend)} · ${rupiah(totalGmv)}`],
    ].map(([label, value]) => `<div class="metric-chip"><span>${label}</span><strong>${value}</strong></div>`).join('');
  }
  if (!tableEl) return;
  const rows = campaigns.slice(0, 120);
  const todayWib = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  tableEl.innerHTML = rows.length ? `<table><thead><tr><th>Campaign</th><th>Status</th><th>Budget</th><th>Target ROAS</th><th>Spend</th><th>GMV</th><th>ROAS</th><th>Aksi</th></tr></thead><tbody>${rows.map((c) => {
    const perf = c.performance || {};
    const roas = Number(perf.broadRoas || perf.directRoas || 0);
    const record = state.adsEditHistory[String(c.campaignId)] || {};
    const editedToday = record.lastEditDate === todayWib;
    const learningUntil = Number(record.lastEditAt || 0) + 7 * 86400000;
    const learning = learningUntil > Date.now();
    const lockedAll = editedToday;
    const lockedSetting = editedToday || learning;
    const guardNote = editedToday
      ? 'Diubah hari ini, tunggu besok.'
      : (learning ? `Masa belajar 7 hari sampai ${new Date(learningUntil).toLocaleDateString('id-ID')}.` : '');
    const canPause = c.status === 'ongoing';
    const canResume = ['paused', 'ended'].includes(c.status);
    const actions = [
      canPause ? `<button type="button" class="link-button" data-camp-action="pause" data-camp-id="${escapeHtml(c.campaignId)}"${lockedAll ? ' disabled title="Guardrail: sudah diubah hari ini"' : ''}>Pause</button>` : '',
      canResume ? `<button type="button" class="link-button" data-camp-action="resume" data-camp-id="${escapeHtml(c.campaignId)}"${lockedAll ? ' disabled title="Guardrail: sudah diubah hari ini"' : ''}>Lanjutkan</button>` : '',
      `<button type="button" class="link-button" data-camp-action="change_budget" data-camp-id="${escapeHtml(c.campaignId)}"${lockedSetting ? ' disabled title="Guardrail: terkunci"' : ''}>Ubah budget</button>`,
      `<button type="button" class="link-button" data-camp-action="change_roas_target" data-camp-id="${escapeHtml(c.campaignId)}"${lockedSetting ? ' disabled title="Guardrail: terkunci"' : ''}>Target ROAS</button>`,
    ].filter(Boolean).join('');
    return `<tr>
      <td><strong>${escapeHtml(String(c.name || '').slice(0, 80))}</strong><small>${escapeHtml(c.adType || 'manual')} · ID ${escapeHtml(c.campaignId)}${c.shopName && state.activeShopId === 'all' ? ` · ${escapeHtml(c.shopName)}` : ''}${guardNote ? ` · ${escapeHtml(guardNote)}` : ''}</small></td>
      <td><span class="priority ${c.status === 'ongoing' ? 'priority-rendah' : 'priority-sedang'}">${escapeHtml(c.status || '-')}</span></td>
      <td>${rupiah(c.budget)}</td>
      <td>${Number(c.roasTarget || 0) || '-'}</td>
      <td>${rupiah(perf.expense)}</td>
      <td>${rupiah(perf.broadGmv)}</td>
      <td>${roas ? `${roas.toFixed(2)}x` : '-'}</td>
      <td><div class="campaign-actions">${actions}</div></td>
    </tr>`;
  }).join('')}</tbody></table>` : '<p class="empty-state">Tidak ada campaign iklan pada periode ini.</p>';
  tableEl.querySelectorAll('[data-camp-action]').forEach((button) => {
    button.addEventListener('click', async () => {
      const campaign = (state.adsCampaigns || []).find((c) => String(c.campaignId) === button.dataset.campId);
      if (!campaign) return;
      const action = button.dataset.campAction;
      const payload = {
        shopId: campaign.shopId || (state.activeShopId !== 'all' ? state.activeShopId : ''),
        campaign_id: Number(campaign.campaignId),
        edit_action: action,
        mode: campaign.adType === 'gms' ? 'gms' : 'manual',
      };
      const perf = campaign.performance || {};
      const contextNote = `Spend ${rupiah(perf.expense || 0)} · GMV ${rupiah(perf.broadGmv || 0)} · ROAS ${(Number(perf.broadRoas || perf.directRoas || 0) || 0).toFixed(2)}x`;
      if (action === 'change_budget') {
        const current = Number(campaign.budget || 0);
        const next = await uiPrompt({
          title: 'Ubah budget harian',
          message: `${campaign.name} — ${contextNote}. Ubah maksimal 1× per hari dan bertahap ±10–20% agar tidak merusak fase belajar.`,
          label: 'Budget harian baru (Rp)',
          type: 'number',
          value: String(current),
          min: 1,
          step: 1000,
          inputmode: 'numeric',
          hint: current > 0 ? `Rentang aman saat ini: ${rupiah(Math.round(current * 0.8))} – ${rupiah(Math.round(current * 1.2))}` : '',
          confirmText: 'Simpan budget',
          validate: (value) => {
            if (!Number.isFinite(value) || value <= 0) return 'Budget harus angka lebih besar dari 0.';
            if (current > 0 && Math.abs(value - current) / current > 0.2001) return 'Perubahan budget maksimal 20% dari nilai saat ini.';
            return '';
          },
        });
        if (next === null) return;
        payload.daily_budget = Number(next);
      }
      if (action === 'change_roas_target') {
        const current = Number(campaign.roasTarget || 0);
        const next = await uiPrompt({
          title: 'Ubah target ROAS',
          message: `${campaign.name} — ${contextNote}. Ubah maksimal 1× per hari dan bertahap; perubahan setting mereset fase belajar 7 hari.`,
          label: 'Target ROAS baru',
          type: 'number',
          value: String(current || ''),
          min: 0.01,
          step: 0.1,
          inputmode: 'decimal',
          hint: current > 0 ? `Rentang aman saat ini: ${(current * 0.8).toFixed(1)} – ${(current * 1.2).toFixed(1)}` : '',
          confirmText: 'Simpan target',
          validate: (value) => {
            if (!Number.isFinite(value) || value <= 0) return 'Target ROAS harus angka lebih besar dari 0.';
            if (current > 0 && Math.abs(value - current) / current > 0.2001) return 'Perubahan target ROAS maksimal 20% dari nilai saat ini.';
            return '';
          },
        });
        if (next === null) return;
        payload.roas_target = Number(next);
      }
      if (action === 'pause' || action === 'resume') {
        const label = action === 'pause' ? 'Pause' : 'Lanjutkan';
        const ok = await uiConfirm({
          title: `${label} campaign?`,
          message: `${campaign.name} — ${contextNote}. ${action === 'pause' ? 'Campaign akan berhenti mengeluarkan biaya.' : 'Campaign akan mulai berjalan lagi.'} Jangan on/off berulang dalam sehari.`,
          confirmText: label,
          danger: action === 'pause',
        });
        if (!ok) return;
      }
      button.disabled = true;
      if (statusEl) statusEl.textContent = 'Mengirim perubahan ke Shopee Ads...';
      try {
        const res = await fetch('/api/ads/campaign/edit', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const result = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(result.error || 'Gagal mengubah campaign.');
        if (statusEl) statusEl.textContent = 'Perubahan campaign tersimpan. Memuat ulang...';
        await loadAdsCampaigns();
      } catch (error) {
        if (statusEl) statusEl.textContent = error.message || 'Gagal mengubah campaign.';
        button.disabled = false;
      }
    });
  });
}

function renderCampaignHistory() {
  const container = $('#ads-campaign-history');
  if (!container) return;
  const history = state.adsEditHistory || {};
  const byId = Object.fromEntries((state.adsCampaigns || []).map((c) => [String(c.campaignId), c]));
  const rows = Object.entries(history)
    .map(([id, rec]) => ({ id, ...rec }))
    .filter((rec) => rec.lastEditAt)
    .sort((a, b) => Number(b.lastEditAt) - Number(a.lastEditAt));
  if (!rows.length) {
    container.innerHTML = '<p class="empty-state">Belum ada riwayat perubahan campaign dari dashboard.</p>';
    return;
  }
  container.innerHTML = `<table><thead><tr><th>Waktu</th><th>Campaign</th><th>Aksi</th><th>Status Guardrail</th></tr></thead><tbody>${rows.slice(0, 50).map((rec) => {
    const campaign = byId[rec.id];
    const unlock = Number(rec.lastEditAt) + 7 * 86400000;
    const learning = unlock > Date.now();
    return `<tr>
      <td>${escapeHtml(new Date(Number(rec.lastEditAt)).toLocaleString('id-ID'))}</td>
      <td><strong>${escapeHtml(campaign ? String(campaign.name).slice(0, 60) : `Campaign ${rec.id}`)}</strong><small>ID ${escapeHtml(rec.id)}</small></td>
      <td>${escapeHtml(rec.lastAction || '-')}</td>
      <td>${learning ? `<span class="priority priority-sedang">Masa belajar s/d ${escapeHtml(new Date(unlock).toLocaleDateString('id-ID'))}</span>` : '<span class="priority priority-rendah">Boleh diubah</span>'}</td>
    </tr>`;
  }).join('')}</tbody></table>`;
}

/* Ads recommendations, keywords & hourly */
function populateAdsKeywordProducts() {
  const select = $('#ads-keyword-product');
  if (!select) return;
  const current = select.value;
  select.innerHTML = (state.products || []).filter((p) => /^\d+$/.test(String(p.id))).slice(0, 150).map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(String(p.name || '').slice(0, 60))}</option>`).join('');
  if (current && [...select.options].some((opt) => opt.value === current)) select.value = current;
}

async function loadAdsRecommendations() {
  const statusEl = $('#ads-insights-status');
  const container = $('#ads-recommendations');
  statusEl.textContent = 'Memuat rekomendasi produk iklan...';
  try {
    const res = await fetch('/api/ads/recommendations');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal memuat rekomendasi produk iklan.');
    const list = data?.response || data || [];
    const items = Array.isArray(list) ? list : (list.item_list || list.items || []);
    const byId = Object.fromEntries((state.products || []).map((p) => [String(p.id), p]));
    statusEl.textContent = `${items.length} produk direkomendasikan untuk diiklankan.`;
    container.innerHTML = items.length ? `<table><thead><tr><th>Item ID</th><th>Produk</th><th>Status</th><th>Tag</th><th>Promosi</th><th>Aksi</th></tr></thead><tbody>${items.slice(0, 60).map((item) => {
      const product = byId[String(item.item_id)];
      return `<tr>
        <td>${escapeHtml(item.item_id)}</td>
        <td><strong>${escapeHtml(product ? String(product.name).slice(0, 65) : '-')}</strong>${product ? `<small>Stok ${product.stock} · Order ${product.orders7d || 0}</small>` : ''}</td>
        <td>${escapeHtml((item.item_status_list || []).join(', ') || '-')}</td>
        <td>${escapeHtml((item.sku_tag_list || []).join(', ') || '-')}</td>
        <td>${escapeHtml((item.ongoing_ad_type_list || []).join(', ') || '-')}</td>
        <td><button type="button" class="link-button" data-ad-prep-campaign="${escapeHtml(item.item_id)}">Siapkan campaign</button></td>
      </tr>`;
    }).join('')}</tbody></table>` : '<p class="empty-state">Belum ada rekomendasi produk iklan.</p>';
    container.querySelectorAll('[data-ad-prep-campaign]').forEach((button) => {
      button.addEventListener('click', () => prepareAdsCampaign(Number(button.dataset.adPrepCampaign)));
    });
    populateAdsKeywordProducts();
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal memuat rekomendasi produk iklan.';
  }
}

async function loadAdsKeywords() {
  const statusEl = $('#ads-insights-status');
  const container = $('#ads-keywords');
  const itemId = $('#ads-keyword-product')?.value;
  if (!itemId) return;
  statusEl.textContent = 'Memuat rekomendasi keyword...';
  try {
    const res = await fetch(`/api/ads/keywords?item_id=${encodeURIComponent(itemId)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal memuat rekomendasi keyword.');
    const body = data?.response || data || {};
    const list = body.keyword_list || body.list || (Array.isArray(body) ? body : []);
    const rows = Array.isArray(list) ? list : [];
    statusEl.textContent = rows.length ? `${rows.length} rekomendasi keyword.` : 'Belum ada rekomendasi keyword untuk produk ini.';
    if (!rows.length) {
      container.innerHTML = '<p class="empty-state">Tidak ada data keyword.</p>';
      return;
    }
    const keys = Object.keys(rows[0]).filter((key) => typeof rows[0][key] !== 'object').slice(0, 8);
    container.innerHTML = `<table><thead><tr>${keys.map((key) => `<th>${escapeHtml(key.replace(/_/g, ' '))}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, 50).map((row) => `<tr>${keys.map((key) => `<td>${escapeHtml(row[key] ?? '-')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal memuat rekomendasi keyword.';
  }
}

async function loadAdsHourly() {
  const statusEl = $('#ads-insights-status');
  const container = $('#ads-hourly');
  const input = $('#ads-hourly-date');
  if (input && !input.value) input.value = todayInputDate(0);
  const dateValue = input?.value || todayInputDate(0);
  const match = dateValue.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const performanceDate = match ? `${match[3]}-${match[2]}-${match[1]}` : '';
  if (!performanceDate) {
    statusEl.textContent = 'Pilih tanggal terlebih dahulu.';
    return;
  }
  statusEl.textContent = 'Memuat performa iklan per jam...';
  try {
    const res = await fetch(`/api/ads/hourly?performance_date=${encodeURIComponent(performanceDate)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal memuat performa iklan per jam.');
    const body = data?.response || data || {};
    const list = body.hourly_performance_list || body.list || body.hourly_list || (Array.isArray(body) ? body : []);
    const rows = Array.isArray(list) ? list : [];
    statusEl.textContent = rows.length ? `Performa per jam ${performanceDate}: ${rows.length} baris.` : 'Belum ada data performa per jam pada tanggal ini.';
    if (!rows.length) {
      container.innerHTML = '<p class="empty-state">Tidak ada data performa per jam.</p>';
      return;
    }
    const keys = Object.keys(rows[0]).filter((key) => typeof rows[0][key] !== 'object').slice(0, 8);
    container.innerHTML = `<table><thead><tr>${keys.map((key) => `<th>${escapeHtml(key.replace(/_/g, ' '))}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${keys.map((key) => `<td>${escapeHtml(row[key] ?? '-')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    const chartEl = $('#ads-hourly-chart');
    if (chartEl) {
      const sorted = [...rows].sort((a, b) => Number(a.hour ?? 0) - Number(b.hour ?? 0));
      const maxVal = Math.max(1, ...sorted.map((r) => Math.max(Number(r.expense || 0), Number(r.broad_gmv || r.direct_gmv || 0))));
      chartEl.innerHTML = sorted.map((r) => {
        const expense = Number(r.expense || 0);
        const gmv = Number(r.broad_gmv || r.direct_gmv || 0);
        const expH = Math.max(2, Math.round((expense / maxVal) * 72));
        const gmvH = Math.max(2, Math.round((gmv / maxVal) * 72));
        return `<div class="chart-col" title="Jam ${escapeHtml(r.hour)} · Biaya ${rupiah(expense)} · GMV ${rupiah(gmv)}"><div class="chart-bars"><span class="chart-bar chart-bar-profit" style="height:${gmvH}px"></span><span class="chart-bar chart-bar-gross" style="height:${expH}px"></span></div><span class="chart-label">${escapeHtml(String(r.hour ?? '').padStart(2, '0'))}:00</span></div>`;
      }).join('');
    }
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal memuat performa iklan per jam.';
  }
}

async function prepareAdsCampaign(itemId) {
  const statusEl = $('#ads-insights-status');
  statusEl.textContent = 'Menyiapkan payload campaign dari rekomendasi...';
  try {
    const product = (state.products || []).find((p) => String(p.id) === String(itemId));
    const kwRes = await fetch(`/api/ads/keywords?item_id=${encodeURIComponent(itemId)}`);
    const kwData = await kwRes.json().catch(() => ({}));
    const kwBody = kwData?.response || kwData || {};
    const kwList = kwBody.keyword_list || kwBody.list || (Array.isArray(kwBody) ? kwBody : []);
    const keywords = (Array.isArray(kwList) ? kwList : []).slice(0, 12).map((kw) => (typeof kw === 'string' ? kw : (kw.keyword || kw.keyword_text || kw.name || JSON.stringify(kw)))).filter(Boolean);
    const hpp = product ? Number(lookupHpp(product) || 0) : 0;
    const orders = product ? Number(product.orders7d || 0) : 0;
    const avgPrice = product && orders > 0 && Number(product.revenue || 0) > 0 ? Math.round(Number(product.revenue) / orders) : (hpp > 0 ? Math.round(hpp * 2.2) : 150000);
    const feePct = 8;
    const packing = Number(state.opex?.packingPerOrder || 1000);
    const marginBeforeAds = avgPrice > 0 ? (avgPrice * (1 - feePct / 100) - hpp - packing) / avgPrice : 0;
    const bepRoas = marginBeforeAds > 0 ? Number((1 / marginBeforeAds).toFixed(2)) : 0;
    const suggestedRoas = bepRoas > 0 ? Number((bepRoas * 1.3).toFixed(2)) : 8;
    const payload = {
      campaign_name: `Ads ${String(product?.name || `Item ${itemId}`).slice(0, 60)}`,
      item_id: Number(itemId),
      ad_type: 'manual_product_ads',
      bidding_method: 'auto',
      daily_budget: 100000,
      roas_target: suggestedRoas,
      keywords,
      notes: [
        'Buat campaign manual di Seller Centre / Shopee Ads.',
        `Estimasi harga jual ${rupiah(avgPrice)}, HPP ${rupiah(hpp)}, BEP ROAS ${bepRoas || '-'}x.`,
        'Ikuti aturan: jangan ubah campaign 7 hari pertama, maks 1x/hari, perubahan budget/ROAS maks 20%.',
      ],
    };
    state.adsCampaignPayload = payload;
    $('#ads-payload-body').textContent = JSON.stringify(payload, null, 2);
    $('#ads-payload-modal').hidden = false;
    statusEl.textContent = `Payload campaign untuk item ${itemId} siap (${keywords.length} keyword).`;
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal menyiapkan payload campaign.';
  }
}
$('#ads-payload-close').addEventListener('click', () => { $('#ads-payload-modal').hidden = true; });
$('#ads-payload-modal').addEventListener('click', (event) => { if (event.target === $('#ads-payload-modal')) $('#ads-payload-modal').hidden = true; });
$('#ads-payload-copy').addEventListener('click', async () => {
  if (!state.adsCampaignPayload) return;
  await navigator.clipboard?.writeText(JSON.stringify(state.adsCampaignPayload, null, 2));
  $('#ads-payload-copy').textContent = 'Tersalin';
  setTimeout(() => { $('#ads-payload-copy').textContent = 'Salin JSON'; }, 1200);
});

$('#ads-recommendations-load-button').addEventListener('click', loadAdsRecommendations);
$('#ads-keywords-load-button').addEventListener('click', loadAdsKeywords);
$('#ads-hourly-load-button').addEventListener('click', loadAdsHourly);
$('#ads-hourly-date')?.addEventListener('change', loadAdsHourly);

/* Health, returns & reviews */
const HEALTH_METRICS = {
  shop_rating: { label: 'Rating toko', suffix: '', lowerBetter: false },
  response_rate: { label: 'Response rate chat', suffix: '%', lowerBetter: false },
  csat_rate: { label: 'Kepuasan layanan (CSAT)', suffix: '%', lowerBetter: false },
  late_shipment_rate: { label: 'Keterlambatan kirim', suffix: '%', lowerBetter: true },
  non_fulfillment_rate: { label: 'Order gagal kirim', suffix: '%', lowerBetter: true },
  preparation_time: { label: 'Waktu persiapan', suffix: ' hari', lowerBetter: true },
  cancellation_rate: { label: 'Pembatalan', suffix: '%', lowerBetter: true },
  return_refund_rate: { label: 'Retur & refund', suffix: '%', lowerBetter: true },
  pre_order_listing_rate: { label: 'Listing pre-order', suffix: '%', lowerBetter: true },
};

function healthMetricLabel(name) {
  return HEALTH_METRICS[name]?.label || String(name || '').replace(/_/g, ' ');
}

function healthMetricStatus(metric) {
  const current = Number(metric.current_period);
  const target = Number(metric.target?.value);
  if (!Number.isFinite(current) || !Number.isFinite(target)) return { label: '-', cls: 'priority-sedang' };
  const comparator = metric.target?.comparator || '<';
  const pass = comparator === '>=' ? current >= target : current <= target;
  return { label: pass ? 'Aman' : 'Gagal', cls: pass ? 'priority-rendah' : 'priority-tinggi' };
}

function renderHealth() {
  const payload = state.health;
  if (!payload) return;
  const response = payload.response || {};
  const metrics = response.metric_list || [];
  const overall = response.overall_performance || {};
  const metricMap = Object.fromEntries(metrics.map((m) => [m.metric_name, m]));
  const summaryEl = $('#health-summary');
  const cards = [
    ['Rating toko', `${Number(overall.rating || 0)} / 7`, 'Skor kesehatan keseluruhan'],
    ['CSAT', metricMap.csat_rate ? `${metricMap.csat_rate.current_period}%` : '-', 'Target minimal 70%'],
    ['Response rate', metricMap.response_rate ? `${metricMap.response_rate.current_period}%` : '-', 'Target minimal 60%'],
    ['Retur & refund', metricMap.return_refund_rate ? `${metricMap.return_refund_rate.current_period}%` : '-', 'Target maksimal 5%'],
  ];
  if (summaryEl) {
    summaryEl.innerHTML = cards.map(([label, value, sub], index) => `<article class="stat-card"${index === 0 ? ' data-tone="accent"' : ''}><span>${label}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(sub)}</small></article>`).join('');
  }
  const tableEl = $('#health-metrics');
  if (tableEl) {
    const relevant = metrics.filter((m) => HEALTH_METRICS[m.metric_name] || m.current_period !== null);
    tableEl.innerHTML = relevant.length ? `<table><thead><tr><th>Metrik</th><th>Saat ini</th><th>Sebelumnya</th><th>Target</th><th>Status</th></tr></thead><tbody>${relevant.map((metric) => {
      const meta = HEALTH_METRICS[metric.metric_name] || { suffix: '' };
      const status = healthMetricStatus(metric);
      const target = metric.target ? `${metric.target.comparator} ${metric.target.value}${meta.suffix || ''}` : '-';
      return `<tr><td><strong>${escapeHtml(healthMetricLabel(metric.metric_name))}</strong></td><td>${metric.current_period === null ? '-' : `${metric.current_period}${meta.suffix || ''}`}</td><td>${metric.last_period === null ? '-' : `${metric.last_period}${meta.suffix || ''}`}</td><td>${escapeHtml(target)}</td><td><span class="priority ${status.cls}">${status.label}</span></td></tr>`;
    }).join('')}</tbody></table>` : '<p class="empty-state">Belum ada metrik kesehatan.</p>';
  }
  const trendEl = $('#health-trend');
  if (trendEl) {
    const history = (payload.history || []).slice(-14);
    if (!history.length) {
      trendEl.innerHTML = '<p class="empty-state">Tren akan terisi setelah snapshot harian terkumpul.</p>';
    } else {
      const values = history.map((item) => Number(item.metrics?.csat_rate ?? item.rating * 10 ?? 0));
      const maxVal = Math.max(100, ...values);
      trendEl.innerHTML = history.map((item, index) => {
        const value = values[index];
        const pct = Math.max(4, Math.round((value / maxVal) * 70));
        return `<div class="chart-col" title="${escapeHtml(item.date)} · Rating ${item.rating}/7 · CSAT ${item.metrics?.csat_rate ?? '-'}%"><span class="health-bar${value < 70 ? ' warn' : ''}" style="height:${pct}px"></span><span class="chart-label">${escapeHtml(String(item.date).slice(5))}</span></div>`;
      }).join('');
    }
  }
}

function populateReviewProducts() {
  const select = $('#review-product-select');
  if (!select) return;
  const current = select.value;
  select.innerHTML = (state.products || []).slice(0, 120).map((product) => `<option value="${escapeHtml(product.id)}">${escapeHtml(String(product.name || '').slice(0, 65))}</option>`).join('');
  if (current && [...select.options].some((opt) => opt.value === current)) select.value = current;
}

async function loadHealth() {
  const statusEl = $('#health-status');
  const button = $('#health-refresh-button');
  if (button) button.disabled = true;
  if (statusEl) statusEl.textContent = 'Mengambil metrik kesehatan toko dari Shopee...';
  try {
    const params = new URLSearchParams();
    if (state.activeShopId && state.activeShopId !== 'all') params.set('shopId', state.activeShopId);
    const res = await fetch(`/api/health/shop${params.toString() ? `?${params}` : ''}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal mengambil kesehatan toko.');
    state.health = data;
    state.healthLoaded = true;
    if (statusEl) statusEl.textContent = `Data kesehatan diperbarui ${new Date().toLocaleString('id-ID')}.`;
    renderHealth();
    populateReviewProducts();
  } catch (error) {
    if (statusEl) statusEl.textContent = error.message || 'Gagal mengambil kesehatan toko.';
  } finally {
    if (button) button.disabled = false;
  }
}

async function loadReturns() {
  const statusEl = $('#returns-status');
  const container = $('#returns-table');
  if (statusEl) statusEl.textContent = 'Memuat daftar retur...';
  try {
    const params = new URLSearchParams({ page_size: '20' });
    if (state.activeShopId) params.set('shopId', state.activeShopId);
    const res = await fetch(`/api/returns/list?${params.toString()}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal memuat retur.');
    const list = data?.response?.return || data?.response?.return_list || [];
    state.returnList = list;
    state.returnsLoaded = true;
    if (statusEl) statusEl.textContent = list.length ? `${list.length} kasus retur terbaru. Klik nomor retur untuk detail.` : 'Belum ada kasus retur.';
    if (typeof renderTaskCenter === 'function') renderTaskCenter();
    const formatTime = (value) => {
      const num = Number(value || 0);
      if (!num) return '-';
      const ms = num > 1e12 ? num : num * 1000;
      return new Date(ms).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: '2-digit' });
    };
    container.innerHTML = list.length ? `<table><thead><tr><th>No. Retur</th><th>Status</th><th>Alasan</th><th>Pembeli</th><th>Refund</th><th>Tanggal</th></tr></thead><tbody>${list.slice(0, 20).map((item) => `<tr>
      <td><button type="button" class="link-button" data-return-detail="${escapeHtml(item.return_sn || '')}">${escapeHtml(item.return_sn || '-')}</button>${item.shopName && state.activeShopId === 'all' ? `<small>${escapeHtml(item.shopName)}</small>` : ''}</td>
      <td><span class="result-tag">${escapeHtml(item.status || '-')}</span></td>
      <td>${escapeHtml(item.text_reason || item.reason || '-')}</td>
      <td>${escapeHtml(item.user?.username || '-')}</td>
      <td>${rupiah(item.refund_amount)}</td>
      <td>${escapeHtml(formatTime(item.create_time))}</td>
    </tr>`).join('')}</tbody></table>` : '<p class="empty-state">Belum ada data retur.</p>';
    container.querySelectorAll('[data-return-detail]').forEach((button) => {
      button.addEventListener('click', () => openReturnDetail(button.dataset.returnDetail));
    });
  } catch (error) {
    if (statusEl) statusEl.textContent = error.message || 'Gagal memuat retur.';
    if (container) container.innerHTML = '';
  }
}

async function loadReviews() {
  const select = $('#review-product-select');
  const statusEl = $('#reviews-status');
  const container = $('#reviews-list');
  const product = (state.products || []).find((p) => String(p.id) === String(select?.value));
  if (!product) {
    if (statusEl) statusEl.textContent = 'Belum ada produk untuk dimuat ulasannya.';
    return;
  }
  if (statusEl) statusEl.textContent = 'Memuat ulasan produk...';
  try {
    const query = product.shopId ? `?shopId=${encodeURIComponent(product.shopId)}` : '';
    const res = await fetch(`/api/products/${encodeURIComponent(product.id)}/comments${query}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal memuat ulasan.');
    const comments = data.comments || [];
    state.reviewItems = comments;
    state.reviewProductName = product.name;
    renderReviewInsights(comments);
    if (statusEl) statusEl.textContent = comments.length ? `${comments.length} ulasan terbaru untuk ${product.name}.` : 'Belum ada ulasan untuk produk ini.';
    if (container) {
      container.innerHTML = comments.length ? comments.slice(0, 15).map((item) => {
        const rating = Math.max(0, Math.min(5, Math.round(Number(item.rating || 0))));
        const replyHtml = item.reply ? `<p class="review-reply"><strong>Balasan toko:</strong> ${escapeHtml(item.reply)}</p>` : '';
        const replyBtn = item.commentId && state.role === 'owner' ? `<button type="button" class="link-button" data-review-reply="${escapeHtml(item.commentId)}">${item.reply ? 'Ubah balasan' : 'Balas ulasan'}</button>` : '';
        return `<article class="review-card"><div class="result-head"><strong>${escapeHtml(item.user || 'Pembeli')}</strong><span class="review-stars">${'★'.repeat(rating)}${'☆'.repeat(5 - rating)}</span></div><p>${escapeHtml(item.comment || '(Tanpa komentar)')}</p>${replyHtml}${replyBtn ? `<div class="inline-actions" style="margin-top:6px">${replyBtn}</div>` : ''}</article>`;
      }).join('') : '<p class="empty-state">Belum ada ulasan pembeli.</p>';
      container.querySelectorAll('[data-review-reply]').forEach((button) => {
        button.addEventListener('click', async () => {
          const commentId = Number(button.dataset.reviewReply);
          const existing = comments.find((c) => String(c.commentId) === String(commentId));
          const values = await uiForm({
            title: existing?.reply ? 'Ubah balasan ulasan' : 'Balas ulasan',
            message: `Balasan publik untuk ${item.user || 'pembeli'} (${rating}★). Maksimal 500 karakter.`,
            fields: [{
              name: 'reply',
              label: 'Balasan publik',
              type: 'textarea',
              rows: 4,
              maxlength: 500,
              required: true,
              value: existing?.reply || 'Terima kasih sudah berbelanja di Anyostore, Kak 🙏',
            }],
            confirmText: existing?.reply ? 'Simpan balasan' : 'Kirim balasan',
          });
          if (!values || !String(values.reply || '').trim()) return;
          const replyText = String(values.reply).trim();
          button.disabled = true;
          try {
            const res = await fetch('/api/products/reply-comment', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({
                item_id: Number(product.id),
                comment_id: commentId,
                comment: replyText.trim(),
                shopId: product.shopId || (state.activeShopId !== 'all' ? state.activeShopId : ''),
              }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Gagal membalas ulasan.');
            if (statusEl) statusEl.textContent = 'Balasan ulasan terkirim.';
            await loadReviews();
          } catch (error) {
            if (statusEl) statusEl.textContent = error.message || 'Gagal membalas ulasan (mungkin butuh izin API reply_comment).';
            button.disabled = false;
          }
        });
      });
    }
  } catch (error) {
    if (statusEl) statusEl.textContent = error.message || 'Gagal memuat ulasan.';
  }
}

async function ensureHealthLoaded() {
  populateReviewProducts();
  if (!state.healthLoaded) await loadHealth();
  if (!state.returnsLoaded) await loadReturns();
  if (state.products?.length) loadReviews();
}

$('#audit-log-button').addEventListener('click', async () => {
  const modal = $('#audit-modal');
  const container = $('#audit-log-list');
  modal.hidden = false;
  container.innerHTML = '<p class="empty-state">Memuat audit log...</p>';
  try {
    const res = await fetch('/api/audit-log?limit=100');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal memuat audit log.');
    const items = data.items || [];
    state.auditItems = items;
    container.innerHTML = items.length
      ? `<table><thead><tr><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>Target</th></tr></thead><tbody>${items.map((item) => `<tr>
          <td>${escapeHtml(new Date(item.at).toLocaleString('id-ID'))}</td>
          <td><strong>${escapeHtml(item.actor || '-')}</strong></td>
          <td>${escapeHtml(item.action || '-')}</td>
          <td>${escapeHtml(item.target || '-')}${item.detail && Object.keys(item.detail).length ? `<small>${escapeHtml(JSON.stringify(item.detail))}</small>` : ''}</td>
        </tr>`).join('')}</tbody></table>`
      : '<p class="empty-state">Belum ada aksi tercatat.</p>';
  } catch (error) {
    container.innerHTML = `<p class="empty-state">${escapeHtml(error.message || 'Gagal memuat audit log.')}</p>`;
  }
});
$('#audit-modal-close').addEventListener('click', () => { $('#audit-modal').hidden = true; });
$('#audit-modal').addEventListener('click', (event) => { if (event.target === $('#audit-modal')) $('#audit-modal').hidden = true; });

$('#audit-export-button').addEventListener('click', () => {
  const items = state.auditItems || [];
  if (!items.length) {
    $('#audit-log-list').innerHTML = '<p class="empty-state">Belum ada audit log untuk diexport.</p>';
    return;
  }
  const rows = items.map((item) => [
    new Date(Number(item.at || 0)).toLocaleString('id-ID'),
    item.actor || '',
    item.action || '',
    item.target || '',
    item.detail ? JSON.stringify(item.detail) : '',
  ]);
  downloadCsv('audit-log-shopee.csv', ['Waktu', 'Pengguna', 'Aksi', 'Target', 'Detail'], rows);
});

$('#ads-campaign-export-button').addEventListener('click', () => {
  const campaigns = state.adsCampaigns || [];
  if (!campaigns.length) {
    $('#ads-campaign-status').textContent = 'Muat campaign terlebih dahulu sebelum export.';
    return;
  }
  const rows = campaigns.map((c) => {
    const perf = c.performance || {};
    const rec = state.adsEditHistory[String(c.campaignId)] || {};
    return [
      c.campaignId,
      c.name || '',
      c.shopName || '',
      c.status || '',
      c.adType || '',
      c.budget || 0,
      c.roasTarget ?? '',
      perf.expense || 0,
      perf.broadGmv || 0,
      perf.broadRoas || 0,
      perf.expenseExPpn || 0,
      perf.ppnAmount || 0,
      rec.lastEditAt ? new Date(Number(rec.lastEditAt)).toLocaleString('id-ID') : '',
      rec.lastAction || '',
    ];
  });
  downloadCsv('campaign-shopee.csv', ['Campaign ID', 'Nama', 'Toko', 'Status', 'Tipe', 'Budget', 'Target ROAS', 'Spend (incl. PPN 11%)', 'GMV', 'ROAS', 'Spend sebelum PPN', 'PPN 11%', 'Terakhir diubah', 'Aksi terakhir'], rows);
});

$('#export-pdf-button').addEventListener('click', () => { window.print(); });

$('#bulk-hpp-button').addEventListener('click', async () => {
  const rows = filteredProducts();
  if (!rows.length) {
    $('#hpp-status').textContent = 'Tidak ada produk yang bisa diisi.';
    return;
  }
  const input = await uiPrompt({
    title: 'Isi HPP cepat',
    message: `Isi HPP (Rp) untuk ${rows.length} produk yang sedang tampil.`,
    label: 'HPP per produk (Rp)',
    type: 'number',
    value: '90000',
    min: 0,
    step: 100,
    inputmode: 'numeric',
    confirmText: 'Terapkan ke produk',
    validate: (number) => (!Number.isFinite(number) || number < 0 ? 'HPP harus angka 0 atau lebih.' : ''),
  });
  if (input === null) return;
  const value = Number(input);
  if (!Number.isFinite(value) || value < 0) {
    $('#hpp-status').textContent = 'HPP harus angka 0 atau lebih.';
    return;
  }
  const items = {};
  for (const product of rows) items[product.id] = Math.round(value);
  try {
    const res = await fetch('/api/hpp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ items }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal menyimpan HPP.');
    state.hppMap = data.items || state.hppMap;
    $('#hpp-status').textContent = `HPP ${rupiah(value)} diterapkan ke ${rows.length} produk.`;
    if (state.connected) await loadShopData({ refresh: true });
  } catch (error) {
    $('#hpp-status').textContent = error.message || 'Gagal menyimpan HPP.';
  }
});

async function loadProductHealthScores({ refresh = false } = {}) {
  const statusEl = $('#product-health-status');
  const container = $('#product-health-table');
  const button = $('#product-health-refresh-button');
  const products = (state.products || []).filter((p) => /^\d+$/.test(String(p.id))).slice(0, 80);
  if (!products.length) {
    statusEl.textContent = 'Belum ada produk untuk dihitung.';
    container.innerHTML = '<p class="empty-state">Hubungkan toko terlebih dahulu.</p>';
    return;
  }
  if (button) button.disabled = true;
  statusEl.textContent = refresh ? 'Menghitung ulang skor & mengambil ulasan terbaru...' : 'Menghitung skor produk...';
  try {
    const ids = products.map((p) => p.id).join(',');
    const shopQuery = state.activeShopId && state.activeShopId !== 'all' ? `&shopId=${encodeURIComponent(state.activeShopId)}` : '';
    const returnShop = state.activeShopId ? `&shopId=${encodeURIComponent(state.activeShopId)}` : '';
    const [reviewRes, returnsRes] = await Promise.all([
      fetch(`/api/products/review-summary?ids=${encodeURIComponent(ids)}${refresh ? '&refresh=1' : ''}${shopQuery}`),
      fetch(`/api/returns/list?page_size=100${returnShop}`),
    ]);
    const reviewData = reviewRes.ok ? await reviewRes.json().catch(() => ({})) : {};
    const returnsData = returnsRes.ok ? await returnsRes.json().catch(() => ({})) : {};
    const reviewMap = Object.fromEntries((reviewData.items || []).map((item) => [String(item.id), item]));
    const returnsByItem = {};
    const returnList = returnsData?.response?.return || returnsData?.response?.return_list || [];
    for (const item of returnList) {
      const entryItems = Array.isArray(item.item) ? item.item : (item.item ? [item.item] : []);
      for (const entry of entryItems) {
        const id = String(entry.item_id || entry.itemId || '');
        if (id) returnsByItem[id] = (returnsByItem[id] || 0) + 1;
      }
    }
    const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
    state.productHealthLoaded = true;
    const rows = products.map((product) => {
      const review = reviewMap[String(product.id)] || {};
      const orders = Number(product.orders7d || 0);
      const prev = Number(product.ordersPrevious7d || 0);
      const stock = Number(product.stock || 0);
      const returnCount = returnsByItem[String(product.id)] || 0;
      const avgRating = Number(review.avgRating || 0);
      const reviewCount = Number(review.count || 0);
      let trendScore;
      if (prev > 0) trendScore = clamp(Math.round((orders / prev) * 60), 0, 100);
      else trendScore = orders > 0 ? 85 : 45;
      const ratingScore = reviewCount > 0 ? clamp((avgRating / 5) * 100, 0, 100) : 65;
      const returnScore = clamp(100 - returnCount * 30, 0, 100);
      let stockScore = 75;
      if (stock <= 0) stockScore = 15;
      else if (stock <= 5) stockScore = 40;
      else if (orders === 0) stockScore = 50;
      const score = Math.round(trendScore * 0.3 + ratingScore * 0.25 + returnScore * 0.2 + stockScore * 0.25);
      let priority = 'Pertahankan';
      let reason = 'Performa stabil.';
      if ((reviewCount > 0 && avgRating < 4) || returnCount >= 2) {
        priority = 'Evaluasi';
        reason = `${returnCount} retur${reviewCount ? `, rating ${avgRating}/5` : ''}. Cek kualitas/deskripsi.`;
      } else if (stock <= 5 && orders > 0) {
        priority = 'Restock';
        reason = `Stok sisa ${stock}, terjual ${orders} dalam 7 hari.`;
      } else if (orders === 0 || (prev >= 3 && orders < prev * 0.5)) {
        priority = 'Promosi';
        reason = orders === 0 ? '0 order dalam 7 hari.' : `Order turun dari ${prev} ke ${orders}.`;
      }
      return { product, score, priority, reason, avgRating, reviewCount, returnCount, orders, prev, stock };
    });
    const order = { Evaluasi: 0, Restock: 1, Promosi: 2, Pertahankan: 3 };
    rows.sort((a, b) => (order[a.priority] - order[b.priority]) || (a.score - b.score));
    state.productHealthRows = rows;
    statusEl.textContent = `Skor ${rows.length} produk dihitung${reviewData.fetched ? `, ${reviewData.fetched} ringkasan ulasan diperbarui` : ''}.`;
    container.innerHTML = `<table><thead><tr><th>Produk</th><th>Skor</th><th>Prioritas</th><th>Rating</th><th>Retur</th><th>Order 7h</th><th>Stok</th><th>Alasan</th><th></th></tr></thead><tbody>${rows.map((row) => `<tr>
      <td><strong>${escapeHtml(String(row.product.name).slice(0, 70))}</strong></td>
      <td><strong>${row.score}</strong>/100</td>
      <td><span class="priority ${row.priority === 'Evaluasi' ? 'priority-tinggi' : row.priority === 'Restock' ? 'priority-sedang' : row.priority === 'Promosi' ? 'priority-sedang' : 'priority-rendah'}">${row.priority}</span></td>
      <td>${row.reviewCount ? `${row.avgRating} ★ (${row.reviewCount})` : '-'}</td>
      <td>${row.returnCount}</td>
      <td>${row.orders} (prev ${row.prev})</td>
      <td>${row.stock}</td>
      <td>${escapeHtml(row.reason)}</td>
      <td><div class="inline-actions"><button type="button" class="link-button" data-health-stock="${escapeHtml(row.product.id)}">Edit stok</button><button type="button" class="link-button" data-health-title="${escapeHtml(row.product.id)}">Judul</button></div></td>
    </tr>`).join('')}</tbody></table>`;
    container.querySelectorAll('[data-health-stock]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const product = state.products.find((p) => String(p.id) === btn.dataset.healthStock);
        if (product) openProductDetailModal(product);
      });
    });
    container.querySelectorAll('[data-health-title]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.selectedProduct = btn.dataset.healthTitle;
        renderTitleSuggestions();
        setActiveView('titles');
      });
    });
    return rows;
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal menghitung skor produk.';
    return [];
  } finally {
    if (button) button.disabled = false;
  }
}

$('#product-health-refresh-button').addEventListener('click', () => loadProductHealthScores({ refresh: true }));

window.addEventListener('pos-data-refreshed', () => {
  state.productHealthLoaded = false;
  if (state.currentView === 'products' && state.activeSubtab.products === 'products-health') {
    state.productHealthLoaded = true;
    loadProductHealthScores({ refresh: false });
  }
});

/* Task center */
function computeTasks() {
  const tasks = [];
  const summary = state.orderSummary || {};
  if (Number(summary.urgentShip || 0) > 0) {
    tasks.push({
      severity: 'Tinggi', title: `${summary.urgentShip} pesanan urgent (<24 jam)`,
      detail: 'Segera proses pickup/kirim hari ini agar tidak kena penalti.',
      actions: [{ label: 'Buka Pesanan', view: 'orders' }],
    });
  }
  const unpaid = (state.orders || []).filter((o) => o.status === 'UNPAID').length;
  if (unpaid > 0) {
    tasks.push({
      severity: 'Tinggi', title: `${unpaid} order belum bayar`,
      detail: 'Follow-up pembeli atau biarkan auto follow-up berjalan.',
      actions: [{ label: 'Pesanan', view: 'orders' }, { label: 'Panel Follow-up', view: 'inbox', scroll: 'followup' }],
    });
  }
  if (Number(state.unreadChatCount || 0) > 0) {
    const names = (state.unreadConversations || []).slice(0, 4).map((c) => c.to_name).filter(Boolean);
    tasks.push({
      severity: 'Sedang', title: `${state.unreadChatCount} chat belum dibaca`,
      detail: names.length ? `Dari: ${names.join(', ')}${state.unreadChatCount > names.length ? ', dll.' : ''}` : 'Balas chat pembeli untuk menjaga CSAT dan peluang closing.',
      actions: [{ label: 'Buka Chat', view: 'inbox' }],
    });
  }
  const lowStock = (state.products || []).filter((p) => p.stock > 0 && p.stock <= 5);
  if (lowStock.length) {
    tasks.push({
      severity: 'Sedang', title: `${lowStock.length} produk stok menipis (1-5 pcs)`,
      detail: lowStock.slice(0, 4).map((p) => String(p.name).slice(0, 30)).join(', '),
      actions: [{ label: 'Filter Produk', view: 'products', filter: 'low', subtab: 'products-list' }],
    });
  }
  if (state.audit?.issues?.length) {
    tasks.push({
      severity: 'Tinggi', title: `${state.audit.issues.length} temuan audit toko`,
      detail: state.audit.issues[0].title,
      actions: [{ label: 'Lihat Audit', view: 'overview' }],
    });
  }
  if (state.returnList?.length) {
    tasks.push({
      severity: 'Sedang', title: `${state.returnList.length} kasus retur/komplain`,
      detail: 'Cek detail retur untuk tindak lanjut.',
      actions: [{ label: 'Lihat Retur', view: 'health' }],
    });
  }
  const lowProducts = (state.products || []).filter((p) => p.orders7d > 0 && p.orders7d < p.ordersPrevious7d * 0.5);
  if (lowProducts.length) {
    tasks.push({
      severity: 'Sedang', title: `${lowProducts.length} produk order turun >=50%`,
      detail: lowProducts.slice(0, 3).map((p) => String(p.name).slice(0, 28)).join(', '),
      actions: [{ label: 'Skor Produk', view: 'products', subtab: 'products-health' }, { label: 'Optimal Judul', view: 'titles' }],
    });
  }
  const stockDiff = (state.products || []).filter((p) => p.posStock !== null && p.posStock !== undefined && Number(p.stock || 0) > Number(p.posStock || 0));
  if (stockDiff.length) {
    tasks.push({
      severity: 'Tinggi', title: `${stockDiff.length} produk berisiko oversell (stok Shopee > POS)`,
      detail: 'Sinkronkan stok POS atau kurangi stok Shopee.',
      actions: [{ label: 'Lihat Selisih Stok', view: 'products', subtab: 'products-diff' }],
    });
  }
  const adsCampaigns = state.adsCampaigns || [];
  if (state.role === 'owner' && adsCampaigns.length) {
    const todayWib = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
    const boncos = adsCampaigns.filter((campaign) => {
      const perf = campaign.performance || {};
      const spend = Number(perf.expense || 0);
      const roas = Number(perf.broadRoas || perf.directRoas || 0);
      const target = Number(campaign.roasTarget || 0);
      if (campaign.status !== 'ongoing' || spend <= 0) return false;
      const record = state.adsEditHistory[String(campaign.campaignId)] || {};
      if (record.lastEditDate === todayWib) return false;
      return roas <= 0 || (target > 0 && roas < target * 0.6);
    });
    if (boncos.length) {
      const zeroOrder = boncos.filter((campaign) => Number(campaign.performance?.broadGmv || 0) <= 0).length;
      tasks.push({
        severity: zeroOrder ? 'Tinggi' : 'Sedang',
        title: `${boncos.length} campaign iklan boncos${zeroOrder ? ` (${zeroOrder} tanpa order)` : ''}`,
        detail: boncos.slice(0, 3).map((campaign) => `${String(campaign.name || '').slice(0, 28)} (${Number(campaign.performance?.broadRoas || campaign.performance?.directRoas || 0).toFixed(2)}x)`).join(', '),
        actions: [{ label: 'Buka Iklan', view: 'ads', subtab: 'ads-campaigns' }],
      });
    }
  }
  const adSpend = Number(state.finance?.adSpend || 0);
  if (state.role === 'owner' && adSpend > 0 && state.finance?.adsStatus && String(state.finance.adsStatus).startsWith('Boncos')) {
    tasks.push({
      severity: 'Sedang',
      title: 'Biaya iklan melebihi margin produk',
      detail: `Status iklan: ${state.finance.adsStatus}. Cek ROAS dan hentikan campaign yang tidak menghasilkan.`,
      actions: [{ label: 'Lihat Iklan', view: 'ads' }],
    });
  }
  return tasks;
}

function renderTaskCenter() {
  const tasks = computeTasks();
  state.tasks = tasks;
  const badge = $('#task-nav-badge');
  if (badge) {
    badge.textContent = String(tasks.length);
    badge.hidden = tasks.length <= 0;
  }
  if (state.currentView !== 'tasks') return;
  const statusEl = $('#task-status');
  const listEl = $('#task-list');
  if (!statusEl || !listEl) return;
  statusEl.textContent = tasks.length ? `${tasks.length} tugas perlu ditindaklanjuti.` : 'Tidak ada tugas mendesak.';
  listEl.innerHTML = tasks.length ? tasks.map((task, index) => `<article class="task-card">
    <span class="priority ${task.severity === 'Tinggi' ? 'priority-tinggi' : 'priority-sedang'}">${escapeHtml(task.severity)}</span>
    <div><strong>${escapeHtml(task.title)}</strong><p>${escapeHtml(task.detail)}</p></div>
    <div class="inline-actions">${(task.actions || []).map((action, actionIndex) => `<button type="button" class="link-button" data-task-index="${index}" data-task-action="${actionIndex}">${escapeHtml(action.label)}</button>`).join('')}</div>
  </article>`).join('') : '<p class="empty-state">Semua aman. Tidak ada tugas mendesak saat ini.</p>';
  listEl.querySelectorAll('[data-task-index]').forEach((button) => {
    button.addEventListener('click', () => {
      const task = state.tasks[Number(button.dataset.taskIndex)];
      const action = task?.actions?.[Number(button.dataset.taskAction)];
      if (!action) return;
      if (action.filter === 'low') {
        state.productFilter = 'low';
        const filterEl = $('#product-filter');
        if (filterEl) filterEl.value = 'low';
        renderProductTable();
      }
      if (action.subtab && SUBTABS[action.view]) {
        state.activeSubtab[action.view] = action.subtab;
        saveSubtabState();
      }
      setActiveView(action.view);
      if (action.view === 'products' && action.filter !== 'low') loadBoostProducts();
      setTimeout(() => {
        if (action.scroll === 'followup') $('.followup-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (action.view === 'products' && state.currentView === 'products') $('.boost-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    });
  });
}

$('#task-refresh-button').addEventListener('click', async () => {
  await refreshUnreadBadge();
  if (state.role === 'owner' && state.connected) {
    await Promise.allSettled([
      loadAdsCampaigns(),
      state.returnsLoaded ? Promise.resolve() : loadReturns(),
    ]);
  }
  renderTaskCenter();
  toast('Daftar tugas diperbarui.', 'success');
});

/* Promo & voucher center */
const PROMO_CONFIG = {
  discount: {
    label: 'Promo Toko', listPath: '/api/discount/list', idFields: ['discount_id'], nameFields: ['discount_name', 'name'],
    endPath: '/api/discount/end', endKey: 'discount_id', detailPath: '/api/discount/detail', detailKey: 'discount_id',
    listKey: ['discount_list'], queryKey: 'discount_status', queryMap: { all: 'all', ongoing: 'ongoing', upcoming: 'upcoming', expired: 'expired' },
    createPath: '/api/discount/create',
    fields: [
      { name: 'discount_name', label: 'Nama Promo', type: 'text', required: true },
      { name: 'start_time', label: 'Mulai', type: 'datetime-local', required: true },
      { name: 'end_time', label: 'Selesai', type: 'datetime-local', required: true },
    ],
    itemPath: '/api/discount/items/add', itemKey: 'discount_id', itemPrompt: 'discount_percentage',
  },
  voucher: {
    label: 'Voucher', listPath: '/api/voucher/list', idFields: ['voucher_id'], nameFields: ['voucher_name', 'name'],
    endPath: '/api/voucher/end', endKey: 'voucher_id', detailPath: '/api/voucher/detail', detailKey: 'voucher_id',
    listKey: ['voucher_list'], queryKey: 'status', queryMap: { all: 'all', ongoing: 'ongoing', upcoming: 'upcoming', expired: 'expired' },
    createPath: '/api/voucher/create',
    fields: [
      { name: 'voucher_name', label: 'Nama Voucher', type: 'text', required: true },
      { name: 'voucher_code', label: 'Kode Voucher', type: 'text', required: true },
      { name: 'start_time', label: 'Mulai', type: 'datetime-local', required: true },
      { name: 'end_time', label: 'Selesai', type: 'datetime-local', required: true },
      { name: 'usage_quantity', label: 'Kuota', type: 'number', value: 10 },
      { name: 'min_spend', label: 'Min. Belanja (Rp)', type: 'number', value: 0 },
      { name: 'discount_amount', label: 'Potongan (Rp)', type: 'number', value: 10000 },
      { name: 'reward_type', label: 'Tipe Reward', type: 'number', value: 1 },
    ],
  },
  bundle: {
    label: 'Bundle Deal', listPath: '/api/bundle/list', idFields: ['bundle_deal_id'], nameFields: ['name', 'bundle_deal_name'],
    endPath: '/api/bundle/end', endKey: 'bundle_deal_id', detailPath: '/api/bundle/detail', detailKey: 'bundle_deal_id',
    listKey: ['bundle_deal_list'], queryKey: 'time_status', queryMap: { all: 1, upcoming: 2, ongoing: 3, expired: 4 },
    createPath: '/api/bundle/create',
    fields: [
      { name: 'name', label: 'Nama Bundle', type: 'text', required: true },
      { name: 'start_time', label: 'Mulai', type: 'datetime-local', required: true },
      { name: 'end_time', label: 'Selesai', type: 'datetime-local', required: true },
      { name: 'rule_type', label: 'Tipe Aturan', type: 'number', value: 1 },
      { name: 'min_amount', label: 'Min. Item', type: 'number', value: 2 },
    ],
    itemPath: '/api/bundle/items/add', itemKey: 'bundle_deal_id', itemPrompt: '',
  },
  flash: {
    label: 'Flash Sale', listPath: '/api/flash-sale/list', idFields: ['flash_sale_id'], nameFields: ['flash_sale_name', 'name'],
    endPath: '', endKey: '',
    listKey: ['flash_sale_list', 'list'], queryKey: '', queryMap: null,
    createPath: '/api/flash-sale/create',
    fields: [
      { name: 'timeslot_id', label: 'Timeslot ID (ambil dari Seller Centre/slot)', type: 'number', required: true },
    ],
    itemPath: '/api/flash-sale/items/add', itemKey: 'flash_sale_id', itemPrompt: 'flash_price',
  },
  follow: {
    label: 'Follow Prize', listPath: '/api/follow-prize/list', idFields: ['campaign_id', 'follow_prize_id'], nameFields: ['follow_prize_name', 'name'],
    endPath: '', endKey: '', detailPath: '/api/follow-prize/detail', detailKey: 'campaign_id',
    listKey: ['follow_prize_list', 'campaign_list', 'list'], queryKey: 'status', queryMap: { all: 'all', ongoing: 'ongoing', upcoming: 'upcoming', expired: 'expired' },
    createPath: '/api/follow-prize/create',
    fields: [
      { name: 'follow_prize_name', label: 'Nama Follow Prize', type: 'text', required: true },
      { name: 'start_time', label: 'Mulai', type: 'datetime-local', required: true },
      { name: 'end_time', label: 'Selesai', type: 'datetime-local', required: true },
      { name: 'usage_quantity', label: 'Kuota', type: 'number', value: 10 },
      { name: 'min_spend', label: 'Min. Belanja (Rp)', type: 'number', value: 0 },
      { name: 'reward_type', label: 'Tipe Reward', type: 'number', value: 1 },
      { name: 'discount_amount', label: 'Potongan (Rp)', type: 'number', value: 5000 },
    ],
  },
};

function toUnixFromLocal(value) {
  if (!value) return undefined;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : undefined;
}

function formatUnixTime(value) {
  const num = Number(value || 0);
  if (!num) return '-';
  const ms = num > 1e12 ? num : num * 1000;
  return new Date(ms).toLocaleString('id-ID', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function extractPromoList(config, payload) {
  const body = payload?.response || payload || {};
  for (const key of config.listKey) {
    if (Array.isArray(body[key])) return body[key];
  }
  for (const key of Object.values(body)) {
    if (Array.isArray(key)) return key;
  }
  return [];
}

function renderPromoForm() {
  const config = PROMO_CONFIG[state.promoTab];
  const fieldsEl = $('#promo-create-fields');
  const summaryEl = $('#promo-create-summary');
  const box = $('#promo-create-box');
  if (!fieldsEl) return;
  if (summaryEl) summaryEl.textContent = `Buat ${config.label} baru`;
  if (box) box.open = false;
  const flashPanel = $('#flash-slot-panel');
  if (flashPanel) {
    const isFlash = state.promoTab === 'flash';
    flashPanel.hidden = !isFlash;
    if (box) box.hidden = isFlash;
    if (isFlash) {
      const startDate = $('#flash-slot-start-date');
      const endDate = $('#flash-slot-end-date');
      if (startDate && !startDate.value) startDate.value = todayInputDate(0);
      if (endDate && !endDate.value) endDate.value = todayInputDate(2);
      renderFlashQuickProducts();
    }
  }
  fieldsEl.innerHTML = (config.fields || []).map((field) => {
    if (field.type === 'select') {
      return `<label class="field"><span>${escapeHtml(field.label)}</span><select data-promo-field="${field.name}">${field.options.map((opt) => `<option value="${escapeHtml(opt.value)}">${escapeHtml(opt.label)}</option>`).join('')}</select></label>`;
    }
    return `<label class="field"><span>${escapeHtml(field.label)}</span><input type="${field.type}" data-promo-field="${field.name}" value="${field.value !== undefined ? escapeHtml(field.value) : ''}" ${field.required ? 'required' : ''} /></label>`;
  }).join('');
}

async function loadPromoList() {
  const config = PROMO_CONFIG[state.promoTab];
  const statusEl = $('#promo-status');
  const listEl = $('#promo-list');
  const detailEl = $('#promo-detail');
  if (detailEl) detailEl.hidden = true;
  if (statusEl) statusEl.textContent = `Memuat ${config.label}...`;
  try {
    const params = new URLSearchParams();
    const filter = $('#promo-filter')?.value || 'all';
    if (config.queryKey) {
      const mapped = config.queryMap ? config.queryMap[filter] : filter;
      if (mapped !== undefined) params.set(config.queryKey, String(mapped));
    }
    if (config.listPath === '/api/flash-sale/list') params.set('type', filter === 'ongoing' ? '2' : filter === 'upcoming' ? '1' : filter === 'expired' ? '3' : '0');
    if (state.activeShopId && state.activeShopId !== 'all') params.set('shopId', state.activeShopId);
    const res = await fetch(`${config.listPath}?${params.toString()}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Gagal memuat ${config.label}.`);
    const list = extractPromoList(config, data);
    state.promoData = list;
    state.promoLoaded = true;
    if (statusEl) statusEl.textContent = `${list.length} ${config.label} ditemukan.`;
    renderPromoList();
  } catch (error) {
    if (statusEl) statusEl.textContent = error.message || `Gagal memuat ${config.label}.`;
    if (listEl) listEl.innerHTML = `<p class="empty-state">${escapeHtml(error.message || 'Gagal memuat data.')}</p>`;
  }
}

function renderPromoList() {
  const config = PROMO_CONFIG[state.promoTab];
  const listEl = $('#promo-list');
  const list = state.promoData || [];
  if (!listEl) return;
  if (!list.length) {
    listEl.innerHTML = '<p class="empty-state">Belum ada data promo.</p>';
    return;
  }
  const rows = list.slice(0, 100);
  const idOf = (item) => config.idFields.map((key) => item[key]).find((value) => value !== undefined && value !== null);
  const nameOf = (item) => config.nameFields.map((key) => item[key]).find(Boolean) || '-';
  listEl.innerHTML = `<table><thead><tr><th>ID</th><th>Nama</th><th>Status</th><th>Mulai</th><th>Selesai</th><th>Aksi</th></tr></thead><tbody>${rows.map((item) => {
    const id = idOf(item);
    const status = item.status || item.discount_status || item.voucher_status || item.time_status || item.campaign_status || '-';
    const start = item.start_time || item.startTime;
    const end = item.end_time || item.endTime;
    const detailBtn = config.detailPath ? `<button type="button" class="link-button" data-promo-detail="${escapeHtml(id)}">Detail</button>` : '';
    const flashItemsBtn = state.promoTab === 'flash' && id ? `<button type="button" class="link-button" data-promo-flash-items="${escapeHtml(id)}">Lihat item</button>` : '';
    const endBtn = config.endPath && id ? `<button type="button" class="link-button" data-promo-end="${escapeHtml(id)}">Akhiri</button>` : '';
    const itemBtn = config.itemPath && id ? `<button type="button" class="link-button" data-promo-additem="${escapeHtml(id)}">Tambah item</button>` : '';
    return `<tr>
      <td>${escapeHtml(id ?? '-')}</td>
      <td><strong>${escapeHtml(String(nameOf(item)).slice(0, 70))}</strong></td>
      <td><span class="result-tag">${escapeHtml(String(status))}</span></td>
      <td>${escapeHtml(formatUnixTime(start))}</td>
      <td>${escapeHtml(formatUnixTime(end))}</td>
      <td><div class="promo-item-actions">${detailBtn}${flashItemsBtn}${itemBtn}${endBtn}</div></td>
    </tr>`;
  }).join('')}</tbody></table>`;
  listEl.querySelectorAll('[data-promo-detail]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await fetch(`${config.detailPath}?${config.detailKey}=${encodeURIComponent(btn.dataset.promoDetail)}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Gagal memuat detail.');
        openPromoDetailModal(`Detail ${config.label}`, data?.response || data);
      } catch (error) {
        $('#promo-status').textContent = error.message || 'Gagal memuat detail.';
      }
    });
  });
  listEl.querySelectorAll('[data-promo-flash-items]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await fetch(`/api/flash-sale/items?flash_sale_id=${encodeURIComponent(btn.dataset.promoFlashItems)}&offset=0&limit=50`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Gagal memuat item Flash Sale.');
        const body = data?.response ?? data;
        const items = Array.isArray(body) ? body : (body.item_list || body.items || body.list || []);
        const rows = Array.isArray(items) ? items : [];
        const html = rows.length ? `<table><thead><tr><th>Item ID</th><th>Nama</th><th>Harga Flash</th><th>Stok</th><th>Limit</th></tr></thead><tbody>${rows.map((item) => `<tr><td>${escapeHtml(item.item_id ?? item.id ?? '-')}</td><td>${escapeHtml(String(item.item_name || item.name || item.model_name || '-').slice(0, 70))}</td><td>${item.flash_price !== undefined ? rupiah(item.flash_price) : '-'}</td><td>${escapeHtml(item.stock ?? item.normal_stock ?? '-')}</td><td>${escapeHtml(item.purchase_limit ?? '-')}</td></tr>`).join('')}</tbody></table>` : `<p class="empty-state">Belum ada item di Flash Sale ini.</p><pre class="payload-pre" style="margin-top:8px;max-height:220px">${escapeHtml(JSON.stringify(body, null, 2).slice(0, 4000))}</pre>`;
        openPromoDetailModal('Item Flash Sale', html, true);
      } catch (error) {
        $('#promo-status').textContent = error.message || 'Gagal memuat item Flash Sale.';
      }
    });
  });
  listEl.querySelectorAll('[data-promo-end]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const okEnd = await uiConfirm({
        title: `Akhiri ${config.label}?`,
        message: 'Promo akan dihentikan sekarang dan tidak bisa dilanjutkan otomatis.',
        confirmText: 'Akhiri promo',
        danger: true,
      });
      if (!okEnd) return;
      try {
        const res = await fetch(config.endPath, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ [config.endKey]: Number(btn.dataset.promoEnd) }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Gagal mengakhiri promo.');
        $('#promo-status').textContent = 'Promo diakhiri. Memuat ulang...';
        await loadPromoList();
      } catch (error) {
        $('#promo-status').textContent = error.message || 'Gagal mengakhiri promo.';
      }
    });
  });
  listEl.querySelectorAll('[data-promo-additem]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const productOptions = (state.products || []).filter((p) => /^\d+$/.test(String(p.id))).slice(0, 200).map((p) => ({
        value: String(p.id),
        label: `${String(p.name || '').slice(0, 60)} · stok ${p.stock ?? '-'}`,
      }));
      const fields = [
        productOptions.length
          ? { name: 'item_id', label: `Produk (${config.label})`, type: 'select', options: productOptions, required: true }
          : { name: 'item_id', label: 'Item ID produk', type: 'number', required: true, min: 1, step: 1, inputmode: 'numeric' },
      ];
      if (state.promoTab === 'discount') {
        fields.push({ name: 'discount_percentage', label: 'Diskon (%)', type: 'number', value: '10', min: 1, max: 99, step: 1, required: true, inputmode: 'numeric' });
      } else if (state.promoTab === 'flash') {
        fields.push({ name: 'flash_price', label: 'Harga flash sale (Rp)', type: 'number', value: '50000', min: 1, step: 100, required: true, inputmode: 'numeric' });
      } else if (state.promoTab !== 'bundle') {
        $('#promo-status').textContent = 'Tambah item tidak tersedia untuk jenis promo ini.';
        return;
      }
      const values = await uiForm({
        title: `Tambah item ke ${config.label}`,
        message: 'Pilih produk yang sudah terhubung ke Shopee. Setelah ditambahkan, promo tetap perlu diaktifkan sesuai jadwal.',
        fields,
        confirmText: 'Tambah item',
      });
      if (!values) return;
      const itemId = Number(values.item_id);
      if (!Number.isSafeInteger(itemId) || itemId <= 0) {
        $('#promo-status').textContent = 'Item ID tidak valid.';
        return;
      }
      let payload;
      if (state.promoTab === 'discount') {
        const pct = Number(values.discount_percentage || 10);
        payload = { discount_id: Number(btn.dataset.promoAdditem), item_list: [{ item_id: itemId, model_list: [{ model_id: 0, discount_percentage: pct }] }] };
      } else if (state.promoTab === 'bundle') {
        payload = { bundle_deal_id: Number(btn.dataset.promoAdditem), item_list: [{ item_id: itemId, model_quantity: 1 }] };
      } else if (state.promoTab === 'flash') {
        const price = Number(values.flash_price || 0);
        payload = { flash_sale_id: Number(btn.dataset.promoAdditem), items: [{ item_id: itemId, purchase_limit: 1, flash_price: price }] };
      }
      try {
        const res = await fetch(config.itemPath, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Gagal menambahkan item.');
        $('#promo-status').textContent = 'Item ditambahkan ke promo.';
      } catch (error) {
        $('#promo-status').textContent = error.message || 'Gagal menambahkan item.';
      }
    });
  });
}

document.querySelectorAll('[data-promo-tab]').forEach((button) => {
  button.addEventListener('click', async () => {
    document.querySelectorAll('[data-promo-tab]').forEach((b) => b.classList.remove('active'));
    button.classList.add('active');
    state.promoTab = button.dataset.promoTab;
    state.promoData = [];
    $('#promo-detail').hidden = true;
    renderPromoForm();
    await loadPromoList();
  });
});
$('#promo-load-button').addEventListener('click', loadPromoList);
$('#promo-export-button').addEventListener('click', () => {
  const list = state.promoData || [];
  if (!list.length) return;
  const keys = Object.keys(list[0]).filter((key) => typeof list[0][key] !== 'object').slice(0, 12);
  const rows = list.map((item) => keys.map((key) => item[key]));
  downloadCsv(`promo-${state.promoTab}.csv`, keys, rows);
});
$('#promo-create-button').addEventListener('click', async () => {
  const config = PROMO_CONFIG[state.promoTab];
  const statusEl = $('#promo-create-status');
  const payload = {};
  document.querySelectorAll('[data-promo-field]').forEach((input) => {
    const field = (config.fields || []).find((f) => f.name === input.dataset.promoField);
    if (!input.value) return;
    if (field?.type === 'datetime-local') payload[input.dataset.promoField] = toUnixFromLocal(input.value);
    else if (field?.type === 'number') payload[input.dataset.promoField] = Number(input.value);
    else payload[input.dataset.promoField] = input.value.trim();
  });
  if (statusEl) statusEl.textContent = `Membuat ${config.label}...`;
  try {
    const res = await fetch(config.createPath, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal membuat promo.');
    if (statusEl) statusEl.textContent = `${config.label} berhasil dibuat.`;
    await loadPromoList();
  } catch (error) {
    if (statusEl) statusEl.textContent = error.message || 'Gagal membuat promo.';
  }
});

/* Product boost */
async function loadBoostProducts() {
  const statusEl = $('#boost-status');
  const listEl = $('#boost-product-list');
  if (!listEl) return;
  const products = (state.products || []).filter((p) => /^\d+$/.test(String(p.id)));
  try {
    const [configRes, statusRes] = await Promise.all([
      fetch('/api/products/boost/config'),
      fetch('/api/products/boost/status'),
    ]);
    if (configRes.ok) state.boostConfig = await configRes.json();
    if (statusRes.ok) {
      const statusData = await statusRes.json();
      state.boostBoosted = statusData?.response?.item_list || [];
      if (statusData.config) state.boostConfig = statusData.config;
    }
  } catch { /* config opsional */ }
  const selected = new Set((state.boostConfig.itemIds || []).map(String));
  const autoRotateEl = $('#boost-auto-rotate');
  if (autoRotateEl) autoRotateEl.checked = Boolean(state.boostConfig.autoRotate);
  listEl.innerHTML = products.length ? products.map((p) => `<label class="boost-product-option">
    <input type="checkbox" value="${escapeHtml(p.id)}" data-boost-item ${selected.has(String(p.id)) ? 'checked' : ''} />
    <span>${escapeHtml(String(p.name).slice(0, 55))} <small>(stok ${p.stock}, order ${p.orders7d || 0})</small></span>
  </label>`).join('') : '<p class="empty-state">Belum ada produk.</p>';
  listEl.querySelectorAll('[data-boost-item]').forEach((checkbox) => {
    checkbox.addEventListener('change', () => {
      const checked = listEl.querySelectorAll('[data-boost-item]:checked');
      if (checked.length > 5) {
        checkbox.checked = false;
        if (statusEl) statusEl.textContent = 'Maksimal 5 produk untuk Naikkan Produk.';
      }
    });
  });
  if (statusEl) {
    const last = state.boostConfig.lastRunAt ? new Date(state.boostConfig.lastRunAt).toLocaleString('id-ID') : 'belum pernah';
    statusEl.textContent = `${products.length} produk tersedia. ${selected.size} dipilih. Boost terakhir: ${last}.`;
  }
  renderBoostStatusTable();
}

function renderBoostStatusTable() {
  const container = $('#boost-result');
  if (!container) return;
  const boosted = state.boostBoosted || [];
  const byId = Object.fromEntries((state.products || []).map((p) => [String(p.id), p]));
  if (!boosted.length) {
    container.innerHTML = state.boostConfig.lastResult
      ? `<p class="empty-state">Boost terakhir: ${escapeHtml(new Date(state.boostConfig.lastRunAt || Date.now()).toLocaleString('id-ID'))}. Sukses ${state.boostConfig.lastResult.success?.length || 0}, gagal ${state.boostConfig.lastResult.failures?.length || 0}.</p>`
      : '';
    return;
  }
  container.innerHTML = `<table><thead><tr><th>Produk</th><th>Sisa Cooldown</th></tr></thead><tbody>${boosted.map((item) => {
    const product = byId[String(item.item_id)];
    const sec = Number(item.cool_down_second || 0);
    const label = sec > 0 ? `${Math.ceil(sec / 60)} menit` : 'Siap di-boost';
    return `<tr><td><strong>${escapeHtml(product ? String(product.name).slice(0, 70) : `Item ${item.item_id}`)}</strong></td><td>${escapeHtml(label)}</td></tr>`;
  }).join('')}</tbody></table>`;
}

$('#boost-save-button').addEventListener('click', async () => {
  const statusEl = $('#boost-status');
  const ids = [...document.querySelectorAll('[data-boost-item]:checked')].map((el) => Number(el.value)).filter(Boolean).slice(0, 5);
  try {
    const res = await fetch('/api/products/boost/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: ids.length > 0, itemIds: ids }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal menyimpan pilihan boost.');
    state.boostConfig = data;
    statusEl.textContent = ids.length ? `Pilihan boost disimpan: ${ids.length} produk.` : 'Boost otomatis dinonaktifkan.';
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal menyimpan pilihan boost.';
  }
});

$('#boost-run-button').addEventListener('click', async () => {
  const statusEl = $('#boost-status');
  const button = $('#boost-run-button');
  button.disabled = true;
  statusEl.textContent = 'Menjalankan Naikkan Produk...';
  try {
    const res = await fetch('/api/products/boost/run', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal menjalankan boost.');
    if (data.skipped) {
      statusEl.textContent = data.reason || 'Semua produk masih cooldown.';
    } else {
      statusEl.textContent = `Boost dijalankan: ${data.success?.length || 0} sukses, ${data.failures?.length || 0} gagal.`;
      for (const failure of data.failures || []) {
        statusEl.textContent += ` ${failure.item_id}: ${failure.failed_reason || 'gagal'}.`;
      }
    }
    await loadBoostProducts();
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal menjalankan boost.';
  } finally {
    button.disabled = false;
  }
});

$('#boost-status-button').addEventListener('click', async () => {
  const statusEl = $('#boost-status');
  statusEl.textContent = 'Mengambil status boost...';
  try {
    const res = await fetch('/api/products/boost/status');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal mengambil status boost.');
    state.boostBoosted = data?.response?.item_list || [];
    renderBoostStatusTable();
    statusEl.textContent = `${state.boostBoosted.length} produk sedang/sudah di-boost.`;
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal mengambil status boost.';
  }
});

/* Backup & restore */
$('#backup-button').addEventListener('click', () => {
  const statusEl = $('#backup-status');
  statusEl.textContent = '';
  $('#backup-file').value = '';
  $('#backup-modal').hidden = false;
});
$('#backup-modal-close').addEventListener('click', () => { $('#backup-modal').hidden = true; });
$('#backup-modal').addEventListener('click', (event) => { if (event.target === $('#backup-modal')) $('#backup-modal').hidden = true; });
$('#backup-export-button').addEventListener('click', async () => {
  const statusEl = $('#backup-status');
  statusEl.textContent = 'Menyiapkan backup...';
  try {
    const res = await fetch('/api/backup/export');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal export backup.');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `anyostore-shopee-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    statusEl.textContent = 'Backup JSON diunduh.';
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal export backup.';
  }
});
$('#backup-file').addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  const statusEl = $('#backup-status');
  if (!file) return;
  statusEl.textContent = 'Membaca file backup...';
  try {
    const parsed = JSON.parse(await file.text());
    const data = parsed?.data && typeof parsed.data === 'object' ? parsed.data : parsed;
    const okImport = await uiConfirm({
      title: 'Import data backup?',
      message: 'Import data backup ini akan menimpa data dashboard yang sesuai (HPP, iklan, opex, pengaturan). Lanjutkan?',
      confirmText: 'Import sekarang',
      danger: true,
    });
    if (!okImport) return;
    const res = await fetch('/api/backup/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data }),
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'Gagal import backup.');
    statusEl.textContent = `Import berhasil: ${(result.imported || []).join(', ') || 'tidak ada bagian'}.`;
    await loadHppAndAds();
    if (state.connected) await loadShopData({ refresh: true });
  } catch (error) {
    statusEl.textContent = error.message || 'File backup tidak valid.';
  }
});

/* Return detail modal */
async function openReturnDetail(returnSn) {
  const modal = $('#return-detail-modal');
  const body = $('#return-detail-body');
  $('#return-detail-title').textContent = `Detail Retur ${returnSn}`;
  modal.hidden = false;
  body.innerHTML = '<p class="empty-state">Memuat detail retur...</p>';
  try {
    const res = await fetch(`/api/returns/detail?return_sn=${encodeURIComponent(returnSn)}${state.activeShopId && state.activeShopId !== 'all' ? `&shopId=${encodeURIComponent(state.activeShopId)}` : ''}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal memuat detail retur.');
    const detail = data?.response || data;
    const fields = [
      ['Status', detail.status], ['Alasan', detail.text_reason || detail.reason],
      ['Refund', detail.refund_amount], ['Pembeli', detail.user?.username],
      ['Dibuat', formatUnixTime(detail.create_time)], ['Update', formatUnixTime(detail.update_time)],
    ];
    const items = detail.item || [];
    body.innerHTML = `<div class="return-detail-grid">${fields.map(([label, value]) => `<div><strong>${escapeHtml(label)}</strong>${escapeHtml(value ?? '-')}</div>`).join('')}</div>
      <pre style="white-space:pre-wrap;font-size:11px;margin:6px 0 0">${escapeHtml(JSON.stringify(items, null, 2).slice(0, 20000))}</pre>`;
  } catch (error) {
    body.innerHTML = `<p class="empty-state">${escapeHtml(error.message || 'Gagal memuat detail retur.')}</p>`;
  }
}
$('#return-detail-close').addEventListener('click', () => { $('#return-detail-modal').hidden = true; });
$('#return-detail-modal').addEventListener('click', (event) => { if (event.target === $('#return-detail-modal')) $('#return-detail-modal').hidden = true; });

/* Extra exports */
$('#export-orders-button').addEventListener('click', () => {
  const orders = state.orders || [];
  const headers = ['No. Pesanan', 'Status', 'Batas Kirim', 'Item', 'Total Bayar', 'Escrow', 'Potongan', 'HPP', 'Toko'];
  const rows = orders.map((o) => [o.orderSn, o.status, o.shipByDate ? new Date(o.shipByDate * 1000).toLocaleString('id-ID') : '', o.itemCount || 0, o.totalAmount || 0, o.escrowAmount || 0, o.fees || 0, o.hpp || 0, o.shopName || '']);
  downloadCsv('pesanan-shopee.csv', headers, rows);
});
$('#export-returns-button').addEventListener('click', () => {
  const list = state.returnList || [];
  const headers = ['No. Retur', 'Status', 'Alasan', 'Pembeli', 'Refund', 'Tanggal', 'Toko'];
  const rows = list.map((item) => [item.return_sn, item.status, item.text_reason || item.reason || '', item.user?.username || '', item.refund_amount || 0, formatUnixTime(item.create_time), item.shopName || '']);
  downloadCsv('retur-shopee.csv', headers, rows);
});
$('#export-reviews-button').addEventListener('click', () => {
  const list = state.reviewItems || [];
  const headers = ['Produk', 'Pembeli', 'Rating', 'Komentar', 'Tanggal'];
  const rows = list.map((item) => [state.reviewProductName || '', item.user || '', item.rating || 0, item.comment || '', formatUnixTime(item.createTime)]);
  downloadCsv('ulasan-produk-shopee.csv', headers, rows);
});
$('#export-ads-button').addEventListener('click', () => {
  const headers = ['Tanggal', 'Biaya Iklan', 'GMV Iklan'];
  const rows = (state.adsEntries || []).map((ad) => [ad.date, ad.spend, ad.gmv]);
  downloadCsv('iklan-harian-shopee.csv', headers, rows);
});
$('#export-affiliate-button').addEventListener('click', () => {
  const headers = ['Tanggal', 'Affiliate', 'Order', 'GMV', 'Komisi'];
  const rows = (state.affiliateEntries || []).map((item) => [item.date, item.name, item.orders, item.gmv, item.commission]);
  downloadCsv('affiliate-shopee.csv', headers, rows);
});
$('#export-video-button').addEventListener('click', () => {
  const headers = ['Tanggal', 'Judul', 'Views', 'Likes', 'Order', 'GMV'];
  const rows = (state.videoEntries || []).map((item) => [item.date, item.title, item.views, item.likes || 0, item.orders, item.gmv]);
  downloadCsv('video-shopee.csv', headers, rows);
});

function openPromoDetailModal(title, payload, isHtml = false) {
  const modal = $('#promo-detail-modal');
  const body = $('#promo-detail-body');
  $('#promo-detail-title').textContent = title;
  if (isHtml) {
    body.innerHTML = payload;
  } else {
    const detail = payload && typeof payload === 'object' ? payload : {};
    const primitiveKeys = Object.keys(detail).filter((key) => ['string', 'number', 'boolean'].includes(typeof detail[key])).slice(0, 12);
    const summary = primitiveKeys.length
      ? `<div class="return-detail-grid">${primitiveKeys.map((key) => `<div><strong>${escapeHtml(key.replace(/_/g, ' '))}</strong>${escapeHtml(String(detail[key]))}</div>`).join('')}</div>`
      : '';
    body.innerHTML = `${summary}<pre class="payload-pre" style="max-height:320px">${escapeHtml(JSON.stringify(detail, null, 2).slice(0, 20000))}</pre>`;
  }
  modal.hidden = false;
}
$('#promo-detail-close').addEventListener('click', () => { $('#promo-detail-modal').hidden = true; });
$('#promo-detail-modal').addEventListener('click', (event) => { if (event.target === $('#promo-detail-modal')) $('#promo-detail-modal').hidden = true; });

/* Flash sale slots */
function renderFlashQuickProducts() {
  const select = $('#flash-quick-product');
  if (!select) return;
  const current = select.value;
  select.innerHTML = (state.products || []).filter((p) => /^\d+$/.test(String(p.id))).map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(String(p.name || '').slice(0, 60))}</option>`).join('');
  if (current && [...select.options].some((opt) => opt.value === current)) select.value = current;
}

async function loadFlashSlots() {
  const statusEl = $('#flash-slots-status');
  const container = $('#flash-slots-list');
  if (!container) return;
  const startDate = $('#flash-slot-start-date')?.value || todayInputDate(0);
  const endDate = $('#flash-slot-end-date')?.value || todayInputDate(2);
  const startMs = new Date(`${startDate}T00:00:00+07:00`).getTime();
  const endMs = new Date(`${endDate}T23:59:59+07:00`).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    statusEl.textContent = 'Pilih tanggal mulai dan akhir terlebih dahulu.';
    return;
  }
  statusEl.textContent = 'Mengambil slot Flash Sale...';
  try {
    const params = new URLSearchParams({ start_time: String(Math.floor(startMs / 1000)), end_time: String(Math.floor(endMs / 1000)) });
    const res = await fetch(`/api/flash-sale/slots?${params.toString()}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal mengambil slot Flash Sale.');
    const body = data?.response ?? data;
    const slots = Array.isArray(body) ? body : (body.slot_list || body.time_slot_list || body.list || []);
    statusEl.textContent = slots.length ? `${slots.length} slot tersedia. Pilih slot lalu klik Buat Flash Sale.` : 'Tidak ada slot tersedia pada rentang tanggal ini.';
    container.innerHTML = slots.length ? slots.map((slot) => `<article class="flash-slot-card">
      <strong>${escapeHtml(formatUnixTime(slot.start_time))}</strong>
      <small>s/d ${escapeHtml(formatUnixTime(slot.end_time))} · Slot ${escapeHtml(slot.timeslot_id)}</small>
      <button type="button" class="button button-primary button-small" data-flash-create-slot="${escapeHtml(slot.timeslot_id)}">Buat Flash Sale</button>
    </article>`).join('') : '';
    container.querySelectorAll('[data-flash-create-slot]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        statusEl.textContent = 'Membuat sesi Flash Sale...';
        try {
          const createRes = await fetch('/api/flash-sale/create', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ timeslot_id: Number(button.dataset.flashCreateSlot) }),
          });
          const created = await createRes.json().catch(() => ({}));
          if (!createRes.ok) throw new Error(created.error || 'Gagal membuat Flash Sale.');
          const responseObj = created?.response || created || {};
          const newId = responseObj.flash_sale_id || responseObj.flash_sale?.flash_sale_id || responseObj.flash_sale?.id || responseObj.id;
          state.flashCreatedId = newId ? String(newId) : '';
          statusEl.textContent = newId ? `Flash Sale dibuat (ID ${newId}). Tambahkan produk di bawah.` : 'Flash Sale dibuat.';
          const quickAdd = $('#flash-quick-add');
          if (quickAdd) quickAdd.hidden = false;
          await loadPromoList().catch(() => {});
        } catch (error) {
          statusEl.textContent = error.message || 'Gagal membuat Flash Sale.';
          button.disabled = false;
        }
      });
    });
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal mengambil slot Flash Sale.';
    container.innerHTML = '';
  }
}

$('#flash-slots-load-button').addEventListener('click', loadFlashSlots);
$('#flash-quick-add-button').addEventListener('click', async () => {
  const statusEl = $('#flash-slots-status');
  const itemId = Number($('#flash-quick-product')?.value || 0);
  const price = Number($('#flash-quick-price')?.value || 0);
  const limit = Math.max(1, Number($('#flash-quick-limit')?.value || 1));
  if (!itemId || !price) {
    statusEl.textContent = 'Pilih produk dan isi harga flash terlebih dahulu.';
    return;
  }
  let flashSaleId = Number(state.flashCreatedId || 0);
  if (!flashSaleId) {
    const latest = (state.promoData || [])[0];
    flashSaleId = Number(latest?.flash_sale_id || 0);
  }
  if (!flashSaleId) {
    statusEl.textContent = 'Belum ada Flash Sale aktif. Buat sesi dari slot terlebih dahulu.';
    return;
  }
  try {
    const res = await fetch('/api/flash-sale/items/add', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ flash_sale_id: flashSaleId, items: [{ item_id: itemId, purchase_limit: limit, flash_price: price }] }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal menambahkan produk ke Flash Sale.');
    statusEl.textContent = `Produk ditambahkan ke Flash Sale ${flashSaleId}.`;
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal menambahkan produk ke Flash Sale.';
  }
});

/* Smart bundle suggestions */
function populateBundleSelects() {
  const select = $('#flash-quick-product');
  if (select) renderFlashQuickProducts();
}

function productCategoryGroup(product) {
  const text = String(product.name || '').toLowerCase();
  const groups = [['kemeja', 'kemeja'], ['tunik', 'tunik'], ['blazer', 'blazer'], ['rok', 'rok'], ['celana', 'celana'], ['vest', 'vest'], ['gamis', 'gamis'], ['dress', 'dress'], ['outer', 'outer'], ['zipper', 'outer']];
  for (const [keyword, label] of groups) if (text.includes(keyword)) return label;
  return 'lainnya';
}

function renderBundleSuggestions() {
  const statusEl = $('#bundle-suggest-status');
  const container = $('#bundle-suggest-list');
  if (!container) return;
  const products = (state.products || []).filter((p) => /^\d+$/.test(String(p.id)));
  if (!products.length) {
    statusEl.textContent = 'Belum ada produk untuk dianalisis.';
    container.innerHTML = '';
    return;
  }
  const avgPrice = (p) => {
    const orders = Number(p.orders7d || 0);
    const revenue = Number(p.revenue || 0);
    if (orders > 0 && revenue > 0) return Math.round(revenue / orders / 500) * 500;
    const hpp = Number(lookupHpp(p) || 0);
    return hpp > 0 ? Math.round((hpp * 2.2) / 500) * 500 : 100000;
  };
  const topSellers = [...products].filter((p) => Number(p.orders7d || 0) > 0 && Number(p.stock || 0) > 0).sort((a, b) => (Number(b.orders7d || 0) - Number(a.orders7d || 0)) || (Number(b.revenue || 0) - Number(a.revenue || 0))).slice(0, 6);
  const slowMovers = [...products].filter((p) => Number(p.stock || 0) >= 5 && Number(p.orders7d || 0) === 0).sort((a, b) => Number(b.stock || 0) - Number(a.stock || 0)).slice(0, 6);
  if (!slowMovers.length || !topSellers.length) {
    statusEl.textContent = 'Butuh minimal 1 produk slow-moving dan 1 produk terlaris untuk rekomendasi bundling.';
    container.innerHTML = '';
    return;
  }
  const suggestions = [];
  const usedTop = new Set();
  for (const slow of slowMovers) {
    let partner = topSellers.find((t) => !usedTop.has(String(t.id)) && String(t.id) !== String(slow.id) && productCategoryGroup(t) !== productCategoryGroup(slow));
    if (!partner) partner = topSellers.find((t) => String(t.id) !== String(slow.id));
    if (!partner) continue;
    usedTop.add(String(partner.id));
    suggestions.push({ slow, partner, slowPrice: avgPrice(slow), partnerPrice: avgPrice(partner) });
    if (suggestions.length >= 4) break;
  }
  statusEl.textContent = `${suggestions.length} rekomendasi paket bundling siap dibuat.`;
  container.innerHTML = suggestions.map((item, index) => `<article class="bundle-suggest-card">
    <div>
      <strong>${escapeHtml(String(item.slow.name).slice(0, 42))} + ${escapeHtml(String(item.partner.name).slice(0, 42))}</strong>
      <p>Slow-moving (stok ${item.slow.stock}, 0 order) + terlaris (${item.partner.orders7d} order) · estimasi harga ${rupiah(item.slowPrice + item.partnerPrice)}</p>
    </div>
    <button type="button" class="button button-secondary button-small" data-bundle-create="${index}">Buat Bundle</button>
  </article>`).join('');
  container.querySelectorAll('[data-bundle-create]').forEach((button) => {
    button.addEventListener('click', async () => {
      const item = suggestions[Number(button.dataset.bundleCreate)];
      if (!item) return;
      const okBundle = await uiConfirm({
        title: 'Buat Bundle Deal?',
        message: `Buat Paket Diskon di Shopee untuk "${String(item.slow.name).slice(0, 40)}" + "${String(item.partner.name).slice(0, 40)}"?`,
        confirmText: 'Buat Bundle',
      });
      if (!okBundle) return;
      button.disabled = true;
      statusEl.textContent = 'Membuat Bundle Deal...';
      try {
        const nowSec = Math.floor(Date.now() / 1000);
        const startTime = nowSec + 600;
        const endTime = nowSec + 7 * 86400;
        const name = `Paket ${String(item.slow.name).slice(0, 40)} + ${String(item.partner.name).slice(0, 40)}`.slice(0, 100);
        const res = await fetch('/api/bundle/create', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name, start_time: startTime, end_time: endTime, rule_type: 1, min_amount: 2 }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Gagal membuat Bundle Deal.');
        const responseObj = data?.response || data || {};
        const bundleId = responseObj.bundle_deal_id || responseObj.bundle_deal?.bundle_deal_id || responseObj.id;
        if (!bundleId) throw new Error('Bundle Deal dibuat tetapi ID tidak ditemukan di respons.');
        const addRes = await fetch('/api/bundle/items/add', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            bundle_deal_id: Number(bundleId),
            item_list: [
              { item_id: Number(item.slow.id), model_quantity: 1 },
              { item_id: Number(item.partner.id), model_quantity: 1 },
            ],
          }),
        });
        const addData = await addRes.json().catch(() => ({}));
        if (!addRes.ok) throw new Error(`Bundle dibuat (ID ${bundleId}) tetapi gagal menambah produk: ${addData.error || 'error'}`);
        statusEl.textContent = `Bundle Deal dibuat (ID ${bundleId}) dengan 2 produk.`;
        button.textContent = 'Dibuat';
      } catch (error) {
        statusEl.textContent = error.message || 'Gagal membuat Bundle Deal.';
        button.disabled = false;
      }
    });
  });
}

$('#bundle-suggest-load-button').addEventListener('click', renderBundleSuggestions);

/* Price & profit simulator */
function lookupHpp(product) {
  if (!product) return 0;
  return state.hppMap?.[product.id] ?? state.hppMap?.[product.sku] ?? product.hppUnit ?? 0;
}

function populateSimProducts() {
  const select = $('#sim-product-select');
  if (!select) return;
  const current = select.value;
  select.innerHTML = '<option value="">Pilih produk (opsional)</option>' + (state.products || []).filter((p) => /^\d+$/.test(String(p.id))).map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(String(p.name || '').slice(0, 65))}</option>`).join('');
  if (current && [...select.options].some((opt) => opt.value === current)) select.value = current;
  computeSimulator();
}

function computeSimulator() {
  const price = Number($('#sim-price')?.value || 0);
  const hpp = Number($('#sim-hpp')?.value || 0);
  const feePct = Number($('#sim-fee')?.value || 0);
  const packing = Number($('#sim-packing')?.value || 0);
  const ad = Number($('#sim-ad')?.value || 0);
  const targetMargin = Number($('#sim-target')?.value || 0);
  const resultEl = $('#sim-result');
  const noteEl = $('#sim-note');
  if (!resultEl) return;
  const fee = price * feePct / 100;
  const profit = price - fee - hpp - packing - ad;
  const marginPct = price > 0 ? (profit / price) * 100 : 0;
  const profitBeforeAds = price - fee - hpp - packing;
  const bepRoas = profitBeforeAds > 0 ? price / profitBeforeAds : 0;
  const maxAcos = bepRoas > 0 ? 100 / bepRoas : 0;
  const denom = 1 - (feePct / 100) - (targetMargin / 100);
  const minPrice = denom > 0 ? (hpp + packing + ad) / denom : 0;
  const maxDiscount = denom > 0 ? Math.max(0, price - minPrice) : 0;
  const maxDiscountPct = price > 0 ? (maxDiscount / price) * 100 : 0;
  resultEl.innerHTML = [
    ['Laba bersih / unit', rupiah(profit), `Margin ${marginPct.toFixed(1)}%`],
    ['Fee Shopee', rupiah(fee), `${feePct}% dari harga`],
    ['BEP ROAS', bepRoas > 0 ? `${bepRoas.toFixed(2)}x` : '-', `Maks ACOS ${maxAcos.toFixed(1)}%`],
    ['Diskon aman (target ' + targetMargin + '%)', rupiah(maxDiscount), denom > 0 ? `Harga min ${rupiah(minPrice)} (${maxDiscountPct.toFixed(1)}% off)` : 'Target margin terlalu tinggi'],
  ].map(([label, value, sub]) => `<div class="metric-chip"><span>${escapeHtml(label)}</span><strong class="${label.startsWith('Laba') && profit < 0 ? 'profit-neg' : ''}">${escapeHtml(value)}</strong><small>${escapeHtml(sub)}</small></div>`).join('');
  if (noteEl) noteEl.textContent = profit < 0 ? 'Harga ini rugi setelah fee, HPP, packing, dan iklan.' : `Laba positif ${rupiah(profit)} per unit.`;
}

['sim-price', 'sim-hpp', 'sim-fee', 'sim-packing', 'sim-ad', 'sim-target'].forEach((id) => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('input', computeSimulator);
});
$('#sim-fill-button').addEventListener('click', () => {
  const product = (state.products || []).find((p) => String(p.id) === String($('#sim-product-select')?.value || ''));
  if (!product) return;
  const orders = Number(product.orders7d || 0);
  const avg = orders > 0 && Number(product.revenue || 0) > 0 ? Math.round((Number(product.revenue) / orders) / 500) * 500 : 0;
  const hpp = Number(lookupHpp(product) || 0);
  $('#sim-price').value = avg || (hpp > 0 ? Math.round((hpp * 2.2) / 500) * 500 : 150000);
  $('#sim-hpp').value = hpp || 90000;
  $('#sim-packing').value = Number(state.opex?.packingPerOrder || 1000);
  computeSimulator();
});

/* Stock diff Shopee vs POS */
function renderStockDiff() {
  const container = $('#stock-diff-table');
  const statusEl = $('#stock-diff-status');
  if (!container) return;
  const products = (state.products || []).filter((p) => p.posStock !== null && p.posStock !== undefined && Number(p.stock || 0) !== Number(p.posStock || 0));
  products.sort((a, b) => Math.abs(Number(b.stock) - Number(b.posStock)) - Math.abs(Number(a.stock) - Number(a.posStock)));
  const oversell = products.filter((p) => Number(p.stock || 0) > Number(p.posStock || 0));
  if (statusEl) statusEl.textContent = products.length ? `${products.length} produk selisih stok, ${oversell.length} berisiko oversell (stok Shopee > POS).` : 'Tidak ada selisih stok Shopee vs POS.';
  if (!products.length) {
    container.innerHTML = '<p class="empty-state">Stok Shopee dan POS sinkron.</p>';
    return;
  }
  container.innerHTML = `<table><thead><tr><th>Produk</th><th>Stok Shopee</th><th>Stok POS</th><th>Selisih</th><th>Status</th></tr></thead><tbody>${products.slice(0, 50).map((p) => {
    const diff = Number(p.stock || 0) - Number(p.posStock || 0);
    const risky = diff > 0;
    return `<tr>
      <td><strong>${escapeHtml(String(p.name).slice(0, 70))}</strong></td>
      <td>${format(p.stock)}</td>
      <td>${format(p.posStock)}</td>
      <td class="${risky ? 'profit-neg' : 'profit-pos'}">${diff > 0 ? '+' : ''}${diff}</td>
      <td><span class="priority ${risky ? 'priority-tinggi' : 'priority-sedang'}">${risky ? 'Risiko oversell' : 'Shopee < POS'}</span></td>
    </tr>`;
  }).join('')}</tbody></table>`;
}
$('#stock-diff-sync-button').addEventListener('click', openPosModal);

/* Boost auto rotation */
$('#boost-auto-rotate-save').addEventListener('click', async () => {
  const statusEl = $('#boost-status');
  const button = $('#boost-auto-rotate-save');
  button.disabled = true;
  statusEl.textContent = 'Menghitung skor produk untuk kandidat boost...';
  try {
    const rows = await loadProductHealthScores({ refresh: false });
    const candidates = (rows || []).filter((row) => row.priority !== 'Evaluasi' && Number(row.stock || 0) >= 5 && Number(row.orders || 0) > 0)
      .sort((a, b) => (b.orders - a.orders) || (b.score - a.score))
      .map((row) => Number(row.product.id))
      .filter((id) => Number.isSafeInteger(id) && id > 0);
    const pool = candidates.length ? candidates : (rows || []).filter((row) => row.priority !== 'Evaluasi').map((row) => Number(row.product.id));
    if (!pool.length) throw new Error('Tidak ada kandidat produk yang layak di-boost.');
    const res = await fetch('/api/products/boost/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        enabled: true,
        autoRotate: true,
        candidateIds: pool.slice(0, 40),
        itemIds: pool.slice(0, 5),
        rotationIndex: 0,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal menyimpan rotasi boost.');
    state.boostConfig = data;
    const checkbox = $('#boost-auto-rotate');
    if (checkbox) checkbox.checked = true;
    statusEl.textContent = `Rotasi otomatis aktif: ${pool.length} kandidat produk, 5 dipilih tiap slot cooldown selesai.`;
    await loadBoostProducts();
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal mengaktifkan rotasi boost.';
  } finally {
    button.disabled = false;
  }
});

/* Review complaint insights */
function renderReviewInsights(comments) {
  const container = $('#review-insights');
  if (!container) return;
  const list = comments || [];
  if (!list.length) {
    container.innerHTML = '';
    return;
  }
  const groups = [
    ['jahitan', ['jahit', 'jahitan', 'sulit', 'lepas']],
    ['bahan', ['bahan', 'tipis', 'kaku', 'panas', 'kasar', 'tidak sesuai']],
    ['ukuran', ['kecil', 'besar', 'sempit', 'longgar', 'ukuran']],
    ['warna', ['warna', 'beda', 'pudar', 'luntur']],
    ['pengiriman', ['lama', 'lambat', 'pengiriman', 'packing', 'kemasan']],
  ];
  const counts = groups.map(([label, words]) => ({
    label,
    count: list.filter((item) => {
      const text = String(item.comment || '').toLowerCase();
      return words.some((word) => text.includes(word));
    }).length,
  })).filter((item) => item.count > 0).sort((a, b) => b.count - a.count);
  const ratings = list.map((item) => Number(item.rating || 0)).filter((n) => n > 0);
  const avg = ratings.length ? ratings.reduce((sum, n) => sum + n, 0) / ratings.length : 0;
  const lowCount = list.filter((item) => Number(item.rating || 0) <= 3).length;
  container.innerHTML = `<div class="review-insight-chips">
      <span class="review-insight-chip">${list.length} ulasan · rata-rata ${avg.toFixed(2)} ★</span>
      <span class="review-insight-chip ${lowCount ? 'warn' : ''}">${lowCount} ulasan rating ≤3</span>
      ${counts.map((item) => `<span class="review-insight-chip warn">${escapeHtml(item.label)}: ${item.count}</span>`).join('') || '<span class="review-insight-chip">Tidak ada keyword keluhan terdeteksi</span>'}
    </div>`;
}

/* PWA service worker & install prompt */
let deferredInstallPrompt = null;
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  const button = $('#install-app-button');
  if (button) button.hidden = false;
});
$('#install-app-button').addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice.catch(() => {});
  deferredInstallPrompt = null;
  $('#install-app-button').hidden = true;
});
window.addEventListener('appinstalled', () => {
  const button = $('#install-app-button');
  if (button) button.hidden = true;
});

/* Product snapshots */
async function loadProductSnapshots() {
  const statusEl = $('#snapshot-status');
  const select = $('#snapshot-product-select');
  if (statusEl) statusEl.textContent = 'Memuat snapshot produk...';
  try {
    const res = await fetch('/api/products/snapshot');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal memuat snapshot produk.');
    state.productSnapshots = data.items || [];
    const latest = state.productSnapshots[state.productSnapshots.length - 1];
    const sourceProducts = latest?.products?.length ? latest.products : (state.products || []).map((p) => ({ id: String(p.id), name: p.name }));
    const current = select?.value;
    if (select) {
      select.innerHTML = sourceProducts.map((p) => `<option value="${escapeHtml(String(p.id))}">${escapeHtml(String(p.name || '').slice(0, 60))}</option>`).join('');
      if (current && [...select.options].some((opt) => opt.value === current)) select.value = current;
    }
    if (statusEl) statusEl.textContent = state.productSnapshots.length
      ? `${state.productSnapshots.length} snapshot tersimpan (terakhir ${state.productSnapshots[state.productSnapshots.length - 1].date}).`
      : 'Belum ada snapshot. Cron sinkronisasi 06.00 & 18.00 WIB akan mengisi otomatis.';
    renderSnapshotView();
  } catch (error) {
    if (statusEl) statusEl.textContent = error.message || 'Gagal memuat snapshot produk.';
  }
}

function renderSnapshotView() {
  const select = $('#snapshot-product-select');
  const chartEl = $('#snapshot-chart');
  const tableEl = $('#snapshot-table');
  const alertsEl = $('#snapshot-decline-list');
  const snapshots = state.productSnapshots || [];
  if (alertsEl) {
    const latest = snapshots[snapshots.length - 1];
    const declining = [];
    for (const product of latest?.products || []) {
      const series = snapshots.map((snap) => snap.products?.find((p) => String(p.id) === String(product.id))).filter(Boolean);
      if (series.length >= 3) {
        const last = series.slice(-4);
        let strictlyDown = true;
        for (let i = 1; i < last.length; i++) {
          if (Number(last[i].stock) >= Number(last[i - 1].stock)) { strictlyDown = false; break; }
        }
        if (strictlyDown) declining.push({ name: product.name, from: last[0].stock, to: last[last.length - 1].stock });
      }
    }
    alertsEl.innerHTML = declining.length
      ? declining.slice(0, 8).map((item) => `<span class="snapshot-alert-chip">Stok turun: ${escapeHtml(String(item.name).slice(0, 40))} (${item.from} → ${item.to})</span>`).join('')
      : '';
  }
  const productId = select?.value;
  if (!productId) {
    if (chartEl) chartEl.innerHTML = '<p class="empty-state">Belum ada produk untuk ditampilkan.</p>';
    if (tableEl) tableEl.innerHTML = '';
    return;
  }
  const series = snapshots.map((snap) => {
    const item = snap.products?.find((p) => String(p.id) === String(productId));
    return item ? { date: snap.date, stock: Number(item.stock || 0), orders7d: Number(item.orders7d || 0), revenue: Number(item.revenue || 0) } : null;
  }).filter(Boolean);
  if (chartEl) {
    if (!series.length) {
      chartEl.innerHTML = '<p class="empty-state">Belum ada data snapshot untuk produk ini.</p>';
    } else {
      const maxVal = Math.max(1, ...series.map((s) => Math.max(s.stock, s.orders7d)));
      chartEl.innerHTML = series.slice(-14).map((s) => {
        const stockH = Math.max(3, Math.round((s.stock / maxVal) * 72));
        const orderH = Math.max(3, Math.round((s.orders7d / maxVal) * 72));
        return `<div class="chart-col" title="${escapeHtml(s.date)} · Stok ${s.stock} · Order ${s.orders7d}"><div class="chart-bars"><span class="chart-bar chart-bar-gross" style="height:${stockH}px"></span><span class="chart-bar chart-bar-profit" style="height:${orderH}px"></span></div><span class="chart-label">${escapeHtml(String(s.date).slice(5))}</span></div>`;
      }).join('');
    }
  }
  if (tableEl) {
    tableEl.innerHTML = series.length
      ? `<table><thead><tr><th>Tanggal</th><th>Stok</th><th>Order 7h</th><th>Omzet</th></tr></thead><tbody>${series.slice().reverse().map((s) => `<tr><td>${escapeHtml(s.date)}</td><td>${format(s.stock)}</td><td>${format(s.orders7d)}</td><td>${rupiah(s.revenue)}</td></tr>`).join('')}</tbody></table>`
      : '';
  }
}
$('#snapshot-product-select').addEventListener('change', renderSnapshotView);
$('#snapshot-refresh-button').addEventListener('click', loadProductSnapshots);

/* Onboarding checklist */
function renderOnboarding() {
  const listEl = $('#onboarding-list');
  const progressEl = $('#onboarding-progress');
  if (!listEl) return;
  const products = state.products || [];
  const hppFilled = products.filter((p) => Number(lookupHpp(p) || 0) > 0).length;
  const posSynced = products.some((p) => p.posStock !== null && p.posStock !== undefined);
  const items = [
    { label: 'Hubungkan toko Shopee', done: Boolean(state.connected && (state.shops || []).length), action: 'connect', hint: state.connected ? `${(state.shops || []).length} toko terhubung` : 'Belum terhubung' },
    { label: 'Isi HPP produk', done: hppFilled > 0, action: 'products', hint: `${hppFilled}/${products.length} produk punya HPP` },
    { label: 'Sinkron stok & HPP dari POS', done: posSynced, action: 'pos', hint: posSynced ? 'Data POS tersinkron' : 'Belum sinkron' },
    { label: 'Aktifkan Naikkan Produk (Boost)', done: Boolean(state.boostConfig?.enabled), action: 'products', hint: state.boostConfig?.enabled ? `${(state.boostConfig.itemIds || []).length} produk dipilih` : 'Belum aktif' },
    { label: 'Buat aturan auto-reply FAQ', done: (state.faqState?.rules || []).length > 0, action: 'inbox', hint: `${(state.faqState?.rules || []).length} aturan` },
    { label: 'Atur biaya operasional & packing', done: Number(state.opex?.dailyFixedCost || 0) > 0 || Number(state.opex?.packingPerOrder || 0) > 0, action: 'finance', hint: 'Opex belum diatur' },
  ];
  const doneCount = items.filter((item) => item.done).length;
  if (progressEl) progressEl.textContent = `${doneCount}/${items.length}`;
  listEl.innerHTML = items.map((item, index) => `<div class="onboarding-item${item.done ? ' done' : ''}">
    <input type="checkbox" ${item.done ? 'checked' : ''} disabled aria-label="${escapeHtml(item.label)}" />
    <span><strong>${escapeHtml(item.label)}</strong><small>${escapeHtml(item.hint)}</small></span>
    ${item.done ? '' : `<button type="button" class="link-button" data-onboarding-action="${item.action}" data-onboarding-index="${index}">Buka</button>`}
  </div>`).join('');
  listEl.querySelectorAll('[data-onboarding-action]').forEach((button) => {
    button.addEventListener('click', () => {
      const action = button.dataset.onboardingAction;
      if (action === 'connect') window.location.href = '/api/auth/start';
      else if (action === 'pos') openPosModal();
      else setActiveView(action);
    });
  });
}

/* Weekly report */
function renderWeeklyReport(report) {
  const body = $('#weekly-report-body');
  if (!body) return;
  const s = report.summary || {};
  const cards = [
    ['Omzet kotor', rupiah(s.grossRevenue), report.period ? `${report.period.from} s/d ${report.period.to}` : ''],
    ['Laba bersih', rupiah(s.netProfit), `Margin ${s.netMarginPct || 0}%${s.netProfitChangePct !== null && s.netProfitChangePct !== undefined ? ` · ${s.netProfitChangePct > 0 ? '+' : ''}${s.netProfitChangePct}% vs periode lalu` : ''}`],
    ['Order', format(s.orders), `Selesai ${format(s.completed)} · Batal ${format(s.cancelled)} · Belum bayar ${format(s.unpaid)}`],
    ['Iklan', rupiah(s.adSpend), `GMV ${rupiah(s.adGmv)} · ROAS ${s.roas || 0}x`],
    ['Chat belum dibaca', format(s.unreadChat), 'Perlu dibalas'],
    ['Retur', format(s.returnsCount), 'Kasus retur terbaru'],
    ['Skor audit', `${report.audit?.score ?? '-'}/100`, report.audit?.grade || ''],
  ];
  const topRows = (report.topProducts || []).map((p, index) => `<tr><td>${index + 1}</td><td><strong>${escapeHtml(String(p.name).slice(0, 65))}</strong></td><td>${format(p.orders7d)}</td><td>${rupiah(p.revenue)}</td><td>${format(p.stock)}</td></tr>`).join('');
  const issues = (report.audit?.issues || []).map((issue) => `<li><strong>${escapeHtml(issue.title)}</strong><small>${escapeHtml(issue.action || issue.detail || '')}</small></li>`).join('');
  body.innerHTML = `<div class="finance-grid">${cards.map(([label, value, sub]) => `<article class="stat-card"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><small>${escapeHtml(sub)}</small></article>`).join('')}</div>
    <h3>Produk terlaris</h3>
    <div class="table-wrap"><table><thead><tr><th>#</th><th>Produk</th><th>Order 7h</th><th>Omzet</th><th>Stok</th></tr></thead><tbody>${topRows || '<tr><td colspan="5" class="empty-state">Belum ada data produk.</td></tr>'}</tbody></table></div>
    <h3>Temuan audit utama</h3>
    ${issues ? `<ul class="signal-list">${issues}</ul>` : '<p class="empty-state">Tidak ada temuan audit.</p>'}`;
}

async function openWeeklyReport() {
  const modal = $('#weekly-report-modal');
  const statusEl = $('#weekly-report-status');
  const body = $('#weekly-report-body');
  modal.hidden = false;
  statusEl.textContent = 'Menyusun laporan 7 hari terakhir...';
  body.innerHTML = '';
  try {
    const res = await fetch('/api/reports/weekly');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal memuat laporan mingguan.');
    state.weeklyReport = data;
    statusEl.textContent = `Dibuat ${new Date(data.generatedAt).toLocaleString('id-ID')}.`;
    renderWeeklyReport(data);
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal memuat laporan mingguan.';
  }
}
$('#weekly-report-button').addEventListener('click', openWeeklyReport);
$('#weekly-report-close').addEventListener('click', () => { $('#weekly-report-modal').hidden = true; });
$('#weekly-report-modal').addEventListener('click', (event) => { if (event.target === $('#weekly-report-modal')) $('#weekly-report-modal').hidden = true; });
$('#weekly-report-csv').addEventListener('click', () => {
  const report = state.weeklyReport;
  if (!report) return;
  const s = report.summary || {};
  const rows = [
    ['Periode', `${report.period?.from || ''} s/d ${report.period?.to || ''}`],
    ['Omzet kotor', s.grossRevenue || 0],
    ['Laba bersih', s.netProfit || 0],
    ['Margin %', s.netMarginPct || 0],
    ['Order', s.orders || 0],
    ['Selesai', s.completed || 0],
    ['Dibatalkan', s.cancelled || 0],
    ['Belum bayar', s.unpaid || 0],
    ['Biaya iklan', s.adSpend || 0],
    ['GMV iklan', s.adGmv || 0],
    ['ROAS', s.roas || 0],
    ['Chat belum dibaca', s.unreadChat || 0],
    ['Retur', s.returnsCount || 0],
    ['Skor audit', `${report.audit?.score ?? ''}/100 (${report.audit?.grade || ''})`],
  ];
  downloadCsv('laporan-mingguan-shopee.csv', ['Metrik', 'Nilai'], rows);
});
$('#weekly-report-print').addEventListener('click', () => {
  document.body.classList.add('print-report');
  window.print();
  setTimeout(() => document.body.classList.remove('print-report'), 800);
});
window.addEventListener('afterprint', () => document.body.classList.remove('print-report'));
$('#weekly-report-telegram').addEventListener('click', async () => {
  const statusEl = $('#weekly-report-status');
  const button = $('#weekly-report-telegram');
  button.disabled = true;
  statusEl.textContent = 'Mengirim laporan ke Telegram...';
  try {
    const res = await fetch('/api/reports/weekly/send', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal mengirim laporan.');
    statusEl.textContent = 'Laporan mingguan terkirim ke Telegram.';
  } catch (error) {
    statusEl.textContent = error.message || 'Gagal mengirim laporan ke Telegram.';
  } finally {
    button.disabled = false;
  }
});

/* Integration status */
async function loadIntegrationStatus() {
  const statusEl = $('#integration-status-text');
  const listEl = $('#integration-status-list');
  if (statusEl) statusEl.textContent = 'Mengecek Ads, Video, dan AMS API...';
  try {
    const res = await fetch('/api/integrations/status');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Gagal mengecek status integrasi.');
    if (statusEl) statusEl.textContent = `Toko ${data.shopName} (${data.shopId}) · user_id tersimpan: ${data.userIdStored ? 'ya' : 'belum'}.`;
    if (listEl) {
      const cards = [
        ['Ads Open API', data.ads],
        ['Video Open API', data.video],
        ['AMS / Affiliate Open API', data.ams],
      ];
      listEl.innerHTML = cards.map(([label, info]) => `<article class="integration-card">
        <div><strong>${escapeHtml(label)}</strong><small>${escapeHtml(info?.ok ? (info.latestDate ? `Tersambung · data terakhir ${info.latestDate}` : 'Tersambung') : (info?.error || 'Gagal'))}</small></div>
        <span class="priority ${info?.ok ? 'priority-rendah' : 'priority-tinggi'}">${info?.ok ? 'OK' : 'Perlu tindakan'}</span>
      </article>`).join('');
    }
  } catch (error) {
    if (statusEl) statusEl.textContent = error.message || 'Gagal mengecek status integrasi.';
    if (listEl) listEl.innerHTML = '';
  }
}
$('#integration-status-button').addEventListener('click', () => {
  $('#integration-modal').hidden = false;
  loadIntegrationStatus();
});
$('#integration-check-button').addEventListener('click', loadIntegrationStatus);
$('#integration-modal-close').addEventListener('click', () => { $('#integration-modal').hidden = true; });
$('#integration-modal').addEventListener('click', (event) => { if (event.target === $('#integration-modal')) $('#integration-modal').hidden = true; });

const SUBTABS = {
  ads: [
    { id: 'ads-overview', label: 'Biaya Iklan' },
    { id: 'ads-campaigns', label: 'Campaign' },
    { id: 'ads-insights', label: 'Rekomendasi & Keyword' },
  ],
  products: [
    { id: 'products-list', label: 'Daftar Produk' },
    { id: 'products-boost', label: 'Boost' },
    { id: 'products-sim', label: 'Kalkulator' },
    { id: 'products-diff', label: 'Selisih POS' },
    { id: 'products-snapshot', label: 'Stok Harian' },
    { id: 'products-health', label: 'Skor Produk' },
    { id: 'products-trend', label: 'Tren Order' },
  ],
};
const SUBTAB_JUMPS = {
  ads: [
    { view: 'promos', label: 'Promo & Voucher' },
    { view: 'affiliate', label: 'Affiliate' },
    { view: 'video', label: 'Shopee Video' },
  ],
  products: [
    { view: 'titles', label: 'Judul & Keyword' },
  ],
};
const SUBTAB_STORAGE_KEY = 'shopee_dashboard_subtabs';

function loadSubtabState() {
  try {
    const raw = JSON.parse(localStorage.getItem(SUBTAB_STORAGE_KEY) || '{}');
    for (const view of Object.keys(SUBTABS)) {
      if (raw[view] && SUBTABS[view].some((tab) => tab.id === raw[view])) state.activeSubtab[view] = raw[view];
    }
  } catch { /* localStorage bisa diblokir */ }
}

function saveSubtabState() {
  try { localStorage.setItem(SUBTAB_STORAGE_KEY, JSON.stringify(state.activeSubtab)); } catch { /* abaikan */ }
}

function renderSubnav(view) {
  const nav = $('#subnav');
  if (!nav) return;
  const tabs = SUBTABS[view];
  if (!tabs) {
    nav.hidden = true;
    nav.innerHTML = '';
    return;
  }
  const active = state.activeSubtab[view] || tabs[0].id;
  const jumps = SUBTAB_JUMPS[view] || [];
  nav.hidden = false;
  nav.innerHTML = tabs.map((tab) => `<button type="button" class="subnav-chip${tab.id === active ? ' active' : ''}" data-subtab-target="${escapeHtml(tab.id)}" role="tab" aria-selected="${tab.id === active ? 'true' : 'false'}">${escapeHtml(tab.label)}</button>`).join('')
    + (jumps.length ? `<span class="subnav-divider" aria-hidden="true"></span>${jumps.map((jump) => `<button type="button" class="subnav-link" data-jump-view="${escapeHtml(jump.view)}">${escapeHtml(jump.label)} →</button>`).join('')}` : '');
}

function applySubtab(view) {
  const tabs = SUBTABS[view];
  if (!tabs) return;
  const active = state.activeSubtab[view] || tabs[0].id;
  document.querySelectorAll('[data-subtab]').forEach((section) => {
    const container = section.closest('[data-views]');
    const views = (container?.dataset.views || '').split(/\s+/);
    if (!views.includes(view)) return;
    section.hidden = view !== state.currentView || section.dataset.subtab !== active;
  });
  document.querySelectorAll('#subnav [data-subtab-target]').forEach((button) => {
    const on = button.dataset.subtabTarget === active;
    button.classList.toggle('active', on);
    button.setAttribute('aria-selected', on ? 'true' : 'false');
  });
}

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const subtabButton = target.closest('[data-subtab-target]');
  if (subtabButton) {
    const view = state.currentView;
    if (!SUBTABS[view]) return;
    state.activeSubtab[view] = subtabButton.dataset.subtabTarget;
    saveSubtabState();
    applySubtab(view);
    ensureSubtabData(view);
    return;
  }
  const jumpButton = target.closest('[data-jump-view]');
  if (jumpButton) {
    setActiveView(jumpButton.dataset.jumpView, { scroll: true });
  }
});

function ensureSubtabData(view) {
  if (!state.connected || state.role !== 'owner') return;
  const active = state.activeSubtab[view];
  if (view === 'ads') {
    populateAdsKeywordProducts();
    if (!state.adsCampaignsLoaded) loadAdsCampaigns();
    if (active === 'ads-insights' && !state.adsInsightsLoaded) {
      state.adsInsightsLoaded = true;
      loadAdsRecommendations();
      loadAdsKeywords();
      loadAdsHourly();
    }
  }
  if (view === 'products' && active === 'products-health' && !state.productHealthLoaded) {
    state.productHealthLoaded = true;
    loadProductHealthScores({ refresh: false });
  }
}

function setActiveView(view, { scroll = false } = {}) {
  const target = VIEW_META[view] ? view : 'tasks';
  document.querySelectorAll('.sidebar .nav-item[data-view]').forEach((link) => {
    link.classList.toggle('active', link.dataset.view === target);
  });
  const activeLink = document.querySelector(`.sidebar .nav-item[data-view="${target}"]`);
  const moreBox = activeLink?.closest('details.nav-more');
  document.querySelectorAll('details.nav-more').forEach((box) => { box.open = box === moreBox; });
  document.querySelectorAll('[data-views]').forEach((section) => {
    const allowed = (section.dataset.views || '').split(/\s+/).filter(Boolean);
    section.hidden = !allowed.includes(target);
  });
  $('#page-title').textContent = VIEW_META[target].title;
  $('#page-subtitle').textContent = VIEW_META[target].subtitle;
  state.currentView = target;
  try { localStorage.setItem(VIEW_STORAGE_KEY, target); } catch { /* abaikan */ }
  if (location.hash !== `#${target}`) {
    history.replaceState(null, '', `${location.pathname}${location.search}#${target}`);
  }
  renderSubnav(target);
  applySubtab(target);
  window.dispatchEvent(new CustomEvent('pos-view-change', { detail: target }));
  if (scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  if (target === 'tasks') {
    renderTaskCenter();
    if (state.connected && state.role === 'owner') {
      if (!state.adsCampaignsLoaded) loadAdsCampaigns().catch(() => {});
      if (!state.returnsLoaded) loadReturns().catch(() => {});
    }
  }
  if (!state.connected) return;
  if (target === 'inbox') ensureInboxLoaded();
  if (target === 'promos' && state.role === 'owner') {
    renderPromoForm();
    if (!state.promoLoaded) loadPromoList();
    else renderPromoList();
    renderBundleSuggestions();
  }
  if (target === 'ads') {
    if (!state.adsCampaignsLoaded) loadAdsCampaigns();
  }
  if (target === 'health') ensureHealthLoaded();
  if (target === 'products') {
    loadBoostProducts();
    loadProductSnapshots();
  }
  ensureSubtabData(target);
}

$('#theme-toggle-button').addEventListener('click', () => {
  const next = themeMode === 'light' ? 'dark' : themeMode === 'dark' ? 'auto' : 'light';
  applyTheme(next);
});

const globalSearchInput = $('#global-search');
globalSearchInput.addEventListener('input', renderGlobalSearch);
globalSearchInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    const first = $('#global-search-results .search-result');
    if (first) { event.preventDefault(); first.click(); }
  }
  if (event.key === 'Escape') {
    globalSearchInput.value = '';
    renderGlobalSearch();
    globalSearchInput.blur();
  }
});
document.addEventListener('click', (event) => {
  if (!event.target.closest('.global-search')) {
    const panel = $('#global-search-results');
    if (panel) panel.hidden = true;
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName || '')) {
    event.preventDefault();
    globalSearchInput.focus();
  }
});

$('#chat-save-template-button').addEventListener('click', async () => {
  const text = $('#chat-reply-input').value.trim();
  const statusEl = $('#chat-status');
  if (!text) {
    statusEl.textContent = 'Tulis isi balasan dulu sebelum menyimpan template.';
    return;
  }
  const values = await uiForm({
    title: 'Simpan template balasan',
    message: 'Template akan muncul sebagai chip balasan cepat di halaman chat.',
    fields: [
      { name: 'label', label: 'Nama template', type: 'text', value: text.slice(0, 24), maxlength: 30, required: true },
      {
        name: 'category',
        label: 'Kategori',
        type: 'select',
        value: 'Umum',
        options: ['Umum', 'Produk', 'Pengiriman', 'Bayar'].map((item) => ({ value: item, label: item })),
      },
    ],
    confirmText: 'Simpan template',
  });
  if (!values || !String(values.label || '').trim()) return;
  state.quickReplies.push({ label: String(values.label).trim().slice(0, 30), category: String(values.category || 'Umum').trim().slice(0, 24) || 'Umum', text, custom: true });
  saveQuickReplies();
  renderQuickReplies();
  statusEl.textContent = `Template "${String(values.label).trim()}" tersimpan.`;
  toast('Template balasan tersimpan.', 'success');
});
$('#chat-reset-templates-button').addEventListener('click', async () => {
  const okReset = await uiConfirm({
    title: 'Reset template balasan?',
    message: 'Semua template kustom akan dihapus dan dikembalikan ke bawaan.',
    confirmText: 'Reset template',
    danger: true,
  });
  if (!okReset) return;
  state.quickReplies = DEFAULT_QUICK_REPLIES.map((item) => ({ ...item }));
  saveQuickReplies();
  renderQuickReplies();
  $('#chat-status').textContent = 'Template balasan direset ke bawaan.';
});

$('#ads-campaigns-load-button').addEventListener('click', loadAdsCampaigns);
$('#health-refresh-button').addEventListener('click', () => { state.healthLoaded = false; loadHealth(); });
$('#returns-load-button').addEventListener('click', loadReturns);
$('#reviews-load-button').addEventListener('click', loadReviews);
$('#review-product-select').addEventListener('change', loadReviews);

document.querySelectorAll('.sidebar .nav-item[data-view]').forEach((link) => {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    if (link.closest('details.nav-more')) link.closest('details').open = false;
    setActiveView(link.dataset.view, { scroll: true });
  });
});

window.addEventListener('hashchange', () => {
  const hashView = (location.hash || '').replace(/^#/, '').split('?')[0];
  if (VIEW_META[hashView] && hashView !== state.currentView) setActiveView(hashView);
});

loadQuickReplies();
applyTheme(localStorage.getItem(THEME_STORAGE_KEY) || 'auto');
loadSubtabState();
restorePeriodState();
syncPeriodPickers();
let initialView = (location.hash || '').replace(/^#/, '').split('?')[0];
if (!VIEW_META[initialView]) {
  try { initialView = localStorage.getItem(VIEW_STORAGE_KEY) || 'tasks'; } catch { initialView = 'tasks'; }
}
setActiveView(VIEW_META[initialView] ? initialView : 'tasks');

function setAddShopMenuOpen(open) {
  const menu = $('#add-shop-menu');
  const button = $('#connect-button');
  if (!menu || !button) return;
  menu.hidden = !open;
  button.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function startAddShop(channel) {
  setAddShopMenuOpen(false);
  if (channel === 'tiktok') {
    window.location.href = '/api/tiktok/auth/start';
    return;
  }
  window.location.href = '/api/auth/start';
}

$('#connect-button')?.addEventListener('click', (event) => {
  event.stopPropagation();
  const menu = $('#add-shop-menu');
  setAddShopMenuOpen(Boolean(menu?.hidden));
});

document.addEventListener('click', (event) => {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const menu = $('#add-shop-menu');
  if (menu && !menu.hidden && !target.closest('.add-shop-wrap')) {
    setAddShopMenuOpen(false);
  }
  const item = target.closest('[data-add-shop]');
  if (item) {
    startAddShop(item.dataset.addShop);
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') setAddShopMenuOpen(false);
});

$('#task-add-shopee-button')?.addEventListener('click', () => startAddShop('shopee'));
$('#task-add-tiktok-button')?.addEventListener('click', () => startAddShop('tiktok'));

window.addEventListener('pos-session-expired', () => {
  const shell = $('#dashboard-shell');
  if (shell && !shell.hidden) showLogin('Sesi berakhir. Masuk kembali.');
});

function showLogin(message = '') {
  state.products = [];
  state.keywords = [];
  state.selectedProduct = '';
  state.connected = false;
  state.shopeeLoaded = false;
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
  showInitialSkeletons();
  window.dispatchEvent(new CustomEvent('pos-dashboard-shown'));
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
      body: JSON.stringify({ username, password, remember: $('#login-remember')?.checked !== false }),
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
  }).format(new Date());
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
