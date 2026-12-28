import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { receiptUpload } from '../middleware/receiptUpload.js';
import {
  cancelChapaPaymentHandler,
  completeSimulatedPaymentHandler,
  getChapaMethodsHandler,
  getPaymentHandler,
  getReceiptHandler,
  initOnlinePaymentHandler,
  initiateSimulatedPaymentHandler,
  listBankAccountsHandler,
  listPaymentsHandler,
  submitBankTransferHandler,
  uploadReceiptHandler,
  verifyChapaPaymentHandler,
  webhookHandler,
} from '../controllers/paymentController.js';

const router = Router();

// Provider webhook: public route, protected by signature verification inside
// the controller. It must stay before the JWT-protected routes.
router.post('/webhooks/:provider', webhookHandler);

// Customers need a valid JWT for all other payment endpoints.
router.get('/bank-transfer/accounts', requireAuth, listBankAccountsHandler);
router.post('/bank-transfer', requireAuth, submitBankTransferHandler);

// Chapa hosted checkout (test mode). /online is kept as a compatibility alias.
router.get('/chapa/methods', requireAuth, getChapaMethodsHandler);
router.post('/chapa/initiate', requireAuth, initOnlinePaymentHandler);
router.post('/online', requireAuth, initOnlinePaymentHandler);

// SIMULATED PAYMENT (academic demonstration only). No real bank or gateway is
// contacted by these endpoints.
router.post('/simulated/initiate', requireAuth, initiateSimulatedPaymentHandler);
router.post('/simulated/:paymentId/complete', requireAuth, completeSimulatedPaymentHandler);

router.post('/:paymentId/chapa/verify', requireAuth, verifyChapaPaymentHandler);
router.post('/:paymentId/cancel', requireAuth, cancelChapaPaymentHandler);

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
