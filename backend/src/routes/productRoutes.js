import { Router } from 'express';
import {
  getFeaturedProducts,
  getProductById,
  getProducts,
} from '../controllers/productController.js';

const router = Router();

router.get('/', getProducts);
// Register /featured before /:id so "featured" is not read as a product id.
router.get('/featured', getFeaturedProducts);
router.get('/:id', getProductById);

export default router;
