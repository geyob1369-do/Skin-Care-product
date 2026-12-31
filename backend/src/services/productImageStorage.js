import crypto from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config/env.js';
import { readSupabaseObject, removeSupabaseObject, uploadSupabaseObject } from './supabaseStorage.js';
import { detectImageType } from './receiptStorage.js';

// Product images are public catalog assets. Local development uses disk;
// Render uses the persistent Supabase product-images bucket.
const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const STORAGE_DIR = path.resolve(
  (process.env.PRODUCT_IMAGE_STORAGE_DIR ?? '').trim() ||
    path.join(backendRoot, 'storage', 'product-images')
);

export const PRODUCT_IMAGE_KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

const MIME_BY_EXTENSION = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function resolveStoredPath(key) {
  if (typeof key !== 'string' || !PRODUCT_IMAGE_KEY_PATTERN.test(key)) {
    return null;
  }
  const fullPath = path.resolve(STORAGE_DIR, key);
  if (!fullPath.startsWith(STORAGE_DIR + path.sep)) {
    return null;
  }
  return fullPath;
}

export async function storeProductImage({ buffer, imageType }) {
  const storageKey = `${crypto.randomUUID()}.${imageType.extension}`;
  if (config.storage.provider === 'supabase') {
    await uploadSupabaseObject(config.storage.productImagesBucket, storageKey, buffer, imageType.mimeType);
  } else {
    await mkdir(STORAGE_DIR, { recursive: true });
    await writeFile(path.join(STORAGE_DIR, storageKey), buffer, { flag: 'wx', mode: 0o644 });
  }
  return { storageKey, mimeType: imageType.mimeType, sizeBytes: buffer.length };
}

export async function readProductImage(storageKey) {
  if (!PRODUCT_IMAGE_KEY_PATTERN.test(String(storageKey ?? ''))) return null;
  if (config.storage.provider === 'supabase') {
    const buffer = await readSupabaseObject(config.storage.productImagesBucket, storageKey);
    if (!buffer) return null;
    const extension = path.extname(storageKey).slice(1).toLowerCase();
    return { buffer, mimeType: MIME_BY_EXTENSION[extension] || 'application/octet-stream' };
  }

  const fullPath = resolveStoredPath(storageKey);
  if (!fullPath) return null;
  try {
    const buffer = await readFile(fullPath);
    const extension = path.extname(fullPath).slice(1).toLowerCase();
    return { buffer, mimeType: MIME_BY_EXTENSION[extension] || 'application/octet-stream' };
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
}

export async function removeProductImageByKey(storageKey) {
  if (!PRODUCT_IMAGE_KEY_PATTERN.test(String(storageKey ?? ''))) return;
  if (config.storage.provider === 'supabase') {
    try {
      await removeSupabaseObject(config.storage.productImagesBucket, storageKey);
    } catch (err) {
      console.error('Could not remove product image object:', err?.message || 'unknown error');
    }
    return;
  }

  const fullPath = resolveStoredPath(storageKey);
  if (!fullPath) return;
  try {
    await unlink(fullPath);
  } catch (err) {
    if (err?.code !== 'ENOENT') {
      console.error('Could not remove product image file:', err?.code || 'unknown');
    }
  }
}

// Extract the random storage key from an uploaded product image URL, if it is
// one of our own files.
export function storageKeyFromImageUrl(imageUrl) {
  if (typeof imageUrl !== 'string') return null;
  const marker = '/api/product-images/';
  const index = imageUrl.indexOf(marker);
  if (index === -1) return null;
  const key = imageUrl.slice(index + marker.length).split(/[?#]/)[0];
  return PRODUCT_IMAGE_KEY_PATTERN.test(key) ? key : null;
}

export function isSupportedImage(buffer) {
  return Boolean(detectImageType(buffer));
}
