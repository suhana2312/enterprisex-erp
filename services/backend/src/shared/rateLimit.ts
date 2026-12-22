import { NextFunction, Request, Response } from 'express';
import { AppError } from './http.js';

export function createRateLimiter(opts: { windowMs: number; max: number; keyPrefix: string }) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, _res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${opts.keyPrefix}:${ip}`;
    const now = Date.now();
    const entry = buckets.get(key);

    if (!entry || now > entry.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + opts.windowMs });
      return next();
    }

    entry.count += 1;
    if (entry.count > opts.max) {
      return next(new AppError(429, 'RATE_LIMIT_EXCEEDED', 'Too many requests, please retry later'));
    }
    return next();
  };
}
