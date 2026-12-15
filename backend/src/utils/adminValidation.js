import { createHttpError } from './httpError.js';

// Parse an optional boolean query parameter. Accepts "true" or "false".
export function parseBooleanQuery(value, name) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return undefined;
  }
  const text = String(value).trim().toLowerCase();
  if (text === 'true') return true;
  if (text === 'false') return false;
  throw createHttpError(400, `Query parameter "${name}" must be "true" or "false".`);
}
