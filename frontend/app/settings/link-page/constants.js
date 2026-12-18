import { GalleryHorizontalEnd, LayoutGrid, Presentation, Rows3 } from 'lucide-react';

export const linkOptionStyle = (selected) => ({
  position: 'relative',
  display: 'flex', gap: '.6rem', alignItems: 'center',
  padding: '.7rem .75rem .7rem 1.6rem',
  borderRadius: '.65rem',
  border: `1px solid ${selected ? 'var(--accent)' : 'var(--border)'}`,
  background: selected ? 'rgba(30,58,95,.06)' : 'var(--card)',
  cursor: 'pointer',
  transition: 'border-color .15s ease, background .15s ease',
});

export const hiddenRadioStyle = { position: 'absolute', opacity: 0, width: 1, height: 1, pointerEvents: 'none', margin: 0 };

export const iconOptions = [
  ['whatsapp', 'WhatsApp'],
  ['channel', 'WA Channel'],
  ['instagram', 'Instagram'],
  ['tiktok', 'TikTok'],
  ['shopee', 'Shopee'],
  ['toco', 'TOCO'],
  ['pdf', 'PDF'],
  ['catalog', 'Katalog'],
  ['phone', 'Telepon'],
  ['map', 'Alamat'],
  ['email', 'Email'],
  ['link', 'Tautan biasa'],
];

export const themeOptions = [
  { id: 'denim', label: 'Denim', hint: 'Terang kebiruan, konsisten dengan landing', colors: ['#1e3a5f', '#e9eef5'] },
  { id: 'dark', label: 'Hitam elegan', hint: 'Gelap, kontras tinggi', colors: ['#161b23', '#2b3340'] },
  { id: 'light', label: 'Terang minimalis', hint: 'Putih bersih', colors: ['#ffffff', '#ececec'] },
  { id: 'sage', label: 'Sage hijau', hint: 'Kalem & natural', colors: ['#3f6212', '#eaf2e3'] },
];

export const layoutOptions = [
  { id: 'list', label: 'List', hint: 'Tombol vertikal satu kolom', Icon: Rows3 },
  { id: 'grid', label: 'Grid', hint: 'Kartu 2 kolom', Icon: LayoutGrid },
  { id: 'carousel', label: 'Carousel', hint: 'Geser horizontal', Icon: GalleryHorizontalEnd },
  { id: 'showcase', label: 'Showcase', hint: 'Kartu besar dengan gambar', Icon: Presentation },
];

export const typeOptions = [
  ['link', 'Tautan'],
  ['text', 'Teks judul'],
  ['divider', 'Pembatas'],
];

export const cardLayoutOptions = [
  ['', 'Ikuti halaman'],
  ['list', 'List'],
  ['grid', 'Grid'],
  ['carousel', 'Carousel'],
  ['showcase', 'Showcase'],
];

export const backgroundOptions = [
  ['theme', 'Tema'],
  ['image', 'Foto'],
  ['gradient', 'Gradient'],
];

export const emptyForm = {
  title: '', subtitle: '', address: '', hours: '', min_order: '',
  avatar: '', theme: 'denim', layout: 'list', background_type: 'theme', background: '',
  show_info: true, social: [], links: [],
};

export function slugFromName(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}
