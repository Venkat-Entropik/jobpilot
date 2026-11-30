import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { errorHandler, notFoundHandler, originCheck } from './middleware/index.js';
import { coreRouter, publicRouter } from './routes/core.js';
import { internalRouter } from './routes/internal.js';
import { resourcesRouter } from './routes/resources.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors({ origin: config().CORS_ORIGIN.split(',').map((s) => s.trim()), credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.use('/api', originCheck, publicRouter, coreRouter, resourcesRouter);
  app.use('/internal', internalRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
