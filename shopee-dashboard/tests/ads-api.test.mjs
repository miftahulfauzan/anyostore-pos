import test from 'node:test';
import assert from 'node:assert/strict';
import { createShopeeClient, fetchAdsOverview, formatShopeeDate, validateAdsEditPayload } from '../src/shopee-api.js';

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
    assert.deepEqual(calls[3].body, {
      campaign_id: 508528489,
      edit_action: 'change_roas_target',
      roas_target: 18,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
