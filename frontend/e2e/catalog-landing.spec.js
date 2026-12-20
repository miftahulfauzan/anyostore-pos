const { test, expect } = require('@playwright/test');

test.use({ serviceWorkers: 'block' });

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
  await page.route('**/uploads/qris-uji.png', (route) => route.fulfill({ path: 'public/icon-192.png' }));
  await page.route('**/api/reseller/**', (route) => {
    const data = route.request().url().includes('/payment-info') ? {
      qris_image: '/uploads/qris-uji.png',
      bank_accounts: [{ bank: 'BCA', number: '0042813603', holder: 'Nama Pemilik Rekening Uji' }],
      note: 'Kirim bukti transfer ke WhatsApp',
    } : null;
    return route.fulfill({ headers, json: { data } });
  });
});

for (const [width] of [[1280], [390]]) {
  test(`/ menampilkan hero, pilihan katalog, dan koleksi pada lebar ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await page.goto('/');

    await expect(page.getByRole('heading', { name: /Anyostore - Grosir & Reseller Pakaian Denim Wanita/i, level: 1 })).toBeAttached();
    await expect(page.getByRole('link', { name: /Buka Katalog Grosir/i })).toBeInViewport();
    await expect(page.getByRole('link', { name: /Buka Katalog Reseller/i })).toBeInViewport();
    await expect(page.getByRole('heading', { name: 'Model Paling Diminati', level: 2 })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Lihat detail Tunik Grosir' }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const footer = page.getByRole('contentinfo');
    await expect(footer.getByRole('link', { name: 'Masuk staf' })).toBeVisible();
  });
}

for (const [path, title, name] of [
  ['/grosir', 'Katalog Grosir', 'Tunik Grosir'],
  ['/reseller', 'Katalog Reseller', 'Tunik Reseller'],
]) {
  for (const [width, columns] of [[1280, 4], [390, 1]]) {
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
  await page.getByRole('banner').getByRole('button', { name: 'Cari produk' }).click();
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

test('BASIK menjadi merek katalog Grosir', async ({ page, request }) => {
  await page.goto('/grosir');
  await expect(page).toHaveTitle(/BASIK/);
  await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute('content', 'BASIK');
  const shareImage = await page.locator('meta[property="og:image"]').getAttribute('content');
  const response = await request.get(new URL(shareImage).pathname);
  expect(response.ok()).toBe(true);
  expect(response.headers()['content-type']).toBe('image/png');
  for (const region of ['banner', 'contentinfo']) {
    await expect(page.getByRole(region).getByRole('link', { name: /BASIK/ })).toHaveText('BASIK');
  }
  await page.goto('/reseller');
  await expect(page.getByRole('banner').getByRole('link', { name: /Anyostore/ })).toHaveText('ANYOSTORE');
});

for (const [path, width, action] of [
  ['/grosir', 390, 'Pesan via WhatsApp'],
  ['/reseller', 320, 'Lanjut ke alamat'],
]) {
  test(`${path} menata keranjang dan aksi utama pada lebar ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 680 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(path);
    const dialog = page.getByRole('dialog');
    await page.getByRole('button', { name: /Tambah Tunik .* ke keranjang/ }).click();
    await dialog.getByRole('button', { name: 'Tambah ke Keranjang' }).click();
    await dialog.getByRole('button', { name: 'Tutup' }).click();
    await page.getByRole('button', { name: /Tambah Kemeja .* ke keranjang/ }).click();
    await dialog.getByRole('button', { name: 'Tambah ke Keranjang' }).click();
    const quantity = dialog.getByRole('spinbutton');
    await expect(quantity).toHaveCount(2);
    const [first, second] = await Promise.all([quantity.first().boundingBox(), quantity.last().boundingBox()]);
    expect(second.y - first.y).toBeLessThan(94);
    const subtotal = await dialog.getByText('Subtotal', { exact: true }).boundingBox();
    const primary = dialog.getByRole('button', { name: action });
    await expect(primary).toBeInViewport({ ratio: 1 });
    const primaryBox = await primary.boundingBox();
    expect(primaryBox.y - subtotal.y).toBeLessThan(path === '/grosir' ? 180 : 76);
    expect(primaryBox.x + primaryBox.width).toBeLessThan(width);
    await dialog.getByRole('button', { name: 'Tambah jumlah' }).first().click();
    await expect(quantity.first()).toHaveValue(path === '/grosir' ? '5' : '2');
  });
}

