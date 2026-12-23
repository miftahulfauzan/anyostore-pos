import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadTokenState, saveTokenState, validateTokenState } from '../src/tiktok-token-store.js';

const VALID_KEY = Buffer.alloc(32, 7).toString('base64');

test('validateTokenState normalizes sellers, shops, and active shop fallback', () => {
  const state = validateTokenState({
    activeShopId: 'missing',
    sellers: {
      'open-1': {
        sellerName: 'Seller',
        accessToken: 'tok',
        refreshToken: 'ref',
        shops: [{ id: 'shop-1', name: 'Toko 1', cipher: 'cipher-1', region: 'ID' }],
      },
    },
  });
  assert.equal(state.activeShopId, 'shop-1');
  assert.equal(state.sellers['open-1'].shops[0].cipher, 'cipher-1');
});

test('token state round-trips encrypted on disk', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tiktok-shop-token-'));
  const filePath = join(dir, 'tokens.enc');
  try {
    const input = {
      activeShopId: 'shop-1',
      sellers: {
        'open-1': {
          openId: 'open-1',
          sellerName: 'Seller',
          accessToken: 'tok',
          refreshToken: 'ref',
          accessTokenExpiresAt: 1700000000000,
          refreshTokenExpiresAt: 1701000000000,
          shops: [{ id: 'shop-1', name: 'Toko 1', cipher: 'cipher-1', region: 'ID' }],
        },
      },
    };
    await saveTokenState({ filePath, encryptionKey: VALID_KEY, state: input });
    const loaded = await loadTokenState({ filePath, encryptionKey: VALID_KEY });
    assert.equal(loaded.activeShopId, 'shop-1');
    assert.equal(loaded.sellers['open-1'].accessToken, 'tok');
    assert.equal(loaded.sellers['open-1'].shops[0].cipher, 'cipher-1');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('token state requires a 32-byte encryption key', async () => {
  await assert.rejects(
    () => loadTokenState({ filePath: '/tmp/never.enc', encryptionKey: 'short' }),
    /decode to exactly 32 bytes/
  );
});
