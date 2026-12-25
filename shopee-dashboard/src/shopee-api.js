import crypto from 'node:crypto';

// Shopee Ads API mengembalikan expense/biaya sebelum PPN. Semua angka biaya iklan
// di dashboard, laporan, dan MCP wajib memakai nilai setelah PPN 11% agar akurat.
export const ADS_PPN_RATE = 0.11;
const ADS_PPN_FACTOR = 1 + ADS_PPN_RATE;

export function applyAdsPpn(value) {
  return Math.round(Number(value || 0) * ADS_PPN_FACTOR);
}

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

async function requestJson(path, { method = 'GET', query = {}, body, rawBody, headers = {} } = {}) {
  const url = new URL(`${getShopeeApiBase()}${path}`);
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  });
  const payloadBody = rawBody !== undefined ? rawBody : (body ? JSON.stringify(body) : undefined);
  const response = await fetch(url, {
    method,
    headers: { accept: 'application/json', ...(payloadBody ? { 'content-type': 'application/json' } : {}), ...headers },
    body: payloadBody,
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
  const shopId = String(config.shopId || (config.authMode === 'user' ? '' : (process.env.SHOPEE_SHOP_ID || '')));
  const userId = String(config.userId || '');
  const authMode = config.authMode === 'user' ? 'user' : 'shop';

  function signedQuery(path, extra = {}) {
    if (!accessToken) throw new Error('Shopee belum terhubung. Jalankan otorisasi terlebih dahulu.');
    const timestamp = Math.floor(Date.now() / 1000);
    if (authMode === 'user') {
      if (!userId) throw new Error('user_id Shopee belum tersimpan. Otorisasi ulang toko untuk akses User API.');
      return {
        partner_id: partnerId,
        timestamp,
        access_token: accessToken,
        user_id: userId,
        sign: createSignature({ partnerId, path, timestamp, accessToken, shopId: userId, partnerKey }),
        ...extra,
      };
    }
    if (!shopId) throw new Error('Shopee belum terhubung. Jalankan otorisasi toko terlebih dahulu.');
    return { partner_id: partnerId, timestamp, access_token: accessToken, shop_id: shopId, sign: createSignature({ partnerId, path, timestamp, accessToken, shopId, partnerKey }), ...extra };
  }

  return {
    async getShopInfo() {
      return requestJson('/api/v2/shop/get_shop_info', { query: signedQuery('/api/v2/shop/get_shop_info') });
    },
    async getItemList({ offset = 0, pageSize = 100 } = {}) {
      return requestJson('/api/v2/product/get_item_list', { query: signedQuery('/api/v2/product/get_item_list', { offset, page_size: pageSize, item_status: 'NORMAL' }) });
    },
    async getItemBaseInfo(itemIds) {
      return requestJson('/api/v2/product/get_item_base_info', {
        query: signedQuery('/api/v2/product/get_item_base_info', { item_id_list: itemIds.join(',') }),
      });
    },
    async getOrderList({ timeFrom, timeTo, cursor = '', pageSize = 100, orderStatus } = {}) {
      return requestJson('/api/v2/order/get_order_list', { query: signedQuery('/api/v2/order/get_order_list', { time_range_field: 'create_time', time_from: timeFrom, time_to: timeTo, page_size: pageSize, cursor, ...(orderStatus ? { order_status: orderStatus } : {}) }) });
    },
    async getOrderDetail(orderSnList) {
      return requestJson('/api/v2/order/get_order_detail', {
        query: signedQuery('/api/v2/order/get_order_detail', {
          order_sn_list: orderSnList.join(','),
          response_optional_fields: 'buyer_user_id,item_list,total_amount,create_time,order_status,actual_shipping_fee,ship_by_date',
        }),
      });
    },
    async getEscrowDetail(orderSn) {
      return requestJson('/api/v2/payment/get_escrow_detail', {
        query: signedQuery('/api/v2/payment/get_escrow_detail', { order_sn: orderSn }),
      });
    },
    async getAdsDailyPerformance({ startDate, endDate }) {
      return requestJson('/api/v2/ads/get_all_cpc_ads_daily_performance', {
        query: signedQuery('/api/v2/ads/get_all_cpc_ads_daily_performance', { start_date: startDate, end_date: endDate }),
      });
    },
    async getAdsTotalBalance() {
      return requestJson('/api/v2/ads/get_total_balance', {
        query: signedQuery('/api/v2/ads/get_total_balance'),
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
    async getProductLevelCampaignSettingInfo({ campaignIdList, infoTypeList = [1, 3, 4] }) {
      return requestJson('/api/v2/ads/get_product_level_campaign_setting_info', {
        query: signedQuery('/api/v2/ads/get_product_level_campaign_setting_info', {
          campaign_id_list: campaignIdList.join(','),
          info_type_list: infoTypeList.join(','),
        }),
      });
    },
    async getProductCampaignDailyPerformance({ campaignIdList, startDate, endDate }) {
      return requestJson('/api/v2/ads/get_product_campaign_daily_performance', {
        query: signedQuery('/api/v2/ads/get_product_campaign_daily_performance', {
          campaign_id_list: campaignIdList.join(','),
          start_date: startDate,
          end_date: endDate,
        }),
      });
    },
    async editGmsProductCampaign({ campaignId, editAction, dailyBudget, roasTarget, startDate, endDate, referenceId }) {
      const body = {
        campaign_id: Number(campaignId),
        edit_action: editAction,
        reference_id: referenceId ? String(referenceId) : crypto.randomUUID(),
      };
      if (dailyBudget !== undefined) body.daily_budget = Number(dailyBudget);
      if (roasTarget !== undefined) body.roas_target = Number(roasTarget);
      if (startDate !== undefined) body.start_date = startDate;
      if (endDate !== undefined) body.end_date = endDate;
      return requestJson('/api/v2/ads/edit_gms_product_campaign', {
        method: 'POST',
        query: signedQuery('/api/v2/ads/edit_gms_product_campaign'),
        body,
      });
    },
    async editManualProductAds({ campaignId, editAction, dailyBudget, roasTarget, startDate, endDate, referenceId }) {
      const body = {
        campaign_id: Number(campaignId),
        edit_action: editAction,
        reference_id: referenceId ? String(referenceId) : crypto.randomUUID(),
      };
      if (dailyBudget !== undefined) body.budget = Number(dailyBudget);
      if (roasTarget !== undefined) body.roas_target = Number(roasTarget);
      if (startDate !== undefined) body.start_date = startDate;
      if (endDate !== undefined) body.end_date = endDate;
      return requestJson('/api/v2/ads/edit_manual_product_ads', {
        method: 'POST',
        query: signedQuery('/api/v2/ads/edit_manual_product_ads'),
        body,
      });
    },
    async getChatConversations({ direction = 'latest', type = 'all', pageSize = 25, nextTimestampNano } = {}) {
      return requestJson('/api/v2/sellerchat/get_conversation_list', {
        query: signedQuery('/api/v2/sellerchat/get_conversation_list', {
          direction,
          type,
          page_size: pageSize,
          ...(nextTimestampNano ? { next_timestamp_nano: nextTimestampNano } : {}),
        }),
      });
    },
    async getChatMessages({ conversationId, offset = '', pageSize = 25 } = {}) {
      return requestJson('/api/v2/sellerchat/get_message', {
        query: signedQuery('/api/v2/sellerchat/get_message', {
          conversation_id: String(conversationId),
          offset,
          page_size: pageSize,
        }),
      });
    },
    async sendChatMessage({ toId, text }) {
      return requestJson('/api/v2/sellerchat/send_message', {
        method: 'POST',
        query: signedQuery('/api/v2/sellerchat/send_message'),
        body: {
          to_id: Number(toId),
          message_type: 'text',
          content: { text: String(text) },
        },
      });
    },
    async readChatConversation({ conversationId, lastReadMessageId }) {
      const rawId = String(conversationId).trim();
      if (!/^\d+$/.test(rawId)) throw new Error('conversation_id tidak valid.');
      // Shopee expects conversation_id as int64 (number). IDs exceed 2^53, so emit the
      // exact digits as a raw JSON number instead of letting JSON.stringify round them.
      const rawBody = `{"conversation_id":${rawId},"last_read_message_id":${JSON.stringify(String(lastReadMessageId))}}`;
      return requestJson('/api/v2/sellerchat/read_conversation', {
        method: 'POST',
        query: signedQuery('/api/v2/sellerchat/read_conversation'),
        rawBody,
      });
    },
    async pinConversation({ conversationId }) {
      return requestJson('/api/v2/sellerchat/pin_conversation', {
        method: 'POST',
        query: signedQuery('/api/v2/sellerchat/pin_conversation'),
        body: { conversation_id: String(conversationId) },
      });
    },
    async unpinConversation({ conversationId }) {
      return requestJson('/api/v2/sellerchat/unpin_conversation', {
        method: 'POST',
        query: signedQuery('/api/v2/sellerchat/unpin_conversation'),
        body: { conversation_id: String(conversationId) },
      });
    },
    async muteConversation({ conversationId }) {
      return requestJson('/api/v2/sellerchat/mute_conversation', {
        method: 'POST',
        query: signedQuery('/api/v2/sellerchat/mute_conversation'),
        body: { conversation_id: String(conversationId) },
      });
    },
    async unmuteConversation({ conversationId }) {
      return requestJson('/api/v2/sellerchat/unmute_conversation', {
        method: 'POST',
        query: signedQuery('/api/v2/sellerchat/unmute_conversation'),
        body: { conversation_id: String(conversationId) },
      });
    },
    async replyComment(commentList) {
      return requestJson('/api/v2/product/reply_comment', {
        method: 'POST',
        query: signedQuery('/api/v2/product/reply_comment'),
        body: { comment_list: commentList },
      });
    },
    async getShopFlashSaleList({ type = 0, offset = 0, limit = 20 } = {}) {
      return requestJson('/api/v2/shop_flash_sale/get_shop_flash_sale_list', {
        query: signedQuery('/api/v2/shop_flash_sale/get_shop_flash_sale_list', {
          type: Number(type),
          offset: Number(offset),
          limit: Number(limit),
        }),
      });
    },
    async getShopFlashSaleItems({ flashSaleId, offset = 0, limit = 50 }) {
      return requestJson('/api/v2/shop_flash_sale/get_shop_flash_sale_items', {
        query: signedQuery('/api/v2/shop_flash_sale/get_shop_flash_sale_items', {
          flash_sale_id: Number(flashSaleId),
          offset: Number(offset),
          limit: Number(limit),
        }),
      });
    },
    async getFollowPrizeList({ status = 'all', pageNo = 1, pageSize = 20 } = {}) {
      return requestJson('/api/v2/follow_prize/get_follow_prize_list', {
        query: signedQuery('/api/v2/follow_prize/get_follow_prize_list', {
          status,
          page_no: Number(pageNo),
          page_size: Number(pageSize),
        }),
      });
    },
    async getFollowPrizeDetail({ campaignId }) {
      return requestJson('/api/v2/follow_prize/get_follow_prize_detail', {
        query: signedQuery('/api/v2/follow_prize/get_follow_prize_detail', {
          campaign_id: Number(campaignId),
        }),
      });
    },
    async addFollowPrize(payload) {
      return requestJson('/api/v2/follow_prize/add_follow_prize', {
        method: 'POST',
        query: signedQuery('/api/v2/follow_prize/add_follow_prize'),
        body: payload,
      });
    },
    async getAdsHourlyPerformance({ performanceDate }) {
      return requestJson('/api/v2/ads/get_all_cpc_ads_hourly_performance', {
        query: signedQuery('/api/v2/ads/get_all_cpc_ads_hourly_performance', {
          performance_date: performanceDate,
        }),
      });
    },
    async getAdsRecommendedItemList() {
      return requestJson('/api/v2/ads/get_recommended_item_list', {
        query: signedQuery('/api/v2/ads/get_recommended_item_list'),
      });
    },
    async getAdsRecommendedKeywordList({ itemId, inputKeyword = '' }) {
      return requestJson('/api/v2/ads/get_recommended_keyword_list', {
        query: signedQuery('/api/v2/ads/get_recommended_keyword_list', {
          item_id: Number(itemId),
          ...(inputKeyword ? { input_keyword: String(inputKeyword) } : {}),
        }),
      });
    },
    async getShopFlashSaleTimeSlots({ startTime, endTime }) {
      return requestJson('/api/v2/shop_flash_sale/get_time_slot_id', {
        query: signedQuery('/api/v2/shop_flash_sale/get_time_slot_id', {
          start_time: Number(startTime),
          end_time: Number(endTime),
        }),
      });
    },
    async createShopFlashSale({ timeslotId }) {
      return requestJson('/api/v2/shop_flash_sale/create_shop_flash_sale', {
        method: 'POST',
        query: signedQuery('/api/v2/shop_flash_sale/create_shop_flash_sale'),
        body: { timeslot_id: Number(timeslotId) },
      });
    },
    async addShopFlashSaleItems({ flashSaleId, items }) {
      return requestJson('/api/v2/shop_flash_sale/add_shop_flash_sale_items', {
        method: 'POST',
        query: signedQuery('/api/v2/shop_flash_sale/add_shop_flash_sale_items'),
        body: { flash_sale_id: Number(flashSaleId), items },
      });
    },
    async getShopPerformance() {
      return requestJson('/api/v2/account_health/get_shop_performance', {
        query: signedQuery('/api/v2/account_health/get_shop_performance'),
      });
    },
    async getReturnList({ pageNo = 0, pageSize = 20, status, createTimeFrom, createTimeTo } = {}) {
      return requestJson('/api/v2/returns/get_return_list', {
        query: signedQuery('/api/v2/returns/get_return_list', {
          page_no: Number(pageNo),
          page_size: Number(pageSize),
          ...(status ? { status: String(status) } : {}),
          ...(createTimeFrom ? { create_time_from: Number(createTimeFrom) } : {}),
          ...(createTimeTo ? { create_time_to: Number(createTimeTo) } : {}),
        }),
      });
    },
    async getReturnDetail({ returnSn }) {
      return requestJson('/api/v2/returns/get_return_detail', {
        query: signedQuery('/api/v2/returns/get_return_detail', {
          return_sn: String(returnSn),
        }),
      });
    },
    async getBoostedList() {
      return requestJson('/api/v2/product/get_boosted_list', {
        query: signedQuery('/api/v2/product/get_boosted_list'),
      });
    },
    async boostItem(itemIdList) {
      return requestJson('/api/v2/product/boost_item', {
        method: 'POST',
        query: signedQuery('/api/v2/product/boost_item'),
        body: { item_id_list: (itemIdList || []).slice(0, 5).map(Number) },
      });
    },
    async updateProductStock({ itemId, stockList }) {
      return requestJson('/api/v2/product/update_stock', {
        method: 'POST',
        query: signedQuery('/api/v2/product/update_stock'),
        body: { item_id: Number(itemId), stock_list: stockList },
      });
    },
    async updateProductPrice({ itemId, priceList }) {
      return requestJson('/api/v2/product/update_price', {
        method: 'POST',
        query: signedQuery('/api/v2/product/update_price'),
        body: { item_id: Number(itemId), price_list: priceList },
      });
    },
    async deleteProductModel({ itemId, modelId }) {
      return requestJson('/api/v2/product/delete_model', {
        method: 'POST',
        query: signedQuery('/api/v2/product/delete_model'),
        body: { item_id: Number(itemId), model_id: Number(modelId) },
      });
    },
    async getDiscountList({ discountStatus = 'all', pageNo = 1, pageSize = 20 } = {}) {
      return requestJson('/api/v2/discount/get_discount_list', {
        query: signedQuery('/api/v2/discount/get_discount_list', {
          discount_status: discountStatus,
          page_no: Number(pageNo),
          page_size: Number(pageSize),
        }),
      });
    },
    async getDiscountDetail({ discountId, pageNo = 1, pageSize = 50 }) {
      return requestJson('/api/v2/discount/get_discount', {
        query: signedQuery('/api/v2/discount/get_discount', {
          discount_id: Number(discountId),
          page_no: Number(pageNo),
          page_size: Number(pageSize),
        }),
      });
    },
    async addDiscount(payload) {
      return requestJson('/api/v2/discount/add_discount', {
        method: 'POST',
        query: signedQuery('/api/v2/discount/add_discount'),
        body: payload,
      });
    },
    async addDiscountItem({ discountId, itemList }) {
      return requestJson('/api/v2/discount/add_discount_item', {
        method: 'POST',
        query: signedQuery('/api/v2/discount/add_discount_item'),
        body: { discount_id: Number(discountId), item_list: itemList },
      });
    },
    async endDiscount({ discountId }) {
      return requestJson('/api/v2/discount/end_discount', {
        method: 'POST',
        query: signedQuery('/api/v2/discount/end_discount'),
        body: { discount_id: Number(discountId) },
      });
    },
    async getVoucherList({ status = 'all', pageNo = 1, pageSize = 20 } = {}) {
      return requestJson('/api/v2/voucher/get_voucher_list', {
        query: signedQuery('/api/v2/voucher/get_voucher_list', {
          status,
          page_no: Number(pageNo),
          page_size: Number(pageSize),
        }),
      });
    },
    async getVoucherDetail({ voucherId }) {
      return requestJson('/api/v2/voucher/get_voucher', {
        query: signedQuery('/api/v2/voucher/get_voucher', {
          voucher_id: Number(voucherId),
        }),
      });
    },
    async addVoucher(payload) {
      return requestJson('/api/v2/voucher/add_voucher', {
        method: 'POST',
        query: signedQuery('/api/v2/voucher/add_voucher'),
        body: payload,
      });
    },
    async endVoucher({ voucherId }) {
      return requestJson('/api/v2/voucher/end_voucher', {
        method: 'POST',
        query: signedQuery('/api/v2/voucher/end_voucher'),
        body: { voucher_id: Number(voucherId) },
      });
    },
    async getBundleDealList({ timeStatus = 1, pageNo = 1, pageSize = 20 } = {}) {
      return requestJson('/api/v2/bundle_deal/get_bundle_deal_list', {
        query: signedQuery('/api/v2/bundle_deal/get_bundle_deal_list', {
          time_status: Number(timeStatus),
          page_no: Number(pageNo),
          page_size: Number(pageSize),
        }),
      });
    },
    async getBundleDealDetail({ bundleDealId }) {
      return requestJson('/api/v2/bundle_deal/get_bundle_deal', {
        query: signedQuery('/api/v2/bundle_deal/get_bundle_deal', {
          bundle_deal_id: Number(bundleDealId),
        }),
      });
    },
    async addBundleDeal(payload) {
      return requestJson('/api/v2/bundle_deal/add_bundle_deal', {
        method: 'POST',
        query: signedQuery('/api/v2/bundle_deal/add_bundle_deal'),
        body: payload,
      });
    },
    async addBundleDealItem({ bundleDealId, itemList }) {
      return requestJson('/api/v2/bundle_deal/add_bundle_deal_item', {
        method: 'POST',
        query: signedQuery('/api/v2/bundle_deal/add_bundle_deal_item'),
        body: { bundle_deal_id: Number(bundleDealId), item_list: itemList },
      });
    },
    async endBundleDeal({ bundleDealId }) {
      return requestJson('/api/v2/bundle_deal/end_bundle_deal', {
        method: 'POST',
        query: signedQuery('/api/v2/bundle_deal/end_bundle_deal'),
        body: { bundle_deal_id: Number(bundleDealId) },
      });
    },
    async getModelList(itemId) {
      return requestJson('/api/v2/product/get_model_list', {
        query: signedQuery('/api/v2/product/get_model_list', { item_id: itemId }),
      });
    },
    async getItemComments(itemId, { cursor = 0, pageSize = 20 } = {}) {
      return requestJson('/api/v2/product/get_comment', {
        query: signedQuery('/api/v2/product/get_comment', { item_id: itemId, cursor, page_size: pageSize }),
      });
    },
    async getShippingParameter(orderSn) {
      return requestJson('/api/v2/logistics/get_shipping_parameter', {
        query: signedQuery('/api/v2/logistics/get_shipping_parameter', { order_sn: orderSn }),
      });
    },
    async shipOrder({ orderSn, pickup, dropoff }) {
      return requestJson('/api/v2/logistics/ship_order', {
        method: 'POST',
        query: signedQuery('/api/v2/logistics/ship_order'),
        body: { order_sn: orderSn, ...(pickup ? { pickup } : {}), ...(dropoff ? { dropoff } : {}) },
      });
    },
    async getTrackingNumber(orderSn) {
      return requestJson('/api/v2/logistics/get_tracking_number', {
        query: signedQuery('/api/v2/logistics/get_tracking_number', { order_sn: orderSn }),
      });
    },
    async updateItemTitle({ itemId, itemName }) {
      return requestJson('/api/v2/product/update_item', {
        method: 'POST',
        query: signedQuery('/api/v2/product/update_item'),
        body: { item_id: Number(itemId), item_name: String(itemName || '').trim().slice(0, 120) },
      });
    },
    async getVideoPerformanceList({ periodType = 'Last7d', endDate, pageNo = 1, pageSize = 20, orderBy = 'Views', sort = 'desc', caption } = {}) {
      return requestJson('/api/v2/video/get_video_performance_list', {
        query: signedQuery('/api/v2/video/get_video_performance_list', {
          period_type: periodType,
          end_date: endDate,
          order_by: orderBy,
          sort,
          page_no: pageNo,
          page_size: Math.min(20, Math.max(1, Number(pageSize) || 20)),
          ...(caption ? { caption } : {}),
        }),
      });
    },
    async getAmsPerformanceUpdateTime() {
      return requestJson('/api/v2/ams/get_performance_data_update_time', {
        query: signedQuery('/api/v2/ams/get_performance_data_update_time', { marker_type: 'AmsMarker' }),
      });
    },
    async getAffiliatePerformance({ periodType = 'Last7d', startDate, endDate, pageNo = 1, pageSize = 20, orderType = 'ConfirmedOrder', channel = 'AllChannel' } = {}) {
      return requestJson('/api/v2/ams/get_affiliate_performance', {
        query: signedQuery('/api/v2/ams/get_affiliate_performance', {
          period_type: periodType,
          start_date: startDate,
          end_date: endDate,
          page_no: pageNo,
          page_size: Math.min(20, Math.max(1, Number(pageSize) || 20)),
          order_type: orderType,
          channel,
        }),
      });
    },
  };
}

function responseList(payload, key) {
  return payload?.response?.[key] || payload?.[key] || [];
}

function countOrderItems(orders = []) {
  const counts = new Map();
  const revenues = new Map();
  for (const order of orders) {
    if (['CANCELLED', 'IN_CANCEL', 'UNPAID'].includes(order.order_status)) continue;
    for (const item of order.item_list || []) {
      const id = String(item.item_id);
      const qty = Number(item.model_quantity_purchased || item.model_quantity || item.quantity || 0);
      const price = Number(item.model_discounted_price ?? item.model_original_price ?? 0);
      counts.set(id, (counts.get(id) || 0) + qty);
      revenues.set(id, (revenues.get(id) || 0) + qty * price);
    }
  }
  return { counts, revenues };
}

export function extractStock(item) {
  if (!item || typeof item !== 'object') return 0;
  if (Number.isFinite(Number(item.model_stock_total)) && item.has_model_stock_fetched) {
    return Math.max(0, Number(item.model_stock_total));
  }
  const summaryStock = item.stock_info_v2?.summary_info?.total_available_stock;
  const sellerStocks = Array.isArray(item.stock_info_v2?.seller_stock) ? item.stock_info_v2.seller_stock : [];
  const shopeeStocks = Array.isArray(item.stock_info_v2?.shopee_stock) ? item.stock_info_v2.shopee_stock : [];
  const sellerTotal = sellerStocks.reduce((sum, entry) => sum + (Number(entry?.stock ?? entry?.available_stock ?? 0) || 0), 0);
  const shopeeTotal = shopeeStocks.reduce((sum, entry) => sum + (Number(entry?.stock ?? entry?.available_stock ?? 0) || 0), 0);
  if (summaryStock !== undefined && summaryStock !== null && Number(summaryStock) > 0) {
    return Math.max(0, Number(summaryStock));
  }
  if (sellerTotal > 0 || shopeeTotal > 0) {
    return Math.max(0, sellerTotal + shopeeTotal);
  }
  if (Array.isArray(item.stock_info) && item.stock_info.length) {
    const legacyTotal = item.stock_info.reduce((sum, entry) => sum + (Number(entry?.current_stock ?? entry?.normal_stock ?? 0) || 0), 0);
    if (legacyTotal > 0) return Math.max(0, legacyTotal);
  }
  const direct = item.stock ?? item.total_stock ?? summaryStock ?? 0;
  return Math.max(0, Number(direct) || 0);
}

function lookupMappedValue(map, { id = '', sku = '', name = '' }) {
  if (!map) return undefined;
  if (id && map[id] !== undefined) return map[id];
  if (sku && map[sku] !== undefined) return map[sku];
  const lower = String(name || '').trim().toLowerCase();
  if (lower && map[lower] !== undefined) return map[lower];
  return undefined;
}

export function normalizeOverview({ items = [], orders = [], previousOrders = [], hppMap = {}, posStockMap = {}, shopId = '', shopName = '' } = {}) {
  const { counts: orderCounts, revenues } = countOrderItems(orders);
  const { counts: previousOrderCounts } = countOrderItems(previousOrders);
  const rows = items.map((item) => {
    const id = String(item.item_id);
    const sku = item.item_sku || '';
    const name = item.item_name || item.name || `Produk ${id}`;
    const stock = extractStock(item);
    const qty = orderCounts.get(id) || 0;
    const revenue = Math.round(revenues.get(id) || 0);
    const hppUnit = Number(lookupMappedValue(hppMap, { id, sku, name }) ?? 0) || 0;
    const hppTotal = Math.round(hppUnit * qty);
    const estProfit = revenue - hppTotal;
    const margin = revenue > 0 && hppUnit > 0 ? Math.max(0, (revenue - hppTotal) / revenue) : 0;
    const marginPct = revenue > 0 && hppUnit > 0 ? Number(((estProfit / revenue) * 100).toFixed(1)) : 0;
    const rawPosStock = lookupMappedValue(posStockMap, { id, sku, name });
    const posStock = rawPosStock !== undefined ? Number(rawPosStock) : null;
    const stockDiff = posStock !== null ? stock - posStock : null;
    const slowMoving = stock >= 5 && qty === 0;
    return {
      id,
      sku,
      shopId,
      shopName,
      name,
      productName: name,
      category: shopName ? `Shopee · ${shopName}` : 'Shopee',
      title: name,
      attributes: [],
      stock,
      posStock,
      stockDiff,
      slowMoving,
      abcClass: 'C',
      orders7d: qty,
      ordersPrevious7d: previousOrderCounts.get(id) || 0,
      revenue,
      hppUnit,
      hppTotal,
      estProfit,
      margin,
      marginPct,
      keywords: [],
    };
  });

  const totalRevenue = rows.reduce((sum, r) => sum + r.revenue, 0);
  if (totalRevenue > 0) {
    const sorted = [...rows].sort((a, b) => b.revenue - a.revenue);
    let cumulative = 0;
    for (const row of sorted) {
      const share = cumulative / totalRevenue;
      row.abcClass = row.revenue === 0 ? 'C' : share < 0.8 ? 'A' : share < 0.95 ? 'B' : 'C';
      cumulative += row.revenue;
    }
  }
  return rows;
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

function chunkArray(list, size) {
  const chunks = [];
  for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size));
  return chunks;
}

function wibDateKey(unixSeconds) {
  const ms = (Number(unixSeconds) + 7 * 3600) * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

async function fetchAllItems(client) {
  const listed = [];
  let offset = 0;
  for (let page = 0; page < 20; page++) {
    const payload = await client.getItemList({ offset, pageSize: 100 });
    const batch = responseList(payload, 'item');
    listed.push(...batch);
    const hasNext = Boolean(payload?.response?.has_next_page);
    const nextOffset = Number(payload?.response?.next_offset ?? offset + batch.length);
    if (!hasNext || !batch.length || nextOffset <= offset) break;
    offset = nextOffset;
  }
  const ids = listed.map((item) => item.item_id).filter(Boolean);
  if (!ids.length) return [];
  const detailed = [];
  for (const group of chunkArray(ids, 50)) {
    const payload = await client.getItemBaseInfo(group);
    detailed.push(...responseList(payload, 'item_list'));
  }
  const items = detailed.length ? detailed : listed;
  if (typeof client.getModelList === 'function') {
    const needModels = items.filter((item) => item?.has_model && extractStock(item) <= 0).slice(0, 120);
    for (const group of chunkArray(needModels, 5)) {
      const settled = await Promise.allSettled(group.map((item) => client.getModelList(item.item_id)));
      settled.forEach((result, idx) => {
        if (result.status !== 'fulfilled') return;
        const models = responseList(result.value, 'model');
        if (!Array.isArray(models) || !models.length) return;
        const total = models.reduce((sum, model) => sum + extractStock(model), 0);
        group[idx].model_stock_total = total;
        group[idx].has_model_stock_fetched = true;
      });
    }
  }
  return items;
}

async function fetchOrdersInRange(client, timeFrom, timeTo) {
  const maxWindow = 14 * 24 * 60 * 60;
  const snSet = new Set();
  for (let start = timeFrom; start < timeTo; start += maxWindow) {
    const end = Math.min(timeTo, start + maxWindow);
    let cursor = '';
    for (let page = 0; page < 20; page++) {
      const payload = await client.getOrderList({ timeFrom: start, timeTo: end, cursor, pageSize: 100 });
      const list = responseList(payload, 'order_list');
      for (const entry of list) {
        if (entry?.order_sn) snSet.add(entry.order_sn);
      }
      const more = Boolean(payload?.response?.more);
      const nextCursor = payload?.response?.next_cursor || '';
      if (!more || !nextCursor || nextCursor === cursor) break;
      cursor = nextCursor;
    }
  }
  const allSn = [...snSet];
  const detailed = [];
  for (const group of chunkArray(allSn, 50)) {
    const payload = await client.getOrderDetail(group);
    detailed.push(...responseList(payload, 'order_list'));
  }
  return detailed;
}

async function fetchEscrowMap(client, orders, maxCount = 120) {
  const eligible = orders
    .filter((order) => !['UNPAID', 'CANCELLED'].includes(order.order_status))
    .slice(0, maxCount);
  const escrowBySn = new Map();
  for (const group of chunkArray(eligible, 5)) {
    const settled = await Promise.allSettled(group.map((order) => client.getEscrowDetail(order.order_sn)));
    settled.forEach((result, idx) => {
      if (result.status !== 'fulfilled') return;
      const income = result.value?.response?.order_income;
      if (!income) return;
      const orderSn = group[idx].order_sn;
      const commissionFee = Math.abs(Number(income.commission_fee || 0));
      const serviceFee = Math.abs(Number(income.service_fee || 0));
      const sellerVoucher = Math.abs(Number(income.voucher_from_seller || 0));
      const otherFee = Math.abs(Number(income.seller_coin_cash_back || 0))
        + Math.abs(Number(income.ams_commission_fee || 0))
        + Math.abs(Number(income.seller_transaction_fee || 0));
      const feeBreakdownTotal = commissionFee + serviceFee + sellerVoucher + otherFee;
      const escrowAmount = Number(income.escrow_amount ?? income.final_escrow_amount ?? 0);
      const orderGross = Number(
        income.order_selling_price
        ?? income.cost_of_goods_sold
        ?? group[idx].total_amount
        ?? income.buyer_total_amount
        ?? 0,
      );
      // Rekonsiliasi potongan agar Omzet Kotor - Potongan selalu selaras dengan Escrow Bersih.
      const totalFees = orderGross >= escrowAmount
        ? Math.max(0, Math.round(orderGross - escrowAmount))
        : feeBreakdownTotal;
      escrowBySn.set(orderSn, {
        buyerTotal: orderGross,
        escrowAmount,
        commissionFee,
        serviceFee,
        sellerVoucher,
        otherFee,
        feeBreakdownTotal,
        totalFees,
      });
    });
  }
  return escrowBySn;
}

export function aggregateMetrics({ orders = [], previousOrders = [], escrowBySn = new Map(), hppMap = {}, adsEntries = [], opex = {}, fromDate = '', toDate = '', shopId = '', shopName = '' }) {
  const daily = new Map();
  const orderSummary = { all: orders.length, unpaid: 0, toShip: 0, shipped: 0, completed: 0, cancelled: 0, toReturn: 0, urgentShip: 0 };
  const dailyFixedCost = Math.max(0, Number(opex?.dailyFixedCost || 0));
  const packingPerOrder = Math.max(0, Number(opex?.packingPerOrder || 0));
  let grossRevenue = 0;
  let escrowTotal = 0;
  let commissionFee = 0;
  let serviceFee = 0;
  let sellerVoucher = 0;
  let otherFee = 0;
  let totalFees = 0;
  let feeBreakdownTotal = 0;
  let escrowMissingCount = 0;
  let currentComparableGross = 0;
  let totalHpp = 0;
  let validOrdersCount = 0;

  const ensureDay = (date) => {
    if (!daily.has(date)) {
      daily.set(date, { date, orders: 0, grossRevenue: 0, escrowTotal: 0, fees: 0, hpp: 0, adSpend: 0, adGmv: 0, opex: dailyFixedCost, netProfit: 0 });
    }
    return daily.get(date);
  };

  const recentOrders = [];
  for (const order of [...orders].sort((a, b) => Number(b.create_time || 0) - Number(a.create_time || 0))) {
    const status = order.order_status || 'UNKNOWN';
    if (status === 'UNPAID') orderSummary.unpaid++;
    else if (['READY_TO_SHIP', 'PROCESSED', 'RETRY_SHIP'].includes(status)) orderSummary.toShip++;
    else if (['SHIPPED', 'TO_CONFIRM_RECEIVE'].includes(status)) orderSummary.shipped++;
    else if (status === 'COMPLETED') orderSummary.completed++;
    else if (['CANCELLED', 'IN_CANCEL'].includes(status)) orderSummary.cancelled++;
    else if (status === 'TO_RETURN') orderSummary.toReturn++;

    const isCancelledOrUnpaid = ['UNPAID', 'CANCELLED', 'IN_CANCEL'].includes(status);
    const escrow = escrowBySn.get(order.order_sn);
    const orderGross = Number(escrow?.buyerTotal ?? order.total_amount ?? 0);
    const orderEscrow = escrow ? escrow.escrowAmount : orderGross;
    const orderFees = escrow ? escrow.totalFees : 0;

    let orderHpp = 0;
    let itemCount = 0;
    for (const item of order.item_list || []) {
      const qty = Number(item.model_quantity_purchased || item.model_quantity || item.quantity || 0);
      itemCount += qty;
      const unitHpp = Number(lookupMappedValue(hppMap, { id: String(item.item_id), sku: item.item_sku || '', name: item.item_name || '' }) ?? 0) || 0;
      orderHpp += unitHpp * qty;
    }

    if (!isCancelledOrUnpaid) {
      grossRevenue += orderGross;
      currentComparableGross += Number(order.total_amount || 0);
      escrowTotal += orderEscrow;
      if (!escrow) escrowMissingCount += 1;
      commissionFee += escrow?.commissionFee || 0;
      serviceFee += escrow?.serviceFee || 0;
      sellerVoucher += escrow?.sellerVoucher || 0;
      otherFee += escrow?.otherFee || 0;
      feeBreakdownTotal += escrow?.feeBreakdownTotal || 0;
      totalFees += orderFees;
      totalHpp += orderHpp;

      const dayRow = ensureDay(wibDateKey(order.create_time || Math.floor(Date.now() / 1000)));
      dayRow.orders += 1;
      dayRow.grossRevenue += Math.round(orderGross);
      dayRow.escrowTotal += Math.round(orderEscrow);
      dayRow.fees += Math.round(orderFees);
      dayRow.hpp += Math.round(orderHpp);
      dayRow.opex += packingPerOrder;
      validOrdersCount += 1;
    }

    const shipByDate = Number(order.ship_by_date || 0);
    const nowSec = Math.floor(Date.now() / 1000);
    const isUrgentShip = ['READY_TO_SHIP', 'PROCESSED', 'RETRY_SHIP'].includes(status) && shipByDate > 0 && shipByDate - nowSec <= 24 * 3600;
    if (isUrgentShip) orderSummary.urgentShip++;

    if (recentOrders.length < 100) {
      recentOrders.push({
        orderSn: order.order_sn,
        createTime: Number(order.create_time || 0),
        shipByDate,
        isUrgentShip,
        status,
        totalAmount: Math.round(orderGross),
        escrowAmount: Math.round(orderEscrow),
        fees: Math.round(orderFees),
        hpp: Math.round(orderHpp),
        itemCount,
        shopId,
        shopName,
      });
    }
  }

  let adSpend = 0;
  let adGmv = 0;
  for (const ad of adsEntries) {
    if (shopId && shopId !== 'all' && ad.shopId !== 'all' && ad.shopId !== shopId) continue;
    if (fromDate && ad.date < fromDate) continue;
    if (toDate && ad.date > toDate) continue;
    // Entri lama (CSV/manual) bisa belum menyertakan PPN; sinkronisasi Ads API & form baru
    // menyimpan spend yang sudah termasuk PPN (expenseIncludesPpn=true).
    const adSpendWithPpn = ad.expenseIncludesPpn ? Number(ad.spend || 0) : applyAdsPpn(ad.spend);
    adSpend += adSpendWithPpn;
    adGmv += Number(ad.gmv || 0);
    const dayRow = ensureDay(ad.date);
    dayRow.adSpend += adSpendWithPpn;
    dayRow.adGmv += Number(ad.gmv || 0);
  }

  const dailyTrend = [...daily.values()]
    .map((row) => ({ ...row, netProfit: Math.round(row.escrowTotal - row.hpp - row.adSpend - (row.opex || 0)) }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const opexTotal = Math.round(dailyFixedCost * dailyTrend.length + packingPerOrder * validOrdersCount);
  const netProfit = Math.round(escrowTotal - totalHpp - adSpend - opexTotal);
  const netMarginPct = grossRevenue > 0 ? Number(((netProfit / grossRevenue) * 100).toFixed(1)) : 0;
  const marginBeforeAds = grossRevenue > 0 ? (escrowTotal - totalHpp - opexTotal) / grossRevenue : 0;
  const bepRoas = marginBeforeAds > 0 ? Number((1 / marginBeforeAds).toFixed(2)) : 0;
  const roas = adSpend > 0 ? Number((adGmv / adSpend).toFixed(2)) : 0;
  const acos = adGmv > 0 ? Number(((adSpend / adGmv) * 100).toFixed(1)) : 0;
  const adsStatus = adSpend <= 0 ? 'Belum ada iklan' : (bepRoas > 0 && roas < bepRoas ? 'Boncos (ROAS < BEP)' : 'Sehat');

  let prevGrossRevenue = 0;
  let prevValidOrders = 0;
  for (const prev of previousOrders || []) {
    if (['UNPAID', 'CANCELLED', 'IN_CANCEL'].includes(prev.order_status)) continue;
    prevValidOrders++;
    prevGrossRevenue += Number(prev.total_amount || 0);
  }
  const grossChangePct = prevGrossRevenue > 0 ? Number((((currentComparableGross - prevGrossRevenue) / prevGrossRevenue) * 100).toFixed(1)) : null;
  const ordersChangePct = prevValidOrders > 0 ? Number((((validOrdersCount - prevValidOrders) / prevValidOrders) * 100).toFixed(1)) : null;

  return {
    finance: {
      grossRevenue: Math.round(grossRevenue),
      prevGrossRevenue: Math.round(prevGrossRevenue),
      grossChangePct,
      ordersChangePct,
      escrowTotal: Math.round(escrowTotal),
      escrowMissingCount,
      commissionFee: Math.round(commissionFee),
      serviceFee: Math.round(serviceFee),
      sellerVoucher: Math.round(sellerVoucher),
      otherFee: Math.round(otherFee),
      feeBreakdownTotal: Math.round(feeBreakdownTotal),
      totalFees: Math.round(totalFees),
      totalHpp: Math.round(totalHpp),
      opexTotal,
      adSpend: Math.round(adSpend),
      adGmv: Math.round(adGmv),
      roas,
      bepRoas,
      acos,
      adsStatus,
      netProfit,
      netMarginPct,
    },
    dailyTrend,
    orderSummary,
    orders: recentOrders,
  };
}

export async function fetchStoreOverview(client, options = {}) {
  const now = options.now || Date.now();
  const day = 24 * 60 * 60;
  const currentTo = options.toSec || Math.floor(now / 1000);
  const currentFrom = options.fromSec || (currentTo - 7 * day);
  const span = Math.max(day, currentTo - currentFrom);
  const previousFrom = currentFrom - span;

  const [items, orders, previousOrders] = await Promise.all([
    fetchAllItems(client),
    fetchOrdersInRange(client, currentFrom, currentTo),
    fetchOrdersInRange(client, previousFrom, currentFrom),
  ]);
  const [escrowBySn, prevEscrowBySn] = await Promise.all([
    fetchEscrowMap(client, orders),
    fetchEscrowMap(client, previousOrders, 60),
  ]);

  const fromDate = wibDateKey(currentFrom);
  const toDate = wibDateKey(currentTo);
  const metrics = aggregateMetrics({
    orders,
    previousOrders,
    escrowBySn,
    hppMap: options.hppMap || {},
    adsEntries: options.adsEntries || [],
    opex: options.opex || {},
    fromDate,
    toDate,
    shopId: options.shopId || '',
    shopName: options.shopName || '',
  });
  try {
    const prevMetrics = aggregateMetrics({
      orders: previousOrders,
      previousOrders: [],
      escrowBySn: prevEscrowBySn,
      hppMap: options.hppMap || {},
      adsEntries: options.adsEntries || [],
      opex: options.opex || {},
      fromDate: wibDateKey(previousFrom),
      toDate: wibDateKey(currentFrom - 1),
      shopId: options.shopId || '',
      shopName: options.shopName || '',
    });
    metrics.finance.prevGrossRevenue = Math.round(prevMetrics.finance.grossRevenue || 0);
    metrics.finance.prevEscrowTotal = Math.round(prevMetrics.finance.escrowTotal || 0);
    metrics.finance.prevNetProfit = Math.round(prevMetrics.finance.netProfit || 0);
    metrics.finance.prevNetMarginPct = prevMetrics.finance.netMarginPct || 0;
    metrics.finance.prevAdSpend = Math.round(prevMetrics.finance.adSpend || 0);
    metrics.finance.prevTotalHpp = Math.round(prevMetrics.finance.totalHpp || 0);
    metrics.finance.prevOpexTotal = Math.round(prevMetrics.finance.opexTotal || 0);
    metrics.finance.prevOrderCount = Number(prevMetrics.orderSummary?.all || 0);
    const prevNet = metrics.finance.prevNetProfit;
    const currentNet = metrics.finance.netProfit;
    metrics.finance.netProfitChangePct = prevNet !== 0 ? Number((((currentNet - prevNet) / Math.abs(prevNet)) * 100).toFixed(1)) : null;
  } catch { /* pembanding periode opsional */ }

  return {
    products: normalizeOverview({
      items,
      orders,
      previousOrders,
      hppMap: options.hppMap || {},
      posStockMap: options.posStockMap || {},
      shopId: options.shopId || '',
      shopName: options.shopName || '',
    }),
    ...metrics,
    period: { from: fromDate, to: toDate },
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
  if (body.mode === 'gms' || body.mode === 'manual') {
    result.mode = body.mode;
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
  const balance = readResult(balanceResult);
  const dailyPerformance = readResult(performanceResult);
  if (dailyPerformance.ok) {
    // Respons API bisa berupa array langsung, { data: [...] }, atau bersarang di response;
    // terapkan PPN 11% di semua bentuk agar biaya & ROAS konsisten.
    const p = dailyPerformance.data;
    if (Array.isArray(p)) dailyPerformance.data = p.map(applyDailyAdsPpn);
    else if (Array.isArray(p?.data)) dailyPerformance.data = { ...p, data: p.data.map(applyDailyAdsPpn) };
    else if (Array.isArray(p?.response)) dailyPerformance.data = { ...p, response: p.response.map(applyDailyAdsPpn) };
    else if (Array.isArray(p?.response?.data)) dailyPerformance.data = { ...p, response: { ...p.response, data: p.response.data.map(applyDailyAdsPpn) } };
  }
  return {
    range: { startDate: start, endDate: end },
    balance,
    dailyPerformance,
    campaigns: readResult(campaignsResult),
    fetchedAt: new Date(now).toISOString(),
  };
}

// Tambahkan PPN 11% ke kolom biaya pada satu baris daily/hourly performance Shopee Ads,
// lalu hitung ulang ROAS berdasarkan biaya yang sudah termasuk PPN.
export function applyDailyAdsPpn(row = {}) {
  if (row.expense_includes_ppn) return row;
  const next = { ...row };
  const expenseIncluded = row.expense !== undefined ? applyAdsPpn(row.expense) : undefined;
  if (expenseIncluded !== undefined) next.expense = expenseIncluded;
  if (row.cost !== undefined) next.cost = applyAdsPpn(row.cost);
  if (row.cost_per_conversion !== undefined) next.cost_per_conversion = Number((Number(row.cost_per_conversion || 0) * ADS_PPN_FACTOR).toFixed(2));
  if (row.cpc !== undefined) next.cpc = Number((Number(row.cpc || 0) * ADS_PPN_FACTOR).toFixed(2));
  const costBase = expenseIncluded ?? (Number(row.cost || 0) * ADS_PPN_FACTOR);
  if (costBase > 0) {
    if (row.broad_gmv !== undefined) next.broad_roas = Number((Number(row.broad_gmv || 0) / costBase).toFixed(2));
    if (row.direct_gmv !== undefined) next.direct_roas = Number((Number(row.direct_gmv || 0) / costBase).toFixed(2));
  } else if (row.broad_gmv !== undefined || row.direct_gmv !== undefined) {
    next.broad_roas = 0;
    next.direct_roas = 0;
  }
  next.expense_includes_ppn = true;
  next.ppn_rate = ADS_PPN_RATE;
  return next;
}

export async function fetchActiveAdsCampaigns(client, { startDate, endDate, includeAll = false, maxPages = 10, now = Date.now() } = {}) {
  const end = endDate || formatShopeeDate(new Date(now));
  const start = startDate || end;
  const allCampaigns = [];
  for (let page = 0; page < maxPages; page += 1) {
    const res = await client.getProductLevelCampaignIdList({ adType: 'all', offset: page * 100, limit: 100 });
    const data = res?.response || res || {};
    const list = Array.isArray(data.campaign_list) ? data.campaign_list : [];
    for (const entry of list) {
      if (entry?.campaign_id) allCampaigns.push({ campaignId: Number(entry.campaign_id), adType: entry.ad_type || '' });
    }
    if (!data.has_next_page || !list.length) break;
  }

  const uniqueIds = [...new Set(allCampaigns.map((item) => item.campaignId))];
  const adTypeById = new Map(allCampaigns.map((item) => [item.campaignId, item.adType]));
  const settings = [];
  for (const chunk of chunkArray(uniqueIds, 100)) {
    const res = await client.getProductLevelCampaignSettingInfo({ campaignIdList: chunk, infoTypeList: [1, 3, 4] });
    const list = res?.response?.campaign_list || res?.campaign_list || [];
    settings.push(...list);
  }

  const activeStatuses = new Set(['ongoing', 'scheduled', 'paused']);
  const normalized = settings.map((entry) => {
    const id = Number(entry.campaign_id);
    const common = entry.common_info || {};
    const autoBidding = entry.auto_bidding_info || {};
    const autoProduct = entry.auto_product_ads_info || [];
    const status = String(common.campaign_status || entry.campaign_status || '').toLowerCase();
    return {
      campaignId: id,
      adType: adTypeById.get(id) || entry.ad_type || '',
      name: common.ad_name || entry.ad_name || '',
      status,
      biddingMethod: common.bidding_method || '',
      budget: Number(common.campaign_budget ?? 0),
      roasTarget: autoBidding.roas_target !== undefined ? Number(autoBidding.roas_target) : null,
      itemIds: Array.isArray(common.item_id_list) ? common.item_id_list : [],
      autoProductCount: Array.isArray(autoProduct) ? autoProduct.length : undefined,
    };
  });

  const targetCampaigns = includeAll
    ? normalized
    : normalized.filter((item) => activeStatuses.has(item.status) || !item.status);
  const perfById = new Map();
  for (const chunk of chunkArray(targetCampaigns.map((item) => item.campaignId), 100)) {
    const res = await client.getProductCampaignDailyPerformance({ campaignIdList: chunk, startDate: start, endDate: end });
    const list = res?.response?.campaign_list || res?.campaign_list || [];
    for (const entry of list) {
      const id = Number(entry.campaign_id);
      const metricsList = Array.isArray(entry.metrics_list) ? entry.metrics_list : [];
      const totals = metricsList.reduce((acc, m) => ({
        impression: acc.impression + Number(m.impression || 0),
        clicks: acc.clicks + Number(m.clicks || 0),
        expense: acc.expense + Number(m.expense || 0),
        broadOrder: acc.broadOrder + Number(m.broad_order || 0),
        broadGmv: acc.broadGmv + Number(m.broad_gmv || 0),
        directOrder: acc.directOrder + Number(m.direct_order || 0),
        directGmv: acc.directGmv + Number(m.direct_gmv || 0),
      }), { impression: 0, clicks: 0, expense: 0, broadOrder: 0, broadGmv: 0, directOrder: 0, directGmv: 0 });
      totals.expenseExPpn = Math.round(totals.expense);
      totals.expense = applyAdsPpn(totals.expense);
      totals.ppnAmount = Math.round(totals.expense - totals.expenseExPpn);
      totals.expenseIncludesPpn = true;
      totals.broadRoas = totals.expense > 0 ? Number((totals.broadGmv / totals.expense).toFixed(2)) : 0;
      totals.directRoas = totals.expense > 0 ? Number((totals.directGmv / totals.expense).toFixed(2)) : 0;
      perfById.set(id, totals);
    }
  }

  const campaigns = targetCampaigns
    .map((item) => ({ ...item, performance: perfById.get(item.campaignId) || null }))
    .sort((a, b) => (b.performance?.expense || 0) - (a.performance?.expense || 0));

  return {
    range: { startDate: start, endDate: end },
    totalDiscovered: uniqueIds.length,
    totalReturned: campaigns.length,
    campaigns,
    fetchedAt: new Date(now).toISOString(),
  };
}

export { responseList };
