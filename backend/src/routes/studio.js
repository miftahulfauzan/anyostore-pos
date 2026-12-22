const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const db = require('../db');

const router = express.Router();

const SETTING_KEY = 'anyo_studio_store';
const COOKIE_NAME = 'studio_session';
const DEFAULT_SANDBOX_KEY = 'sbawcyrxisyregpuu7';
const DEFAULT_SANDBOX_SECRET = 'PlHYxA6kbbwEiXvDsl4VcBaH1LF1OzzC';

const videoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = ['video/mp4', 'video/quicktime', 'video/webm'].includes(file.mimetype);
    cb(ok ? null : Object.assign(new Error('Format video harus MP4, MOV, atau WebM'), { status: 400 }), ok);
  },
});

function secret() {
  return process.env.JWT_SECRET || 'anyo-studio-dev-secret-change-me';
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return hash.length === candidate.length && crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(candidate));
}

function signToken(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token, maxAgeMs = 7 * 86400_000) {
  const [encoded, sig] = String(token || '').split('.');
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', secret()).update(encoded).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (Date.now() - Number(data.ts || 0) > maxAgeMs) return null;
    return data;
  } catch {
    return null;
  }
}

function setSessionCookie(res, userId) {
  const token = signToken({ userId, ts: Date.now() });
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: 7 * 86400_000,
    path: '/',
  });
}

function clearSessionCookie(res) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

async function loadStore() {
  const [rows] = await db.execute(
    'SELECT `value` FROM store_settings WHERE branch_id = 1 AND `key` = ? LIMIT 1',
    [SETTING_KEY]
  );
  let data = { users: {} };
  try {
    if (rows[0]?.value) {
      const parsed = JSON.parse(rows[0].value);
      if (parsed && typeof parsed.users === 'object') data = parsed;
    }
  } catch {
    data = { users: {} };
  }
  return data;
}

async function saveStore(data) {
  await db.execute(
    'INSERT INTO store_settings (branch_id, `key`, `value`) VALUES (1, ?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)',
    [SETTING_KEY, JSON.stringify(data)]
  );
}

function tiktokCredentials() {
  return {
    clientKey: process.env.TIKTOK_CLIENT_ID || DEFAULT_SANDBOX_KEY,
    clientSecret: process.env.TIKTOK_CLIENT_SECRET || DEFAULT_SANDBOX_SECRET,
  };
}

function resolveRedirectUri(req) {
  const origin = String(req.headers.origin || '').replace(/\/$/, '');
  if (origin && /^https?:\/\//i.test(origin)) {
    return origin.includes('studio.') ? `${origin}/callback` : `${origin}/studio/callback`;
  }
  return 'https://studio.anyostore.id/callback';
}

async function requireStudioUser(req, res, next) {
  const payload = verifyToken(req.cookies?.[COOKIE_NAME]);
  if (!payload?.userId) return res.status(401).json({ success: false, message: 'Silakan masuk ke Anyo Studio terlebih dahulu' });
  const store = await loadStore();
  const user = store.users[payload.userId];
  if (!user) return res.status(401).json({ success: false, message: 'Akun tidak ditemukan' });
  req.studioUser = user;
  req.studioStore = store;
  next();
}

async function fetchTikTokProfileAndVideos(accessToken) {
  const fields = 'open_id,union_id,avatar_url,display_name,bio_description,profile_deep_link,follower_count,following_count,likes_count,video_count';
  const userRes = await fetch(`https://open.tiktokapis.com/v2/user/info/?fields=${encodeURIComponent(fields)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const userJson = await userRes.json().catch(() => ({}));
  const profile = userJson?.data?.user || null;

  let videos = [];
  try {
    const vidFields = 'id,title,video_description,duration,cover_image_url,share_url,view_count,like_count,comment_count,share_count,create_time';
    const vidRes = await fetch(`https://open.tiktokapis.com/v2/video/list/?fields=${encodeURIComponent(vidFields)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ max_count: 10 }),
    });
    const vidJson = await vidRes.json().catch(() => ({}));
    videos = Array.isArray(vidJson?.data?.videos) ? vidJson.data.videos : [];
  } catch {
    videos = [];
  }
  return { profile, videos };
}

