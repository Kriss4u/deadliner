import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express } from 'express';
import type { Config } from './config.js';
import type { Db } from './db/pool.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { securityHeaders } from './middleware/security.js';
import { pagesRouter } from './routes/pages.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp(config: Config, db: Db): Express {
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

  // Used by the host to check the app is alive. Also verifies the database connection.
  app.get('/health', async (_req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ok', database: 'ok', uptime: Math.round(process.uptime()) });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'unreachable' });
    }
  });

  app.use(pagesRouter());

  app.use(notFound);
  app.use(errorHandler({ isProduction: config.isProduction }));

  return app;
}
