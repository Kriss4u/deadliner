import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express } from 'express';
import type { Config } from './config.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { securityHeaders } from './middleware/security.js';
import { pagesRouter } from './routes/pages.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp(config: Config): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.isProduction ? 1 : false);

  app.use(securityHeaders({ isProduction: config.isProduction }));
  app.use(
    express.static(PUBLIC_DIR, {
      index: false,
      maxAge: config.isProduction ? '7d' : 0,
    }),
  );
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', uptime: Math.round(process.uptime()) });
  });

  app.use(pagesRouter());

  app.use(notFound);
  app.use(errorHandler({ isProduction: config.isProduction }));

  return app;
}
