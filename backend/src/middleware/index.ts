import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { ZodError, type ZodTypeAny, type z } from 'zod';
import { config } from '../config.js';
import { HttpError, unauthorized } from '../lib/errors.js';
import { safeEqual } from '../lib/crypto.js';

export const COOKIE_NAME = 'jp_session';

export interface SessionUser {
  sub: string;
  email: string;
}

export function signSession(user: SessionUser): string {
  return jwt.sign(user, config().JWT_SECRET, { expiresIn: '7d' });
}

/** Requires a valid session cookie (or Bearer token for API clients/tests). */
export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = req.cookies?.[COOKIE_NAME] ?? (header?.startsWith('Bearer ') ? header.slice(7) : undefined);
  if (!token) return next(unauthorized());
  try {
    (req as any).user = jwt.verify(token, config().JWT_SECRET) as SessionUser;
    next();
  } catch {
    next(unauthorized('Session expired — please sign in again'));
  }
}

/** CSRF defence for cookie auth: state-changing requests must come from an allowed origin. */
export function originCheck(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (!origin) return next(); // non-browser clients; browsers always send Origin on cross-site writes
  const allowed = config().CORS_ORIGIN.split(',').map((s) => s.trim());
  const host = req.headers.host;
  let sameHost = false;
  try {
    sameHost = new URL(origin).host === host;
  } catch {
    /* ignore */
  }
  if (sameHost || allowed.includes(origin)) return next();
  next(new HttpError(403, 'Cross-origin request blocked', undefined, 'FORBIDDEN_ORIGIN'));
}

/** Shared-secret auth for the n8n → backend callbacks. */
export function requireInternal(req: Request, _res: Response, next: NextFunction) {
  const t = req.headers['x-internal-token'];
  if (typeof t !== 'string' || !safeEqual(t, config().INTERNAL_API_TOKEN)) {
    return next(new HttpError(401, 'Invalid internal token', undefined, 'UNAUTHORIZED'));
  }
  next();
}

export function validateBody<S extends ZodTypeAny>(schema: S) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const r = schema.safeParse(req.body);
    if (!r.success) return next(r.error);
    req.body = r.data as z.infer<S>;
    next();
  };
}

export function notFoundHandler(_req: Request, _res: Response, next: NextFunction) {
  next(new HttpError(404, 'Route not found', undefined, 'NOT_FOUND'));
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        fields: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    });
  }
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: { code: err.code ?? 'ERROR', message: err.message, details: err.details } });
  }
  const e = err as any;
  if (e?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'BAD_JSON', message: 'Request body is not valid JSON' } });
  }
  if (e?.type === 'entity.too.large' || e?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ error: { code: 'TOO_LARGE', message: 'Payload too large' } });
  }
  if (e?.code === 'P2025') return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Record not found' } });
  console.error(`[error] ${req.method} ${req.path}:`, e?.stack ?? e);
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Unexpected server error' } });
}
