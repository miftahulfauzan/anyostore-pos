const { test, expect } = require('@playwright/test');

const products = [
  { id: 101, name: 'Tunik Grosir', category_name: 'Tunik', price: 95000, available_stock: 8, photo_path: '/icon-192.png' },
  { id: 102, name: 'Kemeja Grosir', category_name: 'Kemeja', price: 110000, available_stock: 8, photo_path: '/icon-192.png' },
  { id: 103, name: 'Celana Grosir', category_name: 'Celana', price: 120000, available_stock: 8, photo_path: '/icon-192.png' },
  { id: 104, name: 'Rok Grosir', category_name: 'Rok', price: 90000, available_stock: 8, photo_path: '/icon-192.png' },
];

test.beforeEach(async ({ page, baseURL }) => {
  const headers = {
    'access-control-allow-origin': new URL(baseURL).origin,
    'access-control-allow-credentials': 'true',
  };
  await page.route('**/api/public/**', async (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    const reply = (json) => route.fulfill({ headers, json });
    if (pathname.endsWith('/branches')) return reply({ data: [{ id: 2, name: 'Blok B' }] });
    if (pathname.endsWith('/settings')) return reply({ data: { min_order_qty: 4, whatsapp_numbers: ['081234567890'] } });
    if (pathname.endsWith('/categories')) {
      return reply({ data: products.map((product) => ({ id: product.id, name: product.category_name })) });
    }
    if (pathname.endsWith('/products')) {
      const search = searchParams.get('search')?.toLowerCase() || '';
      const catalog = searchParams.get('branch_id') === '2'
        ? products.map((product) => ({ ...product, name: product.name.replace('Grosir', 'Reseller') }))
        : products;
      const data = catalog.filter((product) => product.name.toLowerCase().includes(search));
      return reply({ data, total: data.length, totalPages: 1 });
    }
    const detail = products.find((product) => pathname.endsWith(`/products/${product.id}`));
    if (detail) return reply({ data: { ...detail, variants: [] } });
    return reply({ data: [] });
  });
  await page.route('**/api/reseller/**', (route) => route.fulfill({ headers, json: { data: null } }));
});

for (const [path, title, name] of [
  ['/', 'Pilihan Denim', 'Tunik Grosir'],
  ['/grosir', 'Katalog Grosir', 'Tunik Grosir'],
  ['/reseller', 'Katalog Reseller', 'Tunik Reseller'],
]) {
  for (const [width, columns] of [[1280, 4], [390, 2]]) {
    test(`${path} menampilkan produk di layar pertama pada lebar ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 720 });
      await page.goto(path);

      await expect(page.getByRole('heading', { name: title, level: 1 })).toBeInViewport();
      const product = page.getByRole('link', { name: `Lihat detail ${name}` });
      await expect(product).toBeInViewport({ ratio: 0.5 });
      const photos = await page.getByRole('link', { name: /^Lihat detail/ }).evaluateAll((links) =>
        links.map((link) => {
          const { top, width, height } = link.getBoundingClientRect();
          return { top, width, height };
        }),
      );
      expect(photos.filter((photo) => photo.top === photos[0].top)).toHaveLength(columns);
      expect(photos.every((photo) => Math.abs(photo.width - photo.height) < 1)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      await expect(page.getByRole('banner').getByRole('link', { name: /^(Grosir|Reseller)$/ })).toHaveCount(0);
      await expect(page.getByRole('contentinfo').getByRole('link', { name: /^(Grosir|Reseller)$/ })).toHaveCount(0);
    });
  }
}

test('Grosir mempertahankan pencarian dan akses keranjang dari header', async ({ page }) => {
  await page.goto('/grosir');
  await page.getByRole('searchbox', { name: 'Cari produk' }).fill('tunik');
  await expect(page.getByRole('link', { name: 'Lihat detail Tunik Grosir' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Lihat detail Kemeja Grosir' })).toHaveCount(0);
  await page.getByRole('banner').getByRole('button', { name: 'Buka keranjang' }).click();
  await expect(page.getByRole('dialog').getByText('Keranjang masih kosong.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Tutup' }).click();
  await page.getByRole('button', { name: 'Tambah Tunik Grosir ke keranjang' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Tambah ke Keranjang' }).click();
  await expect(page.getByRole('dialog').getByRole('spinbutton', { name: 'Jumlah Tunik Grosir' })).toHaveValue('4');
});