router.post('/register', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim().slice(0, 80);
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!name) return res.status(400).json({ success: false, message: 'Nama wajib diisi' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ success: false, message: 'Email tidak valid' });
    if (password.length < 8) return res.status(400).json({ success: false, message: 'Password minimal 8 karakter' });

    const store = await loadStore();
    const exists = Object.values(store.users).some((u) => u.email === email);
    if (exists) return res.status(409).json({ success: false, message: 'Email sudah terdaftar' });

    const id = crypto.randomUUID();
    store.users[id] = {
      id,
      name,
      email,
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
      tiktok: null,
    };
    await saveStore(store);
    setSessionCookie(res, id);
    res.status(201).json({ success: true, data: { id, name, email } });
  } catch (error) { next(error); }
});

router.post('/login', async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const store = await loadStore();
    const user = Object.values(store.users).find((u) => u.email === email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ success: false, message: 'Email atau password salah' });
    }
    setSessionCookie(res, user.id);
    res.json({ success: true, data: { id: user.id, name: user.name, email: user.email } });
  } catch (error) { next(error); }
});

router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ success: true });
});

router.get('/me', requireStudioUser, async (req, res, next) => {
  try {
    const user = req.studioUser;
    let profile = user.tiktok?.profile || null;
    let videos = [];
    if (user.tiktok?.accessToken) {
      try {
        const fresh = await fetchTikTokProfileAndVideos(user.tiktok.accessToken);
        if (fresh.profile) {
          profile = fresh.profile;
          req.studioStore.users[user.id].tiktok.profile = profile;
          await saveStore(req.studioStore);
        }
        videos = fresh.videos;
      } catch {
        // Keep cached profile if refresh fails
      }
    }
    res.json({
      success: true,
      data: {
        id: user.id,
        name: user.name,
        email: user.email,
        redirectUri: resolveRedirectUri(req),
        tiktok: {
          connected: Boolean(user.tiktok?.accessToken),
          profile,
          videos,
        },
      },
    });
  } catch (error) { next(error); }
});

router.get('/tiktok/auth-url', requireStudioUser, async (req, res, next) => {
  try {
    const creds = tiktokCredentials();
    const redirectUri = resolveRedirectUri(req);
    const state = signToken({ userId: req.studioUser.id, redirectUri, ts: Date.now() });
    const scopes = 'user.info.basic,user.info.profile,user.info.stats,video.list,video.upload,video.publish';
    const url = new URL('https://www.tiktok.com/v2/auth/authorize/');
    url.searchParams.set('client_key', creds.clientKey);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', scopes);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('state', state);
    res.json({ success: true, data: { url: url.toString(), redirectUri } });
  } catch (error) { next(error); }
});

router.post('/tiktok/callback', requireStudioUser, async (req, res, next) => {
  try {
    const { code, state } = req.body || {};
    const verified = verifyToken(state, 15 * 60_000);
    if (!verified || verified.userId !== req.studioUser.id) {
      return res.status(400).json({ success: false, message: 'State OAuth tidak valid atau kedaluwarsa' });
    }
    if (!code) return res.status(400).json({ success: false, message: 'Kode otorisasi TikTok tidak ditemukan' });

    const creds = tiktokCredentials();
    const form = new URLSearchParams({
      client_key: creds.clientKey,
      client_secret: creds.clientSecret,
      code: String(code),
      grant_type: 'authorization_code',
      redirect_uri: verified.redirectUri,
    });
    const tokenRes = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const tokenJson = await tokenRes.json().catch(() => ({}));
    if (!tokenRes.ok || !tokenJson.access_token) {
      return res.status(400).json({
        success: false,
        message: tokenJson.error_description || tokenJson.message || 'Gagal menukar token TikTok',
      });
    }

    const { profile } = await fetchTikTokProfileAndVideos(tokenJson.access_token);
    req.studioStore.users[req.studioUser.id].tiktok = {
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token || '',
      openId: tokenJson.open_id || '',
      expiresAt: Date.now() + Number(tokenJson.expires_in || 86400) * 1000,
      profile,
    };
    await saveStore(req.studioStore);
    res.json({ success: true, data: { profile } });
  } catch (error) { next(error); }
});

