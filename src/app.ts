import express, { type Express } from 'express';
import type { Config } from './config.js';

export function createApp(config: Config): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.isProduction ? 1 : false);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', uptime: Math.round(process.uptime()) });
  });

  return app;
}
