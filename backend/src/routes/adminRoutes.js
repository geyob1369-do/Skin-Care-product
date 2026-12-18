import { Router } from 'express';
import { requireAdmin } from '../middleware/adminAuth.js';
import { adminLoginRateLimit } from '../middleware/adminLoginRateLimit.js';
import {
  adminLogin,
  getAdminMe,
  listAdminsHandler,
  setAdminStatusHandler,
} from '../controllers/adminAuthController.js';
import {
  createAdminBankAccountHandler,
  getAdminBankAccountHandler,
  listAdminBankAccountsHandler,
  setAdminBankAccountStatusHandler,
  updateAdminBankAccountHandler,
} from '../controllers/adminBankAccountController.js';
import {
  approveAdminPaymentHandler,
  getAdminPaymentHandler,
  getAdminReceiptHandler,
  listAwaitingReviewPaymentsHandler,
  rejectAdminPaymentHandler,
} from '../controllers/adminPaymentController.js';
import {
  getReconciliationIssueHandler,
  listReconciliationIssuesHandler,
  resolveReconciliationIssueHandler,
} from '../controllers/adminReconciliationController.js';
import {
  adjustAdminProductStockHandler,
  createAdminProductHandler,
  getAdminProductHandler,
  listAdminProductsHandler,
  listInventoryAdjustmentsHandler,
  setAdminProductStatusHandler,
  updateAdminProductHandler,
} from '../controllers/adminProductController.js';
import { getAdminDashboardSummaryHandler } from '../controllers/adminDashboardController.js';
import {
  getAdminOrderHandler,
  getAdminOrderPaymentsHandler,
  listAdminOrdersHandler,
  updateAdminOrderStatusHandler,
} from '../controllers/adminOrderController.js';

const router = Router();

// Public admin login with rate limiting. There is no public admin registration.
router.post('/auth/login', adminLoginRateLimit, adminLogin);

// Every other admin endpoint requires a valid active admin token.
router.use(requireAdmin);

router.get('/auth/me', getAdminMe);
router.get('/admins', listAdminsHandler);
router.patch('/admins/:id/status', setAdminStatusHandler);

// Bank accounts.
router.get('/bank-accounts', listAdminBankAccountsHandler);
router.post('/bank-accounts', createAdminBankAccountHandler);
router.get('/bank-accounts/:id', getAdminBankAccountHandler);
router.patch('/bank-accounts/:id', updateAdminBankAccountHandler);
router.patch('/bank-accounts/:id/status', setAdminBankAccountStatusHandler);

// Manual payment review. Specific routes before /payments/:id.
router.get('/payments/awaiting-review', listAwaitingReviewPaymentsHandler);
router.get('/payments/:id', getAdminPaymentHandler);
router.get('/payments/:id/receipt', getAdminReceiptHandler);
router.post('/payments/:id/approve', approveAdminPaymentHandler);
router.post('/payments/:id/reject', rejectAdminPaymentHandler);

// Orders and fulfilment.
router.get('/orders', listAdminOrdersHandler);
router.get('/orders/:orderId/payments', getAdminOrderPaymentsHandler);
router.get('/orders/:orderId', getAdminOrderHandler);
router.patch('/orders/:orderId/status', updateAdminOrderStatusHandler);

// Payment reconciliation issues.
router.get('/reconciliation-issues', listReconciliationIssuesHandler);
router.get('/reconciliation-issues/:id', getReconciliationIssueHandler);
router.post('/reconciliation-issues/:id/resolve', resolveReconciliationIssueHandler);

// Products and inventory.
router.get('/products', listAdminProductsHandler);
router.post('/products', createAdminProductHandler);
router.get('/products/:id', getAdminProductHandler);
router.patch('/products/:id', updateAdminProductHandler);
router.patch('/products/:id/status', setAdminProductStatusHandler);
router.post('/products/:id/stock', adjustAdminProductStockHandler);
router.get('/products/:id/inventory-adjustments', listInventoryAdjustmentsHandler);

// Dashboard summary.
router.get('/dashboard/summary', getAdminDashboardSummaryHandler);

export default router;
