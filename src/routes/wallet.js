import { Router } from 'express';
import { one, q, now, getSettings, audit } from '../db.js';
import { requireAuth, requireActive, withdrawLimiter, fail, wrap } from '../middleware.js';
import { schemas, validate, parsePaise } from '../validate.js';
import { getWallet, listLedger, reserveWithdrawal } from '../ledger.js';

const r = Router();
r.use(requireAuth);

r.get('/', wrap(async (req, res) => {
  const s = await getSettings();
  const day = new Date().toLocaleDateString('en-CA');
  const c = await one('SELECT video_count, ad_count FROM daily_counters WHERE user_id=$1 AND day=$2', [req.user.id, day]);
  res.json({
    wallet: await getWallet(req.user.id),
    settings: {
      videoReward: s.video_reward_paise, adReward: s.ad_reward_paise,
      minWithdraw: s.min_withdraw_paise, pendingVerifySeconds: s.pending_verify_seconds,
      dailyVideoLimit: s.daily_video_limit, dailyAdLimit: s.daily_ad_limit
    },
    daily: { video: c?.video_count || 0, ad: c?.ad_count || 0 }
  });
}));

r.get('/transactions', wrap(async (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
  res.json({ transactions: await listLedger(req.user.id, { limit }) });
}));

r.get('/withdrawals', wrap(async (req, res) => {
  const rows = await q('SELECT * FROM withdrawals WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50', [req.user.id]);
  res.json({
    withdrawals: rows.map(w => ({
      id: w.id, amount: w.amount_paise, upiId: w.upi_id, status: w.status,
      reason: w.reason, createdAt: w.created_at, decidedAt: w.decided_at
    }))
  });
}));

r.post('/withdrawals', requireActive, withdrawLimiter, wrap(async (req, res, next) => {
  const v = validate(schemas.withdrawal, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Please correct the highlighted fields.', v.fields));
  const amount = parsePaise(v.data.amount);
  if (amount === null) return next(fail(400, 'VALIDATION', 'Enter a valid amount.', { amount: 'Invalid amount.' }));
  const key = String(req.get('idempotency-key') || '').slice(0, 80) || null;
  let result;
  try { result = await reserveWithdrawal(req.user.id, { amount, upiId: v.data.upiId, idempotencyKey: key }); }
  catch (err) {
    if (err.code === '23505' && key) {
      const prior = await one('SELECT * FROM withdrawals WHERE idempotency_key=$1 AND user_id=$2', [key, req.user.id]);
      if (prior) return res.json({ withdrawal: { id: prior.id, amount: prior.amount_paise, status: prior.status }, wallet: await getWallet(req.user.id) });
    }
    return next(fail(err.status || 400, err.code || 'WITHDRAWAL_FAILED', err.message));
  }
  if (!result.duplicate) await audit(req.user, 'withdrawal.request', 'withdrawal', result.id, { amount, upiId: v.data.upiId });
  res.status(result.duplicate ? 200 : 201).json({
    withdrawal: { id: result.id, amount, status: 'processing' }, wallet: result.wallet
  });
}));

r.get('/activity', wrap(async (req, res) => {
  const rows = await q('SELECT created_at, type, amount_paise, status FROM ledger WHERE user_id=$1 AND created_at > $2',
    [req.user.id, now() - 7 * 86400000]);
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now() - i * 86400000), key = d.toLocaleDateString('en-CA');
    const earned = rows.filter(x => ['video', 'ad', 'bonus'].includes(x.type) && x.status !== 'reversed'
      && new Date(x.created_at).toLocaleDateString('en-CA') === key).reduce((s, x) => s + x.amount_paise, 0);
    days.push({ day: key, label: d.toLocaleDateString('en-IN', { weekday: 'short' }), earned });
  }
  res.json({ days });
}));

export default r;
