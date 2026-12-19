import LandingClient from '../LandingClient';
import { fetchCatalogInitialData } from '../catalog/server-data';

// Sumber bawaan katalog reseller mengikuti slug reseller.
export const metadata = {
  title: { absolute: 'Anyostore Reseller - Pakaian Denim Wanita' },
  description: 'Katalog reseller Anyostore untuk pakaian denim wanita. Pengiriman ke seluruh Indonesia dan konsultasi via WhatsApp.',
  // Sejak katalog dipisah per subdomain, canonical menunjuk ke subdomain
  // reseller (satu-satunya URL katalog reseller).
  alternates: { canonical: 'https://reseller.anyostore.id' },
  openGraph: {
    type: 'website',
    title: 'Anyostore Reseller - Pakaian Denim Wanita',
    description: 'Katalog reseller pakaian denim wanita Anyostore. Pengiriman ke seluruh Indonesia.',
    url: 'https://reseller.anyostore.id',
    siteName: 'Anyostore',
    images: [{ url: 'https://reseller.anyostore.id/og-image.png', width: 1200, height: 630, alt: 'Anyostore Reseller' }],
  },
};

// Domain khusus reseller dilayani lewat rewrite di middleware.js
// (reseller.anyostore.id -> /reseller).
export const revalidate = 60;

export default async function ResellerLandingPage() {
  const initialData = await fetchCatalogInitialData({ branchSlug: 'reseller', isResellerOrder: true });
  return <LandingClient branchSlug="reseller" wholesaleCopy={false} orderMode="reseller" initialData={initialData} />;
}
