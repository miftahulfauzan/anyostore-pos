const crypto = require('crypto');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const multer = require('multer');
const db = require('./db');

const execFileAsync = promisify(execFile);
const CONVERTIBLE_UPLOAD_MIMES = new Set(['image/jpeg', 'image/png']);

const useDatabase = () => process.env.MEDIA_STORAGE === 'database';
const useMemoryStorage = () => useDatabase();
// Ekstensi di disk SELALU diturunkan dari tipe media yang divalidasi, bukan dari
// nama kiriman klien. Tanpa ini, file valid berisi HTML bisa tersimpan sebagai
// *.html dan disajikan express.static sebagai text/html (stored XSS).
const SAFE_EXTENSIONS = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
};
const extensionForMime = (mimetype) => SAFE_EXTENSIONS[normalizeMimeType(mimetype)] || '';
const makeFilename = (file) => `${Date.now()}-${crypto.randomUUID()}${extensionForMime(file.mimetype)}`;

function normalizeMimeType(mimetype) {
  return String(mimetype || '').toLowerCase() === 'image/jpg' ? 'image/jpeg' : String(mimetype || '').toLowerCase();
}

function normalizeUploadedMimeType(file) {
  let mimetype = normalizeMimeType(file?.mimetype);
  if ((!mimetype || mimetype === 'application/octet-stream') && path.extname(file?.originalname || '').toLowerCase() === '.mov') {
    mimetype = 'video/quicktime';
  }
  if (file) file.mimetype = mimetype;
  return mimetype;
}

function matchesSignature(buffer, mimetype) {
  mimetype = normalizeMimeType(mimetype);
  if (mimetype === 'image/jpeg') return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  if (mimetype === 'image/png') return buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (mimetype === 'image/webp') return buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  if (mimetype === 'video/mp4' || mimetype === 'video/quicktime') return buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp';
  if (mimetype === 'video/webm') return buffer.length >= 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
  return false;
}

function detectMimeType(buffer) {
  for (const mimetype of ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']) {
    if (matchesSignature(buffer, mimetype)) return mimetype;
  }
  return null;
}


function decodeDataUpload(payload, { fileSize, mimeTypes }) {
  const dataUrl = String(payload?.data_url || '');
  const match = dataUrl.match(/^data:([^;,]+);base64,([a-z0-9+/=\r\n]+)$/i);
  if (!match) throw Object.assign(new Error('Data media tidak valid'), { status: 400 });
  const buffer = Buffer.from(match[2].replace(/\s/g, ''), 'base64');
  if (!buffer.length || buffer.length > fileSize) throw Object.assign(new Error(`Ukuran media maksimal ${Math.floor(fileSize / 1024 / 1024)} MB`), { status: 400 });
  const declaredMimetype = normalizeMimeType(match[1]);
  const detectedMimetype = declaredMimetype === 'video/quicktime' && matchesSignature(buffer, declaredMimetype)
    ? declaredMimetype
    : detectMimeType(buffer);
  const allowedMimeTypes = new Set(mimeTypes.map(normalizeMimeType));
  if (!detectedMimetype || !allowedMimeTypes.has(detectedMimetype)) {
    throw Object.assign(new Error('Isi file tidak sesuai dengan format media'), { status: 400 });
  }
  const suppliedName = path.basename(String(payload?.filename || 'media'));
  // Buang ekstensi kiriman klien; pakai ekstensi dari tipe yang terdeteksi.
  const baseName = suppliedName.replace(/\.[^.]*$/, '') || 'media';
  const originalname = `${baseName}${extensionForMime(detectedMimetype)}`;
  return { buffer, mimetype: detectedMimetype, originalname };
}

function encodeMediaForStorage(file) {
  return { contentType: `${file.mimetype};base64`, data: file.buffer.toString('base64') };
}

function decodeMediaFromStorage(entry) {
  const encoded = String(entry.content_type || '').endsWith(';base64');
  return {
    contentType: encoded ? entry.content_type.slice(0, -';base64'.length) : entry.content_type,
    data: encoded ? Buffer.from(Buffer.isBuffer(entry.data) ? entry.data.toString('ascii') : String(entry.data), 'base64') : entry.data,
  };
}

