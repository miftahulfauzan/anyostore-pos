const THEME_OPTIONS = [
  {
    id: 'blue',
    label: 'Biru Denim',
    description: 'Warna denim klasik bawaan toko.',
    button: '#1e3a5f',
    buttonHover: '#16304f',
    sidebarTop: '#22456e',
    sidebarBottom: '#182c49',
  },
  {
    id: 'green',
    label: 'Hijau Zamrud',
    description: 'Nuansa hijau segar dan tegas.',
    button: '#15803d',
    buttonHover: '#166534',
    sidebarTop: '#166534',
    sidebarBottom: '#0f3d21',
  },
  {
    id: 'purple',
    label: 'Ungu Plum',
    description: 'Elegan dengan aksen ungu gelap.',
    button: '#6d28d9',
    buttonHover: '#5b21b6',
    sidebarTop: '#581c87',
    sidebarBottom: '#3b0764',
  },
  {
    id: 'teal',
    label: 'Toska Laut',
    description: 'Bersih dan modern bernuansa toska.',
    button: '#0f766e',
    buttonHover: '#115e59',
    sidebarTop: '#115e59',
    sidebarBottom: '#0a3b38',
  },
  {
    id: 'rose',
    label: 'Merah Muda Rose',
    description: 'Hangat dan menonjol untuk butik.',
    button: '#be123c',
    buttonHover: '#9f1239',
    sidebarTop: '#881337',
    sidebarBottom: '#5b0b24',
  },
  {
    id: 'amber',
    label: 'Cokelat Hangat',
    description: 'Kesan klasik bernuansa kayu dan kopi.',
    button: '#92400e',
    buttonHover: '#78350f',
    sidebarTop: '#78350f',
    sidebarBottom: '#451a03',
  },
  {
    id: 'slate',
    label: 'Arang Klasik',
    description: 'Netral monokrom yang fokus pada konten.',
    button: '#334155',
    buttonHover: '#1e293b',
    sidebarTop: '#1e293b',
    sidebarBottom: '#0f172a',
  },
  {
    id: 'indigo',
    label: 'Indigo Malam',
    description: 'Biru keunguan pekat berkarakter.',
    button: '#4338ca',
    buttonHover: '#3730a3',
    sidebarTop: '#312e81',
    sidebarBottom: '#1e1b4b',
  },
];

const THEME_IDS = THEME_OPTIONS.map((item) => item.id);
const THEME_SELECT_OPTIONS = THEME_OPTIONS.map((item) => [item.id, item.label]);

module.exports = {
  THEME_OPTIONS,
  THEME_IDS,
  THEME_SELECT_OPTIONS,
};
