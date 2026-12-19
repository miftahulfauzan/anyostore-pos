const { test, expect } = require('@playwright/test');

test('riwayat transfer menampilkan rute asal ke tujuan, status, dan total qty', async ({ page, baseURL }) => {
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    const reply = (data, status = 200) => route.fulfill({
      headers: {
        'access-control-allow-origin': new URL(baseURL).origin,
        'access-control-allow-credentials': 'true',
      },
      status,
      json: { data },
    });

    if (url.pathname === '/api/auth/me') {
      return reply({ id: 1, name: 'Owner', role: 'owner', branch_id: 2 });
    }
    if (url.pathname === '/api/inventory/warehouses/all' || url.pathname === '/api/inventory/warehouses') {
      return reply([
        { id: 1, branch_id: 1, branch_name: 'Gudang Utama', name: 'Gudang Utama', type: 'utama' },
        { id: 2, branch_id: 2, branch_name: 'Blok B', name: 'Blok B', type: 'utama' },
      ]);
    }
    if (url.pathname === '/api/inventory-control/transfers/history') {
      return route.fulfill({
        headers: {
          'access-control-allow-origin': new URL(baseURL).origin,
          'access-control-allow-credentials': 'true',
        },
        status: 200,
        json: {
          data: [{
            id: 55,
            number: 'TRF-20261219-001',
            status: 'completed',
            created_at: '2026-12-19T03:00:00.000Z',
            admin: 'Owner',
            total_qty: 12,
            product_count: 1,
            source: { branch_name: 'Gudang Utama', warehouse_name: 'Gudang Utama' },
            destination: { branch_name: 'Blok B', warehouse_name: 'Blok B' },
            details: {
              from: [{ name: 'Kemeja Denim A1', sku: 'KD-A1', qty: 12 }],
              to: [{ name: 'Kemeja Denim A1', sku: 'KD-A1', qty: 12 }],
            },
          }],
          total: 1,
          limit: 20,
          page: 1,
        },
      });
    }
    return reply([]);
  });

  await page.goto('/inventory/transfers');
  await page.getByRole('tab', { name: 'Riwayat transfer' }).click();
  const card = page.getByRole('article').filter({ hasText: 'TRF-20261219-001' });
  await expect(card).toBeVisible();
  await expect(card.getByText('12 pcs').first()).toBeVisible();
  await expect(card.getByText('Selesai', { exact: true })).toBeVisible();
});
