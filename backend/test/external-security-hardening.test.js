const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.DB_HOST ||= 'test-db';
process.env.DB_USER ||= 'test-user';
process.env.DB_PASSWORD ||= 'test-password';
process.env.DB_NAME ||= 'test-db';
process.env.JWT_SECRET ||= 'test-access-secret';
process.env.JWT_REFRESH_SECRET ||= 'test-refresh-secret';

const { createLoginLockout } = require('../src/login-lockout');
const resellerRouter = require('../src/routes/reseller');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('login-lockout: mengunci setelah maxAttempts, reset saat clear, dan membatasi ukuran Map', () => {
  const lockout = createLoginLockout({ maxAttempts: 3, windowMs: 1000, maxKeys: 5 });
  const t0 = 10_000;

  lockout.recordFailure('User@Example.com', t0);
  lockout.recordFailure('user@example.com', t0 + 10);
  assert.equal(lockout.isLocked('user@example.com', t0 + 20), false);
  lockout.recordFailure('user@example.com', t0 + 30);
  assert.equal(lockout.isLocked('user@example.com', t0 + 40), true);

  // Setelah window berlalu, otomatis terbuka
  assert.equal(lockout.isLocked('user@example.com', t0 + 1500), false);

  // Isi lebih dari maxKeys dengan key berbeda -> ukuran Map tetap <= maxKeys
  for (let i = 0; i < 10; i += 1) {
    lockout.recordFailure(`bot-${i}@example.com`, t0 + 2000 + i);
  }
  assert.ok(lockout.attempts.size <= 5, `ukuran Map (${lockout.attempts.size}) melebihi maxKeys`);

  lockout.clearFailures('bot-9@example.com');
  assert.equal(lockout.attempts.has('bot-9@example.com'), false);
});

test('public.js: endpoint voucher dan shipping memakai rate limiter khusus', () => {
  const publicSource = read('src/routes/public.js');
  assert.match(publicSource, /const voucherLimiter = rateLimit\(/);
  assert.match(publicSource, /const shippingLimiter = rateLimit\(/);
  assert.match(publicSource, /router\.post\('\/voucher', voucherLimiter,/);
  assert.match(publicSource, /router\.get\('\/shipping\/destinations', shippingLimiter,/);
  assert.match(publicSource, /router\.post\('\/shipping\/cost', shippingLimiter,/);
});

test('reseller.js: orderLimiter diperketat ke 10 per 10 menit', () => {
  const resellerSource = read('src/routes/reseller.js');
  assert.match(resellerSource, /const orderLimiter = rateLimit\(\{[\s\S]*?max:\s*10,/);
});

test('reseller.js: verifyTurnstileIfConfigured nonaktif tanpa env, dan memvalidasi token saat aktif', async () => {
  const { verifyTurnstileIfConfigured } = resellerRouter.__test;
  const prevSecret = process.env.TURNSTILE_SECRET_KEY;
  const prevFetch = global.fetch;

  try {
    delete process.env.TURNSTILE_SECRET_KEY;
    await verifyTurnstileIfConfigured({ body: {}, headers: {}, ip: '1.2.3.4' });

    process.env.TURNSTILE_SECRET_KEY = 'turnstile-test-secret';
    await assert.rejects(
      () => verifyTurnstileIfConfigured({ body: {}, headers: {}, ip: '1.2.3.4' }),
      (err) => err.status === 400
    );

    global.fetch = async () => ({
      ok: true,
      json: async () => ({ success: false }),
    });
    await assert.rejects(
      () => verifyTurnstileIfConfigured({ body: { turnstile_token: 'bad-token' }, headers: {}, ip: '1.2.3.4' }),
      (err) => err.status === 403
    );

    global.fetch = async () => ({
      ok: true,
      json: async () => ({ success: true }),
    });
    await verifyTurnstileIfConfigured({ body: { turnstile_token: 'good-token' }, headers: {}, ip: '1.2.3.4' });
  } finally {
    if (prevSecret === undefined) delete process.env.TURNSTILE_SECRET_KEY;
    else process.env.TURNSTILE_SECRET_KEY = prevSecret;
    global.fetch = prevFetch;
  }
});
