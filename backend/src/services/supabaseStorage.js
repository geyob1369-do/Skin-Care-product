import { config } from '../config/env.js';

function storageConfig() {
  const { supabaseUrl, supabaseSecretKey } = config.storage;
  if (!supabaseUrl || !supabaseSecretKey) {
    throw new Error('Supabase Storage is selected but its server credentials are not configured.');
  }
  return { supabaseUrl, supabaseSecretKey };
}

function objectUrl(baseUrl, bucket, key) {
  return `${baseUrl}/storage/v1/object/${encodeURIComponent(bucket)}/${encodeURIComponent(key)}`;
}

function authHeaders(secretKey, extra = {}) {
  return {
    apikey: secretKey,
    Authorization: `Bearer ${secretKey}`,
    ...extra,
  };
}

async function assertStorageResponse(response, operation) {
  if (response.ok) return;
  const detail = (await response.text()).slice(0, 240);
  throw new Error(`Supabase Storage ${operation} failed (${response.status}): ${detail}`);
}

export async function uploadSupabaseObject(bucket, key, buffer, contentType) {
  const { supabaseUrl, supabaseSecretKey } = storageConfig();
  const response = await fetch(objectUrl(supabaseUrl, bucket, key), {
    method: 'POST',
    headers: authHeaders(supabaseSecretKey, {
      'Content-Type': contentType,
      'x-upsert': 'false',
      'cache-control': '3600',
    }),
    body: buffer,
  });
  await assertStorageResponse(response, 'upload');
}

export async function readSupabaseObject(bucket, key) {
  const { supabaseUrl, supabaseSecretKey } = storageConfig();
  const response = await fetch(objectUrl(supabaseUrl, bucket, key), {
    method: 'GET',
    headers: authHeaders(supabaseSecretKey),
  });
  if (response.ok) {
    return Buffer.from(await response.arrayBuffer());
  }
  // Supabase Storage reports a missing object as HTTP 400 with a JSON body
  // (statusCode 404, code NoSuchKey). Treat it the same as HTTP 404.
  const detail = (await response.text()).slice(0, 240);
  let missing = response.status === 404;
  if (!missing) {
    try {
      const parsed = JSON.parse(detail);
      missing = parsed?.statusCode === 404 || parsed?.code === 'NoSuchKey';
    } catch {
      // Not JSON; keep the original status decision.
    }
  }
  if (missing) return null;
  throw new Error(`Supabase Storage download failed (${response.status}): ${detail}`);
}

export async function removeSupabaseObject(bucket, key) {
  const { supabaseUrl, supabaseSecretKey } = storageConfig();
  const response = await fetch(`${supabaseUrl}/storage/v1/object/${encodeURIComponent(bucket)}`, {
    method: 'DELETE',
    headers: authHeaders(supabaseSecretKey, { 'Content-Type': 'application/json' }),
    body: JSON.stringify({ prefixes: [key] }),
  });
  await assertStorageResponse(response, 'delete');
}
