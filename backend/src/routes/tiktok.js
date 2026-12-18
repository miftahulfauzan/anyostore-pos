const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const db = require('../db');
const { authenticate, authorize } = require('../auth');

const router = express.Router();
router.use(authenticate);
router.use(authorize('owner', 'manager', 'admin'));

const SETTING_KEY = 'tiktok_studio_config';
const DEFAULT_SANDBOX_KEY = 'sbawcyrxisyregpuu7';
const DEFAULT_SANDBOX_SECRET = 'PlHYxA6kbbwEiXvDsl4VcBaH1LF1OzzC';

const videoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = ['video/mp4', 'video/quicktime', 'video/webm'].includes(file.mimetype);
    cb(ok ? null : Object.assign(new Error('Format video harus MP4 atau MOV'), { status: 400 }), ok);
  },
});

function stateSecret() {
  return process.env.JWT_SECRET || 'anyostore-tiktok-state-secret';
}

function signState(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', stateSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyState(token) {
  const [encoded, sig] = String(token || '').split('.');
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', stateSecret()).update(encoded).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (Date.now() - Number(data.ts || 0) > 15 * 60_000) return null;
    return data;
  } catch {
    return null;
  }
}

async function loadConfig(branchId) {
  const [rows] = await db.execute(
    'SELECT `value` FROM store_settings WHERE branch_id = ? AND `key` = ? LIMIT 1',
    [branchId, SETTING_KEY]
  );
  let parsed = {};
  try {
    if (rows[0]?.value) parsed = JSON.parse(rows[0].value);
  } catch {
    parsed = {};
  }
  return {
    clientKey: parsed.clientKey || process.env.TIKTOK_CLIENT_ID || DEFAULT_SANDBOX_KEY,
    clientSecret: parsed.clientSecret || process.env.TIKTOK_CLIENT_SECRET || DEFAULT_SANDBOX_SECRET,
    accessToken: parsed.accessToken || '',
    refreshToken: parsed.refreshToken || '',
    openId: parsed.openId || '',
    expiresAt: Number(parsed.expiresAt || 0),
    profile: parsed.profile || null,
  };
}

async function saveConfig(branchId, next) {
  const jsonValue = JSON.stringify(next);
  await db.execute(
    'INSERT INTO store_settings (branch_id, `key`, `value`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)',
    [branchId, SETTING_KEY, jsonValue]
  );
}

function resolveRedirectUri(req) {
  const origin = String(req.headers.origin || '').replace(/\/$/, '');
  if (origin && /^https?:\/\//i.test(origin)) return `${origin}/tiktok/callback`;
  return 'https://anyostore.id/tiktok/callback';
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
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ max_count: 10 }),
    });
    const vidJson = await vidRes.json().catch(() => ({}));
    videos = Array.isArray(vidJson?.data?.videos) ? vidJson.data.videos : [];
  } catch {
    videos = [];
  }

  return { profile, videos };
}

router.get('/status', async (req, res, next) => {
  try {
    const cfg = await loadConfig(req.user.branch_id);
    let profile = cfg.profile;
    let videos = [];
    if (cfg.accessToken) {
      try {
        const fresh = await fetchTikTokProfileAndVideos(cfg.accessToken);
        if (fresh.profile) {
          profile = fresh.profile;
          await saveConfig(req.user.branch_id, { ...cfg, profile });
        }
        videos = fresh.videos;
      } catch {
        // Keep cached profile if live refresh fails
      }
    }
    res.json({
      success: true,
      data: {
        clientKey: cfg.clientKey,
        hasClientSecret: Boolean(cfg.clientSecret),
        connected: Boolean(cfg.accessToken),
        redirectUri: resolveRedirectUri(req),
        profile,
        videos,
      },
    });
  } catch (error) { next(error); }
});

