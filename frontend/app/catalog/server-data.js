import { catalogApi } from './photo';

function getServerApiBase() {
  return process.env.INTERNAL_API_URL
    || (/^https?:\/\//i.test(catalogApi) ? catalogApi : 'http://127.0.0.1:3001/api');
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await fetch(url, {
      next: { revalidate: 60 },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchCatalogInitialData({ branchSlug = '', isResellerOrder = false } = {}) {
  const base = getServerApiBase();
  let resolvedBranchId = null;

  if (branchSlug) {
    const branchBody = await fetchJson(`${base}/public/branches?slug=${encodeURIComponent(branchSlug)}`);
    const list = Array.isArray(branchBody?.data) ? branchBody.data : [];
    resolvedBranchId = list[0]?.id ?? null;
  }

  const settingsQuery = resolvedBranchId ? `?branch_id=${resolvedBranchId}` : '';
  const [settingsBody, categoriesBody] = await Promise.all([
    fetchJson(`${base}/public/settings${settingsQuery}`),
    fetchJson(`${base}/public/categories`),
  ]);

  const settings = settingsBody?.data ?? null;
  if (!settings && !categoriesBody) return null;

  const categories = Array.isArray(categoriesBody?.data) ? categoriesBody.data : [];
  const effectiveBranchId = resolvedBranchId ?? settings?.branch_id ?? null;
  const pageSize = [12, 24, 48].includes(Number(settings?.landing_page_size)) ? Number(settings.landing_page_size) : 24;
  const minStock = settings?.catalog_min_available_stock ?? (isResellerOrder ? 1 : 4);
  const sort = settings?.catalog_default_sort || 'newest';

  const qs = new URLSearchParams({
    limit: String(pageSize),
    page: '1',
    min_available_stock: String(minStock),
    sort,
    ...(effectiveBranchId ? { branch_id: String(effectiveBranchId) } : {}),
  }).toString();

  const productsBody = await fetchJson(`${base}/public/products?${qs}`);
  if (!Array.isArray(productsBody?.data)) return null;

  return {
    branchId: effectiveBranchId,
    settings,
    categories,
    products: productsBody.data,
    total: Number(productsBody.total) || 0,
    totalPages: Number(productsBody.totalPages) || 1,
  };
}
