import { uiConfirm, toast } from './ui.js';

const $ = (selector) => document.querySelector(selector);

let loaded = false;
let loading = false;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function rupiah(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '-';
  return `Rp${number.toLocaleString('id-ID')}`;
}

function formatDate(unixSeconds) {
  const number = Number(unixSeconds);
  if (!Number.isFinite(number) || number <= 0) return '-';
  return new Date(number * 1000).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
}

async function tiktokApi(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: { accept: 'application/json', ...(options.body ? { 'content-type': 'application/json' } : {}) },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`);
  return payload;
}

function renderStatus(status) {
  const statusEl = $('#tiktok-status-text');
  if (!statusEl) return;
  if (!status.configured) {
    statusEl.textContent = `Konfigurasi TikTok Shop belum lengkap: ${(status.missing || []).join(', ')}.`;
  } else if (!status.connected) {
    statusEl.textContent = 'TikTok Shop belum terhubung. Klik "Hubungkan TikTok Shop" untuk memberi akses ke toko.';
  } else {
    statusEl.textContent = `Terhubung sebagai ${status.sellerName || 'seller'}, toko aktif ${status.activeShopId || '-'}.`;
  }
  const connect = $('#tiktok-connect-button');
  if (connect) connect.hidden = !status.configured;
  const disconnect = $('#tiktok-disconnect-button');
  if (disconnect) disconnect.hidden = !status.connected;
  const redirectInput = $('#tiktok-redirect-url');
  const redirectBox = $('#tiktok-redirect-box');
  if (redirectInput) redirectInput.value = status.redirectUrl || `${location.origin}/api/tiktok/auth/callback`;
  if (redirectBox) redirectBox.hidden = false;
}

async function copyTikTokRedirectUrl() {
  const input = $('#tiktok-redirect-url');
  const feedback = $('#tiktok-copy-feedback');
  if (!input) return;
  const text = input.value;
  let copied = false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copied = true;
    }
  } catch { /* fallback di bawah */ }
  if (!copied) {
    try {
      input.focus();
      input.select();
      copied = document.execCommand('copy');
    } catch { copied = false; }
  }
  if (feedback) {
    feedback.textContent = copied ? 'Link berhasil disalin.' : 'Gagal menyalin otomatis — pilih teks di kotak lalu salin manual.';
    feedback.hidden = false;
    setTimeout(() => { feedback.hidden = true; }, 2500);
  }
}

function renderShops(shops) {
  const container = $('#tiktok-shops');
  if (!container) return;
  if (!shops.length) {
    container.innerHTML = '<p class="empty-state">Belum ada toko TikTok Shop terhubung.</p>';
    return;
  }
  const rows = shops.map((shop) => `
    <tr>
      <td>${escapeHtml(shop.name || '-')}</td>
      <td>${escapeHtml(shop.id)}</td>
      <td>${escapeHtml(shop.region || '-')}</td>
      <td>${escapeHtml(shop.sellerName || '-')}</td>
      <td>${shop.active ? 'Aktif' : `<button type="button" class="button button-secondary button-small" data-tiktok-select-shop="${escapeHtml(shop.id)}">Pilih</button>`}</td>
    </tr>`).join('');
  container.innerHTML = `<table><thead><tr><th>Nama Toko</th><th>ID</th><th>Region</th><th>Seller</th><th>Aksi</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderOrders(data) {
  const container = $('#tiktok-orders');
  if (!container) return;
  const orders = data?.data?.orders || data?.orders || [];
  if (!orders.length) {
    container.innerHTML = '<p class="empty-state">Belum ada pesanan TikTok pada periode ini.</p>';
    return;
  }
  const rows = orders.slice(0, 20).map((order) => `
    <tr>
      <td>${escapeHtml(order.id || order.order_id || '-')}</td>
      <td>${escapeHtml(order.status || order.order_status || '-')}</td>
      <td>${escapeHtml(order.payment?.total_amount || order.total_amount || '-')}</td>
      <td>${formatDate(order.create_time)}</td>
    </tr>`).join('');
  container.innerHTML = `<table><thead><tr><th>Order ID</th><th>Status</th><th>Total</th><th>Dibuat</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderProducts(data) {
  const container = $('#tiktok-products');
  if (!container) return;
  const products = data?.data?.products || data?.products || [];
  if (!products.length) {
    container.innerHTML = '<p class="empty-state">Belum ada produk TikTok.</p>';
    return;
  }
  const rows = products.slice(0, 20).map((product) => `
    <tr>
      <td>${escapeHtml(product.title || product.name || '-')}</td>
      <td>${escapeHtml(product.status || '-')}</td>
      <td>${escapeHtml(product.id || '-')}</td>
    </tr>`).join('');
  container.innerHTML = `<table><thead><tr><th>Produk</th><th>Status</th><th>Product ID</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function formatSyncTime(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value <= 0) return 'Belum pernah';
  return new Date(value).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });
}

