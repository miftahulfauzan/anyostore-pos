const { test, expect } = require('@playwright/test');

test('staf dapat membuka bukti transfer dari detail pesanan reseller', async ({ page, baseURL }) => {
  const order = { id: 77, order_no: 'RS-77', buyer_name: 'Pembeli', status: 'confirmed', payment_status: 'waiting_verification' };
  const path = '/uploads/reseller-proof/rs-77.png';
  await page.route('**/api/**', (route) => {
    const endpoint = new URL(route.request().url()).pathname;
    let data = [];
    if (endpoint === '/api/auth/me') data = { id: 1, role: 'manager', branch_id: 7 };
    if (endpoint === '/api/reseller-admin/orders') data = [order];
    if (endpoint === '/api/reseller-admin/orders/77') data = { ...order, payment_proof_path: path, items: [] };
    return route.fulfill({
      headers: {
        'access-control-allow-origin': new URL(baseURL).origin,
        'access-control-allow-credentials': 'true',
      },
      json: { data },
    });
  });

  await page.goto('/reseller-orders');
  await page.getByRole('button', { name: 'Detail', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Bukti transfer' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Bukti transfer pembeli' })).toHaveAttribute('href', path);
});
