import crypto from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const COOKIE_NAME = 'shopee_dashboard_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const REMEMBER_TTL_SECONDS = 90 * 24 * 60 * 60;

function digest(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

function safeEqual(left, right) {
  return crypto.timingSafeEqual(digest(left), digest(right));
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('base64')) {
  const derived = crypto.scryptSync(String(password), salt, 64).toString('base64');
  return { salt, hash: derived };
}

function verifyPasswordHash(password, record) {
  const expected = Buffer.from(record.hash, 'base64');
  const actual = crypto.scryptSync(String(password), record.salt, 64);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

async function loadStoredAuth(filePath) {
  if (!filePath) return null;
  let raw;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Stored dashboard auth data has an invalid format.');
  }
  const hasRootHash = typeof parsed.salt === 'string' && typeof parsed.hash === 'string' && Number.isInteger(parsed.updatedAt);
  const hasUsers = parsed.users && typeof parsed.users === 'object' && !Array.isArray(parsed.users);
  if (!hasRootHash && !hasUsers) {
    throw new Error('Stored dashboard auth data has an invalid format.');
  }
  return {
    salt: hasRootHash ? parsed.salt : '',
    hash: hasRootHash ? parsed.hash : '',
    updatedAt: hasRootHash ? parsed.updatedAt : 0,
    users: hasUsers ? parsed.users : {},
  };
}

async function saveStoredAuth(filePath, record) {
  const temporaryPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
  try {
    await writeFile(temporaryPath, JSON.stringify(record), { mode: 0o600 });
    await rename(temporaryPath, filePath);
  } catch (error) {
    await unlink(temporaryPath).catch(() => {});
    throw error;
  }
}

function readCookie(req) {
  const entry = (req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (!entry) return '';
  try { return decodeURIComponent(entry.slice(COOKIE_NAME.length + 1)); }
  catch { return ''; }
}

export async function createSessionAuth({ username, password, secret, authFilePath = '' }) {
  if (!username || !password || !secret) throw new Error('Dashboard login and session secret must be configured.');
  if ([username, password, secret].some((value) => /^isi_/i.test(value))) {
    throw new Error('Replace the example dashboard credentials and session secret before startup.');
  }
  if (Buffer.byteLength(secret) < 32) throw new Error('SHOPEE_SESSION_SECRET must contain at least 32 bytes.');
  if (Buffer.byteLength(password) < 12) throw new Error('SHOPEE_DASHBOARD_PASSWORD must contain at least 12 bytes.');

  let storedAuth = await loadStoredAuth(authFilePath);

  function signature(payload) {
    return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  }

  function verifyPrimaryPassword(candidatePassword) {
    if (storedAuth?.hash && storedAuth?.salt) return verifyPasswordHash(candidatePassword || '', storedAuth);
    return safeEqual(candidatePassword || '', password);
  }

  function authenticateUser(candidateUsername, candidatePassword) {
    const cleanUser = String(candidateUsername || '').trim();
    if (!cleanUser) return null;
    if (safeEqual(cleanUser, username)) {
      return verifyPrimaryPassword(candidatePassword) ? { username, role: 'owner' } : null;
    }
    const extra = storedAuth?.users?.[cleanUser];
    if (extra && verifyPasswordHash(candidatePassword || '', extra)) {
      return { username: cleanUser, role: extra.role === 'owner' ? 'owner' : 'staff' };
    }
    return null;
  }

  function authenticate(candidateUsername, candidatePassword) {
    return Boolean(authenticateUser(candidateUsername, candidatePassword));
  }

  async function persistAuth(nextRecord) {
    if (authFilePath) await saveStoredAuth(authFilePath, nextRecord);
    storedAuth = nextRecord;
  }

  async function updatePassword(currentPassword, newPassword, targetUsername = username) {
    const cleanTarget = String(targetUsername || username).trim();
    if (typeof newPassword !== 'string' || Buffer.byteLength(newPassword) < 12 || Buffer.byteLength(newPassword) > 1024) {
      return { ok: false, status: 400, error: 'Password baru minimal 12 karakter.' };
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (cleanTarget === username) {
      if (!verifyPrimaryPassword(currentPassword)) return { ok: false, status: 401, error: 'Password saat ini salah.' };
      const nextRecord = {
        ...(storedAuth || { users: {} }),
        ...hashPassword(newPassword),
        updatedAt: nowSec,
      };
      await persistAuth(nextRecord);
      return { ok: true };
    }
    const existing = storedAuth?.users?.[cleanTarget];
    if (!existing || !verifyPasswordHash(currentPassword || '', existing)) {
      return { ok: false, status: 401, error: 'Password saat ini salah.' };
    }
    const nextUsers = { ...(storedAuth?.users || {}), [cleanTarget]: { ...existing, ...hashPassword(newPassword), updatedAt: nowSec } };
    await persistAuth({ ...(storedAuth || { salt: '', hash: '', updatedAt: 0 }), users: nextUsers });
    return { ok: true };
  }

  function listUsers() {
    const result = [{ username, role: 'owner', primary: true }];
    for (const [name, entry] of Object.entries(storedAuth?.users || {})) {
      result.push({ username: name, role: entry.role === 'owner' ? 'owner' : 'staff', primary: false });
    }
    return result;
  }

  async function upsertUser({ username: newUsername, password: newPassword, role = 'staff' }) {
    const clean = String(newUsername || '').trim();
    if (!/^[a-zA-Z0-9._-]{3,64}$/.test(clean) || clean === username) {
      return { ok: false, status: 400, error: 'Username harus 3-64 karakter (huruf, angka, ., _, -) dan bukan akun utama.' };
    }
    if (typeof newPassword !== 'string' || Buffer.byteLength(newPassword) < 12 || Buffer.byteLength(newPassword) > 1024) {
      return { ok: false, status: 400, error: 'Password minimal 12 karakter.' };
    }
    const safeRole = role === 'owner' ? 'owner' : 'staff';
    const nextUsers = {
      ...(storedAuth?.users || {}),
      [clean]: { role: safeRole, ...hashPassword(newPassword), updatedAt: Math.floor(Date.now() / 1000) },
    };
    await persistAuth({ ...(storedAuth || { salt: '', hash: '', updatedAt: 0 }), users: nextUsers });
    return { ok: true, users: listUsers() };
  }

  async function deleteUser(targetUsername) {
    const clean = String(targetUsername || '').trim();
    if (!clean || clean === username || !storedAuth?.users?.[clean]) {
      return { ok: false, status: 404, error: 'Pengguna tidak ditemukan.' };
    }
    const nextUsers = { ...(storedAuth.users || {}) };
    delete nextUsers[clean];
    await persistAuth({ ...storedAuth, users: nextUsers });
    return { ok: true, users: listUsers() };
  }

  function issueCookie(sessionUsername = username, role = 'owner', remember = false) {
    const issuedAt = Math.floor(Date.now() / 1000);
    const ttlSeconds = remember ? REMEMBER_TTL_SECONDS : SESSION_TTL_SECONDS;
    const payload = Buffer.from(JSON.stringify({ username: sessionUsername, role, remember: Boolean(remember), issuedAt, expiresAt: issuedAt + ttlSeconds })).toString('base64url');
    const value = `${payload}.${signature(payload)}`;
    return `${COOKIE_NAME}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${ttlSeconds}`;
  }

  function getSession(req) {
    const parts = readCookie(req).split('.');
    if (parts.length !== 2) return null;
    const [payload, supplied] = parts;
    const expected = Buffer.from(signature(payload));
    const actual = Buffer.from(supplied);
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null;
    try {
      const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      const now = Math.floor(Date.now() / 1000);
      if (!Number.isInteger(session.issuedAt) || !Number.isInteger(session.expiresAt)) return null;
      if (session.issuedAt > now + 60 || session.expiresAt <= session.issuedAt || session.expiresAt <= now) return null;
      const duration = session.expiresAt - session.issuedAt;
      if (duration > REMEMBER_TTL_SECONDS) return null;
      const remember = session.remember === true || duration > SESSION_TTL_SECONDS;
      if (session.username === username) {
        if (storedAuth?.updatedAt && session.issuedAt < storedAuth.updatedAt) return null;
        return { username, role: 'owner', remember };
      }
      const extra = storedAuth?.users?.[session.username];
      if (!extra || (extra.updatedAt && session.issuedAt < extra.updatedAt)) return null;
      return { username: session.username, role: extra.role === 'owner' ? 'owner' : 'staff', remember };
    } catch {
      return null;
    }
  }

  function isAuthenticated(req) {
    return Boolean(getSession(req));
  }

  function clearCookie() {
    return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
  }

  return { authenticate, authenticateUser, updatePassword, listUsers, upsertUser, deleteUser, issueCookie, getSession, isAuthenticated, clearCookie };
}
