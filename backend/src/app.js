import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import routes from './routes/index.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';

const adminDashboardDir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../frontend/admin'
);

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  // Render terminates HTTPS at its proxy and forwards the original scheme.
  // Trust the single platform proxy so uploaded image URLs use HTTPS.
  app.set('trust proxy', 1);
  // Capture the exact raw body for provider webhooks so signatures can be
  // checked against unmodified bytes before any event data is trusted.
  app.use(
    express.json({
      verify: (req, res, buf) => {
        if (
          typeof req.originalUrl === 'string' &&
          req.originalUrl.startsWith('/api/payments/webhooks/')
        ) {
          req.rawBody = Buffer.from(buf);
        }
      },
    })
  );
  app.use(express.urlencoded({ extended: true }));

  app.use(routes);

  // Serve the seller dashboard from the same origin as the API. Its existing
  // /api requests therefore work locally and on Render without CORS settings.
  app.use('/admin', express.static(adminDashboardDir, {
    index: 'index.html',
    fallthrough: true,
  }));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

export default createApp;
