import { Router } from 'express';

const router = Router();

router.get('/', (req, res) => {
  res.json({
    name: 'Local Skincare API',
    message: 'Welcome to the Local Skincare Ethiopia API.',
    health: '/api/health',
  });
});

router.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'local-skincare-backend',
    timestamp: new Date().toISOString(),
  });
});

export default router;
