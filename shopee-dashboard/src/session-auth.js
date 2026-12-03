import crypto from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const COOKIE_NAME = 'shopee_dashboard_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;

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
  if (!parsed || typeof parsed.salt !== 'string' || typeof parsed.hash !== 'string' || !Number.isInteger(parsed.updatedAt)) {
    throw new Error('Stored dashboard auth data has an invalid format.');
  }
  return parsed;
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

  function verifyPassword(candidatePassword) {
    if (storedAuth) return verifyPasswordHash(candidatePassword || '', storedAuth);
    return safeEqual(candidatePassword || '', password);
  }

  function authenticate(candidateUsername, candidatePassword) {
    const usernameMatches = safeEqual(candidateUsername || '', username);
    const passwordMatches = verifyPassword(candidatePassword);
    return usernameMatches && passwordMatches;
  }

  async function updatePassword(currentPassword, newPassword) {
    if (!verifyPassword(currentPassword)) return { ok: false, status: 401, error: 'Password saat ini salah.' };
    if (typeof newPassword !== 'string' || Buffer.byteLength(newPassword) < 12 || Buffer.byteLength(newPassword) > 1024) {
      return { ok: false, status: 400, error: 'Password baru minimal 12 karakter.' };
    }
    const nextRecord = { ...hashPassword(newPassword), updatedAt: Math.floor(Date.now() / 1000) };
    if (authFilePath) await saveStoredAuth(authFilePath, nextRecord);
    storedAuth = nextRecord;
    return { ok: true };
  }

  function issueCookie(sessionUsername = username) {
    const issuedAt = Math.floor(Date.now() / 1000);
    const payload = Buffer.from(JSON.stringify({ username: sessionUsername, issuedAt, expiresAt: issuedAt + SESSION_TTL_SECONDS })).toString('base64url');
    const value = `${payload}.${signature(payload)}`;
    return `${COOKIE_NAME}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}`;
  }

  function isAuthenticated(req) {
    const parts = readCookie(req).split('.');
    if (parts.length !== 2) return false;
    const [payload, supplied] = parts;
    const expected = Buffer.from(signature(payload));
    const actual = Buffer.from(supplied);
    if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return false;
    try {
      const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      const now = Math.floor(Date.now() / 1000);
      return session.username === username
        && Number.isInteger(session.issuedAt)
        && Number.isInteger(session.expiresAt)
        && (!storedAuth || session.issuedAt >= storedAuth.updatedAt)
        && session.issuedAt <= now + 60
        && session.expiresAt > session.issuedAt
        && session.expiresAt > now
        && session.expiresAt - session.issuedAt <= SESSION_TTL_SECONDS;
    } catch {
      return false;
    }
  }

  function clearCookie() {
    return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
  }

  return { authenticate, updatePassword, issueCookie, isAuthenticated, clearCookie };
}
