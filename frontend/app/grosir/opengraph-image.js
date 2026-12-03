import { ImageResponse } from 'next/og';

export default function GrosirShareImage() {
  return new ImageResponse(
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', background: '#1e3a5f', color: '#fff' }}>
      <div style={{ fontSize: 104, fontWeight: 700, letterSpacing: 8 }}>BASIK</div>
      <div style={{ fontSize: 34, marginTop: 12 }}>Grosir Pakaian Denim Wanita</div>
      <div style={{ fontSize: 24, color: '#d8dde0', marginTop: 42 }}>grosir.anyostore.id</div>
    </div>,
    { width: 1200, height: 630 },
  );
}
