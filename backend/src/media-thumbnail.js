const crypto = require('crypto');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const db = require('./db');
const { decodeMediaFromStorage } = require('./media-storage');

const execFileAsync = promisify(execFile);
const ALLOWED_WIDTHS = new Set([240, 480, 800]);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const pendingJobs = new Map();

function sanitizeRelPath(reqPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(String(reqPath || '').replace(/^\/+/, ''));
  } catch {
    return null;
  }
  if (!decoded || decoded.includes('\0') || decoded.includes('..') || decoded.startsWith('_thumbs/')) return null;
  const normalized = path.posix.normalize(decoded).replace(/^\/+/, '');
  if (!normalized || normalized.startsWith('..') || normalized.startsWith('_thumbs/')) return null;
  const ext = path.extname(normalized).toLowerCase();
  if (!IMAGE_EXTS.has(ext)) return null;
  return normalized;
}

function resolveThumbPath(relPath, width) {
  const thumbsRoot = path.resolve(process.cwd(), 'uploads', '_thumbs', String(width));
  const target = path.resolve(thumbsRoot, `${relPath}.webp`);
  if (!target.startsWith(thumbsRoot + path.sep)) return null;
  return target;
}

async function fileExists(filePath) {
  try {
    await fs.promises.access(filePath, fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
}

async function generateWebpThumb(relPath, width, thumbPath) {
  const useDb = process.env.MEDIA_STORAGE === 'database';
  let sourcePath = null;
  let tempSource = null;

  try {
    if (useDb) {
      const [rows] = await db.execute('SELECT content_type, data FROM media_files WHERE `key` = ? LIMIT 1', [relPath]);
      if (!rows[0]) return false;
      const media = decodeMediaFromStorage(rows[0]);
      tempSource = path.join(os.tmpdir(), `anyothumb-src-${crypto.randomUUID()}${path.extname(relPath)}`);
      await fs.promises.writeFile(tempSource, media.data);
      sourcePath = tempSource;
    } else {
      const uploadsRoot = path.resolve(process.cwd(), 'uploads');
      const candidate = path.resolve(uploadsRoot, relPath);
      if (!candidate.startsWith(uploadsRoot + path.sep)) return false;
      if (!(await fileExists(candidate))) return false;
      sourcePath = candidate;
    }

    await fs.promises.mkdir(path.dirname(thumbPath), { recursive: true });
    const tempOut = `${thumbPath}.${crypto.randomUUID()}.tmp.webp`;
    try {
      await execFileAsync(
        'ffmpeg',
        [
          '-hide_banner',
          '-loglevel', 'error',
          '-i', sourcePath,
          '-vf', `scale='min(${width},iw)':-2:flags=lanczos`,
          '-vframes', '1',
          '-c:v', 'libwebp',
          '-preset', 'picture',
          '-compression_level', '6',
          '-quality', '88',
          '-y', tempOut,
        ],
        { timeout: 10000 }
      );
      await fs.promises.rename(tempOut, thumbPath);
      return true;
    } catch {
      await fs.promises.unlink(tempOut).catch(() => {});
      return false;
    }
  } finally {
    if (tempSource) {
      await fs.promises.unlink(tempSource).catch(() => {});
    }
  }
}

async function ensureThumbnail(relPath, width) {
  const thumbPath = resolveThumbPath(relPath, width);
  if (!thumbPath) return null;
  if (await fileExists(thumbPath)) return thumbPath;

  const jobKey = `${width}:${relPath}`;
  if (!pendingJobs.has(jobKey)) {
    const job = generateWebpThumb(relPath, width, thumbPath)
      .catch(() => false)
      .finally(() => pendingJobs.delete(jobKey));
    pendingJobs.set(jobKey, job);
  }
  const ok = await pendingJobs.get(jobKey);
  return ok ? thumbPath : null;
}

async function serveThumbnail(req, res, next) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const width = Number(req.query?.w);
  if (!ALLOWED_WIDTHS.has(width)) return next();

  const relPath = sanitizeRelPath(req.path);
  if (!relPath) return next();

  try {
    const thumbPath = await ensureThumbnail(relPath, width);
    if (!thumbPath) return next();

    res.set({
      'Content-Type': 'image/webp',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') return res.status(200).end();
    return res.sendFile(thumbPath);
  } catch {
    return next();
  }
}

async function removeThumbnails(publicPath) {
  if (!publicPath?.startsWith('/uploads/')) return;
  const relPath = sanitizeRelPath(publicPath.slice('/uploads/'.length));
  if (!relPath) return;
  await Promise.all(
    [...ALLOWED_WIDTHS].map((width) => {
      const thumbPath = resolveThumbPath(relPath, width);
      return thumbPath ? fs.promises.unlink(thumbPath).catch(() => {}) : Promise.resolve();
    })
  );
}

module.exports = { serveThumbnail, removeThumbnails, ALLOWED_WIDTHS };
