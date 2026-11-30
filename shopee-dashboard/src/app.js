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

const state = { products: structuredClone(products), keywords: [...keywordData], selectedProduct: products[0].id, connected: false };

const format = (value) => value.toLocaleString('id-ID');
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

function renderProductTable() {
  $('#product-table-body').innerHTML = state.products.map((product) => {
    const recommendation = buildRecommendations([product])[0];
    return `<tr><td><strong>${escapeHtml(product.name)}</strong><small>${escapeHtml(product.category)}</small></td><td>${product.stock}</td><td>${product.orders7d}</td><td><span class="status status-${recommendation.priority.toLowerCase()}">${escapeHtml(recommendation.priority)}</span></td><td><button class="link-button" data-product="${escapeHtml(product.id)}">Optimalkan</button></td></tr>`;
  }).join('');
  document.querySelectorAll('[data-product]').forEach((button) => button.addEventListener('click', () => {
    state.selectedProduct = button.dataset.product;
    renderTitleSuggestions();
    $('#titles')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }));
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

async function loadShopData() {
  const response = await fetch('/api/shop/overview');
  if (response.status === 401) {
    showLogin('Sesi berakhir. Masuk kembali untuk melihat data toko.');
    throw new Error('Sesi berakhir.');
  }
  if (!response.ok) throw new Error((await response.json()).error || 'Gagal memuat data Shopee.');
  const payload = await response.json();
  if (payload.products?.length) {
    state.products = payload.products;
    state.selectedProduct = state.products[0].id;
  }
  state.connected = true;
  render();
  $('#data-source').textContent = `Data Shopee diperbarui ${new Date(payload.fetchedAt).toLocaleString('id-ID')}.`;
}

async function loadConnectionStatus() {
  try {
    const response = await fetch('/api/status');
    if (response.status === 401) return showLogin('Sesi berakhir. Masuk kembali untuk melihat data toko.');
    if (!response.ok) return;
    const status = await response.json();
    state.connected = status.connected;
    $('#connect-button').textContent = status.reviewer ? 'Akun reviewer · data demo' : status.connected ? 'Toko terhubung' : 'Hubungkan Shopee';
    $('#connect-button').disabled = Boolean(status.reviewer || status.connected);
    $('.sidebar-footer strong').textContent = status.reviewer ? 'Mode review' : status.connected ? 'Shopee terhubung' : 'Mode demo';
    $('.sidebar-footer small').textContent = status.reviewer ? 'Hanya memakai data demo' : status.connected ? `Shop ID ${status.shopId}` : 'Siap dihubungkan ke API';
    if (status.reviewer) $('#data-source').textContent = 'Mode review — data yang ditampilkan adalah data demo.';
    if (status.connected) {
      try {
        await loadShopData();
      } catch (error) {
        $('#data-source').textContent = `Gagal memuat data Shopee: ${error.message}`;
      }
    }
  } catch { /* static file preview tetap memakai data demo */ }
}

function render() {
  renderStats();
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
  loadShopData().then(() => {
    $('#refresh-button').textContent = 'Diperbarui';
    setTimeout(() => { $('#refresh-button').textContent = 'Perbarui analisis'; }, 1200);
  }).catch((error) => { $('#data-source').textContent = error.message; });
});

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
