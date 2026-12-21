import multer from 'multer';
import { createHttpError } from '../utils/httpError.js';

export const MAX_PRODUCT_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

// Product image uploads stay in memory until the controller checks the real
// file bytes. Only JPEG, PNG and WebP images up to 5 MB are accepted.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PRODUCT_IMAGE_SIZE_BYTES,
    files: 1,
    fields: 10,
  },
  fileFilter(req, file, cb) {
    const mime = String(file?.mimetype ?? '').toLowerCase();
    if (!ALLOWED_MIME_TYPES.has(mime)) {
      return cb(createHttpError(400, 'Product image must be a JPEG, PNG or WebP image.'));
    }
    return cb(null, true);
  },
});

export const productImageUpload = upload;