async function loadTikTokPosStatus() {
  const statusEl = $('#tiktok-pos-status');
  if (!statusEl) return;
  try {
    const status = await tiktokApi('/api/tiktok/pos/status');
    const summary = status.lastSummary;
    const orderNote = status.lastOrderSyncAt
      ? `, pesanan terakhir ${formatSyncTime(status.lastOrderSyncAt)} (${status.mappedOrders || 0} order terpetakan)`
      : `, ${status.mappedOrders || 0} order terpetakan`;
    const returnNote = status.lastReturnSyncAt
      ? `, retur terakhir ${formatSyncTime(status.lastReturnSyncAt)} (${status.mappedReturns || 0} retur)`
      : `, ${status.mappedReturns || 0} retur`;
    if (summary) {
      statusEl.textContent = `Terakhir sinkron ${formatSyncTime(status.lastSyncAt)}, ${summary.matched}/${summary.scanned} produk cocok, harga ${summary.priceUpdated || 0}, stok ${summary.stockUpdated || 0}, error ${summary.errorCount || 0}${orderNote}${returnNote}.`;
    } else {
      statusEl.textContent = `Belum pernah sinkron, ${status.mappedProducts} produk terpetakan${orderNote}${returnNote}.`;
    }
  } catch (error) {
    statusEl.textContent = `Gagal memuat status sinkron: ${error.message}`;
  }
}

function renderTikTokPosResult(result, mode) {
  const container = $('#tiktok-pos-result');
  if (!container) return;
  const items = Array.isArray(result.items) ? result.items : [];
  const unmatched = Array.isArray(result.unmatchedItems) ? result.unmatchedItems : [];
  const summary = mode === 'sync'
    ? `Dipindai ${result.scanned}, cocok ${result.matched}, tidak cocok ${result.unmatched}, harga ${result.priceUpdated || 0}, stok ${result.stockUpdated || 0}, error ${result.errorCount || 0}`
    : `Dipindai ${result.scanned}, cocok ${result.matched}, tidak cocok ${result.unmatched}, varian terpetakan ${result.variantsMapped}/${result.variantsTotal}`;
  const rows = items.slice(0, 100).map((item) => `
    <tr>
      <td>${escapeHtml(item.posName)}</td>
      <td>${escapeHtml(item.posSku || '-')}</td>
      <td>${escapeHtml(item.tiktokTitle || '-')}</td>
      <td>${escapeHtml(item.matchedBy || '-')}</td>
      <td>${escapeHtml(item.mappedVariants ?? '-')}/${escapeHtml(item.tiktokSkuCount ?? '-')}</td>
      <td>${mode === 'sync' ? `${item.priceSynced ? 'Harga ✓' : 'Harga -'} / ${item.stockSynced ? 'Stok ✓' : 'Stok -'}` : '-'}</td>
      <td>${escapeHtml(item.error || '-')}</td>
    </tr>`).join('');
  const unmatchedHtml = unmatched.length
    ? `<p class="import-status">Produk POS belum cocok (${unmatched.length}): ${unmatched.slice(0, 50).map((item) => escapeHtml(`${item.posName}${item.posSku ? ` [${item.posSku}]` : ''}`)).join(', ')}</p>`
    : '';
  container.innerHTML = `<p class="import-status">${escapeHtml(summary)}</p>${unmatchedHtml}<table><thead><tr><th>Produk POS</th><th>SKU POS</th><th>Produk TikTok</th><th>Cocok via</th><th>Varian</th><th>Status</th><th>Error</th></tr></thead><tbody>${rows}</tbody></table>`;
  container.hidden = false;
}

