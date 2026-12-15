import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  addItemHandler,
  clearCartHandler,
  getCartHandler,
  removeItemHandler,
  updateItemHandler,
} from '../controllers/cartController.js';

const router = Router();

// Every cart endpoint requires a valid JWT. Customer id comes from the token.
router.use(requireAuth);

router.get('/', getCartHandler);
router.delete('/', clearCartHandler);
router.post('/items', addItemHandler);
router.patch('/items/:itemId', updateItemHandler);
router.delete('/items/:itemId', removeItemHandler);

export default router;
