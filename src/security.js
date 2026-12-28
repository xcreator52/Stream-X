import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { one, exec, now, uid } from './db.js';

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = crypto.scryptSync(password, salt, SCRYPT.keylen, SCRYPT).toString('hex');
  return `scrypt$${SCRYPT.N}$${salt}$${key}`;
}

export function verifyPassword(password, stored) {
  try {
    const [algo, n, salt, key] = String(stored).split('$');
    if (algo !== 'scrypt') return false;
    const derived = crypto.scryptSync(password, salt, 64, { N: Number(n), r: 8, p: 1 });
    const expected = Buffer.from(key, 'hex');
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch { return false; }
}

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('hex');

export async function createSession(user, req) {
  const id = uid('SES');
  const csrf = randomToken(24);
  const expiresAt = now() + config.sessionDays * 86400000;
  await exec(
    `INSERT INTO auth_sessions (id,user_id,csrf_token,ip,user_agent,created_at,expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id, user.id, csrf, req.ip || null, String(req.get('user-agent') || '').slice(0, 200), now(), expiresAt]);
  const token = jwt.sign({ uid: user.id, sid: id, role: user.role }, config.jwtSecret, { expiresIn: `${config.sessionDays}d` });
  return { token, expiresAt, csrf };
}

export async function readSession(token) {
  if (!token) return null;
  let payload;
  try { payload = jwt.verify(token, config.jwtSecret); } catch { return null; }
  const session = await one('SELECT * FROM auth_sessions WHERE id = $1', [payload.sid]);
  if (!session || session.revoked_at || session.expires_at < now()) return null;
  const user = await one('SELECT * FROM users WHERE id = $1', [session.user_id]);
  if (!user) return null;
  return { user, session };
}

export async function revokeSession(sid) {
  await exec('UPDATE auth_sessions SET revoked_at=$1 WHERE id=$2 AND revoked_at IS NULL', [now(), sid]);
}

export async function revokeUserSessions(userId, exceptSid = null) {
  if (exceptSid) {
    await exec('UPDATE auth_sessions SET revoked_at=$1 WHERE user_id=$2 AND id<>$3 AND revoked_at IS NULL', [now(), userId, exceptSid]);
  } else {
    await exec('UPDATE auth_sessions SET revoked_at=$1 WHERE user_id=$2 AND revoked_at IS NULL', [now(), userId]);
  }
}

export const cookieOptions = (expiresAt) => ({
  httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, path: '/', expires: new Date(expiresAt)
});

export const publicUser = (u) => ({
  id: u.id, name: u.name, email: u.email, role: u.role, avatar: u.avatar, upiId: u.upi_id,
  country: u.country, cohort: u.cohort, device: u.device, status: u.status, createdAt: u.created_at,
  lastActiveAt: u.last_active_at, notes: u.notes, riskScore: u.risk_score,
  suspension: u.status === 'suspended'
    ? { reason: u.susp_reason, note: u.susp_note, at: u.susp_at, until: u.susp_until, by: u.susp_by }
    : null
});
