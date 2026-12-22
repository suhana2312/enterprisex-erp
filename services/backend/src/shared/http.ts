import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function ok<T>(res: Response, data: T, statusCode = 200, meta?: Record<string, unknown>) {
  return res.status(statusCode).json({
    success: true,
    correlationId: res.locals.correlationId,
    data,
    ...(meta ? { meta } : {}),
  });
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  const correlationId = res.locals.correlationId;

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      correlationId,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      correlationId,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    });
  }

  // Never leak stack traces or internal DB/credential details to clients
  return res.status(500).json({
    success: false,
    correlationId,
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred',
    },
  });
}
