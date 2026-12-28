/**
 * Server-authoritative earning. Credit + session update + daily claim commit
 * in ONE transaction, so a crash can never leave money credited without the
 * duplicate-protection row written.
 */
import { Router } from 'express';
import { one, tx, now, uid, dayKey, getSettings, audit } from '../db.js';
import { requireAuth, requireActive, earnLimiter, fail, wrap } from '../middleware.js';
import { schemas, validate } from '../validate.js';
import { creditIn, lockWallets } from '../ledger.js';

const r = Router();
r.use(requireAuth, earnLimiter);

const TOLERANCE = 1.25;

async function loadContent(kind, id, s) {
  if (kind === 'video') {
    const v = await one('SELECT * FROM videos WHERE id=$1 AND enabled = TRUE', [id]);
    if (!v) return null;
    return {
      title: v.title, durationMs: v.duration_seconds * 1000,
      requiredMs: Math.max(5000, Math.ceil(v.duration_seconds * s.watch_required_ratio) * 1000),
      reward: v.reward_paise ?? s.video_reward_paise
    };
  }
  const a = await one('SELECT * FROM ads WHERE id=$1 AND enabled = TRUE', [id]);
  if (!a) return null;
  const k = dayKey();
  if ((a.start_date && k < a.start_date) || (a.end_date && k > a.end_date)) return null;
  return { title: a.advertiser, durationMs: a.duration_seconds * 1000, requiredMs: a.duration_seconds * 1000, reward: a.reward_paise ?? s.ad_reward_paise };
}

async function eligibility(t, userId, kind, contentId, s) {
  const day = dayKey();
  if (await t.one('SELECT 1 FROM daily_claims WHERE user_id=$1 AND day=$2 AND kind=$3 AND content_id=$4', [userId, day, kind, contentId])) {
    return { ok: false, code: 'ALREADY_EARNED', message: 'You already earned from this today.' };
  }
  const c = await t.one('SELECT video_count, ad_count FROM daily_counters WHERE user_id=$1 AND day=$2', [userId, day]);
  const used = kind === 'video' ? (c?.video_count || 0) : (c?.ad_count || 0);
  const limit = kind === 'video' ? s.daily_video_limit : s.daily_ad_limit;
  if (used >= limit) return { ok: false, code: 'DAILY_LIMIT', message: 'Daily reward limit reached.' };
  return { ok: true, used, limit, day };
}

/** Atomic: ledger credit + session mark + daily claim + counter. */
async function settleSession(session) {
  const s = await getSettings();
  return tx(async t => {
    await lockWallets(t, [session.user_id]);
    const el = await eligibility(t, session.user_id, session.kind, session.content_id, s);
    if (!el.ok) return { blocked: true, ...el };
    const meta = { contentId: session.content_id, title: session.title, sessionId: session.id };
    const description = (session.kind === 'video' ? 'Video reward — ' : 'Ad reward — ') + session.title;
    const result = await creditIn(t, session.user_id, {
      type: session.kind === 'video' ? 'video' : 'ad',
      amount: session.reward_paise, description, meta, sessionId: session.id,
      settle: session.kind === 'video' ? 'available' : 'pending'
    });
    await t.exec(`UPDATE watch_sessions SET status='credited', credited_at=$1 WHERE id=$2`, [now(), session.id]);
    await t.exec('INSERT INTO daily_claims (user_id, day, kind, content_id) VALUES ($1,$2,$3,$4)',
      [session.user_id, el.day, session.kind, session.content_id]);
    await t.exec(
      `INSERT INTO daily_counters (user_id, day, video_count, ad_count) VALUES ($1,$2,$3,$4)
       ON CONFLICT (user_id, day) DO UPDATE SET
         video_count = daily_counters.video_count + EXCLUDED.video_count,
         ad_count = daily_counters.ad_count + EXCLUDED.ad_count`,
      [session.user_id, el.day, session.kind === 'video' ? 1 : 0, session.kind === 'ad' ? 1 : 0]);
    return { blocked: false, ...result };
  });
}

