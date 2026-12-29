import { Router } from 'express';
import { one, exec, now, uid, ensureWallet, audit } from '../db.js';
import { hashPassword, verifyPassword, createSession, revokeSession, revokeUserSessions, publicUser, cookieOptions } from '../security.js';
import { schemas, validate } from '../validate.js';
import { requireAuth, authLimiter, fail, wrap } from '../middleware.js';
import { getWallet } from '../ledger.js';

const r = Router();

async function issue(res, user, req) {
  const { token, expiresAt, csrf } = await createSession(user, req);
  res.cookie('sx_token', token, cookieOptions(expiresAt));
  return { user: publicUser(user), csrf, wallet: user.role === 'user' ? await getWallet(user.id) : null };
}

const INSERT_USER = `INSERT INTO users
  (id,email,name,password_hash,role,avatar,upi_id,country,cohort,device,status,notes,risk_score,created_at,last_active_at)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'active','',0,$11,$12)`;

r.post('/register', authLimiter, wrap(async (req, res, next) => {
  const v = validate(schemas.register, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Please correct the highlighted fields.', v.fields));
  const { name, email, password, upiId } = v.data;
  if (await one('SELECT 1 FROM users WHERE email=$1', [email])) {
    return next(fail(409, 'EMAIL_TAKEN', 'An account with this email already exists.', { email: 'Already registered.' }));
  }
  const ts = now(), id = uid('SX');
  await exec(INSERT_USER, [id, email, name, hashPassword(password), 'user', 0, upiId || null, 'IN', 'Standard', 'Web', ts, ts]);
  await ensureWallet(id);
  const user = await one('SELECT * FROM users WHERE id=$1', [id]);
  await audit(user, 'user.register', 'user', id, { email });
  res.status(201).json(await issue(res, user, req));
}));

r.post('/login', authLimiter, wrap(async (req, res, next) => {
  const v = validate(schemas.login, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Enter your email and password.', v.fields));
  const user = await one('SELECT * FROM users WHERE email=$1', [v.data.email]);
  if (!user || !verifyPassword(v.data.password, user.password_hash)) {
    return next(fail(401, 'BAD_CREDENTIALS', 'Email or password is incorrect.'));
  }
  const scope = req.body?.scope;
  if (scope === 'admin' && user.role !== 'admin') return next(fail(403, 'NOT_ADMIN', 'This account does not have admin access.'));
  if (scope === 'user' && user.role === 'admin') return next(fail(403, 'IS_ADMIN', 'Use the admin console to sign in with this account.'));
  await exec('UPDATE users SET last_active_at=$1 WHERE id=$2', [now(), user.id]);
  await audit(user, 'auth.login', 'user', user.id, { scope: scope || 'user' });
  res.json(await issue(res, user, req));
}));

r.post('/logout', requireAuth, wrap(async (req, res) => {
  await revokeSession(req.session.id);
  res.clearCookie('sx_token', { path: '/' });
  res.json({ ok: true });
}));

r.get('/me', wrap(async (req, res) => {
  if (!req.user) return res.json({ user: null });
  res.json({
    user: publicUser(req.user),
    csrf: req.session.csrf_token,
    wallet: req.user.role === 'user' ? await getWallet(req.user.id) : null
  });
}));

r.patch('/profile', requireAuth, wrap(async (req, res, next) => {
  const v = validate(schemas.profile, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Please correct the highlighted fields.', v.fields));
  await exec('UPDATE users SET name=$1, avatar=$2, upi_id=$3 WHERE id=$4',
    [v.data.name, v.data.avatar, v.data.upiId || null, req.user.id]);
  const user = await one('SELECT * FROM users WHERE id=$1', [req.user.id]);
  await audit(user, 'user.profile.update', 'user', user.id, {});
  res.json({ user: publicUser(user) });
}));

r.post('/password', requireAuth, authLimiter, wrap(async (req, res, next) => {
  const current = String(req.body?.current || ''), nextPw = String(req.body?.next || '');
  if (nextPw.length < 8) return next(fail(400, 'VALIDATION', 'New password must be at least 8 characters.', { next: 'Too short.' }));
  if (!verifyPassword(current, req.user.password_hash)) return next(fail(403, 'BAD_CREDENTIALS', 'Current password is incorrect.', { current: 'Incorrect.' }));
  await exec('UPDATE users SET password_hash=$1 WHERE id=$2', [hashPassword(nextPw), req.user.id]);
  await revokeUserSessions(req.user.id, req.session.id);
  await audit(req.user, 'auth.password.change', 'user', req.user.id, {});
  res.json({ ok: true });
}));

export default r;
