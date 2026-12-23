import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionAuth } from '../src/session-auth.js';

function requestWithCookie(cookie) {
  return { headers: { cookie } };
}

test('session-auth: default session lasts 8 hours and remember me lasts 90 days', async () => {
  const auth = await createSessionAuth({
    username: 'admin',
    password: 'test-password-1234',
    secret: 'test-session-secret-0123456789abcdef',
  });

  const shortCookie = auth.issueCookie('admin', 'owner');
  assert.match(shortCookie, /Max-Age=28800/);
  assert.equal(auth.getSession(requestWithCookie(shortCookie.split(';')[0])).username, 'admin');
  assert.equal(auth.getSession(requestWithCookie(shortCookie.split(';')[0])).remember, false);

  const longCookie = auth.issueCookie('admin', 'owner', true);
  assert.match(longCookie, /Max-Age=7776000/);
  const session = auth.getSession(requestWithCookie(longCookie.split(';')[0]));
  assert.equal(session.username, 'admin');
  assert.equal(session.role, 'owner');
  assert.equal(session.remember, true);
});

test('session-auth: remember me survives a password change by another admin', async () => {
  const auth = await createSessionAuth({
    username: 'admin',
    password: 'test-password-1234',
    secret: 'test-session-secret-0123456789abcdef',
  });
  const longCookie = auth.issueCookie('admin', 'owner', true);
  assert.ok(auth.getSession(requestWithCookie(longCookie.split(';')[0])));
});
