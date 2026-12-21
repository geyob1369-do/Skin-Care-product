import { Router } from 'express';
import { testDatabaseConnection } from '../config/database.js';
import adminRoutes from './adminRoutes.js';
import authRoutes from './authRoutes.js';
import cartRoutes from './cartRoutes.js';
import categoryRoutes from './categoryRoutes.js';
import orderRoutes from './orderRoutes.js';
import paymentRoutes from './paymentRoutes.js';
import productRoutes from './productRoutes.js';
import userRoutes from './userRoutes.js';
import { getProductImageHandler } from '../controllers/productImageController.js';

const router = Router();

router.use('/api/admin', adminRoutes);
router.use('/api/auth', authRoutes);
router.use('/api/cart', cartRoutes);
router.use('/api/categories', categoryRoutes);
router.use('/api/orders', orderRoutes);
router.use('/api/payments', paymentRoutes);
router.use('/api/products', productRoutes);
router.use('/api/users', userRoutes);

// Public read-only product images (uploaded by admins). Only generated file
// names are served; private payment receipts are never available here.
router.get('/api/product-images/:filename', getProductImageHandler);

router.get('/', (req, res) => {
  res.json({
    name: 'Local Skincare API',
    message: 'Welcome to the Local Skincare Ethiopia API.',
    health: '/api/health',
  });
});

router.get('/api/health', async (req, res) => {
  const db = await testDatabaseConnection();

  if (db.connected) {
    return res.status(200).json({
      status: 'ok',
      service: 'local-skincare-backend',
      database: 'connected',
      timestamp: new Date().toISOString(),
    });
  }

  return res.status(503).json({
    status: 'degraded',
    service: 'local-skincare-backend',
    database: 'disconnected',
    databaseError: db.error,
    timestamp: new Date().toISOString(),
  });
});

export default router;
