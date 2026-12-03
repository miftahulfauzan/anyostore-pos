/**
 * Bounded in-memory login attempt tracker per account identifier.
 * Prunes expired entries and evicts the oldest key when full to prevent
 * unbounded memory growth under credential stuffing.
 */
function createLoginLockout({
  maxAttempts = 10,
  windowMs = 15 * 60 * 1000,
  maxKeys = 10_000,
  normalize = (value) => String(value || '').toLowerCase().trim(),
} = {}) {
  const attempts = new Map();

  function pruneExpired(now) {
    for (const [k, entry] of attempts) {
      if (now - entry.first > windowMs) attempts.delete(k);
    }
  }

  function recordFailure(identifier, now = Date.now()) {
    const key = normalize(identifier);
    if (!key) return;
    const existing = attempts.get(key);
    if (existing) {
      attempts.delete(key);
      if (now - existing.first > windowMs) {
        attempts.set(key, { count: 1, first: now });
      } else {
        attempts.set(key, { count: existing.count + 1, first: existing.first });
      }
      return;
    }
    if (attempts.size >= maxKeys) {
      pruneExpired(now);
      if (attempts.size >= maxKeys) {
        const oldestKey = attempts.keys().next().value;
        if (oldestKey !== undefined) attempts.delete(oldestKey);
      }
    }
    attempts.set(key, { count: 1, first: now });
  }

  function isLocked(identifier, now = Date.now()) {
    const key = normalize(identifier);
    if (!key) return false;
    const entry = attempts.get(key);
    if (!entry) return false;
    if (now - entry.first > windowMs) {
      attempts.delete(key);
      return false;
    }
    return entry.count >= maxAttempts;
  }

  function clearFailures(identifier) {
    const key = normalize(identifier);
    if (key) attempts.delete(key);
  }

  return { attempts, recordFailure, isLocked, clearFailures };
}

module.exports = { createLoginLockout };
