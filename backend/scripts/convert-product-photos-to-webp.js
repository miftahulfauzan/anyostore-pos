#!/usr/bin/env node
// Konversi massal foto produk lama (.jpg/.jpeg/.png) menjadi WebP (maks 1200px).
// Aman untuk shared path antar cabang (update semua baris product_photos yang
// mereferensikan path lama sebelum menghapus file lama).
//
// Jalankan di dalam container backend:
//   node scripts/convert-product-photos-to-webp.js           # dry-run (audit saja)
//   node scripts/convert-product-photos-to-webp.js --apply   # eksekusi konversi

const crypto = require('crypto');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const db = require('../src/db');
const { decodeMediaFromStorage, encodeMediaForStorage, removeMedia } = require('../src/media-storage');

const execFileAsync = promisify(execFile);
const CONVERTIBLE_EXT = /\.(jpe?g|png)$/i;

async function convertBufferToWebp(inputBuffer, ext) {
  const id = crypto.randomUUID();
  const tmpIn = path.join(os.tmpdir(), `anyowebp-in-${id}${ext}`);
  const tmpOut = path.join(os.tmpdir(), `anyowebp-out-${id}.webp`);
  try {
    await fs.promises.writeFile(tmpIn, inputBuffer);
    await execFileAsync(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel', 'error',
        '-i', tmpIn,
        '-vf', "scale='min(1600,iw)':-2:flags=lanczos",
        '-vframes', '1',
        '-c:v', 'libwebp',
        '-preset', 'picture',
        '-compression_level', '6',
        '-quality', '90',
        '-y', tmpOut,
      ],
      { timeout: 15000 }
    );
    return await fs.promises.readFile(tmpOut);
  } finally {
    await fs.promises.unlink(tmpIn).catch(() => {});
    await fs.promises.unlink(tmpOut).catch(() => {});
  }
}

async function readSourceBuffer(publicPath, useDb) {
  const relPath = publicPath.slice('/uploads/'.length);
  if (useDb) {
    const [rows] = await db.execute('SELECT content_type, data FROM media_files WHERE `key` = ? LIMIT 1', [relPath]);
    if (!rows[0]) return null;
    return decodeMediaFromStorage(rows[0]).data;
  }
  const diskPath = path.resolve(process.cwd(), publicPath.replace(/^\/+/, ''));
  const uploadsRoot = path.resolve(process.cwd(), 'uploads');
  if (!diskPath.startsWith(uploadsRoot + path.sep)) return null;
  try {
    return await fs.promises.readFile(diskPath);
  } catch {
    return null;
  }
}

async function saveWebpTarget(oldPublicPath, webpBuffer, useDb) {
  const newPublicPath = oldPublicPath.replace(CONVERTIBLE_EXT, '.webp');
  const newFilename = path.basename(newPublicPath);
  const newRelKey = newPublicPath.slice('/uploads/'.length);

  if (useDb) {
    const stored = encodeMediaForStorage({ mimetype: 'image/webp', buffer: webpBuffer });
    await db.execute(
      `INSERT INTO media_files (\`key\`, content_type, data)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE content_type = VALUES(content_type), data = VALUES(data)`,
      [newRelKey, stored.contentType, stored.data]
    );
  } else {
    const diskPath = path.resolve(process.cwd(), newPublicPath.replace(/^\/+/, ''));
    const uploadsRoot = path.resolve(process.cwd(), 'uploads');
    if (!diskPath.startsWith(uploadsRoot + path.sep)) {
      throw new Error(`Path tujuan tidak valid: ${newPublicPath}`);
    }
    await fs.promises.mkdir(path.dirname(diskPath), { recursive: true });
    await fs.promises.writeFile(diskPath, webpBuffer);
  }

  return { newPublicPath, newFilename };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const useDb = process.env.MEDIA_STORAGE === 'database';

  const [rows] = await db.execute(
    `SELECT DISTINCT path
       FROM product_photos
      WHERE media_type = 'image'
        AND path LIKE '/uploads/%'
      ORDER BY path ASC`
  );

  const targets = rows.map((r) => r.path).filter((p) => CONVERTIBLE_EXT.test(p));
  console.log(`Mode penyimpanan: ${useDb ? 'database (media_files)' : 'disk (uploads/)'}`);
  console.log(`Total distinct foto produk: ${rows.length}`);
  console.log(`Foto non-WebP (.jpg/.jpeg/.png) yang akan dikonversi: ${targets.length}`);

  if (!apply) {
    console.log('\nDry-run selesai. Jalankan dengan --apply untuk mengonversi.');
    return;
  }

  let converted = 0;
  let skipped = 0;
  let failed = 0;
  let bytesBefore = 0;
  let bytesAfter = 0;

  for (const oldPath of targets) {
    try {
      const source = await readSourceBuffer(oldPath, useDb);
      if (!source || !source.length) {
        console.warn(`SKIP (file tidak ditemukan): ${oldPath}`);
        skipped += 1;
        continue;
      }

      const ext = path.extname(oldPath).toLowerCase() || '.jpg';
      const webpBuffer = await convertBufferToWebp(source, ext);
      if (!webpBuffer || !webpBuffer.length) {
        console.warn(`SKIP (hasil konversi kosong): ${oldPath}`);
        skipped += 1;
        continue;
      }

      const { newPublicPath, newFilename } = await saveWebpTarget(oldPath, webpBuffer, useDb);
      await db.execute('UPDATE product_photos SET path = ?, filename = ? WHERE path = ?', [newPublicPath, newFilename, oldPath]);
      if (newPublicPath !== oldPath) {
        await removeMedia(oldPath).catch(() => {});
      }

      bytesBefore += source.length;
      bytesAfter += webpBuffer.length;
      converted += 1;
      if (converted % 25 === 0 || converted === targets.length) {
        console.log(`Progres: ${converted}/${targets.length} foto dikonversi...`);
      }
    } catch (err) {
      failed += 1;
      console.error(`GAGAL ${oldPath}: ${err.message}`);
    }
  }

  const savedMb = ((bytesBefore - bytesAfter) / (1024 * 1024)).toFixed(2);
  console.log('\nRingkasan konversi:');
  console.log(`- Berhasil : ${converted}`);
  console.log(`- Dilewati : ${skipped}`);
  console.log(`- Gagal    : ${failed}`);
  console.log(`- Ukuran   : ${(bytesBefore / (1024 * 1024)).toFixed(2)} MB -> ${(bytesAfter / (1024 * 1024)).toFixed(2)} MB (hemat ${savedMb} MB)`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => db.end().catch(() => {}));
