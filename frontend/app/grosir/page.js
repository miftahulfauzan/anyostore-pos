import LandingClient from '../LandingClient';
import { GROSIR_ORIGIN } from '../catalog/CatalogChrome';
import { fetchCatalogInitialData } from '../catalog/server-data';

const brandName = 'BASIK';
const title = `${brandName} Grosir - Pakaian Denim Wanita`;
const description = 'Grosir pakaian denim wanita langsung dari supplier. Pengiriman ke seluruh Indonesia dan konsultasi harga via WhatsApp.';
const shareImage = {
  url: `${GROSIR_ORIGIN}/grosir/opengraph-image`,
  width: 1200,
  height: 630,
  alt: title,
};

// Katalog grosir: dulu halaman ini ada di root domain lama, sekarang
// dipindah ke subdomain grosir.anyostore.id lewat rewrite di middleware.js.
// Root / sendiri sekarang menjadi homepage gateway.
export const metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: 'https://grosir.anyostore.id' },
  openGraph: {
    type: 'website',
    title,
    description,
    url: GROSIR_ORIGIN,
    siteName: brandName,
    images: [shareImage],
  },
  twitter: { card: 'summary_large_image', title, description, images: [shareImage] },
};

export const revalidate = 60;

export default async function GrosirLandingPage() {
  const initialData = await fetchCatalogInitialData({ isResellerOrder: false });
  return <LandingClient wholesaleCopy brandName={brandName} initialData={initialData} />;
}
