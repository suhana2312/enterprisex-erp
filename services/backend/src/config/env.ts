import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  BACKEND_PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().default('postgresql://enterprisex_app:change_me@localhost:5432/enterprisex'),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  JWT_ACCESS_SECRET: z.string().min(16).default('dev_only_access_secret_replace_me'),
  JWT_REFRESH_SECRET: z.string().min(16).default('dev_only_refresh_secret_replace_me'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  PYTHON_SERVICE_URL: z
    .string()
    .default('http://localhost:8000')
    .transform((v) => (v.startsWith('http://') || v.startsWith('https://') ? v : `https://${v}`)),
  INTERNAL_SERVICE_TOKEN: z.string().default('dev_internal_token'),
  AI_ENABLED: z.string().transform((v) => v !== 'false').default('true'),
});

export const env = envSchema.parse(process.env);
