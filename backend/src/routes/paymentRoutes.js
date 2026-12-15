import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { receiptUpload } from '../middleware/receiptUpload.js';
import {
  getPaymentHandler,
  getReceiptHandler,
  initOnlinePaymentHandler,
  listBankAccountsHandler,
  listPaymentsHandler,
  submitBankTransferHandler,
  uploadReceiptHandler,
  webhookHandler,
} from '../controllers/paymentController.js';

const router = Router();

// Provider webhook: public route, protected by signature verification inside
// the controller. It must stay before the JWT-protected routes.
router.post('/webhooks/:provider', webhookHandler);

// Customers need a valid JWT for all other payment endpoints.
router.get('/bank-transfer/accounts', requireAuth, listBankAccountsHandler);
router.post('/bank-transfer', requireAuth, submitBankTransferHandler);
router.post('/online', requireAuth, initOnlinePaymentHandler);

router.get('/:paymentId/receipt', requireAuth, getReceiptHandler);
router.post(
  '/:paymentId/receipt',
  requireAuth,
  receiptUpload.single('receipt'),
  uploadReceiptHandler
);

router.get('/:paymentId', requireAuth, getPaymentHandler);
router.get('/', requireAuth, listPaymentsHandler);

export default router;
