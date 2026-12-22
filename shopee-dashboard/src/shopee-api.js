import crypto from 'node:crypto';

export function getShopeeApiBase() {
  return process.env.SHOPEE_API_BASE || 'https://partner.shopeemobile.com';
}

export function getShopeeAuthBase() {
  return process.env.SHOPEE_AUTH_BASE || (getShopeeApiBase().includes('sandbox') || getShopeeApiBase().includes('test-stable') ? 'https://open.sandbox.test-stable.shopee.com' : 'https://open.shopee.com');
}

function requiredEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Environment variable ${name} belum diatur.`);
  return value;
}

export function createSignature({ partnerId, path, timestamp, accessToken = '', shopId = '', partnerKey }) {
  const baseString = accessToken
    ? `${partnerId}${path}${timestamp}${accessToken}${shopId}`
    : `${partnerId}${path}${timestamp}`;
  return crypto.createHmac('sha256', partnerKey).update(baseString).digest('hex');
}

export function buildAuthUrl({ partnerId, redirectUrl, state }) {
  const query = new URLSearchParams({ partner_id: String(partnerId), auth_type: 'seller', redirect_uri: redirectUrl, response_type: 'code', state });
  return `${getShopeeAuthBase()}/auth?${query}`;
}

async function requestJson(path, { method = 'GET', query = {}, body, headers = {} } = {}) {
  const url = new URL(`${getShopeeApiBase()}${path}`);
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  });
  const response = await fetch(url, {
    method,
    headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.error) {
    const message = payload.message || payload.error || `Shopee API HTTP ${response.status}`;
    throw new Error(message);
  }
  return payload;
}

export function createShopeeClient(config = {}) {
  const partnerId = String(config.partnerId || requiredEnv('SHOPEE_PARTNER_ID'));
  const partnerKey = config.partnerKey || requiredEnv('SHOPEE_PARTNER_KEY');
  const accessToken = config.accessToken || process.env.SHOPEE_ACCESS_TOKEN;
  const shopId = String(config.shopId || process.env.SHOPEE_SHOP_ID || '');

  function signedQuery(path, extra = {}) {
    if (!accessToken || !shopId) throw new Error('Shopee belum terhubung. Jalankan otorisasi toko terlebih dahulu.');
    const timestamp = Math.floor(Date.now() / 1000);
    return { partner_id: partnerId, timestamp, access_token: accessToken, shop_id: shopId, sign: createSignature({ partnerId, path, timestamp, accessToken, shopId, partnerKey }), ...extra };
  }

  return {
    async getItemList({ offset = 0, pageSize = 100 } = {}) {
      return requestJson('/api/v2/product/get_item_list', { query: signedQuery('/api/v2/product/get_item_list', { offset, page_size: pageSize, item_status: 'NORMAL' }) });
    },
    async getItemBaseInfo(itemIds) {
      return requestJson('/api/v2/product/get_item_base_info', {
        query: signedQuery('/api/v2/product/get_item_base_info', { item_id_list: itemIds.join(',') }),
      });
    },
    async getOrderList({ timeFrom, timeTo, cursor = '', pageSize = 100 } = {}) {
      return requestJson('/api/v2/order/get_order_list', { query: signedQuery('/api/v2/order/get_order_list', { time_range_field: 'create_time', time_from: timeFrom, time_to: timeTo, page_size: pageSize, cursor }) });
    },
    async getOrderDetail(orderSnList) {
      return requestJson('/api/v2/order/get_order_detail', {
        query: signedQuery('/api/v2/order/get_order_detail', {
          order_sn_list: orderSnList.join(','),
          response_optional_fields: 'buyer_user_id,item_list,total_amount,create_time,order_status',
        }),
      });
    },
    async getAdsTotalBalance() {
      return requestJson('/api/v2/ads/get_total_balance', {
        query: signedQuery('/api/v2/ads/get_total_balance'),
      });
    },
    async getAdsDailyPerformance({ startDate, endDate }) {
      return requestJson('/api/v2/ads/get_all_cpc_ads_daily_performance', {
        query: signedQuery('/api/v2/ads/get_all_cpc_ads_daily_performance', {
          start_date: startDate,
          end_date: endDate,
        }),
      });
    },
    async getProductLevelCampaignIdList({ adType = 'all', offset = 0, limit = 100 } = {}) {
      return requestJson('/api/v2/ads/get_product_level_campaign_id_list', {
        query: signedQuery('/api/v2/ads/get_product_level_campaign_id_list', {
          ad_type: adType,
          offset,
          limit,
        }),
      });
    },
    async editGmsProductCampaign({ campaignId, editAction, dailyBudget, roasTarget, startDate, endDate, referenceId }) {
      const body = {
        campaign_id: Number(campaignId),
        edit_action: editAction,
      };
      if (dailyBudget !== undefined) body.daily_budget = Number(dailyBudget);
      if (roasTarget !== undefined) body.roas_target = Number(roasTarget);
      if (startDate !== undefined) body.start_date = startDate;
      if (endDate !== undefined) body.end_date = endDate;
      if (referenceId) body.reference_id = String(referenceId);
      return requestJson('/api/v2/ads/edit_gms_product_campaign', {
        method: 'POST',
        query: signedQuery('/api/v2/ads/edit_gms_product_campaign'),
        body,
      });
    },
  };
}

function responseList(payload, key) {
  return payload?.response?.[key] || payload?.[key] || [];
}

function countOrderItems(orders = []) {
  const counts = new Map();
  for (const order of orders) {
    if (['CANCELLED', 'IN_CANCEL', 'UNPAID'].includes(order.order_status)) continue;
    for (const item of order.item_list || []) {
      const id = String(item.item_id);
      counts.set(id, (counts.get(id) || 0) + Number(item.model_quantity_purchased || item.model_quantity || item.quantity || 0));
    }
  }
  return counts;
}

function extractStock(item) {
  const stock = item.stock_info_v2?.summary_info?.total_available_stock
    ?? item.stock_info?.[0]?.current_stock
    ?? item.stock
    ?? item.total_stock
    ?? 0;
  return Number(stock) || 0;
}

export function normalizeOverview({ items = [], orders = [], previousOrders = [] } = {}) {
  const orderCounts = countOrderItems(orders);
  const previousOrderCounts = countOrderItems(previousOrders);
  return items.map((item) => {
    const id = String(item.item_id);
    const name = item.item_name || item.name || `Produk ${id}`;
    return {
      id,
      name,
      productName: name,
      category: 'Shopee',
      title: name,
      attributes: [],
      stock: extractStock(item),
      orders7d: orderCounts.get(id) || 0,
      ordersPrevious7d: previousOrderCounts.get(id) || 0,
      margin: 0,
      keywords: [],
    };
  });
}

export async function refreshAccessToken({ partnerId, partnerKey, refreshToken, shopId }) {
  const timestamp = Math.floor(Date.now() / 1000);
  const path = '/api/v2/auth/access_token/get';
  const sign = createSignature({ partnerId: String(partnerId), path, timestamp, partnerKey });
  return requestJson(path, {
    method: 'POST',
    query: { partner_id: String(partnerId), timestamp, sign },
    body: { refresh_token: refreshToken, partner_id: Number(partnerId), shop_id: Number(shopId) },
  });
}

export async function fetchStoreOverview(client, now = Date.now()) {
  const day = 24 * 60 * 60;
  const currentTo = Math.floor(now / 1000);
  const currentFrom = currentTo - 7 * day;
  const previousFrom = currentFrom - 7 * day;
  const itemListPayload = await client.getItemList();
  const listedItems = responseList(itemListPayload, 'item');
  const itemIds = listedItems.map((item) => item.item_id).filter(Boolean);
  const detailPayload = itemIds.length ? await client.getItemBaseInfo(itemIds.slice(0, 50)) : { response: { item_list: [] } };
  const items = responseList(detailPayload, 'item_list').length ? responseList(detailPayload, 'item_list') : listedItems;

  const [currentOrderPayload, previousOrderPayload] = await Promise.all([
    client.getOrderList({ timeFrom: currentFrom, timeTo: currentTo }),
    client.getOrderList({ timeFrom: previousFrom, timeTo: currentFrom }),
  ]);
  const currentSnList = responseList(currentOrderPayload, 'order_list').map((order) => order.order_sn).filter(Boolean).slice(0, 50);
  const previousSnList = responseList(previousOrderPayload, 'order_list').map((order) => order.order_sn).filter(Boolean).slice(0, 50);

  const [detailOrders, previousDetailOrders] = await Promise.all([
    currentSnList.length ? client.getOrderDetail(currentSnList).then((payload) => responseList(payload, 'order_list')) : [],
    previousSnList.length ? client.getOrderDetail(previousSnList).then((payload) => responseList(payload, 'order_list')) : [],
  ]);

  return {
    products: normalizeOverview({ items, orders: detailOrders, previousOrders: previousDetailOrders }),
    fetchedAt: new Date(now).toISOString(),
    source: 'shopee',
  };
}

const allowedAdsEditActions = new Set(['pause', 'resume', 'start', 'change_budget', 'change_roas_target', 'change_duration']);
const shopeeDatePattern = /^\d{2}-\d{2}-\d{4}$/;

export function formatShopeeDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(date);
  const byType = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${byType.day}-${byType.month}-${byType.year}`;
}

