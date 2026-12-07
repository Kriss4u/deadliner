import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = createApp(config);

const server = app.listen(config.PORT, () => {
  console.log(`Deadliner is running at ${config.APP_URL} (${config.NODE_ENV})`);
});

// Finish in-flight requests before exiting (Ctrl+C locally, redeploys on the host).
function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
