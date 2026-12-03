import { headers } from 'next/headers';
import ProdukDetailClient from './ProdukDetailClient';

export const dynamic = 'force-dynamic';

async function requestOrigin() {
  const h = await headers();
  const host = h.get('x-forwarded-host') || h.get('host') || 'anyostore.id';
  const proto = h.get('x-forwarded-proto') || (host.includes('localhost') ? 'http' : 'https');
  return { host, origin: `${proto}://${host}` };
}

async function apiBase() {
  const { origin } = await requestOrigin();
  return `${origin}/api`;
}

function resolveBrandName(host) {
  return String(host || '').toLowerCase().startsWith('grosir.') ? 'BASIK' : 'Anyostore';
}

async function fetchProduct(id) {
  try {
    const base = await apiBase();
    const res = await fetch(`${base}/public/products/${id}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const body = await res.json();
    return body.data || null;
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const [{ host, origin }, product] = await Promise.all([requestOrigin(), fetchProduct(id)]);
  const brandName = resolveBrandName(host);
  if (!product) {
    return { title: 'Produk tidak ditemukan', description: `Katalog grosir pakaian denim wanita ${brandName}.` };
  }
  const description = String(product.description || `Beli ${product.name} grosir denim wanita. Chat admin untuk harga grosir, stok, dan warna ready.`).slice(0, 160);
  const media = Array.isArray(product.media) ? product.media : [];
  const photo = media.find((m) => m.media_type === 'image' && m.path)?.path || null;
  // Canonical absolut dari host permintaan: katalog ada di grosir.anyostore.id,
  // jadi canonical tidak boleh selalu menunjuk domain utama.
  return {
    title: product.name,
    description,
    alternates: { canonical: `${origin}/produk/${id}` },
    openGraph: {
      // 'product' tidak didukung skema OpenGraph Next.js -> error 500 (digest).
      type: 'website',
      title: product.name,
      description,
      url: `${origin}/produk/${id}`,
      siteName: brandName,
      images: photo ? [{ url: `${origin}${photo}` }] : undefined,
    },
  };
}

export default async function ProdukPage({ params }) {
  const { id } = await params;
  const [{ host, origin: base }, product] = await Promise.all([requestOrigin(), fetchProduct(id)]);
  const brandName = resolveBrandName(host);
  const isCatalogSubdomain = String(host || '').toLowerCase().startsWith('grosir.') || String(host || '').toLowerCase().startsWith('reseller.');
  const media = Array.isArray(product?.media) ? product.media : [];
  const images = media.filter((m) => m.media_type === 'image' && m.path).map((m) => `${base}${m.path}`);
  const jsonLd = product
    ? {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: product.name,
        description: product.description || undefined,
        sku: product.sku || undefined,
        image: images,
        brand: { '@type': 'Brand', name: brandName },
        offers: {
          '@type': 'Offer',
          url: `${base}/produk/${id}`,
          priceCurrency: 'IDR',
          price: Number(product.price) || 0,
          availability: 'https://schema.org/InStock',
        },
      }
    : null;
  return (
    <>
      {jsonLd && (
        <script type="application/ld+json" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      )}
      <ProdukDetailClient brandName={brandName} isCatalogSubdomain={isCatalogSubdomain} />
    </>
  );
}
