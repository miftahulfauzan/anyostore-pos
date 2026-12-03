const { test, expect } = require('@playwright/test');

const product = { id: 42, branch_id: 7, category_id: 1, name: 'Celana Denim', price: 90000, variants: [{ id: 21, color: 'Hitam' }] };
const photo = {
  name: 'navy.png',
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=', 'base64'),
};

async function mockProductApi(page, baseURL, { failFirstUpload = false } = {}) {
  const saves = [];
  const uploads = [];
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const reply = (data, status = 200) => route.fulfill({
      headers: {
        'access-control-allow-origin': new URL(baseURL).origin,
        'access-control-allow-credentials': 'true',
      },
      status,
      json: status >= 400 ? { message: data } : { data },
    });
    if (url.pathname === '/api/auth/me') return reply({ id: 1, role: 'owner', branch_id: 2 });
    if (url.pathname === '/api/products/categories') return reply([{ id: 1, name: 'Celana' }]);
    if (request.method() === 'GET' && url.pathname === '/api/products/42') return reply(product);
    if (request.method() === 'POST' && url.pathname === '/api/products') {
      saves.push(request.postDataJSON());
      return reply({ id: 42, variant_ids: [81, 35] }, 201);
    }
    if (request.method() === 'PUT' && url.pathname === '/api/products/42') {
      saves.push(request.postDataJSON());
      return reply({ id: 42, variant_ids: [21, 35] });
    }
    if (url.pathname.endsWith('/photo-data')) {
      uploads.push({ path: url.pathname, branch: url.searchParams.get('branch_id'), ...request.postDataJSON() });
      if (failFirstUpload && uploads.length === 1) return reply('Unggah gagal, coba lagi.', 503);
      return reply({ path: '/uploads/navy.png' }, 201);
    }
    return reply([]);
  });
  return { saves, uploads };
}

test('produk baru menyimpan foto pada varian kedua yang SKU-nya kosong dan bisa ulang unggah', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { saves, uploads } = await mockProductApi(page, baseURL, { failFirstUpload: true });
  await page.goto('/products/new');
  await page.getByLabel('Nama produk').fill('Celana Denim');
  await page.getByLabel('Harga jual').fill('90000');
  await page.getByRole('button', { name: 'Tambah warna' }).click();
  await page.getByRole('button', { name: 'Tambah warna' }).click();
  await page.getByLabel('Warna', { exact: true }).nth(0).fill('Putih');
  await page.getByLabel('Warna', { exact: true }).nth(1).fill('Navy');
  const picker = page.getByLabel('Foto varian 2', { exact: true });
  await expect(picker).toBeVisible();
  await picker.setInputFiles(photo);
  await expect(page.getByRole('img', { name: 'Foto varian Navy' })).toBeVisible();
  expect(uploads).toHaveLength(0);
  await page.getByRole('combobox', { name: /^Kategori/ }).selectOption('1');
  await page.getByRole('button', { name: 'Simpan Produk' }).click();
  await expect(page.getByText(/Unggah gagal, coba lagi/).filter({ visible: true })).toBeVisible();
  await page.getByRole('button', { name: 'Ulangi Unggah Foto Varian' }).click();
  await expect(page.getByText('Produk dan foto varian berhasil disimpan.').filter({ visible: true })).toBeVisible();
  expect(saves.map((save) => save.variants.map(({ color }) => color))).toEqual([['Putih', 'Navy']]);
  const expectedUpload = {
    path: '/api/products/42/variants/35/photo-data', branch: null,
    filename: 'navy.png', content_type: 'image/png', data_url: `data:image/png;base64,${photo.buffer.toString('base64')}`,
  };
  expect(uploads).toEqual([expectedUpload, expectedUpload]);
});

test('edit produk mengulang unggah foto dengan ID varian yang sudah tersimpan', async ({ page, baseURL }) => {
  const { saves, uploads } = await mockProductApi(page, baseURL, { failFirstUpload: true });
  await page.goto('/products/42/edit?branch_id=7');
  await page.getByRole('button', { name: 'Tambah warna' }).click();
  await page.getByLabel('Warna', { exact: true }).nth(1).fill('Navy');
  await page.getByLabel('Foto varian 2', { exact: true }).setInputFiles(photo);
  await page.getByRole('button', { name: 'Simpan Perubahan' }).click();
  await expect(page.getByText(/Unggah gagal, coba lagi/).filter({ visible: true })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Foto varian Navy' })).toBeVisible();
  await page.getByRole('button', { name: 'Simpan Perubahan' }).click();
  await expect(page).toHaveURL(/\/products$/);
  expect(saves.map((save) => save.variants.map(({ id }) => id))).toEqual([[21, undefined], [21, 35]]);
  expect(uploads.map(({ path, branch }) => [path, branch])).toEqual([
    ['/api/products/42/variants/35/photo-data', '7'],
    ['/api/products/42/variants/35/photo-data', '7'],
  ]);
});
