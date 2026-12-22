import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { v4 as uuidv4 } from 'uuid';
import { env } from './config/env.js';
import aiGatewayRoutes from './modules/ai/ai-gateway.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import financeRoutes from './modules/finance/finance.routes.js';
import integrationRoutes from './modules/integrations/integrations.routes.js';
import inventoryRoutes from './modules/inventory/inventory.routes.js';
import procurementRoutes from './modules/procurement/procurement.routes.js';
import salesRoutes from './modules/sales/sales.routes.js';
import { checkDbHealth } from './shared/db.js';
import { errorHandler, ok } from './shared/http.js';
import { ensureDbReady } from './shared/migrate.js';

export function createApp() {
  const app = express();

  app.use(helmet());
  const allowedOrigins = env.CORS_ORIGIN.split(',').map((s) => s.trim());
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin || allowedOrigins.includes('*') || allowedOrigins.includes(origin) || origin.endsWith('.vercel.app')) {
          return cb(null, true);
        }
        return cb(null, false);
      },
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  // Correlation ID & structured request metadata
  app.use((req, res, next) => {
    const corrId = (req.headers['x-correlation-id'] as string) || uuidv4();
    res.locals.correlationId = corrId;
    res.setHeader('X-Correlation-ID', corrId);
    next();
  });

  app.get('/health', (_req, res) => {
    return ok(res, { status: 'healthy', service: 'enterprisex-backend', timestamp: new Date().toISOString() });
  });

  app.get('/ready', async (_req, res) => {
    const migrated = await ensureDbReady();
    const dbReady = migrated || (await checkDbHealth());
    return ok(res, { status: dbReady ? 'ready' : 'degraded_in_memory', dbConnected: dbReady });
  });

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/procurement', procurementRoutes);
  app.use('/api/v1/inventory', inventoryRoutes);
  app.use('/api/v1/sales', salesRoutes);
  app.use('/api/v1/finance', financeRoutes);
  app.use('/api/v1/integrations', integrationRoutes);
  app.use('/api/v1/ai', aiGatewayRoutes);

  app.use(errorHandler);
  return app;
}