function readPosForm() {
  return {
    posUrl: $('#tiktok-pos-url')?.value.trim() || 'https://anyostore.id',
    email: $('#tiktok-pos-email')?.value.trim() || '',
    password: $('#tiktok-pos-password')?.value || '',
    price: Boolean($('#tiktok-pos-price')?.checked),
    stock: Boolean($('#tiktok-pos-stock')?.checked),
  };
}

function setPosFeedback(message = '', isError = true) {
  const feedback = $('#tiktok-pos-feedback');
  if (!feedback) return;
  feedback.textContent = message;
  feedback.hidden = !message;
  feedback.classList.toggle('login-success', !isError && Boolean(message));
}

async function runPosSync(mode) {
  const form = readPosForm();
  if (!form.email || !form.password) {
    setPosFeedback('Email/username dan password POS wajib diisi.');
    return;
  }
  setPosFeedback('');
  const previewButton = $('#tiktok-pos-preview-button');
  const syncButton = $('#tiktok-pos-sync-button');
  if (previewButton) previewButton.disabled = true;
  if (syncButton) syncButton.disabled = true;
  try {
    const path = mode === 'sync' ? '/api/tiktok/pos/sync' : '/api/tiktok/pos/preview';
    const payload = mode === 'sync'
      ? { posUrl: form.posUrl, email: form.email, password: form.password, price: form.price, stock: form.stock }
      : { posUrl: form.posUrl, email: form.email, password: form.password };
    const result = await tiktokApi(path, { method: 'POST', body: JSON.stringify(payload) });
    renderTikTokPosResult(result, mode);
    setPosFeedback(mode === 'sync' ? 'Sinkronisasi selesai.' : 'Preview selesai.', false);
    if (mode === 'sync') await loadTikTokPosStatus();
  } catch (error) {
    setPosFeedback(error.message);
  } finally {
    if (previewButton) previewButton.disabled = false;
    if (syncButton) syncButton.disabled = false;
  }
}

function renderOrderSyncResult(result, mode) {
  const container = $('#tiktok-orders-result');
  if (!container) return;
  const summary = mode === 'sync'
    ? `Dipindai ${result.scannedOrders}, siap ${result.ready}, diimpor ${result.imported || 0}, sudah ada ${result.existing || 0}, gagal ${result.failed || 0}, dilewati ${result.skipped}`
    : `Dipindai ${result.scannedOrders}, siap ${result.ready}, sudah ada ${result.alreadyImported || 0}, dilewati ${result.skipped}`;
  const rows = (result.items || []).slice(0, 100).map((item) => `
    <tr>
      <td>${escapeHtml(item.orderId)}</td>
      <td>${escapeHtml(item.status || '-')}</td>
      <td>${escapeHtml(item.result || (item.ready ? 'siap' : 'dilewati'))}</td>
      <td>${escapeHtml(item.invoiceNo || item.posTransactionId || '-')}</td>
      <td>${escapeHtml(item.reason || '-')}</td>
    </tr>`).join('');
  container.innerHTML = `<p class="import-status">${escapeHtml(summary)}, gudang ${escapeHtml(result.warehouse?.name || '-')}</p><table><thead><tr><th>Order TikTok</th><th>Status</th><th>Hasil</th><th>Invoice POS</th><th>Catatan</th></tr></thead><tbody>${rows}</tbody></table>`;
  container.hidden = false;
}

function setOrderFeedback(message = '', isError = true) {
  const feedback = $('#tiktok-orders-feedback');
  if (!feedback) return;
  feedback.textContent = message;
  feedback.hidden = !message;
  feedback.classList.toggle('login-success', !isError && Boolean(message));
}

async function runOrderSync(mode) {
  const form = readPosForm();
  if (!form.email || !form.password) {
    setOrderFeedback('Email/username dan password POS wajib diisi.');
    return;
  }
  setOrderFeedback('');
  const previewButton = $('#tiktok-orders-preview-button');
  const syncButton = $('#tiktok-orders-sync-button');
  if (previewButton) previewButton.disabled = true;
  if (syncButton) syncButton.disabled = true;
  try {
    const payload = {
      posUrl: form.posUrl,
      email: form.email,
      password: form.password,
      start_date: $('#tiktok-order-start')?.value || undefined,
      end_date: $('#tiktok-order-end')?.value || undefined,
    };
    const result = await tiktokApi(`/api/tiktok/pos/orders/${mode}`, { method: 'POST', body: JSON.stringify(payload) });
    renderOrderSyncResult(result, mode);
    setOrderFeedback(mode === 'sync' ? 'Sinkronisasi pesanan selesai.' : 'Preview pesanan selesai.', false);
    if (mode === 'sync') await loadTikTokPosStatus();
  } catch (error) {
    setOrderFeedback(error.message);
  } finally {
    if (previewButton) previewButton.disabled = false;
    if (syncButton) syncButton.disabled = false;
  }
}

