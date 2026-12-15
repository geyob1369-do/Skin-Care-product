import express from 'express';
import routes from './routes/index.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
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

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

export default createApp;