test('QRIS dan tombol Salin muat di dalam panel pembayaran reseller pada HP', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/reseller');
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Tambah Tunik Reseller ke keranjang' }).click();
  await dialog.getByRole('button', { name: 'Tambah ke Keranjang' }).click();
  await dialog.getByRole('button', { name: 'Lanjut ke alamat' }).click();
  await dialog.getByRole('textbox', { name: 'Nama penerima' }).fill('Pelanggan Uji');
  await dialog.getByRole('textbox', { name: 'No HP' }).fill('081234567890');
  await dialog.getByRole('textbox', { name: 'Alamat', exact: true }).fill('Jl. Contoh 1');
  await dialog.getByRole('button', { name: 'Lanjut ke review' }).click();
  const qr = dialog.getByRole('img', { name: 'QRIS' });
  const copy = dialog.getByRole('button', { name: 'Salin' });
  await expect(qr).toBeVisible();
  await copy.scrollIntoViewIfNeeded();
  await expect(copy).toBeInViewport({ ratio: 1 });
  const panel = dialog.getByText('Pembayaran', { exact: true }).locator('..');
  const panelBox = await panel.boundingBox();
  for (const element of [qr, copy, dialog.getByText(/a\.n\. Nama Pemilik/), dialog.getByText('0042813603')]) {
    const box = await element.boundingBox();
    expect(box.x).toBeGreaterThan(panelBox.x);
    expect(box.x + box.width).toBeLessThan(panelBox.x + panelBox.width);
  }
  await expect(dialog.getByRole('button', { name: 'Kirim Pesanan ke Sistem' })).toBeInViewport({ ratio: 1 });
});

