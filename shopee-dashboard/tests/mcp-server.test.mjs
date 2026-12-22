import test from 'node:test';
import assert from 'node:assert/strict';
import { createDashboardClient, handleRpcMessage, TOOLS } from '../mcp-server.js';

test('handleRpcMessage handles initialize and tools/list', async () => {
  const initRes = await handleRpcMessage({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  assert.equal(initRes.result.serverInfo.name, 'anyostore-shopee-mcp');

  const listRes = await handleRpcMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  assert.equal(listRes.result.tools.length, TOOLS.length);
  assert.ok(listRes.result.tools.some((t) => t.name === 'shopee_ads_overview'));
  assert.ok(listRes.result.tools.some((t) => t.name === 'shopee_ads_edit_campaign'));
});

test('createDashboardClient logs in, attaches cookie, and calls ads endpoints', async () => {
  const calls = [];
  const mockFetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
    if (String(url).endsWith('/api/auth/login')) {
      return new Response(JSON.stringify({ authenticated: true }), {
        status: 200,
        headers: { 'content-type': 'application/json', 'set-cookie': 'shopee_session=abc123; Path=/; HttpOnly' },
      });
    }
    if (String(url).includes('/api/ads/overview')) {
      return new Response(JSON.stringify({ balance: { ok: true, data: { total_balance: 150000 } } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (String(url).endsWith('/api/ads/campaign/edit')) {
      return new Response(JSON.stringify({ response: { campaign_id: 999 } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'unexpected' }), { status: 500 });
  };

  const client = createDashboardClient({
    baseUrl: 'https://shopee.anyostore.id',
    username: 'admin',
    password: 'secret',
    fetchImpl: mockFetch,
  });

  const overviewRes = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'shopee_ads_overview', arguments: { start_date: '16-12-2026', end_date: '22-12-2026' } },
  }, client);
  assert.equal(overviewRes.result.isError, undefined);
  assert.ok(overviewRes.result.content[0].text.includes('150000'));

  const editRes = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: { name: 'shopee_ads_edit_campaign', arguments: { campaign_id: 999, edit_action: 'pause' } },
  }, client);
  assert.equal(editRes.result.isError, undefined);

  assert.equal(calls.length, 3);
  assert.equal(calls[0].url, 'https://shopee.anyostore.id/api/auth/login');
  assert.equal(calls[1].url, 'https://shopee.anyostore.id/api/ads/overview?start_date=16-12-2026&end_date=22-12-2026');
  assert.equal(calls[1].headers.cookie, 'shopee_session=abc123');
  assert.deepEqual(calls[2].body, { campaign_id: 999, edit_action: 'pause' });
});
