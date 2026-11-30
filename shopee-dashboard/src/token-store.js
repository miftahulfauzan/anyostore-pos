import crypto from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const EMPTY_TOKEN_STATE = Object.freeze({ accessToken: '', refreshToken: '', shopId: '', expiresAt: 0 });

function getKey(value) {
  const key = Buffer.from(String(value || ''), 'base64');
  if (key.length !== 32) throw new Error('SHOPEE_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes.');
  return key;
}

function validateTokenState(state) {
  if (!state || typeof state !== 'object'
    || typeof state.accessToken !== 'string'
    || typeof state.refreshToken !== 'string'
    || typeof state.shopId !== 'string'
    || !Number.isFinite(state.expiresAt)) {
    throw new Error('Stored Shopee token data has an invalid format.');
  }
  return { accessToken: state.accessToken, refreshToken: state.refreshToken, shopId: state.shopId, expiresAt: state.expiresAt };
}

export async function loadTokenState({ filePath, encryptionKey }) {
  const key = getKey(encryptionKey);
  let stored;
  try {
    stored = await readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { ...EMPTY_TOKEN_STATE };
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
