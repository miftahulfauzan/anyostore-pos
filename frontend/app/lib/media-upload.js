const MAX_DATA_UPLOAD_SIZE = 3 * 1024 * 1024;
const AUTO_WEBP_COMPRESS_BYTES = 200 * 1024;
const MAX_COMPRESS_DIMENSION = 1200;
export const MAX_PRODUCT_VIDEO_SIZE = 512 * 1024 * 1024;

function effectiveMimeType(file) {
  const mimetype = String(file?.type || '').toLowerCase();
  if ((!mimetype || mimetype === 'application/octet-stream') && /\.mov$/i.test(file?.name || '')) return 'video/quicktime';
  return mimetype;
}

export function isVideoFile(file) {
  return effectiveMimeType(file).startsWith('video/');
}

export function validateDataUpload(file, allowedTypes) {
  if (!file) return 'Pilih file terlebih dahulu.';
  const mimetype = effectiveMimeType(file);
  if (!allowedTypes.includes(mimetype)) return 'Jenis file tidak didukung.';
  if (mimetype.startsWith('video/') && file.size > MAX_PRODUCT_VIDEO_SIZE) return 'Ukuran video maksimal 512 MB.';
  return '';
}

export function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('File tidak dapat dibaca. Silakan pilih ulang.'));
    reader.readAsDataURL(file);
  });
}

// Kompres & konversi gambar ke WebP (fallback JPEG) dengan dimensi maks 1200px.
// Gambar WebP kecil (< 200 KB) dikembalikan apa adanya.
export function compressImage(file, { maxBytes = MAX_DATA_UPLOAD_SIZE, maxDimension = MAX_COMPRESS_DIMENSION } = {}) {
  if (!file || !file.type.startsWith('image/')) return Promise.resolve(file);
  if (file.type === 'image/webp' && file.size <= AUTO_WEBP_COMPRESS_BYTES) return Promise.resolve(file);

  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      try {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Browser tidak mendukung kompresi gambar'));
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const formatResult = (dataUrl, type, bytes) => {
          const ext = type === 'image/webp' ? '.webp' : '.jpg';
          const baseName = (file.name || 'image').replace(/\.(jpe?g|png|webp)$/i, '');
          return { dataUrl, bytes, name: `${baseName}${ext}`, type };
        };

        // Prioritaskan WebP; fallback ke JPEG hanya jika browser tidak bisa encode WebP atau hasil melebihi batas.
        const tryFormats = ['image/webp', 'image/jpeg'];
        const attempts = [];
        let quality = 0.82;
        for (let i = 0; i < 6; i++) {
          for (const type of tryFormats) {
            try {
              const dataUrl = canvas.toDataURL(type, quality);
              if (!dataUrl.startsWith(`data:${type};`)) continue;
              const bytes = Math.round((dataUrl.length - `data:${type};base64,`.length) * 3 / 4);
              if (bytes <= maxBytes) {
                return resolve(formatResult(dataUrl, type, bytes));
              }
              attempts.push({ type, quality, bytes, dataUrl });
            } catch { /* format tidak didukung → coba berikutnya */ }
          }
          quality -= 0.12;
        }
        // Jika semua percobaan masih terlalu besar, ambil yang paling kecil.
        if (attempts.length) {
          const best = attempts.sort((a, b) => a.bytes - b.bytes)[0];
          return resolve(formatResult(best.dataUrl, best.type, best.bytes));
        }
        reject(new Error('Gambar tidak dapat dikompres. Silakan pilih gambar lain.'));
      } catch (e) { reject(e); }
    };
    img.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('Gambar tidak dapat dibaca.')); };
    img.src = objectUrl;
  });
}

// Upload media. Gambar otomatis dikonversi ke WebP dan dikompres sebelum dikirim.
export async function uploadMediaData(url, file, videoOptions) {
  if (isVideoFile(file)) {
    const videoUrl = url.replace(/\/media-data(?=\?|$)/, '/video');
    if (videoUrl === url) throw new Error('Endpoint video produk tidak valid');
    return uploadProductVideo(videoUrl, file, videoOptions);
  }
  let dataUrl;
  let contentType = file.type;
  let filename = file.name;
  const shouldCompress = file.type.startsWith('image/') && (file.type !== 'image/webp' || file.size > AUTO_WEBP_COMPRESS_BYTES);
  if (shouldCompress) {
    const compressed = await compressImage(file);
    if (compressed.dataUrl && (file.size > MAX_DATA_UPLOAD_SIZE || compressed.bytes < file.size)) {
      dataUrl = compressed.dataUrl;
      contentType = compressed.type || 'image/webp';
      filename = compressed.name || filename;
    } else {
      dataUrl = await fileToDataUrl(file);
    }
  } else {
    dataUrl = await fileToDataUrl(file);
  }
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json'},
    body: JSON.stringify({ filename, content_type: contentType, data_url: dataUrl }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || 'Media gagal diunggah');
  return body;
}

export function uploadProductVideo(url, file, { onProgress, onProcessing } = {}) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const formData = new FormData();
    formData.append('video', file, file.name);
    request.open('POST', url);
    request.withCredentials = true;
    request.upload.addEventListener('progress', (event) => {
      const total = event.lengthComputable && event.total > 0 ? event.total : file.size;
      const percent = total > 0 ? Math.round((event.loaded / total) * 100) : 0;
      onProgress?.(Math.max(0, Math.min(99, percent)));
    });
    request.upload.addEventListener('load', () => onProcessing?.());
    request.addEventListener('load', () => {
      let body = {};
      try { body = JSON.parse(request.responseText || '{}'); } catch { body = {}; }
      if (request.status < 200 || request.status >= 300) {
        reject(new Error(body.message || 'Video gagal diunggah atau dikompres'));
        return;
      }
      resolve(body);
    });
    request.addEventListener('error', () => reject(new Error('Koneksi terputus saat mengunggah video')));
    request.addEventListener('abort', () => reject(new Error('Unggahan video dibatalkan')));
    request.send(formData);
  });
}

export { MAX_DATA_UPLOAD_SIZE };
