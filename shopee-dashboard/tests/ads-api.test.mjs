import test from 'node:test';
import assert from 'node:assert/strict';
import { createShopeeClient, fetchActiveAdsCampaigns, fetchAdsOverview, formatShopeeDate, validateAdsEditPayload } from '../src/shopee-api.js';

test('formatShopeeDate formats date in DD-MM-YYYY Asia/Jakarta', () => {
  const date = new Date('2026-12-22T18:00:00Z'); // 23-12-2026 01:00 WIB
  assert.equal(formatShopeeDate(date), '23-12-2026');
});

test('validateAdsEditPayload validates pause/resume/budget/roas/duration', () => {
  assert.deepEqual(
    validateAdsEditPayload({ campaign_id: 508528489, edit_action: 'pause' }),
    { campaignId: 508528489, editAction: 'pause' },
  );
  assert.deepEqual(
    validateAdsEditPayload({ campaign_id: '508528489', edit_action: 'change_budget', daily_budget: 100001 }),
    { campaignId: 508528489, editAction: 'change_budget', dailyBudget: 100001 },
  );
  assert.deepEqual(
    validateAdsEditPayload({ campaign_id: 508528489, edit_action: 'change_roas_target', roas_target: 18 }),
    { campaignId: 508528489, editAction: 'change_roas_target', roasTarget: 18 },
  );
  assert.deepEqual(
    validateAdsEditPayload({ campaign_id: 508528489, edit_action: 'change_duration', start_date: '22-12-2026', end_date: '31-12-2026' }),
    { campaignId: 508528489, editAction: 'change_duration', startDate: '22-12-2026', endDate: '31-12-2026' },
  );

  assert.throws(() => validateAdsEditPayload({ campaign_id: -1, edit_action: 'pause' }));
  assert.throws(() => validateAdsEditPayload({ campaign_id: 123, edit_action: 'delete' }));
  assert.throws(() => validateAdsEditPayload({ campaign_id: 123, edit_action: 'change_budget', daily_budget: 0 }));
  assert.throws(() => validateAdsEditPayload({ campaign_id: 123, edit_action: 'change_roas_target', roas_target: -5 }));
  assert.throws(() => validateAdsEditPayload({ campaign_id: 123, edit_action: 'change_duration', start_date: '2026-12-22', end_date: '31-12-2026' }));
});

test('createShopeeClient calls signed Ads API endpoints correctly', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify({ response: { ok: true } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    const client = createShopeeClient({
      partnerId: '12345',
      partnerKey: 'test-key',
      accessToken: 'tok-abc',
      shopId: '5046365',
    });

    const overview = await fetchAdsOverview(client, { startDate: '16-12-2026', endDate: '22-12-2026' });
    assert.equal(overview.balance.ok, true);
    assert.equal(overview.dailyPerformance.ok, true);
    assert.equal(overview.campaigns.ok, true);

    await client.editGmsProductCampaign({ campaignId: 508528489, editAction: 'change_roas_target', roasTarget: 18 });

    assert.equal(calls.length, 4);
    assert.ok(calls[0].url.includes('/api/v2/ads/get_total_balance'));
    assert.ok(calls[1].url.includes('/api/v2/ads/get_all_cpc_ads_daily_performance'));
    assert.ok(calls[1].url.includes('start_date=16-12-2026'));
    assert.ok(calls[2].url.includes('/api/v2/ads/get_product_level_campaign_id_list'));
    assert.ok(calls[3].url.includes('/api/v2/ads/edit_gms_product_campaign'));
    assert.equal(calls[3].method, 'POST');
    assert.equal(calls[3].body.campaign_id, 508528489);
    assert.equal(calls[3].body.edit_action, 'change_roas_target');
    assert.equal(calls[3].body.roas_target, 18);
    assert.ok(typeof calls[3].body.reference_id === 'string' && calls[3].body.reference_id.length > 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('createShopeeClient supports manual ads edit, chat, flash sale, and follow prize APIs', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    return new Response(JSON.stringify({ response: { ok: true } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    const client = createShopeeClient({
      partnerId: '12345',
      partnerKey: 'test-key',
      accessToken: 'tok-abc',
      shopId: '5046365',
    });
    await client.editManualProductAds({ campaignId: 471111367, editAction: 'change_roas_target', roasTarget: 20 });
    await client.getChatConversations({ type: 'unread', pageSize: 10 });
    await client.sendChatMessage({ toId: 777, text: 'Halo Kak!' });
    await client.getShopFlashSaleList({ type: 2 });
    await client.getFollowPrizeList({ status: 'ongoing' });

    assert.ok(calls[0].url.includes('/api/v2/ads/edit_manual_product_ads'));
    assert.equal(calls[0].body.roas_target, 20);
    assert.ok(calls[0].body.reference_id);
    assert.ok(calls[1].url.includes('/api/v2/sellerchat/get_conversation_list'));
    assert.ok(calls[2].url.includes('/api/v2/sellerchat/send_message'));
    assert.deepEqual(calls[2].body, { to_id: 777, message_type: 'text', content: { text: 'Halo Kak!' } });
    assert.ok(calls[3].url.includes('/api/v2/shop_flash_sale/get_shop_flash_sale_list'));
    assert.ok(calls[4].url.includes('/api/v2/follow_prize/get_follow_prize_list'));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('fetchActiveAdsCampaigns merges campaign settings and daily performance', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.includes('/api/v2/ads/get_product_level_campaign_id_list')) {
      return new Response(JSON.stringify({
        response: {
          has_next_page: false,
          campaign_list: [
            { campaign_id: 101, ad_type: 'auto' },
            { campaign_id: 202, ad_type: 'manual' },
          ],
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (s.includes('/api/v2/ads/get_product_level_campaign_setting_info')) {
      return new Response(JSON.stringify({
        response: {
          campaign_list: [
            {
              campaign_id: 101,
              common_info: { ad_name: 'AT65 [5]', campaign_status: 'ongoing', campaign_budget: 250000, bidding_method: 'auto' },
              auto_bidding_info: { roas_target: 13.8 },
            },
            {
              campaign_id: 202,
              common_info: { ad_name: 'Old Ad', campaign_status: 'deleted', campaign_budget: 50000 },
            },
          ],
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (s.includes('/api/v2/ads/get_product_campaign_daily_performance')) {
      return new Response(JSON.stringify({
        response: {
          campaign_list: [
            {
              campaign_id: 101,
              metrics_list: [
                { date: '22-12-2026', impression: 7148, clicks: 222, expense: 55427, broad_order: 1, broad_gmv: 161905, direct_order: 1, direct_gmv: 161905 },
              ],
            },
          ],
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ error: 'unexpected' }), { status: 500 });
  };
  try {
    const client = createShopeeClient({
      partnerId: '12345',
      partnerKey: 'test-key',
      accessToken: 'tok-abc',
      shopId: '5046365',
    });
    const res = await fetchActiveAdsCampaigns(client, { startDate: '22-12-2026', endDate: '22-12-2026' });
    assert.equal(res.totalDiscovered, 2);
    assert.equal(res.totalReturned, 1);
    assert.equal(res.campaigns[0].name, 'AT65 [5]');
    assert.equal(res.campaigns[0].roasTarget, 13.8);
    assert.equal(res.campaigns[0].performance.broadRoas, 2.92);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
