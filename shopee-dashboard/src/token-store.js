import crypto from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const EMPTY_TOKEN_STATE = Object.freeze({ activeShopId: '', shops: {} });

function getKey(value) {
  const key = Buffer.from(String(value || ''), 'base64');
  if (key.length !== 32) throw new Error('SHOPEE_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes.');
  return key;
}

function normalizeShopEntry(entry, fallbackShopId = '') {
  if (!entry || typeof entry !== 'object') return null;
  const shopId = String(entry.shopId || fallbackShopId || '').trim();
  if (!shopId || typeof entry.accessToken !== 'string' || typeof entry.refreshToken !== 'string' || !Number.isFinite(entry.expiresAt)) {
    return null;
  }
  return {
    shopId,
    shopName: typeof entry.shopName === 'string' ? entry.shopName : '',
    userId: typeof entry.userId === 'string' || typeof entry.userId === 'number' ? String(entry.userId) : '',
    accessToken: entry.accessToken,
    refreshToken: entry.refreshToken,
    expiresAt: entry.expiresAt,
    connectedAt: Number.isFinite(entry.connectedAt) ? entry.connectedAt : Date.now(),
  };
}

function validateTokenState(state) {
  if (!state || typeof state !== 'object') {
    throw new Error('Stored Shopee token data has an invalid format.');
  }
  // Backward-compatible migration from legacy single-shop format
  if (typeof state.accessToken === 'string' && typeof state.shopId === 'string') {
    if (!state.accessToken || !state.shopId) return { activeShopId: '', shops: {} };
    const entry = normalizeShopEntry(state);
    return entry ? { activeShopId: entry.shopId, shops: { [entry.shopId]: entry } } : { activeShopId: '', shops: {} };
  }
  if (!state.shops || typeof state.shops !== 'object' || Array.isArray(state.shops)) {
    throw new Error('Stored Shopee token data has an invalid format.');
  }
  const shops = {};
  for (const [key, raw] of Object.entries(state.shops)) {
    const normalized = normalizeShopEntry(raw, key);
    if (normalized && normalized.accessToken) shops[normalized.shopId] = normalized;
  }
  const ids = Object.keys(shops);
  const activeShopId = typeof state.activeShopId === 'string' && (state.activeShopId === 'all' || shops[state.activeShopId])
    ? state.activeShopId
    : (ids[0] || '');
  return { activeShopId, shops };
}

export async function loadTokenState({ filePath, encryptionKey }) {
  const key = getKey(encryptionKey);
  let stored;
  try {
    stored = await readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { activeShopId: '', shops: {} };
    throw error;
  }

  try {
    const record = JSON.parse(stored);
    if (record.version !== 1) throw new Error('Unsupported token data version.');
    const iv = Buffer.from(record.iv, 'base64');
    const tag = Buffer.from(record.tag, 'base64');
    const ciphertext = Buffer.from(record.ciphertext, 'base64');
    if (iv.length !== 12 || tag.length !== 16) throw new Error('Invalid token data envelope.');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    return validateTokenState(JSON.parse(plaintext));
  } catch {
    throw new Error('Stored Shopee tokens could not be decrypted; check SHOPEE_TOKEN_ENCRYPTION_KEY.');
  }
}

export async function saveTokenState({ filePath, encryptionKey, state }) {
  const key = getKey(encryptionKey);
  const safeState = validateTokenState(state);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(safeState), 'utf8'), cipher.final()]);
  const record = JSON.stringify({
    version: 1,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  });
  const temporaryPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
  try {
    await writeFile(temporaryPath, record, { mode: 0o600 });
    await rename(temporaryPath, filePath);
  } catch (error) {
    await unlink(temporaryPath).catch(() => {});
    throw error;
  }
}
