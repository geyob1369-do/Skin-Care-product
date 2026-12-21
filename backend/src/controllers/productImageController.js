import { productImageUpload } from '../middleware/productImageUpload.js';
import {
  PRODUCT_IMAGE_KEY_PATTERN,
  readProductImage,
} from '../services/productImageStorage.js';
import {
  deleteAdminProductImage,
  setPrimaryAdminProductImage,
  uploadAdminProductImage,
} from '../services/adminProductImageService.js';
import { parseId } from '../utils/validation.js';

// Public read-only product image route. Only generated filenames are served;
// nothing else on disk can be requested through this route.
export async function getProductImageHandler(req, res) {
  const filename = String(req.params.filename ?? '');
  if (!PRODUCT_IMAGE_KEY_PATTERN.test(filename)) {
    return res.status(404).json({ error: { status: 404, message: 'Image not found.' } });
  }
  const file = await readProductImage(filename);
  if (!file) {
    return res.status(404).json({ error: { status: 404, message: 'Image not found.' } });
  }
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(200).send(file.buffer);
}

export const uploadProductImageMiddleware = productImageUpload.single('image');

export async function uploadAdminProductImageHandler(req, res) {
  const productId = parseId(req.params.id, 'product id');
  const isPrimaryRaw = String(req.body?.isPrimary ?? '').trim().toLowerCase();
  if (isPrimaryRaw && !['true', 'false'].includes(isPrimaryRaw)) {
    return res.status(400).json({
      error: { status: 400, message: 'isPrimary must be "true" or "false".' },
    });
  }
  const origin = `${req.protocol}://${req.get('host')}`;
  const result = await uploadAdminProductImage(productId, req.file, {
    isPrimary: isPrimaryRaw === 'true',
    adminId: req.admin.id,
    ipAddress: req.ip,
    origin,
  });
  return res.status(201).json(result);
}

export async function setPrimaryAdminProductImageHandler(req, res) {
  const productId = parseId(req.params.id, 'product id');
  const imageId = parseId(req.params.imageId, 'image id');
  const result = await setPrimaryAdminProductImage(productId, imageId, req.admin.id, {
    ipAddress: req.ip,
  });
  res.status(200).json(result);
}

export async function deleteAdminProductImageHandler(req, res) {
  const productId = parseId(req.params.id, 'product id');
  const imageId = parseId(req.params.imageId, 'image id');
  const result = await deleteAdminProductImage(productId, imageId, req.admin.id, {
    ipAddress: req.ip,
  });
  res.status(200).json(result);
}
