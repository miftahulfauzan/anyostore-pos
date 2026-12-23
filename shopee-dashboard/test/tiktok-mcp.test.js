import test from 'node:test';
import assert from 'node:assert/strict';
import { createDashboardClient, handleRpcMessage, TOOLS } from '../mcp-server.js';

test('TikTok Shop tools are registered in the Shopee MCP server', async () => {
  const listRes = await handleRpcMessage({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.equal(listRes.result.tools.length, TOOLS.length);
  assert.ok(TOOLS.some((tool) => tool.name === 'tiktok_shop_status'));
  assert.ok(TOOLS.some((tool) => tool.name === 'tiktok_orders_list'));
  assert.ok(TOOLS.some((tool) => tool.name === 'tiktok_product_update_stock'));
  assert.ok(TOOLS.some((tool) => tool.name === 'tiktok_pos_preview'));
  assert.ok(TOOLS.some((tool) => tool.name === 'tiktok_pos_sync'));
  assert.ok(TOOLS.some((tool) => tool.name === 'tiktok_pos_sync_status'));
  assert.ok(TOOLS.some((tool) => tool.name === 'tiktok_pos_orders_preview'));
  assert.ok(TOOLS.some((tool) => tool.name === 'tiktok_pos_orders_sync'));
  assert.ok(TOOLS.some((tool) => tool.name === 'tiktok_pos_returns_preview'));
  assert.ok(TOOLS.some((tool) => tool.name === 'tiktok_pos_returns_sync'));
});

test('TikTok tools call the dashboard TikTok endpoints', async () => {
  const calls = [];
  const mockFetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
    if (String(url).endsWith('/api/auth/login')) {
      return new Response(JSON.stringify({ authenticated: true }), {
        status: 200,
        headers: { 'content-type': 'application/json', 'set-cookie': 'shopee_dashboard_session=abc; Path=/; HttpOnly' },
      });
    }
    if (String(url).includes('/api/tiktok/orders/list')) {
      return new Response(JSON.stringify({ code: 0, data: { orders: [] } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (String(url).endsWith('/api/tiktok/products/stock')) {
      return new Response(JSON.stringify({ code: 0, data: {} }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ error: 'unexpected' }), { status: 500 });
  };

  const client = createDashboardClient({
    baseUrl: 'https://shopee.anyostore.id',
    username: 'admin',
    password: 'secret',
    fetchImpl: mockFetch,
  });

  const ordersRes = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: 'tiktok_orders_list', arguments: { status: 'COMPLETED', page_size: 10 } },
  }, client);
  assert.equal(ordersRes.result.isError, undefined);
  assert.ok(ordersRes.result.content[0].text.includes('orders'));

  const stockRes = await handleRpcMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'tiktok_product_update_stock', arguments: { product_id: 'p1', skus: [{ id: 's1', inventory: [{ warehouse_id: 'w1', quantity: 3 }] }] } },
  }, client);
  assert.equal(stockRes.result.isError, undefined);
  assert.equal(calls.length, 3);
  assert.equal(calls[1].url, 'https://shopee.anyostore.id/api/tiktok/orders/list?status=COMPLETED&page_size=10');
  assert.equal(calls[1].headers.cookie, 'shopee_dashboard_session=abc');
  assert.deepEqual(calls[2].body, { product_id: 'p1', skus: [{ id: 's1', inventory: [{ warehouse_id: 'w1', quantity: 3 }] }] });
});
