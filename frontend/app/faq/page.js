import { headers } from 'next/headers';
import FaqClient from './FaqClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const h = await headers();
  const host = (h.get('x-forwarded-host') || h.get('host') || 'anyostore.id').toLowerCase();
  const brandName = host.startsWith('grosir.') ? 'BASIK' : 'Anyostore';
  return {
    title: `FAQ & Cara Pesan - ${brandName}`,
    description: 'Panduan cara pesan grosir (minimal 4 pcs/model) dan reseller (satuan), pembayaran, pengiriman, serta pertanyaan yang sering diajukan.',
  };
}

export default async function FaqPage() {
  const h = await headers();
  const host = (h.get('x-forwarded-host') || h.get('host') || 'anyostore.id').toLowerCase();
  const brandName = host.startsWith('grosir.') ? 'BASIK' : 'Anyostore';
  const hostRole = host.startsWith('grosir.') ? 'grosir' : host.startsWith('reseller.') ? 'reseller' : 'gateway';
  return <FaqClient brandName={brandName} hostRole={hostRole} />;
}
