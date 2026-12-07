import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express } from 'express';
import { loadSession } from './auth/middleware.js';
import type { Deps } from './deps.js';
import { errorHandler, notFound } from './middleware/errors.js';
import { securityHeaders } from './middleware/security.js';
import { authRouter } from './routes/auth.js';
import { goalsRouter } from './routes/goals.js';
import { onboardingRouter } from './routes/onboarding.js';
import { pagesRouter } from './routes/pages.js';
import { settingsRouter } from './routes/settings.js';

const PUBLIC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp(deps: Deps): Express {
  const { config, db } = deps;
  const app = express();

  app.disable('x-powered-by');
  // Behind the host's proxy, trust X-Forwarded-For for the real client IP.
  app.set('trust proxy', config.isProduction ? 1 : false);

  app.use(securityHeaders({ isProduction: config.isProduction }));
  app.use(
    express.static(PUBLIC_DIR, {
      index: false,
      maxAge: config.isProduction ? '7d' : 0,
    }),
  );

  // Used by the host to check the app is alive. Also verifies the database connection.
  app.get('/health', async (_req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ok', database: 'ok', uptime: Math.round(process.uptime()) });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'unreachable' });
    }
  });

  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(loadSession(deps.sessions, config.isProduction));

  app.use(pagesRouter());
  app.use(goalsRouter(deps));
  app.use(authRouter(deps));
  app.use(onboardingRouter(deps));
  app.use(settingsRouter(deps));

  app.use(notFound);
  app.use(errorHandler({ isProduction: config.isProduction }));

  return app;
}