router.post('/tiktok/disconnect', requireStudioUser, async (req, res, next) => {
  try {
    req.studioStore.users[req.studioUser.id].tiktok = null;
    await saveStore(req.studioStore);
    res.json({ success: true });
  } catch (error) { next(error); }
});

router.post('/tiktok/publish', requireStudioUser, videoUpload.single('video'), async (req, res, next) => {
  try {
    const tk = req.studioUser.tiktok;
    if (!tk?.accessToken) return res.status(400).json({ success: false, message: 'Hubungkan akun TikTok Anda terlebih dahulu' });
    if (!req.file?.buffer?.length) return res.status(400).json({ success: false, message: 'File video wajib dipilih' });

    const title = String(req.body.title || '').trim().slice(0, 2200);
    const publishMode = req.body.publishMode === 'DIRECT_POST' ? 'DIRECT_POST' : 'INBOX_DRAFT';
    const allowComment = req.body.allowComment === 'true';
    const allowDuet = req.body.allowDuet === 'true';
    const allowStitch = req.body.allowStitch === 'true';
    const allowedPrivacy = ['SELF_ONLY', 'PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR'];
    const privacyLevel = String(req.body.privacyLevel || '');

    if (publishMode === 'DIRECT_POST' && !allowedPrivacy.includes(privacyLevel)) {
      return res.status(400).json({ success: false, message: 'Pilih tingkat privasi posting terlebih dahulu' });
    }

    const videoSize = req.file.buffer.length;
    const initEndpoint = publishMode === 'DIRECT_POST'
      ? 'https://open.tiktokapis.com/v2/post/publish/video/init/'
      : 'https://open.tiktokapis.com/v2/post/publish/inbox/video/init/';
    const initBody = publishMode === 'DIRECT_POST'
      ? {
          post_info: {
            title,
            privacy_level: privacyLevel,
            disable_comment: !allowComment,
            disable_duet: !allowDuet,
            disable_stitch: !allowStitch,
          },
          source_info: {
            source: 'FILE_UPLOAD',
            video_size: videoSize,
            chunk_size: videoSize,
            total_chunk_count: 1,
          },
        }
      : {
          source_info: {
            source: 'FILE_UPLOAD',
            video_size: videoSize,
            chunk_size: videoSize,
            total_chunk_count: 1,
          },
        };

    const initRes = await fetch(initEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tk.accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify(initBody),
    });
    const initJson = await initRes.json().catch(() => ({}));
    const uploadUrl = initJson?.data?.upload_url;
    const publishId = initJson?.data?.publish_id;
    if (!initRes.ok || !uploadUrl || !publishId) {
      return res.status(400).json({
        success: false,
        message: initJson?.error?.message || 'Gagal memulai upload video ke TikTok',
      });
    }

    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': req.file.mimetype || 'video/mp4',
        'Content-Length': String(videoSize),
        'Content-Range': `bytes 0-${videoSize - 1}/${videoSize}`,
      },
      body: req.file.buffer,
    });
    if (!putRes.ok) {
      return res.status(502).json({ success: false, message: `Upload chunk ke TikTok gagal (HTTP ${putRes.status})` });
    }

    const statusRes = await fetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tk.accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
      },
      body: JSON.stringify({ publish_id: publishId }),
    });
    const statusJson = await statusRes.json().catch(() => ({}));
    res.json({
      success: true,
      data: {
        publishId,
        status: statusJson?.data?.status || 'PROCESSING_UPLOAD',
        failReason: statusJson?.data?.fail_reason || null,
      },
    });
  } catch (error) { next(error); }
});

module.exports = router;
