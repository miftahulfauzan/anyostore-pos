import crypto from 'node:crypto';

const COOKIE_NAME = 'shopee_dashboard_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;

function digest(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

function safeEqual(left, right) {
  return crypto.timingSafeEqual(digest(left), digest(right));
}

function readCookie(req) {
  const entry = (req.headers.cookie || '').split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (!entry) return '';
  try { return decodeURIComponent(entry.slice(COOKIE_NAME.length + 1)); }
  catch { return ''; }
}

export function createSessionAuth({ username, password, secret }) {
  if (!username || !password || !secret) throw new Error('Dashboard login and session secret must be configured.');
  if ([username, password, secret].some((value) => /^isi_/i.test(value))) {
    throw new Error('Replace the example dashboard credentials and session secret before startup.');
  }
  if (Buffer.byteLength(secret) < 32) throw new Error('SHOPEE_SESSION_SECRET must contain at least 32 bytes.');
  if (Buffer.byteLength(password) < 12) throw new Error('SHOPEE_DASHBOARD_PASSWORD must contain at least 12 bytes.');

  function signature(payload) {
    return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  }

  function authenticate(candidateUsername, candidatePassword) {
    const usernameMatches = safeEqual(candidateUsername || '', username);
    const passwordMatches = safeEqual(candidatePassword || '', password);
    return usernameMatches && passwordMatches;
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

  return { authenticate, issueCookie, isAuthenticated, clearCookie };
}