router.post('/config', authorize('owner'), async (req, res, next) => {
  try {
    const cfg = await loadConfig(req.user.branch_id);
    const clientKey = String(req.body.clientKey || '').trim();
    const clientSecret = String(req.body.clientSecret || '').trim();
    if (!clientKey) return res.status(400).json({ success: false, message: 'Client Key TikTok wajib diisi' });
    const next = {
      ...cfg,
      clientKey,
      clientSecret: clientSecret || cfg.clientSecret,
    };
    await saveConfig(req.user.branch_id, next);
    res.json({ success: true, data: { clientKey: next.clientKey, hasClientSecret: Boolean(next.clientSecret) } });
  } catch (error) { next(error); }
});

router.get('/auth-url', async (req, res, next) => {
  try {
    const cfg = await loadConfig(req.user.branch_id);
    if (!cfg.clientKey || !cfg.clientSecret) {
      return res.status(400).json({ success: false, message: 'Client Key dan Client Secret TikTok belum dikonfigurasi' });
    }
    const redirectUri = resolveRedirectUri(req);
    const state = signState({ branchId: req.user.branch_id, userId: req.user.id, redirectUri, ts: Date.now() });
    const scopes = 'user.info.basic,user.info.profile,user.info.stats,video.list,video.upload,video.publish';
    const url = new URL('https://www.tiktok.com/v2/auth/authorize/');
    url.searchParams.set('client_key', cfg.clientKey);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', scopes);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('state', state);
    res.json({ success: true, data: { url: url.toString(), redirectUri } });
  } catch (error) { next(error); }
});

router.post('/callback', async (req, res, next) => {
  try {
    const { code, state } = req.body || {};
    const verified = verifyState(state);
    if (!verified || verified.branchId !== req.user.branch_id) {
      return res.status(400).json({ success: false, message: 'State OAuth tidak valid atau kedaluwarsa' });
    }
    if (!code) return res.status(400).json({ success: false, message: 'Kode otorisasi TikTok tidak ditemukan' });

    const cfg = await loadConfig(req.user.branch_id);
    const form = new URLSearchParams({
      client_key: cfg.clientKey,
      client_secret: cfg.clientSecret,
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
    await saveConfig(req.user.branch_id, {
      ...cfg,
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token || '',
      openId: tokenJson.open_id || '',
      expiresAt: Date.now() + Number(tokenJson.expires_in || 86400) * 1000,
      profile,
    });
    res.json({ success: true, data: { profile } });
  } catch (error) { next(error); }
});

router.post('/disconnect', async (req, res, next) => {
  try {
    const cfg = await loadConfig(req.user.branch_id);
    await saveConfig(req.user.branch_id, {
      ...cfg,
      accessToken: '',
      refreshToken: '',
      openId: '',
      expiresAt: 0,
      profile: null,
    });
    res.json({ success: true });
  } catch (error) { next(error); }
});

router.post('/publish', videoUpload.single('video'), async (req, res, next) => {
  try {
    const cfg = await loadConfig(req.user.branch_id);
    if (!cfg.accessToken) return res.status(400).json({ success: false, message: 'Akun TikTok belum terhubung' });
    if (!req.file?.buffer?.length) return res.status(400).json({ success: false, message: 'File video wajib dipilih' });

    const title = String(req.body.title || '').trim().slice(0, 2200);
    const publishMode = req.body.publishMode === 'DIRECT_POST' ? 'DIRECT_POST' : 'INBOX_DRAFT';
    const privacyLevel = ['SELF_ONLY', 'PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR'].includes(req.body.privacyLevel)
      ? req.body.privacyLevel
      : 'SELF_ONLY';

    const videoSize = req.file.buffer.length;
    const initEndpoint = publishMode === 'DIRECT_POST'
      ? 'https://open.tiktokapis.com/v2/post/publish/video/init/'
      : 'https://open.tiktokapis.com/v2/post/publish/inbox/video/init/';
    const initBody = publishMode === 'DIRECT_POST'
      ? {
          post_info: {
            title,
            privacy_level: privacyLevel,
            disable_duet: false,
            disable_comment: false,
            disable_stitch: false,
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
        Authorization: `Bearer ${cfg.accessToken}`,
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
        Authorization: `Bearer ${cfg.accessToken}`,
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
