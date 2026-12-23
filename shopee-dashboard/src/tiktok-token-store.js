import crypto from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const EMPTY_STATE = Object.freeze({ activeShopId: '', sellers: {} });

function getKey(value) {
  const key = Buffer.from(String(value || ''), 'base64');
  if (key.length !== 32) throw new Error('TIKTOK_SHOP_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes.');
  return key;
}

function normalizeShop(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const id = String(entry.id || entry.shop_id || '').trim();
  if (!id) return null;
  return {
    id,
    name: typeof entry.name === 'string' ? entry.name : '',
    cipher: typeof entry.cipher === 'string' ? entry.cipher : '',
    region: typeof entry.region === 'string' ? entry.region : '',
    sellerType: typeof entry.seller_type === 'string' ? entry.seller_type : (typeof entry.sellerType === 'string' ? entry.sellerType : ''),
    code: typeof entry.code === 'string' ? entry.code : '',
  };
}

function normalizeSeller(entry, fallbackOpenId = '') {
  if (!entry || typeof entry !== 'object') return null;
  const openId = String(entry.openId || fallbackOpenId || '').trim();
  if (!openId || typeof entry.accessToken !== 'string' || !entry.accessToken) return null;
  const shops = (Array.isArray(entry.shops) ? entry.shops : []).map(normalizeShop).filter(Boolean);
  return {
    openId,
    sellerName: typeof entry.sellerName === 'string' ? entry.sellerName : '',
    region: typeof entry.region === 'string' ? entry.region : '',
    userType: Number.isFinite(Number(entry.userType)) ? Number(entry.userType) : 0,
    accessToken: entry.accessToken,
    refreshToken: typeof entry.refreshToken === 'string' ? entry.refreshToken : '',
    accessTokenExpiresAt: Number.isFinite(Number(entry.accessTokenExpiresAt)) ? Number(entry.accessTokenExpiresAt) : 0,
    refreshTokenExpiresAt: Number.isFinite(Number(entry.refreshTokenExpiresAt)) ? Number(entry.refreshTokenExpiresAt) : 0,
    grantedScopes: Array.isArray(entry.grantedScopes) ? entry.grantedScopes.filter((scope) => typeof scope === 'string') : [],
    connectedAt: Number.isFinite(Number(entry.connectedAt)) ? Number(entry.connectedAt) : Date.now(),
    shops,
  };
}

export function validateTokenState(state) {
  if (!state || typeof state !== 'object') {
    throw new Error('Stored TikTok Shop token data has an invalid format.');
  }
  const sellers = {};
  const rawSellers = state.sellers && typeof state.sellers === 'object' && !Array.isArray(state.sellers) ? state.sellers : {};
  for (const [key, raw] of Object.entries(rawSellers)) {
    const normalized = normalizeSeller(raw, key);
    if (normalized) sellers[normalized.openId] = normalized;
  }
  const shopIds = new Set();
  for (const seller of Object.values(sellers)) {
    for (const shop of seller.shops) shopIds.add(shop.id);
  }
  const activeShopId = typeof state.activeShopId === 'string' && shopIds.has(state.activeShopId)
    ? state.activeShopId
    : (shopIds.values().next().value || '');
  return { activeShopId, sellers };
}

export async function loadTokenState({ filePath, encryptionKey }) {
  const key = getKey(encryptionKey);
  let stored;
  try {
    stored = await readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { activeShopId: '', sellers: {} };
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
    throw new Error('Stored TikTok Shop tokens could not be decrypted; check TIKTOK_SHOP_TOKEN_ENCRYPTION_KEY.');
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

export { EMPTY_STATE };
