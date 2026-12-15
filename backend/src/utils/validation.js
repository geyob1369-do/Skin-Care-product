import { createHttpError } from './httpError.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9\s()-]{7,30}$/;

export function requireObjectBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createHttpError(400, 'Request body must be a JSON object.');
  }
  return body;
}

export function normalizeFullName(value) {
  if (typeof value !== 'string') {
    throw createHttpError(400, 'fullName is required.');
  }
  const trimmed = value.trim();
  if (trimmed.length < 2 || trimmed.length > 150) {
    throw createHttpError(400, 'fullName must be between 2 and 150 characters.');
  }
  return trimmed;
}

export function normalizeEmail(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw createHttpError(400, 'email is required.');
  }
  const normalized = value.trim().toLowerCase();
  if (normalized.length > 254 || !EMAIL_PATTERN.test(normalized)) {
    throw createHttpError(400, 'email must be a valid email address.');
  }
  return normalized;
}

// An empty string or null clears the optional phone number.
export function normalizePhone(value) {
  if (value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw createHttpError(400, 'phone must be a string.');
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  if (trimmed.length > 30) {
    throw createHttpError(400, 'phone must not be longer than 30 characters.');
  }
  const digits = trimmed.replace(/\D/g, '');
  if (!PHONE_PATTERN.test(trimmed) || digits.length < 7 || digits.length > 15) {
    throw createHttpError(400, 'phone must be a valid phone number (7 to 15 digits).');
  }
  return trimmed;
}

export function validatePassword(value) {
  if (typeof value !== 'string' || value.length === 0) {
    throw createHttpError(400, 'password is required.');
  }
  if (Buffer.byteLength(value, 'utf8') > 72) {
    throw createHttpError(400, 'password must not be longer than 72 bytes.');
  }
  if (value.length < 8) {
    throw createHttpError(400, 'password must be at least 8 characters long.');
  }
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) {
    throw createHttpError(400, 'password must contain at least one letter and one number.');
  }
  return value;
}
