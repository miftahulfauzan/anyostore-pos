const COLOR_KEYWORDS = [
  ['dark denim', '#1e3a5f'],
  ['dark indigo', '#1e3a5f'],
  ['navy', '#172554'],
  ['dongker', '#172554'],
  ['ice blue', '#93c5fd'],
  ['sky', '#7dd3fc'],
  ['light vintage', '#7fa8d8'],
  ['light denim', '#7fa8d8'],
  ['light blue', '#7fa8d8'],
  ['biru muda', '#7fa8d8'],
  ['snow', '#64748b'],
  ['dark grey', '#4b5563'],
  ['dark gray', '#4b5563'],
  ['charcoal', '#374151'],
  ['abu tua', '#4b5563'],
  ['grey', '#9ca3af'],
  ['gray', '#9ca3af'],
  ['abu', '#9ca3af'],
  ['hitam', '#111827'],
  ['black', '#111827'],
  ['broken white', '#f1f5f9'],
  ['putih', '#f8fafc'],
  ['white', '#f8fafc'],
  ['cream', '#e7d7bd'],
  ['krem', '#e7d7bd'],
  ['ivory', '#f3ead8'],
  ['beige', '#d6c3a5'],
  ['khaki', '#c2b280'],
  ['mocca', '#8b5a2b'],
  ['mocha', '#8b5a2b'],
  ['milo', '#9c6f44'],
  ['coklat', '#78350f'],
  ['brown', '#78350f'],
  ['sage', '#84a98c'],
  ['army', '#4d5d3b'],
  ['olive', '#6b705c'],
  ['hijau', '#15803d'],
  ['green', '#15803d'],
  ['maroon', '#7f1d1d'],
  ['burgundy', '#881337'],
  ['merah', '#dc2626'],
  ['red', '#dc2626'],
  ['dusty pink', '#d8a1a6'],
  ['pink', '#ec4899'],
  ['lilac', '#c084fc'],
  ['ungu', '#7e22ce'],
  ['purple', '#7e22ce'],
  ['mustard', '#ca8a04'],
  ['kuning', '#eab308'],
  ['yellow', '#eab308'],
  ['denim', '#2b547e'],
  ['biru', '#2563eb'],
  ['blue', '#2563eb'],
];

const FALLBACK_PALETTE = [
  '#334155',
  '#475569',
  '#3b82f6',
  '#6366f1',
  '#0f766e',
  '#b45309',
  '#be123c',
];

function resolveVariantDotColor(name) {
  const normalized = String(name || '').trim().toLowerCase();
  if (!normalized) return '#64748b';
  for (const [keyword, hex] of COLOR_KEYWORDS) {
    if (normalized.includes(keyword)) return hex;
  }
  let hash = 0;
  for (let i = 0; i < normalized.length; i += 1) {
    hash = ((hash << 5) - hash + normalized.charCodeAt(i)) | 0;
  }
  return FALLBACK_PALETTE[Math.abs(hash) % FALLBACK_PALETTE.length];
}

module.exports = { resolveVariantDotColor };
