import multer from 'multer';
import { createHttpError } from '../utils/httpError.js';

export const MAX_RECEIPT_SIZE_BYTES = 5 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Keep uploads in memory first. The controller validates the real file bytes
// and only then writes a safe random filename to private storage.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_RECEIPT_SIZE_BYTES,
    files: 1,
    fields: 10,
  },
  fileFilter(req, file, cb) {
    const mime = String(file?.mimetype ?? '').toLowerCase();
    if (!ALLOWED_MIME_TYPES.has(mime)) {
      return cb(createHttpError(400, 'Receipt must be a JPEG, PNG or WebP image.'));
    }
    return cb(null, true);
  },
});

export const receiptUpload = upload;
