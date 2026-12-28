import rateLimit from 'express-rate-limit';
import { readSession } from './security.js';
import { exec, now } from './db.js';
import { config } from './config.js';

export class HttpError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

export async function attachUser(req, _res, next) {
  try {
    const auth = await readSession(req.cookies?.sx_token);
    if (auth) {
      req.user = auth.user;
      req.session = auth.session;
      if (now() - auth.user.last_active_at > 30000) {
        exec('UPDATE users SET last_active_at=$1 WHERE id=$2', [now(), auth.user.id]).catch(() => {});
      }
    }
    next();
  } catch (err) { next(err); }
}

export function requireAuth(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'UNAUTHENTICATED', 'Please sign in to continue.'));
  next();
}

export function requireRole(role) {
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'UNAUTHENTICATED', 'Please sign in to continue.'));
    if (req.user.role !== role) return next(new HttpError(403, 'FORBIDDEN', 'This area requires ' + role + ' access.'));
    next();
  };
}

export function csrf(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (!req.session) return next();
  const sent = req.get('x-csrf-token');
  if (!sent || sent !== req.session.csrf_token) {
    return next(new HttpError(403, 'CSRF', 'Invalid or missing CSRF token. Reload the page.'));
  }
  next();
}

/** Real suspension enforcement, checked against the database on every write. */
export async function requireActive(req, _res, next) {
  try {
    const u = req.user;
    if (!u) return next(new HttpError(401, 'UNAUTHENTICATED', 'Please sign in to continue.'));
    if (u.status === 'suspended') {
      if (u.susp_until && u.susp_until <= now()) {
        await exec(`UPDATE users SET status='active', susp_reason=NULL, susp_note=NULL, susp_at=NULL, susp_until=NULL, susp_by=NULL WHERE id=$1`, [u.id]);
        req.user.status = 'active';
        return next();
      }
      return next(new HttpError(403, 'ACCOUNT_SUSPENDED', u.susp_reason || 'Your account is suspended.'));
    }
    next();
  } catch (err) { next(err); }
}

const limited = (windowMs, limit, message) => rateLimit({
  windowMs, limit, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message } }
});
export const authLimiter = limited(15 * 60 * 1000, 20, 'Too many attempts. Try again in a few minutes.');
export const earnLimiter = limited(60 * 1000, 240, 'Too many requests. Slow down.');
export const withdrawLimiter = limited(60 * 60 * 1000, 10, 'Too many withdrawal attempts. Try later.');

export function notFound(_req, res) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Endpoint not found.' } });
}

const PG_MAP = {
  '23505': [409, 'DUPLICATE', 'That record already exists.'],
  '23503': [400, 'INVALID_REFERENCE', 'Referenced record does not exist.'],
  '23514': [400, 'INVALID_VALUE', 'A value violated a database constraint.'],
  '40001': [409, 'RETRY', 'Concurrent update conflict. Please retry.'],
  '40P01': [409, 'RETRY', 'Concurrent update conflict. Please retry.']
};

export function errorHandler(err, _req, res, _next) {
  if (PG_MAP[err.code]) {
    const [status, code, message] = PG_MAP[err.code];
    return res.status(status).json({ error: { code, message } });
  }
  const status = err.status || 500;
  const code = typeof err.code === 'string' && err.code.length < 40 ? err.code : 'INTERNAL';
  if (status >= 500) console.error('[error]', err);
  res.status(status).json({
    error: {
      code,
      message: status >= 500 && config.isProd ? 'Something went wrong. Please try again.' : err.message,
      fields: err.fields
    }
  });
}

export function fail(status, code, message, fields) {
  const e = new HttpError(status, code, message);
  if (fields) e.fields = fields;
  return e;
}

/** Wrap async route handlers so rejections reach errorHandler. */
export const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
