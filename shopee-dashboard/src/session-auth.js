import crypto from 'node:crypto';

const COOKIE_NAME = 'shopee_dashboard_session';
const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60;
const REVIEW_SESSION_TTL_SECONDS = 4 * 60 * 60;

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

export function createSessionAuth({
  username,
  password,
  secret,
  reviewerUsername = '',
  reviewerPassword = '',
  reviewerExpiresAt = '',
}) {
  if (!username || !password || !secret) throw new Error('Dashboard login and session secret must be configured.');
  if ([username, password, secret].some((value) => /^isi_/i.test(value))) {
    throw new Error('Replace the example dashboard credentials and session secret before startup.');
  }
  if (Buffer.byteLength(secret) < 32) throw new Error('SHOPEE_SESSION_SECRET must contain at least 32 bytes.');
  if (Buffer.byteLength(password) < 12) throw new Error('SHOPEE_DASHBOARD_PASSWORD must contain at least 12 bytes.');

  const reviewerValues = [reviewerUsername, reviewerPassword, reviewerExpiresAt].filter(Boolean).length;
  if (reviewerValues !== 0 && reviewerValues !== 3) throw new Error('All Shopee reviewer credentials and expiry must be configured together.');
  const reviewerExpiresAtMs = reviewerValues === 3 ? Date.parse(reviewerExpiresAt) : 0;
  if (reviewerValues === 3) {
    if (!Number.isFinite(reviewerExpiresAtMs)) throw new Error('SHOPEE_REVIEW_EXPIRES_AT must be a valid date.');
    if (reviewerUsername === username) throw new Error('Shopee reviewer username must be separate from the dashboard admin.');
    if (Buffer.byteLength(reviewerPassword) < 12) throw new Error('SHOPEE_REVIEW_PASSWORD must contain at least 12 bytes.');
  }

  function signature(payload) {
    return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  }

  function authenticate(candidateUsername, candidatePassword) {
    const usernameMatches = safeEqual(candidateUsername || '', username);
    const passwordMatches = safeEqual(candidatePassword || '', password);
    if (usernameMatches && passwordMatches) return 'admin';

    if (reviewerValues === 3 && Date.now() < reviewerExpiresAtMs) {
      const reviewerUsernameMatches = safeEqual(candidateUsername || '', reviewerUsername);
      const reviewerPasswordMatches = safeEqual(candidatePassword || '', reviewerPassword);
      if (reviewerUsernameMatches && reviewerPasswordMatches) return 'reviewer';
    }
    return null;
  }

  function issueCookie(sessionUsername = username, role = 'admin') {
    const issuedAt = Math.floor(Date.now() / 1000);
    const maxAge = role === 'reviewer' ? REVIEW_SESSION_TTL_SECONDS : ADMIN_SESSION_TTL_SECONDS;
    const expiresAt = role === 'reviewer'
      ? Math.min(issuedAt + maxAge, Math.floor(reviewerExpiresAtMs / 1000))
      : issuedAt + maxAge;
    if (expiresAt <= issuedAt) throw new Error('Shopee reviewer access has expired.');
    const payload = Buffer.from(JSON.stringify({ username: sessionUsername, role, issuedAt, expiresAt })).toString('base64url');
    const value = `${payload}.${signature(payload)}`;
    return `${COOKIE_NAME}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${expiresAt - issuedAt}`;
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
      const isAdmin = session.role === 'admin'
        && session.username === username
        && session.expiresAt - session.issuedAt <= ADMIN_SESSION_TTL_SECONDS;
      const isReviewer = reviewerValues === 3
        && session.role === 'reviewer'
        && session.username === reviewerUsername
        && now < Math.floor(reviewerExpiresAtMs / 1000)
        && session.expiresAt <= Math.floor(reviewerExpiresAtMs / 1000)
        && session.expiresAt - session.issuedAt <= REVIEW_SESSION_TTL_SECONDS;
      const validTimes = Number.isInteger(session.issuedAt)
        && Number.isInteger(session.expiresAt)
        && session.issuedAt <= now + 60
        && session.expiresAt > session.issuedAt
        && session.expiresAt > now;
      return validTimes && (isAdmin || isReviewer) ? { username: session.username, role: session.role } : null;
    } catch {
      return null;
    }
  }

  function isAuthenticated(req) { return Boolean(getSession(req)); }

  function clearCookie() {
    return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
  }

  return { authenticate, issueCookie, getSession, isAuthenticated, clearCookie };
}
