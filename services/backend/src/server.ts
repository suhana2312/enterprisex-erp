import pino from 'pino';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { pool } from './shared/db.js';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });
const app = createApp();

const server = app.listen(env.BACKEND_PORT, () => {
  logger.info({ port: env.BACKEND_PORT, env: env.NODE_ENV }, 'EnterpriseX backend listening');
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'Graceful shutdown initiated');
  server.close(async () => {
    await pool.end().catch(() => {});
    logger.info('HTTP server and DB pool closed');
    process.exit(0);
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
