import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  createOrderHandler,
  getOrderHandler,
  listOrdersHandler,
} from '../controllers/orderController.js';

const router = Router();

// Every order endpoint requires a valid JWT. Customer id comes from the token.
router.use(requireAuth);

router.post('/', createOrderHandler);
router.get('/', listOrdersHandler);
router.get('/:id', getOrderHandler);

export default router;
