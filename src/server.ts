import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool } from './db/pool.js';

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
const app = createApp(config, db);

const server = app.listen(config.PORT, () => {
  console.log(`Deadliner is running at ${config.APP_URL} (${config.NODE_ENV})`);
});

// Finish in-flight requests and close DB connections before exiting
// (Ctrl+C locally, redeploys on the host).
function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down...`);
  server.close(() => {
    db.end().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