r.post('/sessions', requireActive, wrap(async (req, res, next) => {
  const v = validate(schemas.startSession, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Invalid session request.', v.fields));
  const s = await getSettings();
  const content = await loadContent(v.data.kind, v.data.contentId, s);
  if (!content) return next(fail(404, 'CONTENT_UNAVAILABLE', 'This content is not available.'));
  const el = await tx(t => eligibility(t, req.user.id, v.data.kind, v.data.contentId, s));
  const ts = now(), id = uid('WCH');
  await tx(t => t.exec(
    `INSERT INTO watch_sessions (id,user_id,kind,content_id,title,duration_ms,required_ms,reward_paise,frontier_ms,started_at,last_heartbeat,status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,$9,$10,'active')`,
    [id, req.user.id, v.data.kind, v.data.contentId, content.title, content.durationMs, content.requiredMs, content.reward, ts, ts]));
  res.status(201).json({
    session: { id, kind: v.data.kind, contentId: v.data.contentId, durationMs: content.durationMs, requiredMs: content.requiredMs, reward: content.reward },
    eligible: el.ok, reason: el.ok ? null : el.message, reasonCode: el.ok ? null : el.code
  });
}));

r.post('/sessions/:id/heartbeat', requireActive, wrap(async (req, res, next) => {
  const v = validate(schemas.heartbeat, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Invalid progress value.', v.fields));

  const updated = await tx(async t => {
    const s = await t.one('SELECT * FROM watch_sessions WHERE id=$1 AND user_id=$2 FOR UPDATE', [req.params.id, req.user.id]);
    if (!s) return null;
    if (s.status === 'credited') return { session: s, already: true };
    const ts = now();
    const sinceBeat = Math.max(0, ts - s.last_heartbeat);
    const sinceStart = Math.max(0, ts - s.started_at);
    const allowed = Math.min(s.frontier_ms + sinceBeat * TOLERANCE + 500, sinceStart * TOLERANCE + 1000, s.duration_ms);
    const frontier = Math.max(s.frontier_ms, Math.min(v.data.positionMs, allowed));
    const completed = frontier >= s.required_ms;
    await t.exec(
      `UPDATE watch_sessions SET frontier_ms=$1, last_heartbeat=$2,
       completed_at = COALESCE(completed_at, $3), status=$4 WHERE id=$5`,
      [frontier, ts, completed ? ts : null, completed ? 'completed' : 'active', s.id]);
    return { session: { ...s, frontier_ms: frontier }, completed, already: false };
  });

  if (!updated) return next(fail(404, 'SESSION_NOT_FOUND', 'Session not found.'));
  if (updated.already) return res.json({ frontierMs: updated.session.frontier_ms, credited: true, reward: updated.session.reward_paise });
  if (!updated.completed) {
    return res.json({ frontierMs: updated.session.frontier_ms, completed: false, credited: false, requiredMs: updated.session.required_ms });
  }

  let out;
  try { out = await settleSession(updated.session); }
  catch (err) {
    if (err.code === '23505') return res.json({ frontierMs: updated.session.frontier_ms, completed: true, credited: true, duplicate: true, reward: updated.session.reward_paise });
    return next(err);
  }
  if (out.blocked) {
    return res.json({ frontierMs: updated.session.frontier_ms, completed: true, credited: false, blocked: true, reason: out.message, reasonCode: out.code });
  }
  await audit(req.user, 'earn.credit', 'ledger', out.id, { kind: updated.session.kind, contentId: updated.session.content_id, amount: updated.session.reward_paise });
  res.json({
    frontierMs: updated.session.frontier_ms, completed: true, credited: true, reward: updated.session.reward_paise,
    transactionId: out.id, releaseAt: out.releaseAt || null,
    settlement: updated.session.kind === 'video' ? 'available' : 'pending', wallet: out.wallet
  });
}));

r.post('/sessions/:id/claim', requireActive, wrap(async (req, res, next) => {
  const s = await one('SELECT * FROM watch_sessions WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
  if (!s) return next(fail(404, 'SESSION_NOT_FOUND', 'Session not found.'));
  if (s.kind !== 'ad') return next(fail(400, 'NOT_CLAIMABLE', 'Video rewards credit automatically.'));
  if (s.status === 'credited') return next(fail(409, 'ALREADY_CREDITED', 'Reward already claimed for this session.'));
  if (s.frontier_ms < s.required_ms) return next(fail(400, 'NOT_ELIGIBLE', 'Watch the full advertisement before claiming.'));
  let out;
  try { out = await settleSession(s); }
  catch (err) { if (err.code === '23505') return next(fail(409, 'ALREADY_CREDITED', 'Reward already credited.')); return next(err); }
  if (out.blocked) return next(fail(409, out.code, out.message));
  await audit(req.user, 'earn.claim', 'ledger', out.id, { kind: 'ad', contentId: s.content_id });
  res.json({ transactionId: out.id, releaseAt: out.releaseAt, reward: s.reward_paise, wallet: out.wallet });
}));

r.post('/sessions/:id/abandon', requireAuth, wrap(async (req, res) => {
  await tx(t => t.exec(`UPDATE watch_sessions SET status='abandoned' WHERE id=$1 AND user_id=$2 AND status='active'`, [req.params.id, req.user.id]));
  res.json({ ok: true });
}));

r.post('/presence', requireAuth, wrap(async (req, res) => {
  await tx(t => t.exec('UPDATE users SET last_active_at=$1 WHERE id=$2', [now(), req.user.id]));
  res.json({ ok: true });
}));

export default r;
