const { spawn } = require('child_process');
const fs = require('fs');

const PROBE_TIMEOUT_MS = 30_000;
const TRANSCODE_TIMEOUT_MS = 20 * 60_000;
const MAX_DIMENSION = 1920;
const SOFT_TARGET_BYTES = 20 * 1024 * 1024;

function run(command, args, timeoutMs, outputLimit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let settled = false;
    let forcedError = null;
    const timer = setTimeout(() => {
      forcedError = Object.assign(new Error('Video terlalu lama diproses'), { status: 408 });
      child.kill('SIGKILL');
    }, timeoutMs);

    function finish(error, result) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(result);
    }

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
      if (stdout.length > outputLimit) {
        forcedError = Object.assign(new Error('Metadata video terlalu besar'), { status: 400 });
        child.kill('SIGKILL');
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-8_000);
    });
    child.once('error', (error) => {
      finish(Object.assign(new Error('Kompresi video tidak tersedia di server'), { status: 503, cause: error }));
    });
    child.once('close', (code) => {
      if (settled) return;
      if (forcedError) {
        finish(forcedError);
        return;
      }
      if (code !== 0) {
        finish(Object.assign(new Error('Video tidak valid atau gagal dikompres'), { status: 422, detail: stderr }));
        return;
      }
      finish(null, stdout);
    });
  });
}

async function probeVideo(filePath) {
  const output = await run('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration:stream=codec_type,width,height',
    '-of', 'json',
    filePath,
  ], PROBE_TIMEOUT_MS);
  let data;
  try {
    data = JSON.parse(output);
  } catch {
    throw Object.assign(new Error('Metadata video tidak dapat dibaca'), { status: 422 });
  }
  const video = data.streams?.find((stream) => stream.codec_type === 'video');
  const duration = Number(data.format?.duration);
  if (!video || !Number.isFinite(duration) || duration <= 0) {
    throw Object.assign(new Error('File tidak berisi video yang dapat diproses'), { status: 422 });
  }
  return { duration, width: Number(video.width), height: Number(video.height) };
}

async function transcodeProductVideo(inputPath, outputPath, { forceTranscode = false } = {}) {
  await probeVideo(inputPath);
  const inputStats = await fs.promises.stat(inputPath);
  if (inputStats.size <= SOFT_TARGET_BYTES && !forceTranscode) {
    return { path: inputPath, size: inputStats.size, useOriginal: true };
  }
  await run('ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
    '-i', inputPath,
    '-map', '0:v:0',
    '-map', '0:a?',
    '-map_metadata', '-1',
    '-map_chapters', '-1',
    '-vf', 'scale=w=min(' + MAX_DIMENSION + '\\,iw):h=min(' + MAX_DIMENSION + '\\,ih):force_original_aspect_ratio=decrease:force_divisible_by=2',
    '-c:v', 'libx264',
    '-preset', 'medium',
    '-crf', '22',
    '-pix_fmt', 'yuv420p',
    '-c:a', 'aac',
    '-b:a', '128k',
    '-movflags', '+faststart',
    '-f', 'mp4',
    outputPath,
  ], TRANSCODE_TIMEOUT_MS);

  const stats = await fs.promises.stat(outputPath).catch(() => null);
  if (!stats?.isFile() || stats.size <= 0) {
    throw Object.assign(new Error('Hasil kompresi video kosong'), { status: 422 });
  }
  if (stats.size >= inputStats.size) {
    return { path: inputPath, size: inputStats.size, useOriginal: true };
  }
  await probeVideo(outputPath);
  return { path: outputPath, originalSize: inputStats.size, size: stats.size, useOriginal: false };
}

module.exports = { transcodeProductVideo };