export function validateAdsEditPayload(body = {}) {
  const campaignId = Number(body.campaign_id);
  if (!Number.isSafeInteger(campaignId) || campaignId <= 0) {
    throw new Error('campaign_id harus berupa angka bulat positif.');
  }
  const editAction = String(body.edit_action || '').trim();
  if (!allowedAdsEditActions.has(editAction)) {
    throw new Error('edit_action tidak valid.');
  }
  const result = { campaignId, editAction };
  if (editAction === 'change_budget') {
    const dailyBudget = Number(body.daily_budget);
    if (!Number.isFinite(dailyBudget) || dailyBudget <= 0) {
      throw new Error('daily_budget harus berupa angka lebih besar dari 0.');
    }
    result.dailyBudget = dailyBudget;
  } else if (editAction === 'change_roas_target') {
    const roasTarget = Number(body.roas_target);
    if (!Number.isFinite(roasTarget) || roasTarget <= 0) {
      throw new Error('roas_target harus berupa angka lebih besar dari 0.');
    }
    result.roasTarget = roasTarget;
  } else if (editAction === 'change_duration') {
    const startDate = String(body.start_date || '').trim();
    const endDate = String(body.end_date || '').trim();
    if (!shopeeDatePattern.test(startDate) || !shopeeDatePattern.test(endDate)) {
      throw new Error('start_date dan end_date harus berformat DD-MM-YYYY.');
    }
    result.startDate = startDate;
    result.endDate = endDate;
  }
  if (body.reference_id !== undefined && body.reference_id !== '') {
    result.referenceId = String(body.reference_id).slice(0, 64);
  }
  return result;
}

export async function fetchAdsOverview(client, { startDate, endDate, now = Date.now() } = {}) {
  const end = endDate || formatShopeeDate(new Date(now));
  const start = startDate || formatShopeeDate(new Date(now - 6 * 24 * 60 * 60 * 1000));
  const [balanceResult, performanceResult, campaignsResult] = await Promise.allSettled([
    client.getAdsTotalBalance(),
    client.getAdsDailyPerformance({ startDate: start, endDate: end }),
    client.getProductLevelCampaignIdList({ adType: 'all', offset: 0, limit: 100 }),
  ]);
  const readResult = (entry) => (entry.status === 'fulfilled' ? { ok: true, data: entry.value?.response ?? entry.value } : { ok: false, error: entry.reason?.message || 'Gagal mengambil data iklan.' });
  return {
    range: { startDate: start, endDate: end },
    balance: readResult(balanceResult),
    dailyPerformance: readResult(performanceResult),
    campaigns: readResult(campaignsResult),
    fetchedAt: new Date(now).toISOString(),
  };
}

export { responseList };