function createMediaUpload(folder, { fileSize, mimeTypes }) {
  let storage;
  if (useMemoryStorage()) {
    storage = multer.memoryStorage();
  } else {
    const directory = path.join(process.cwd(), 'uploads', folder);
    fs.mkdirSync(directory, { recursive: true });
    storage = multer.diskStorage({
      destination: (_req, _file, callback) => callback(null, directory),
      filename: (_req, file, callback) => callback(null, makeFilename(file)),
    });
  }

  return multer({
    storage,
    limits: { fileSize },
    fileFilter: (_req, file, callback) => callback(null, mimeTypes.includes(normalizeUploadedMimeType(file))),
  });
}

async function optimizeImageUploadToWebp(file, folder) {
  const mime = normalizeMimeType(file?.mimetype);
  if (!CONVERTIBLE_UPLOAD_MIMES.has(mime)) return;

  const id = crypto.randomUUID();
  const ext = extensionForMime(mime) || '.jpg';
  const tempIn = file.path ? null : path.join(os.tmpdir(), `anyoupload-in-${id}${ext}`);
  const tempOut = path.join(os.tmpdir(), `anyoupload-out-${id}.webp`);

  try {
    const inputPath = file.path || tempIn;
    if (tempIn) {
      if (!file.buffer?.length) return;
      await fs.promises.writeFile(tempIn, file.buffer);
    }

    await execFileAsync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel', 'error',
        '-i', inputPath,
        '-vf', "scale='min(1600,iw)':-2:flags=lanczos",
        '-vframes', '1',
        '-c:v', 'libwebp',
        '-preset', 'picture',
        '-compression_level', '6',
        '-quality', '90',
        '-y', tempOut,
      ],
      { timeout: 10000 }
    );

    const webpBuffer = await fs.promises.readFile(tempOut);
    if (!webpBuffer.length) return;

    file.mimetype = 'image/webp';
    if (file.path && !useDatabase()) {
      const oldDiskPath = file.path;
      const directory = path.join(process.cwd(), 'uploads', folder);
      await fs.promises.mkdir(directory, { recursive: true });
      file.filename = makeFilename(file);
      file.path = path.join(directory, file.filename);
      await fs.promises.writeFile(file.path, webpBuffer);
      if (oldDiskPath !== file.path) {
        await fs.promises.unlink(oldDiskPath).catch(() => {});
      }
    } else {
      file.buffer = webpBuffer;
      file.filename = undefined;
    }
  } catch {
    // Fallback aman: jika ffmpeg tidak tersedia atau gagal, simpan file asli.
  } finally {
    if (tempIn) await fs.promises.unlink(tempIn).catch(() => {});
    await fs.promises.unlink(tempOut).catch(() => {});
  }
}

async function persistUploadedFile(file, folder) {
  if (!file) return null;
  await optimizeImageUploadToWebp(file, folder);
  if (!useDatabase()) {
    if (!file.filename) {
      const directory = path.join(process.cwd(), 'uploads', folder);
      await fs.promises.mkdir(directory, { recursive: true });
      file.filename = makeFilename(file);
      file.path = path.join(directory, file.filename);
      await fs.promises.writeFile(file.path, file.buffer);
    }
    return `/uploads/${folder}/${file.filename}`;
  }

  const filename = makeFilename(file);
  const key = `${folder}/${filename}`;
  // TiDB's serverless connection path can coerce raw non-ASCII Buffer bytes to
  // UTF-8. Persist Base64 ASCII and decode it when serving to preserve bytes.
  const stored = encodeMediaForStorage(file);
  await db.execute(
    `INSERT INTO media_files (\`key\`, content_type, data)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE content_type = VALUES(content_type), data = VALUES(data)`,
    [key, stored.contentType, stored.data]
  );
  file.filename = filename;
  file.storageKey = key;
  return `/uploads/${key}`;
}

async function persistUploadedPath(filePath, folder, mimetype) {
  const normalizedType = normalizeMimeType(mimetype);
  const extension = extensionForMime(normalizedType);
  if (!extension) throw Object.assign(new Error('Format media tidak didukung'), { status: 400 });
  const file = { mimetype: normalizedType, originalname: 'video' + extension };
  if (useDatabase()) {
    const stats = await fs.promises.stat(filePath);
    const [limits] = await db.execute('SELECT @@max_allowed_packet AS max_allowed_packet');
    const maxPacket = Number(limits[0]?.max_allowed_packet || 0);
    const base64Bytes = 4 * Math.ceil(stats.size / 3);
    if (maxPacket > 0 && base64Bytes > maxPacket * 0.75) {
      throw Object.assign(new Error('Hasil kompresi terlalu besar untuk penyimpanan media saat ini'), { status: 413 });
    }
    file.buffer = await fs.promises.readFile(filePath);
    return persistUploadedFile(file, folder);
  }

  const directory = path.join(process.cwd(), 'uploads', folder);
  await fs.promises.mkdir(directory, { recursive: true });
  const filename = makeFilename(file);
  const destination = path.join(directory, filename);
  await fs.promises.copyFile(filePath, destination, fs.constants.COPYFILE_EXCL);
  return '/uploads/' + folder + '/' + filename;
}

