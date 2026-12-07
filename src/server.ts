import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool } from './db/pool.js';
import { createDeps } from './deps.js';

const config = loadConfig();
const db = createPool(config.DATABASE_URL);
const deps = createDeps(config, db);
const app = createApp(deps);

const server = app.listen(config.PORT, () => {
  console.log(`Deadliner is running at ${config.APP_URL} (${config.NODE_ENV})`);
});

// Move goals past their deadlines every few minutes while the server is awake.
const lifecycleTimer = setInterval(() => {
  deps.lifecycle.advance().catch((err: Error) => console.error('Goal lifecycle failed:', err.message));
}, 5 * 60_000);
lifecycleTimer.unref();

// Clean up expired sessions once an hour.
const cleanup = setInterval(() => {
  deps.sessions.deleteExpired().catch((err: Error) => console.error('Session cleanup failed:', err.message));
}, 60 * 60_000);
cleanup.unref();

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
