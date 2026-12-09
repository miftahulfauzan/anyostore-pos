export const CATEGORY_COLOR_PRESETS = [
  '#2563EB', // Biru denim
  '#0F9D9A', // Toska
  '#D89B19', // Kuning amber
  '#E85D4A', // Coral
  '#7C3AED', // Ungu
  '#DB2777', // Pink
  '#16A34A', // Hijau
  '#64748B', // Abu slate
];

export function parseCategoryColor(value) {
  const hex = typeof value === 'string' ? value.trim() : '';
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : null;
}

export function categoryFallbackHex(name) {
  const normalized = String(name || '').trim().toLowerCase();
  if (normalized.includes('kemeja') || normalized.includes('denim')) return '#0F9D9A';
  if (normalized.includes('celana') || normalized.includes('bawahan')) return '#D89B19';
  if (normalized.includes('oneset') || normalized.includes('dress')) return '#E85D4A';
  return '#2563EB';
}

export function categoryColorFor({ name, storedHex } = {}) {
  return parseCategoryColor(storedHex) || categoryFallbackHex(name);
}