test('aturan toko dipakai oleh sumber katalog, keranjang dan beranda', async ({ page, baseURL }) => {
  const settings = { catalog_min_available_stock: 1, catalog_low_stock_mode: 'hide', min_order_qty: 4, whatsapp_numbers: ['081234567890'] };
  let sources = { grosir: null, reseller: null };
  const stock = [0, 1, 3, 4];
  const headers = {
    'access-control-allow-origin': new URL(baseURL).origin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET, PUT, OPTIONS',
    'access-control-allow-headers': 'content-type',
  };
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const { pathname, searchParams } = new URL(req.url());
    const reply = (data) => route.fulfill({ headers, json: { data } });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (pathname === '/api/auth/me') return reply({ id: 1, role: 'owner', branch_id: 2 });
    if (pathname === '/api/settings/branches') return reply([{ id: 2, name: 'Toko B' }, { id: 3, name: 'Gudang Utama' }]);
    if (pathname === '/api/settings/catalog-sources') {
      if (req.method() === 'PUT') sources = req.postDataJSON();
      return reply(sources);
    }
    if (pathname === '/api/public/branches') return reply([{ id: sources.reseller ?? 3 }]);
    if (pathname === '/api/settings/shipping-rates') return reply([]);
    if (pathname === '/api/printer/preview') return reply({ width: 64, margin: 4, lines: [] });
    if (pathname === '/api/settings' && req.method() === 'PUT') {
      const body = req.postDataJSON();
      expect(body.branch_id).toBe(2);
      Object.assign(settings, body);
    }
    if (pathname === '/api/settings') return reply({ ...settings, landing_slug: 'reseller' });
    if (pathname === '/api/public/settings') return reply({ ...settings, branch_id: Number(searchParams.get('branch_id')) || sources.grosir });
    if (pathname === '/api/public/products') {
      const min = Number(searchParams.get('min_available_stock') ?? 0);
      const below = Number(searchParams.get('below_available_stock') ?? Infinity);
      const data = products.map((product, index) => ({ ...product, available_stock: stock[index] }))
        .filter((product) => product.available_stock >= min && product.available_stock < below);
      const limit = Number(searchParams.get('limit') || 24);
      return route.fulfill({ headers, json: { data: data.slice(0, limit), total: data.length, totalPages: Math.ceil(data.length / limit) } });
    }
    const detail = products.findIndex((product) => pathname === `/api/public/products/${product.id}`);
    if (detail >= 0) return reply({ ...products[detail], available_stock: stock[detail], variants: [] });
    return route.fallback();
  });

  await page.goto('/store-settings');
  await expect(page.getByRole('combobox', { name: 'Toko', exact: true })).toHaveValue('2');
  await page.getByLabel('Bagian pengaturan').selectOption('landing');
  const minStock = page.getByLabel('Stok minimum tampil (pcs)');
  await expect(minStock).toHaveValue('1');
  await page.getByLabel('Sumber katalog Grosir').selectOption('2');
  await page.getByLabel('Sumber katalog Reseller').selectOption('2');
  const [savedSources] = await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/settings/catalog-sources' && response.request().method() === 'PUT'),
    page.getByRole('button', { name: 'Simpan sumber katalog' }).click(),
  ]);
  expect(savedSources.ok()).toBe(true);
  await minStock.fill('3');
  await page.getByLabel('Produk di bawah batas stok').selectOption('separate');
  await page.getByLabel('Urutan awal produk').selectOption('price_asc');
  await page.getByLabel('Minimal order Reseller per model (pcs)').fill('3');
  await page.getByLabel('Masa reservasi stok Reseller (jam)').fill('24');
  await page.getByLabel('Jumlah produk unggulan beranda').fill('1');
  await page.getByLabel('Prioritaskan produk yang punya foto').selectOption('false');
  await page.getByRole('button', { name: 'Tambah rekening' }).click();
  await page.getByLabel('Nama bank').fill('Bank Uji');
  await page.getByLabel('Nomor rekening').fill('0099');
  await page.getByLabel('Nama pemilik').fill('Anyostore');
  const [saved] = await Promise.all([
    page.waitForResponse((response) => new URL(response.url()).pathname === '/api/settings' && response.request().method() === 'PUT'),
    page.getByRole('button', { name: 'Simpan untuk Toko B' }).click(),
  ]);
  expect(saved.ok()).toBe(true);
  await expect(page.getByRole('button', { name: 'Simpan untuk Toko B' })).toBeEnabled();
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Toko', exact: true })).toHaveValue('2');
  await page.getByLabel('Bagian pengaturan').selectOption('landing');
  await expect(minStock).toHaveValue('3');
  await expect(page.getByLabel('Masa reservasi stok Reseller (jam)')).toHaveValue('24');

  await page.setViewportSize({ width: 390, height: 720 });
  const [resellerRequest] = await Promise.all([
    page.waitForRequest((req) => new URL(req.url()).pathname === '/api/public/products'),
    page.goto('/reseller'),
  ]);
  expect(new URL(resellerRequest.url()).searchParams.get('branch_id')).toBe('2');
  expect(new URL(resellerRequest.url()).searchParams.get('sort')).toBe('price_asc');
  await expect(page.getByText('Minimal 3 pcs per model', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Urutkan produk')).toHaveValue('price_asc');
  await expect(page.getByRole('link', { name: 'Lihat detail Celana Grosir' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Lihat detail Tunik Grosir' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Stok kurang' }).click();
  await expect(page.getByText('Stok habis', { exact: true })).toBeVisible();
  await expect(page.getByText('Sisa 1 pcs', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /ke keranjang$/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Lihat detail Celana Grosir' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Stok tersedia' }).click();
  await expect(page.getByRole('link', { name: 'Lihat detail Celana Grosir' })).toBeVisible();

  await page.goto('/grosir');
  await page.getByRole('button', { name: 'Tambah Rok Grosir ke keranjang' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Tambah ke Keranjang' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Pesan via WhatsApp' }).click();
  const whatsappLink = page.getByRole('dialog').locator('a[href*="wa.me"]');
  await expect(whatsappLink).toHaveAttribute('href', /Halo%20BASIK/);
  await expect(whatsappLink).toHaveAttribute('href', /Bank%20Uji%3A%200099/);

  const [homeRequest] = await Promise.all([
    page.waitForRequest((req) => new URL(req.url()).pathname === '/api/public/products'),
    page.goto('/'),
  ]);
  const homeParams = new URL(homeRequest.url()).searchParams;
  expect(homeParams.get('branch_id')).toBe('2');
  expect(homeParams.get('limit')).toBe('1');
  await expect(page.getByRole('link', { name: /^Lihat detail/ })).toHaveCount(1);
});
