const colorCache = new Map();

function extractColor(image) {
  const size = 36;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;

  // Match the square crop used by catalog images before sampling pixels.
  const scale = Math.max(size / image.naturalWidth, size / image.naturalHeight);
  const sourceWidth = size / scale;
  const sourceHeight = size / scale;
  const sourceX = (image.naturalWidth - sourceWidth) / 2;
  const sourceY = (image.naturalHeight - sourceHeight) / 2;
  context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, size, size);

  let pixels;
  try {
    pixels = context.getImageData(0, 0, size, size).data;
  } catch {
    return null;
  }

  const cornerSamples = [];
  for (const [startX, startY] of [[1, 1], [size - 5, 1], [1, size - 5], [size - 5, size - 5]]) {
    let red = 0;
    let green = 0;
    let blue = 0;
    let count = 0;
    for (let y = startY; y < startY + 4; y += 1) {
      for (let x = startX; x < startX + 4; x += 1) {
        const offset = (y * size + x) * 4;
        if (pixels[offset + 3] < 160) continue;
        red += pixels[offset];
        green += pixels[offset + 1];
        blue += pixels[offset + 2];
        count += 1;
      }
    }
    if (count) cornerSamples.push([red / count, green / count, blue / count]);
  }
  let background = null;
  if (cornerSamples.length === 4) {
    const average = [0, 0, 0].map((_, channel) => cornerSamples.reduce((sum, sample) => sum + sample[channel], 0) / cornerSamples.length);
    const farthestCorner = Math.max(...cornerSamples.map((sample) => Math.hypot(sample[0] - average[0], sample[1] - average[1], sample[2] - average[2])));
    if (farthestCorner < 72) background = average;
  }

  const buckets = new Map();
  for (let y = 2; y < size - 2; y += 1) {
    for (let x = 2; x < size - 2; x += 1) {
      const offset = (y * size + x) * 4;
      const red = pixels[offset];
      const green = pixels[offset + 1];
      const blue = pixels[offset + 2];
      const alpha = pixels[offset + 3];
      if (alpha < 160) continue;

      const high = Math.max(red, green, blue);
      const low = Math.min(red, green, blue);
      const saturation = high ? (high - low) / high : 0;
      const brightness = (red * 299 + green * 587 + blue * 114) / 1000;

      if (background && Math.hypot(red - background[0], green - background[1], blue - background[2]) < 34) continue;
      // If the corners are too different to identify a background, still skip
      // near-white neutrals, which are the most common catalog backdrop.
      if (!background && brightness > 235 && saturation < 0.11) continue;

      const key = `${red >> 4},${green >> 4},${blue >> 4}`;
      const bucket = buckets.get(key) || { count: 0, red: 0, green: 0, blue: 0 };
      bucket.count += 1;
      bucket.red += red;
      bucket.green += green;
      bucket.blue += blue;
      buckets.set(key, bucket);
    }
  }

  let dominant = null;
  for (const bucket of buckets.values()) {
    if (!dominant || bucket.count > dominant.count) dominant = bucket;
  }
  if (!dominant) return null;

  const red = Math.round(dominant.red / dominant.count);
  const green = Math.round(dominant.green / dominant.count);
  const blue = Math.round(dominant.blue / dominant.count);
  return `rgb(${red} ${green} ${blue})`;
}

function loadAndExtract(source) {
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      try { resolve(extractColor(image)); } catch { resolve(null); }
    };
    image.onerror = () => resolve(null);
    image.src = source;
  });
}

export function dominantImageColor(source) {
  if (!source || typeof window === 'undefined') return Promise.resolve(null);
  if (!colorCache.has(source)) colorCache.set(source, loadAndExtract(source));
  return colorCache.get(source);
}