function renderReturnSyncResult(result, mode) {
  const container = $('#tiktok-returns-result');
  if (!container) return;
  const summary = mode === 'sync'
    ? `Dipindai ${result.scannedReturns}, siap ${result.ready}, diimpor ${result.imported || 0}, sudah ada ${result.existing || 0}, gagal ${result.failed || 0}, dilewati ${result.skipped}`
    : `Dipindai ${result.scannedReturns}, siap ${result.ready}, sudah ada ${result.alreadyImported || 0}, dilewati ${result.skipped}`;
  const rows = (result.items || []).slice(0, 100).map((item) => `
    <tr>
      <td>${escapeHtml(item.returnId)}</td>
      <td>${escapeHtml(item.orderId || '-')}</td>
      <td>${escapeHtml(item.result || (item.ready ? 'siap' : 'dilewati'))}</td>
      <td>${escapeHtml(item.returnNo || item.posReturnId || '-')}</td>
      <td>${escapeHtml(item.reason || '-')}</td>
    </tr>`).join('');
  container.innerHTML = `<p class="import-status">${escapeHtml(summary)}</p><table><thead><tr><th>Return ID</th><th>Order TikTok</th><th>Hasil</th><th>No Retur POS</th><th>Catatan</th></tr></thead><tbody>${rows}</tbody></table>`;
  container.hidden = false;
}

function setReturnFeedback(message = '', isError = true) {
  const feedback = $('#tiktok-returns-feedback');
  if (!feedback) return;
  feedback.textContent = message;
  feedback.hidden = !message;
  feedback.classList.toggle('login-success', !isError && Boolean(message));
}

async function runReturnSync(mode) {
  const form = readPosForm();
  if (!form.email || !form.password) {
    setReturnFeedback('Email/username dan password POS wajib diisi.');
    return;
  }
  setReturnFeedback('');
  const previewButton = $('#tiktok-returns-preview-button');
  const syncButton = $('#tiktok-returns-sync-button');
  if (previewButton) previewButton.disabled = true;
  if (syncButton) syncButton.disabled = true;
  try {
    const payload = {
      posUrl: form.posUrl,
      email: form.email,
      password: form.password,
      start_date: $('#tiktok-order-start')?.value || undefined,
      end_date: $('#tiktok-order-end')?.value || undefined,
    };
    const result = await tiktokApi(`/api/tiktok/pos/returns/${mode}`, { method: 'POST', body: JSON.stringify(payload) });
    renderReturnSyncResult(result, mode);
    setReturnFeedback(mode === 'sync' ? 'Sinkronisasi retur selesai.' : 'Preview retur selesai.', false);
    if (mode === 'sync') await loadTikTokPosStatus();
  } catch (error) {
    setReturnFeedback(error.message);
  } finally {
    if (previewButton) previewButton.disabled = false;
    if (syncButton) syncButton.disabled = false;
  }
}

