import crypto from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config/env.js';
import { readSupabaseObject, removeSupabaseObject, uploadSupabaseObject } from './supabaseStorage.js';

// Private receipt storage. Local development uses disk; Render stores receipts
// in a private Supabase bucket and serves them only through authenticated APIs.

const STORAGE_DIR = path.resolve(config.payments.receiptStorageDir);
const STORAGE_KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Identify the real file type from its bytes, not from the filename or the
// client-provided MIME header.
export function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) {
    return null;
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { mimeType: 'image/png', extension: 'png' };
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', extension: 'webp' };
  }
  return null;
}

export async function storeReceiptFile({ buffer, imageType }) {
  const storageKey = `${crypto.randomUUID()}.${imageType.extension}`;
  if (config.storage.provider === 'supabase') {
    await uploadSupabaseObject(config.storage.paymentReceiptsBucket, storageKey, buffer, imageType.mimeType);
  } else {
    await mkdir(STORAGE_DIR, { recursive: true });
    const fullPath = path.join(STORAGE_DIR, storageKey);
    // 'wx' refuses to overwrite an existing file.
    await writeFile(fullPath, buffer, { flag: 'wx', mode: 0o600 });
  }
  return { storageKey, mimeType: imageType.mimeType, sizeBytes: buffer.length };
}

// Resolve a stored key to a path inside the storage directory. Rejects any key
// that is not a generated receipt filename.
function resolveStoredPath(storageKey) {
  if (typeof storageKey !== 'string' || !STORAGE_KEY_PATTERN.test(storageKey)) {
    return null;
  }
  const fullPath = path.resolve(STORAGE_DIR, storageKey);
  if (!fullPath.startsWith(STORAGE_DIR + path.sep)) {
    return null;
  }
  return fullPath;
}

export async function readReceiptFile(storageKey) {
  if (!STORAGE_KEY_PATTERN.test(String(storageKey ?? ''))) return null;
  if (config.storage.provider === 'supabase') {
    return readSupabaseObject(config.storage.paymentReceiptsBucket, storageKey);
  }

  const fullPath = resolveStoredPath(storageKey);
  if (!fullPath) return null;
  try {
    return await readFile(fullPath);
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
}

export async function removeReceiptFile(storageKey) {
  if (!STORAGE_KEY_PATTERN.test(String(storageKey ?? ''))) return;
  if (config.storage.provider === 'supabase') {
    try {
      await removeSupabaseObject(config.storage.paymentReceiptsBucket, storageKey);
    } catch (err) {
      console.error('Could not remove receipt object:', err?.message || 'unknown error');
    }
    return;
  }

  const fullPath = resolveStoredPath(storageKey);
  if (!fullPath) return;
  try {
    await unlink(fullPath);
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      console.error('Could not remove old receipt file:', err?.code || 'unknown');
    }
  }
}

export function receiptExtensionFromMime(mimeType) {
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/png') return 'png';
  if (mimeType === 'image/webp') return 'webp';
  return 'bin';
}
