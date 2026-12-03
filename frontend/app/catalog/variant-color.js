export function normalizeVariantColor(color) {
  return String(color || '').trim().toLocaleLowerCase();
}

export function fallbackVariantSwatch(color) {
  const value = String(color || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (/stripe|strip|salur/.test(value)) return 'repeating-linear-gradient(45deg, #1e3a5f 0 3px, #fff 3px 6px)';
  if (/light denim|denim muda|light wash/.test(value)) return '#8cb9d4';
  if (/dark denim|denim tua|dark wash|navy|dongker/.test(value)) return '#1e3a5f';
  if (/light blue|sky blue|biru muda/.test(value)) return '#8cb9d4';
  if (/denim|jeans/.test(value)) return '#6386a4';
  if (/blue|biru/.test(value)) return '#426b91';
  if (/white|putih|ivory|cream|krem/.test(value)) return '#f5f1e8';
  if (/black|hitam/.test(value)) return '#262a2e';
  if (/gray|grey|abu/.test(value)) return '#8c9298';
  if (/red|merah|maroon/.test(value)) return '#a94a50';
  if (/pink|merah muda/.test(value)) return '#d38b9b';
  if (/brown|coklat|khaki|tan|mocha/.test(value)) return '#94745f';
  if (/green|hijau|olive/.test(value)) return '#71816b';
  return '#8292a1';
}