function showOAuthNoticeFromHash() {
  const notice = $('#tiktok-oauth-notice');
  if (!notice) return;
  const rawHash = String(location.hash || '').replace(/^#/, '');
  const queryIndex = rawHash.indexOf('?');
  if (queryIndex < 0) {
    notice.hidden = true;
    return;
  }
  const params = new URLSearchParams(rawHash.slice(queryIndex + 1));
  const error = params.get('error');
  const connected = params.get('connected');
  if (connected) {
    notice.textContent = 'Toko TikTok Shop berhasil dihubungkan.';
    notice.hidden = false;
  } else if (error) {
    const labels = {
      invalid_state: 'Sesi otorisasi tidak valid atau kedaluwarsa. Coba klik "Hubungkan TikTok Shop" lagi dari dashboard.',
      not_configured: 'Konfigurasi TikTok Shop di server belum lengkap.',
      no_code: 'TikTok tidak mengirim kode otorisasi. Coba ulangi dari tombol "Hubungkan TikTok Shop".',
    };
    notice.textContent = labels[error] || `Gagal menghubungkan TikTok Shop: ${decodeURIComponent(error)}`;
    notice.hidden = false;
  } else {
    notice.hidden = true;
  }
  history.replaceState({}, '', `${location.pathname}#tiktok`);
}

async function loadTikTokView() {
  if (loading) return;
  loading = true;
  try {
    showOAuthNoticeFromHash();
    await loadTikTokPosStatus();
    const status = await tiktokApi('/api/tiktok/status');
    renderStatus(status);
    renderShops(status.shops || []);
    if (!status.connected) {
      $('#tiktok-orders').innerHTML = '<p class="empty-state">Belum dimuat.</p>';
      $('#tiktok-products').innerHTML = '<p class="empty-state">Belum dimuat.</p>';
      return;
    }
    const [orders, products] = await Promise.all([
      tiktokApi('/api/tiktok/orders/list?page_size=20').catch((error) => ({ error: error.message })),
      tiktokApi('/api/tiktok/products/list?page_size=20').catch((error) => ({ error: error.message })),
    ]);
    if (orders.error) $('#tiktok-orders').innerHTML = `<p class="empty-state">${escapeHtml(orders.error)}</p>`;
    else renderOrders(orders);
    if (products.error) $('#tiktok-products').innerHTML = `<p class="empty-state">${escapeHtml(products.error)}</p>`;
    else renderProducts(products);
    loaded = true;
  } catch (error) {
    const statusEl = $('#tiktok-status-text');
    if (statusEl) statusEl.textContent = `Gagal memuat status TikTok Shop: ${error.message}`;
  } finally {
    loading = false;
  }
}

function onViewChange(event) {
  if (event.detail === 'tiktok') loadTikTokView();
}

window.addEventListener('pos-view-change', onViewChange);

window.addEventListener('pos-data-refresh-requested', () => {
  if (loaded || (location.hash || '').startsWith('#tiktok')) {
    loaded = false;
    loadTikTokView();
  }
});

document.addEventListener('submit', async (event) => {
  if (event.target?.id === 'tiktok-pos-form') {
    event.preventDefault();
    await runPosSync('sync');
  }
});

document.addEventListener('focusin', (event) => {
  if (event.target?.id === 'tiktok-redirect-url') event.target.select();
});

document.addEventListener('click', async (event) => {
  if (event.target.closest('#tiktok-copy-redirect-button')) {
    await copyTikTokRedirectUrl();
    return;
  }
  if (event.target.closest('#tiktok-pos-preview-button')) {
    await runPosSync('preview');
    return;
  }
  if (event.target.closest('#tiktok-orders-preview-button')) {
    await runOrderSync('preview');
    return;
  }
  if (event.target.closest('#tiktok-orders-sync-button')) {
    await runOrderSync('sync');
    return;
  }
  if (event.target.closest('#tiktok-returns-preview-button')) {
    await runReturnSync('preview');
    return;
  }
  if (event.target.closest('#tiktok-returns-sync-button')) {
    await runReturnSync('sync');
    return;
  }
  const selectButton = event.target.closest('[data-tiktok-select-shop]');
  if (selectButton) {
    selectButton.disabled = true;
    try {
      await tiktokApi('/api/tiktok/shops/select', {
        method: 'POST',
        body: JSON.stringify({ shop_id: selectButton.dataset.tiktokSelectShop }),
      });
      loaded = false;
      await loadTikTokView();
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      selectButton.disabled = false;
    }
    return;
  }
  if (event.target.closest('#tiktok-refresh-button')) {
    loaded = false;
    await loadTikTokView();
    return;
  }
  if (event.target.closest('#tiktok-disconnect-button')) {
    const okDisconnect = await uiConfirm({
      title: 'Putuskan TikTok Shop?',
      message: 'Semua toko TikTok Shop akan diputus dari dashboard. Sinkronisasi POS dan pesanan berhenti sampai dihubungkan ulang.',
      confirmText: 'Putuskan',
      danger: true,
    });
    if (!okDisconnect) return;
    try {
      await tiktokApi('/api/tiktok/auth/disconnect', { method: 'POST', body: JSON.stringify({}) });
      loaded = false;
      await loadTikTokView();
      toast('TikTok Shop diputuskan.', 'success');
    } catch (error) {
      toast(error.message, 'error');
    }
  }
});

if ((location.hash || '').startsWith('#tiktok')) {
  loadTikTokView();
}
