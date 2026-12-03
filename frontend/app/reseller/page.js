import LandingClient from '../LandingClient';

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
export default function ResellerLandingPage() {
  return <LandingClient branchSlug="reseller" wholesaleCopy={false} orderMode="reseller" />;
}
