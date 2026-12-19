import { APP_ORIGIN } from './catalog/CatalogChrome';
import HomeCatalog from './catalog/HomeCatalog';

export const metadata = {
  title: { absolute: 'Anyostore - Grosir & Reseller Pakaian Denim Wanita' },
  description:
    'Anyostore: pilih katalog grosir (minimal 4 pcs per model) atau katalog reseller pakaian denim wanita. Pengiriman ke seluruh Indonesia.',
  alternates: { canonical: APP_ORIGIN },
  openGraph: {
    type: 'website',
    title: 'Anyostore - Grosir & Reseller Pakaian Denim Wanita',
    description:
      'Pilih katalog grosir atau reseller pakaian denim wanita Anyostore. Minimal 4 pcs per model, kirim seluruh Indonesia.',
    url: APP_ORIGIN,
    siteName: 'Anyostore',
    images: [{ url: `${APP_ORIGIN}/og-image.png`, width: 1200, height: 630, alt: 'Anyostore' }],
  },
};

export const revalidate = 60;

export default function GatewayPage() {
  return <HomeCatalog />;
}
