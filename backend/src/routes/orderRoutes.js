import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  cancelOrderHandler,
  createOrderHandler,
  getOrderHandler,
  listOrdersHandler,
} from '../controllers/orderController.js';

const router = Router();

// Every order endpoint requires a valid JWT. Customer id comes from the token.
router.use(requireAuth);

router.post('/checkout', createOrderHandler);
// Kept as a compatibility alias for the earlier order creation route.
router.post('/', createOrderHandler);
router.get('/', listOrdersHandler);
router.post('/:orderId/cancel', cancelOrderHandler);
router.get('/:orderId', getOrderHandler);

export default router;
