const { test, expect } = require('@playwright/test');

test('laci kas menampilkan status kas terbuka dan tab penutupan menampilkan ringkasan harian', async ({ page, baseURL }) => {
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
      return reply({ id: 2, name: 'Kasir Utama', role: 'kasir', branch_id: 2 });
    }
    if (url.pathname === '/api/cash-drawer/current') {
      return reply({
        drawer: { id: 9, opening_amount: 500000, opened_at: '2026-12-19T01:00:00.000Z' },
        expected_cash: 750000,
        movements: [{ type: 'cash_in', amount: 250000, reason: 'Tambahan modal', created_at: '2026-12-19T02:00:00.000Z' }],
      });
    }
    if (url.pathname === '/api/settings') {
      return reply({ printer_size: '80', show_logo: 'false' });
    }
    if (url.pathname === '/api/reports/daily-closing') {
      return reply({
        date: '2026-12-19',
        methods: {
          cash: { sales: 400000, returns: 50000, cancellations: 0, cash_in_out: 250000 },
          qris: { sales: 300000, returns: 0, cancellations: 0 },
        },
        expenses: 20000,
        income: 0,
      });
    }
    return reply([]);
  });

  await page.goto('/closing');
  await expect(page.getByRole('heading', { name: 'Kas terbuka' })).toBeVisible();
  await expect(page.getByText('Rp500.000')).toBeVisible();
  await expect(page.getByText('Rp750.000', { exact: true })).toBeVisible();
  await expect(page.getByText('Tambahan modal')).toBeVisible();

  await page.getByRole('tab', { name: /Cetak Penutupan/ }).click();
  await expect(page.getByText('Kas Penjualan')).toBeVisible();
  await expect(page.getByText('Kas Pengembalian')).toBeVisible();
});
