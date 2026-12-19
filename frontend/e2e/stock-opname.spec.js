const { test, expect } = require('@playwright/test');

test('opname hanya mengirim produk yang dipilih dan dihitung setelah tinjauan', async ({ page, baseURL }) => {
  const savedPayloads = [];

  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const reply = (data, status = 200) => route.fulfill({
      headers: {
        'access-control-allow-origin': new URL(baseURL).origin,
        'access-control-allow-credentials': 'true',
      },
      status,
      json: { data },
    });

    if (url.pathname === '/api/auth/me') {
      return reply({ id: 1, name: 'Admin Gudang', role: 'admin', branch_id: 2 });
    }
    if (url.pathname === '/api/inventory/warehouses') {
      return reply([{ id: 10, branch_id: 2, branch_name: 'Gudang Utama', name: 'Gudang Utama', type: 'utama' }]);
    }
    if (url.pathname === '/api/inventory/stock') {
      return reply([
        { product_id: 101, variant_id: null, name: 'Kemeja Denim A1', sku: 'KD-A1', quantity: 10, stock_revision: '1', rack_position: 'R1' },
        { product_id: 102, variant_id: null, name: 'Celana Jeans B2', sku: 'CJ-B2', quantity: 5, stock_revision: '1', rack_position: 'R2' },
      ]);
    }
    if (url.pathname === '/api/inventory-control/opnames' && request.method() === 'GET') {
      return reply([]);
    }
    if (url.pathname === '/api/inventory-control/opnames' && request.method() === 'POST') {
      savedPayloads.push(request.postDataJSON());
      return reply({ id: 77, adjusted: 1, total_selisih: -2 }, 201);
    }
    return reply([]);
  });

  await page.goto('/inventory/opname');
  await expect(page.getByText('Kemeja Denim A1')).toBeVisible();
  await expect(page.getByText('Celana Jeans B2')).toBeVisible();

  await page.getByRole('button', { name: /Kemeja Denim A1/ }).click();
  await page.getByLabel('Stok fisik Kemeja Denim A1').fill('8');
  await expect(page.getByText('-2 pcs')).toBeVisible();

  await page.getByRole('button', { name: 'Tinjau & simpan 1 produk' }).click();
  const dialog = page.getByRole('dialog', { name: 'Konfirmasi stok opname' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('10 → 8')).toBeVisible();

  await dialog.getByRole('button', { name: 'Terapkan & simpan' }).click();
  await expect.poll(() => savedPayloads.length).toBe(1);
  expect(savedPayloads[0].items).toHaveLength(1);
  expect(savedPayloads[0].items[0].product_id).toBe(101);
  expect(savedPayloads[0].items[0].physical_stock).toBe(8);
});