async function removeMedia(publicPath) {
  if (!publicPath?.startsWith('/uploads/')) return;
  if (publicPath.includes('..')) return;
  await require('./media-thumbnail').removeThumbnails(publicPath).catch(() => {});
  if (useDatabase()) {
    await db.execute('DELETE FROM media_files WHERE `key` = ?', [publicPath.slice('/uploads/'.length)]);
    return;
  }
  const uploadsRoot = path.resolve(process.cwd(), 'uploads');
  const targetPath = path.resolve(process.cwd(), publicPath.replace(/^\/+/, ''));
  if (!targetPath.startsWith(uploadsRoot + path.sep)) return;
  await fs.promises.unlink(targetPath).catch(() => {});
}

async function discardUploadedFile(file) {
  if (!file || useMemoryStorage() || !file.path) return;
  await fs.promises.unlink(file.path).catch(() => {});
}

async function readFileHeader(file, length) {
  if (file.buffer) return file.buffer.subarray(0, length);
  if (!file.path) return Buffer.alloc(0);
  const handle = await fs.promises.open(file.path, 'r');
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

// Validasi magic bytes untuk upload multipart (upload.single/array).
// Jalur data-url (decodeDataUpload) sudah memvalidasi; jalur ini menutup
// celah file dengan mimetype palsu.
async function assertValidUpload(file) {
  if (!file) return;
  const header = await readFileHeader(file, 512);
  if (!matchesSignature(header, file.mimetype)) {
    await discardUploadedFile(file);
    throw Object.assign(new Error('Isi file tidak sesuai dengan format media'), { status: 400 });
  }
}

// Copy an existing media file to a brand-new path so callers (e.g. branch
// clone) get an independent copy instead of sharing the source file.
async function copyMediaFile(srcPublicPath, folder) {
  if (!srcPublicPath?.startsWith('/uploads/')) return srcPublicPath;
  let buffer;
  let mimetype = 'application/octet-stream';
  if (useDatabase()) {
    const key = srcPublicPath.slice('/uploads/'.length);
    const [rows] = await db.execute('SELECT content_type, data FROM media_files WHERE `key` = ? LIMIT 1', [key]);
    if (!rows[0]) return srcPublicPath;
    const media = decodeMediaFromStorage(rows[0]);
    buffer = media.data;
    mimetype = media.contentType || 'application/octet-stream';
  } else {
    const src = path.join(process.cwd(), srcPublicPath.replace(/^\/+/, ''));
    try { buffer = await fs.promises.readFile(src); } catch { return srcPublicPath; }
    const ext = path.extname(src).toLowerCase();
    const map = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime' };
    mimetype = map[ext] || 'application/octet-stream';
  }
  const ext = path.extname(srcPublicPath).toLowerCase();
  const fakeFile = { buffer, mimetype, originalname: `copy${ext}` };
  return persistUploadedFile(fakeFile, folder);
}

async function serveBlob(req, res, next) {
  if (!useDatabase()) return next();
  try {
    const key = decodeURIComponent(req.path.replace(/^\/+/, ''));
    const [rows] = await db.execute('SELECT content_type, data FROM media_files WHERE `key` = ? LIMIT 1', [key]);
    const entry = rows[0];
    if (!entry) return res.status(404).end();
    const media = decodeMediaFromStorage(entry);
    res.set({
      'Content-Type': media.contentType || 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000, immutable',
    });
    return res.send(media.data);
  } catch (error) {
    return next(error);
  }
}

module.exports = { assertValidUpload, createMediaUpload, decodeDataUpload, decodeMediaFromStorage, discardUploadedFile, encodeMediaForStorage, normalizeUploadedMimeType, persistUploadedFile, persistUploadedPath, removeMedia, serveBlob, copyMediaFile };
