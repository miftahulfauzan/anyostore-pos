export function trackCatalogVisit({ api, site, productId, productName } = {}) {
  if (!api || !site || typeof window === 'undefined') return;
  const params = new URLSearchParams(window.location.search || '');
  const payload = {
    site,
    referrer: document.referrer || '',
    utm_source: params.get('utm_source') || '',
    utm_medium: params.get('utm_medium') || '',
  };
  if (productId) {
    payload.product_id = productId;
    payload.product_name = productName || '';
  }
  fetch(`${api}/public/visits`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: true,
  }).catch(() => {});
}
