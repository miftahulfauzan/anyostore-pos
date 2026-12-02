export const catalogApi = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

export function catalogPhotoSrc(path) {
  if (!path || /^https?:\/\//i.test(path)) return path;
  return `${catalogApi.replace(/\/api\/?$/, '')}/${path.replace(/^\/+/, '')}`;
}

export function photoStyle(transform, base) {
  const values = String(transform || '').split(',').map(Number);
  const [scale, x, y] = values;
  const style = { objectFit: 'cover', objectPosition: 'center', ...base };
  if (values.length === 3 && Number.isFinite(scale) && (scale !== 1 || x || y)) {
    style.transform = `translate(${x || 0}%, ${y || 0}%) scale(${scale})`;
  }
  return style;
}
