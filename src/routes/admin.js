import { Router } from 'express';
import { q, one, exec, tx, now, uid, getSettings, setSettings, audit, ensureWallet } from '../db.js';
import { requireRole, fail, wrap } from '../middleware.js';
import { schemas, validate, parsePaise } from '../validate.js';
import { hashPassword, publicUser, revokeUserSessions } from '../security.js';
import { getWallet, listLedger, decideWithdrawals, releaseNow, reverseCredit } from '../ledger.js';

const r = Router();
r.use(requireRole('admin'));

const presenceOf = u => u.status === 'suspended' ? 'suspended'
  : (now() - u.last_active_at) < 120000 ? 'online'
  : (now() - u.last_active_at) < 900000 ? 'idle' : 'offline';

async function userDto(u) {
  const counts = await one(
    `SELECT COUNT(*) FILTER (WHERE type='video' AND status<>'reversed') AS videos,
            COUNT(*) FILTER (WHERE type='ad'    AND status<>'reversed') AS ads
     FROM ledger WHERE user_id=$1`, [u.id]);
  return { ...publicUser(u), presence: presenceOf(u), wallet: await getWallet(u.id),
    videosWatched: counts?.videos || 0, adsWatched: counts?.ads || 0 };
}
const dtos = users => Promise.all(users.map(userDto));

/* ---------- overview ---------- */
r.get('/stats', wrap(async (_req, res) => {
  const users = await q('SELECT id, status, created_at, last_active_at FROM users');
  const credits = await one(`SELECT COUNT(*) c, COALESCE(SUM(amount_paise),0) s FROM ledger WHERE type IN ('video','ad','bonus') AND status<>'reversed'`);
  const pend = await one(`SELECT COUNT(*) c, COALESCE(SUM(amount_paise),0) s FROM withdrawals WHERE status='processing'`);
  const done = await one(`SELECT COUNT(*) c, COALESCE(SUM(amount_paise),0) s FROM withdrawals WHERE status='approved'`);
  const pendL = await one(`SELECT COUNT(*) c, COALESCE(SUM(amount_paise),0) s FROM ledger WHERE status='pending'`);
  res.json({
    users: users.length,
    online: users.filter(u => presenceOf(u) === 'online').length,
    suspended: users.filter(u => u.status === 'suspended').length,
    newToday: users.filter(u => now() - u.created_at < 86400000).length,
    rewardsIssued: credits.c, rewardsTotal: credits.s,
    pendingWithdrawals: pend.c, pendingWithdrawalTotal: pend.s,
    completedWithdrawals: done.c, payoutTotal: done.s,
    pendingRewards: pendL.c, pendingRewardTotal: pendL.s
  });
}));

r.get('/activity', wrap(async (_req, res) => {
  const rows = await q('SELECT created_at, type, amount_paise, status FROM ledger WHERE created_at > $1', [now() - 8 * 86400000]);
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now() - i * 86400000), key = d.toLocaleDateString('en-CA');
    const inDay = rows.filter(x => new Date(x.created_at).toLocaleDateString('en-CA') === key);
    days.push({
      day: key, label: d.toLocaleDateString('en-IN', { weekday: 'short' }),
      earned: inDay.filter(x => ['video', 'ad', 'bonus'].includes(x.type) && x.status !== 'reversed').reduce((s, x) => s + x.amount_paise, 0),
      paid: inDay.filter(x => x.type === 'withdrawal' && x.status === 'completed').reduce((s, x) => s + x.amount_paise, 0)
    });
  }
  const mix = await Promise.all(['video', 'ad', 'bonus'].map(async t => ({
    type: t, total: (await one(`SELECT COALESCE(SUM(amount_paise),0) s FROM ledger WHERE type=$1 AND status<>'reversed'`, [t])).s
  })));
  res.json({ days, mix });
}));

r.get('/audit', wrap(async (_req, res) => {
  const rows = await q('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT 100');
  res.json({ entries: rows.map(a => ({
    id: a.id, actor: a.actor_name, action: a.action, targetType: a.target_type, targetId: a.target_id,
    detail: JSON.parse(a.detail_json || '{}'), createdAt: a.created_at
  })) });
}));

/* ---------- users ---------- */
r.get('/users', wrap(async (req, res) => {
  const query = String(req.query.q || '').trim().toLowerCase();
  const status = String(req.query.status || 'all');
  const sort = String(req.query.sort || 'active');
  let rows = await q('SELECT * FROM users');
  if (query) rows = rows.filter(u => [u.name, u.id, u.email, u.upi_id || '', u.country].join(' ').toLowerCase().includes(query));
  if (status === 'online') rows = rows.filter(u => presenceOf(u) === 'online');
  else if (status === 'active') rows = rows.filter(u => u.status === 'active');
  else if (status === 'suspended') rows = rows.filter(u => u.status === 'suspended');
  else if (status === 'admin') rows = rows.filter(u => u.role === 'admin');

  let wallets = new Map();
  if (sort === 'earnings') {
    const ws = await q('SELECT user_id, lifetime_paise FROM wallets');
    wallets = new Map(ws.map(w => [w.user_id, w.lifetime_paise]));
  }
  const rank = { online: 0, idle: 1, offline: 2, suspended: 3 };
  const sorters = {
    active: (a, b) => rank[presenceOf(a)] - rank[presenceOf(b)] || b.last_active_at - a.last_active_at,
    earnings: (a, b) => (wallets.get(b.id) || 0) - (wallets.get(a.id) || 0),
    joined: (a, b) => b.created_at - a.created_at,
    risk: (a, b) => b.risk_score - a.risk_score,
    name: (a, b) => a.name.localeCompare(b.name)
  };
  rows.sort(sorters[sort] || sorters.active);
  res.json({ users: await dtos(rows) });
}));

r.get('/users/:id', wrap(async (req, res, next) => {
  const u = await one('SELECT * FROM users WHERE id=$1', [req.params.id]);
  if (!u) return next(fail(404, 'NOT_FOUND', 'User not found.'));
  const history = await q('SELECT * FROM audit_log WHERE target_type=$1 AND target_id=$2 ORDER BY created_at DESC LIMIT 20', ['user', u.id]);
  const sessions = await q('SELECT id, ip, user_agent, created_at, expires_at, revoked_at FROM auth_sessions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 8', [u.id]);
  const wds = await q('SELECT * FROM withdrawals WHERE user_id=$1 ORDER BY created_at DESC LIMIT 10', [u.id]);
  res.json({
    user: await userDto(u),
    transactions: await listLedger(u.id, { limit: 20 }),
    withdrawals: wds.map(w => ({ id: w.id, amount: w.amount_paise, status: w.status, upiId: w.upi_id, createdAt: w.created_at, reason: w.reason })),
    history: history.map(h => ({ id: h.id, actor: h.actor_name, action: h.action, detail: JSON.parse(h.detail_json || '{}'), createdAt: h.created_at })),
    sessions: sessions.map(s => ({ id: s.id, ip: s.ip, userAgent: s.user_agent, createdAt: s.created_at, expiresAt: s.expires_at, revoked: !!s.revoked_at }))
  });
}));

r.post('/users', wrap(async (req, res, next) => {
  const v = validate(schemas.adminUser, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Please correct the highlighted fields.', v.fields));
  const d = v.data;
  if (!d.email || !d.password) return next(fail(400, 'VALIDATION', 'Email and password are required for a new user.', { email: 'Required.', password: 'Required.' }));
  if (await one('SELECT 1 FROM users WHERE email=$1', [d.email])) return next(fail(409, 'EMAIL_TAKEN', 'Email already registered.', { email: 'Already registered.' }));
  const ts = now(), id = uid('SX');
  await exec(
    `INSERT INTO users (id,email,name,password_hash,role,avatar,upi_id,country,cohort,device,status,notes,risk_score,created_at,last_active_at)
     VALUES ($1,$2,$3,$4,'user',$5,$6,$7,$8,'Web','active',$9,0,$10,$11)`,
    [id, d.email, d.name, hashPassword(d.password), d.avatar, d.upiId || null, d.country, d.cohort, d.notes || '', ts, ts]);
  await ensureWallet(id);
  await audit(req.user, 'user.create', 'user', id, { email: d.email });
  res.status(201).json({ user: await userDto(await one('SELECT * FROM users WHERE id=$1', [id])) });
}));

r.patch('/users/:id', wrap(async (req, res, next) => {
  const u = await one('SELECT * FROM users WHERE id=$1', [req.params.id]);
  if (!u) return next(fail(404, 'NOT_FOUND', 'User not found.'));
  const v = validate(schemas.adminUser, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Please correct the highlighted fields.', v.fields));
  const d = v.data;
  if (d.email && d.email !== u.email && await one('SELECT 1 FROM users WHERE email=$1 AND id<>$2', [d.email, u.id])) {
    return next(fail(409, 'EMAIL_TAKEN', 'Email already registered.', { email: 'Already registered.' }));
  }
  await exec('UPDATE users SET name=$1, email=$2, avatar=$3, upi_id=$4, country=$5, cohort=$6, notes=$7 WHERE id=$8',
    [d.name, d.email || u.email, d.avatar, d.upiId || null, d.country, d.cohort, d.notes || '', u.id]);
  if (d.password) {
    await exec('UPDATE users SET password_hash=$1 WHERE id=$2', [hashPassword(d.password), u.id]);
    await revokeUserSessions(u.id);
  }
  await audit(req.user, 'user.update', 'user', u.id, { fields: Object.keys(d) });
  res.json({ user: await userDto(await one('SELECT * FROM users WHERE id=$1', [u.id])) });
}));

r.post('/users/suspend', wrap(async (req, res, next) => {
  const v = validate(schemas.suspend, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Invalid suspension request.', v.fields));
  const { ids, reason, note, durationMs } = v.data;
  const ts = now(), until = durationMs > 0 ? ts + durationMs : null;
  const done = await tx(async t => {
    const out = [];
    for (const id of [...new Set(ids)].sort()) {
      const u = await t.one('SELECT * FROM users WHERE id=$1 FOR UPDATE', [id]);
      if (!u || u.status === 'suspended' || u.id === req.user.id) continue;
      await t.exec(`UPDATE users SET status='suspended', susp_reason=$1, susp_note=$2, susp_at=$3, susp_until=$4, susp_by=$5 WHERE id=$6`,
        [reason, note || '', ts, until, req.user.name, id]);
      await t.exec(`UPDATE watch_sessions SET status='abandoned' WHERE user_id=$1 AND status IN ('active','completed')`, [id]);
      out.push(id);
    }
    return out;
  });
  if (!done.length) return next(fail(409, 'NOTHING_TO_SUSPEND', 'No eligible accounts selected (already suspended, or your own account).'));
  for (const id of done) await audit(req.user, 'user.suspend', 'user', id, { reason, note, until });
  res.json({ suspended: done });
}));

r.post('/users/restore', wrap(async (req, res, next) => {
  const v = validate(schemas.restore, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Invalid request.', v.fields));
  const done = await tx(async t => {
    const out = [];
    for (const id of [...new Set(v.data.ids)].sort()) {
      const u = await t.one('SELECT * FROM users WHERE id=$1 FOR UPDATE', [id]);
      if (!u || u.status !== 'suspended') continue;
      await t.exec(`UPDATE users SET status='active', susp_reason=NULL, susp_note=NULL, susp_at=NULL, susp_until=NULL, susp_by=NULL, last_active_at=$1 WHERE id=$2`, [now(), id]);
      out.push(id);
    }
    return out;
  });
  if (!done.length) return next(fail(409, 'NOTHING_TO_RESTORE', 'No suspended accounts selected.'));
  for (const id of done) await audit(req.user, 'user.restore', 'user', id, {});
  res.json({ restored: done });
}));

r.post('/users/:id/revoke-sessions', wrap(async (req, res, next) => {
  const u = await one('SELECT * FROM users WHERE id=$1', [req.params.id]);
  if (!u) return next(fail(404, 'NOT_FOUND', 'User not found.'));
  if (u.id === req.user.id) return next(fail(400, 'SELF_REVOKE', 'Use sign out for your own session.'));
  await revokeUserSessions(u.id);
  await audit(req.user, 'user.sessions.revoke', 'user', u.id, {});
  res.json({ ok: true });
}));

r.delete('/users/:id', wrap(async (req, res, next) => {
  const u = await one('SELECT * FROM users WHERE id=$1', [req.params.id]);
  if (!u) return next(fail(404, 'NOT_FOUND', 'User not found.'));
  if (u.id === req.user.id) return next(fail(400, 'SELF_DELETE', 'You cannot delete your own admin account.'));
  if (u.role === 'admin' && (await one(`SELECT COUNT(*) c FROM users WHERE role='admin'`)).c <= 1) {
    return next(fail(400, 'LAST_ADMIN', 'Cannot delete the last admin account.'));
  }
  if ((await getWallet(u.id)).reserved > 0) return next(fail(409, 'FUNDS_RESERVED', 'Resolve pending withdrawals before deleting this user.'));
  await exec('DELETE FROM users WHERE id=$1', [u.id]);
  await audit(req.user, 'user.delete', 'user', u.id, { email: u.email });
  res.json({ ok: true });
}));

/* ---------- ledger ---------- */
r.get('/ledger', wrap(async (_req, res) => {
  const rows = await q('SELECT l.*, u.name FROM ledger l JOIN users u ON u.id=l.user_id ORDER BY l.created_at DESC LIMIT 200');
  res.json({ entries: rows.map(x => ({
    id: x.id, userId: x.user_id, userName: x.name, type: x.type, amount: x.amount_paise, status: x.status,
    description: x.description, createdAt: x.created_at, releaseAt: x.release_at
  })) });
}));
r.post('/ledger/:id/release', wrap(async (req, res, next) => {
  try { await releaseNow(req.params.id); } catch (e) { return next(fail(e.status || 400, e.code, e.message)); }
  await audit(req.user, 'ledger.release', 'ledger', req.params.id, {});
  res.json({ ok: true });
}));
r.post('/ledger/:id/reverse', wrap(async (req, res, next) => {
  const reason = String(req.body?.reason || 'Reversed by admin audit').slice(0, 160);
  try { await reverseCredit(req.params.id, reason, req.user); } catch (e) { return next(fail(e.status || 400, e.code, e.message)); }
  await audit(req.user, 'ledger.reverse', 'ledger', req.params.id, { reason });
  res.json({ ok: true });
}));

/* ---------- settings ---------- */
r.get('/settings', wrap(async (_req, res) => res.json({ settings: await getSettings() })));
r.patch('/settings', wrap(async (req, res, next) => {
  const v = validate(schemas.settings, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Please correct the highlighted fields.', v.fields));
  const d = v.data;
  const patch = {
    video_reward_paise: parsePaise(d.videoReward), ad_reward_paise: parsePaise(d.adReward),
    min_withdraw_paise: parsePaise(d.minWithdraw), pending_verify_seconds: d.pendingVerifySeconds,
    daily_video_limit: d.dailyVideoLimit, daily_ad_limit: d.dailyAdLimit
  };
  if (patch.video_reward_paise < 10 || patch.video_reward_paise > 10000) return next(fail(400, 'VALIDATION', 'Video reward must be ₹0.10–₹100.', { videoReward: 'Out of range.' }));
  if (patch.ad_reward_paise < 10 || patch.ad_reward_paise > 10000) return next(fail(400, 'VALIDATION', 'Ad reward must be ₹0.10–₹100.', { adReward: 'Out of range.' }));
  if (patch.min_withdraw_paise < 1000 || patch.min_withdraw_paise > 100000) return next(fail(400, 'VALIDATION', 'Minimum withdrawal must be ₹10–₹1,000.', { minWithdraw: 'Out of range.' }));
  const settings = await setSettings(patch);
  await audit(req.user, 'settings.update', 'settings', null, patch);
  res.json({ settings });
}));

/* ---------- videos ---------- */
const videoDto = v => ({
  id: v.id, title: v.title, category: v.category, duration: v.duration_seconds, theme: v.theme, seed: v.seed,
  sourceUrl: v.source_url, posterUrl: v.poster_url, description: v.description, reward: v.reward_paise,
  enabled: v.enabled, views: v.views, createdAt: v.created_at, sortOrder: v.sort_order
});
r.get('/videos', wrap(async (_req, res) => {
  res.json({ videos: (await q('SELECT * FROM videos ORDER BY sort_order ASC, created_at DESC')).map(videoDto) });
}));

function videoPayload(d, existing) {
  return {
    title: d.title, category: d.category, duration: d.duration, theme: d.theme,
    seed: existing?.seed ?? Math.floor(Math.random() * 99999), description: d.description || '',
    sourceUrl: d.sourceUrl || null, posterUrl: existing?.poster_url ?? null,
    reward: d.reward === '' || d.reward == null ? null : parsePaise(d.reward), enabled: d.enabled
  };
}
r.post('/videos', wrap(async (req, res, next) => {
  const v = validate(schemas.video, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Please correct the highlighted fields.', v.fields));
  const p = videoPayload(v.data);
  if (p.reward !== null && (p.reward < 10 || p.reward > 10000)) return next(fail(400, 'VALIDATION', 'Override must be ₹0.10–₹100.', { reward: 'Out of range.' }));
  const id = uid('VID'), ts = now();
  const order = ((await one('SELECT COALESCE(MAX(sort_order),0) m FROM videos')).m || 0) + 1;
  await exec(
    `INSERT INTO videos (id,title,category,duration_seconds,theme,seed,source_url,poster_url,description,reward_paise,enabled,views,sort_order,created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,0,$12,$13)`,
    [id, p.title, p.category, p.duration, p.theme, p.seed, p.sourceUrl, p.posterUrl, p.description, p.reward, p.enabled, order, ts]);
  await audit(req.user, 'video.create', 'video', id, { title: p.title });
  res.status(201).json({ video: videoDto(await one('SELECT * FROM videos WHERE id=$1', [id])) });
}));
r.patch('/videos/:id', wrap(async (req, res, next) => {
  const existing = await one('SELECT * FROM videos WHERE id=$1', [req.params.id]);
  if (!existing) return next(fail(404, 'NOT_FOUND', 'Video not found.'));
  const v = validate(schemas.video, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Please correct the highlighted fields.', v.fields));
  const p = videoPayload(v.data, existing);
  await exec('UPDATE videos SET title=$1,category=$2,duration_seconds=$3,theme=$4,description=$5,source_url=$6,reward_paise=$7,enabled=$8 WHERE id=$9',
    [p.title, p.category, p.duration, p.theme, p.description, p.sourceUrl, p.reward, p.enabled, existing.id]);
  await audit(req.user, 'video.update', 'video', existing.id, { title: p.title });
  res.json({ video: videoDto(await one('SELECT * FROM videos WHERE id=$1', [existing.id])) });
}));
r.post('/videos/:id/move', wrap(async (req, res, next) => {
  const rows = await q('SELECT id FROM videos ORDER BY sort_order ASC, created_at DESC');
  const i = rows.findIndex(x => x.id === req.params.id);
  const j = i + (Number(req.body?.dir) === -1 ? -1 : 1);
  if (i < 0 || j < 0 || j >= rows.length) return next(fail(400, 'BAD_MOVE', 'Cannot move further.'));
  rows.splice(j, 0, rows.splice(i, 1)[0]);
  await tx(async t => { for (let k = 0; k < rows.length; k++) await t.exec('UPDATE videos SET sort_order=$1 WHERE id=$2', [k + 1, rows[k].id]); });
  res.json({ ok: true });
}));
r.delete('/videos/:id', wrap(async (req, res, next) => {
  const v = await one('SELECT * FROM videos WHERE id=$1', [req.params.id]);
  if (!v) return next(fail(404, 'NOT_FOUND', 'Video not found.'));
  await exec('DELETE FROM videos WHERE id=$1', [v.id]);
  await audit(req.user, 'video.delete', 'video', v.id, { title: v.title });
  res.json({ ok: true });
}));

/* ---------- ads ---------- */
const adDto = a => ({
  id: a.id, advertiser: a.advertiser, tagline: a.tagline, duration: a.duration_seconds, hue: a.hue, pattern: a.pattern,
  creativeType: a.creative_type, creativeUrl: a.creative_url, destinationUrl: a.destination_url,
  reward: a.reward_paise, enabled: a.enabled, startDate: a.start_date, endDate: a.end_date
});
r.get('/ads', wrap(async (_req, res) => res.json({ ads: (await q('SELECT * FROM ads ORDER BY created_at DESC')).map(adDto) })));
r.post('/ads', wrap(async (req, res, next) => {
  const v = validate(schemas.ad, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Please correct the highlighted fields.', v.fields));
  const d = v.data;
  const reward = d.reward === '' ? null : parsePaise(d.reward);
  if (reward !== null && (reward < 10 || reward > 10000)) return next(fail(400, 'VALIDATION', 'Override must be ₹0.10–₹100.', { reward: 'Out of range.' }));
  if (d.startDate && d.endDate && d.startDate > d.endDate) return next(fail(400, 'VALIDATION', 'End date must be after start date.', { endDate: 'Invalid range.' }));
  const id = uid('AD');
  await exec(
    `INSERT INTO ads (id,advertiser,tagline,duration_seconds,hue,pattern,creative_type,creative_url,destination_url,reward_paise,enabled,start_date,end_date,created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
    [id, d.advertiser, d.tagline || '', d.duration, d.hue, d.pattern, d.creativeType, d.creativeUrl || null,
     d.destinationUrl || null, reward, d.enabled, d.startDate || null, d.endDate || null, now()]);
  await audit(req.user, 'ad.create', 'ad', id, { advertiser: d.advertiser });
  res.status(201).json({ ad: adDto(await one('SELECT * FROM ads WHERE id=$1', [id])) });
}));
r.patch('/ads/:id', wrap(async (req, res, next) => {
  const a = await one('SELECT * FROM ads WHERE id=$1', [req.params.id]);
  if (!a) return next(fail(404, 'NOT_FOUND', 'Ad not found.'));
  const v = validate(schemas.ad, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Please correct the highlighted fields.', v.fields));
  const d = v.data;
  const reward = d.reward === '' ? null : parsePaise(d.reward);
  await exec(
    `UPDATE ads SET advertiser=$1,tagline=$2,duration_seconds=$3,hue=$4,pattern=$5,creative_type=$6,
     creative_url=$7,destination_url=$8,reward_paise=$9,enabled=$10,start_date=$11,end_date=$12 WHERE id=$13`,
    [d.advertiser, d.tagline || '', d.duration, d.hue, d.pattern, d.creativeType, d.creativeUrl || null,
     d.destinationUrl || null, reward, d.enabled, d.startDate || null, d.endDate || null, a.id]);
  await audit(req.user, 'ad.update', 'ad', a.id, {});
  res.json({ ad: adDto(await one('SELECT * FROM ads WHERE id=$1', [a.id])) });
}));
r.delete('/ads/:id', wrap(async (req, res, next) => {
  const a = await one('SELECT * FROM ads WHERE id=$1', [req.params.id]);
  if (!a) return next(fail(404, 'NOT_FOUND', 'Ad not found.'));
  await exec('DELETE FROM ads WHERE id=$1', [a.id]);
  await audit(req.user, 'ad.delete', 'ad', a.id, { advertiser: a.advertiser });
  res.json({ ok: true });
}));

/* ---------- withdrawals ---------- */
r.get('/withdrawals', wrap(async (_req, res) => {
  const rows = await q('SELECT w.*, u.name, u.email FROM withdrawals w JOIN users u ON u.id=w.user_id ORDER BY w.created_at DESC LIMIT 200');
  res.json({ withdrawals: rows.map(w => ({
    id: w.id, userId: w.user_id, userName: w.name, userEmail: w.email, amount: w.amount_paise,
    upiId: w.upi_id, status: w.status, reason: w.reason, createdAt: w.created_at, decidedAt: w.decided_at
  })) });
}));
r.post('/withdrawals/decide', wrap(async (req, res, next) => {
  const v = validate(schemas.decide, req.body);
  if (!v.ok) return next(fail(400, 'VALIDATION', 'Invalid decision request.', v.fields));
  let done;
  try { done = await decideWithdrawals(v.data.ids, v.data.approve, v.data.reason, req.user); }
  catch (e) { return next(fail(e.status || 400, e.code, e.message)); }
  await audit(req.user, v.data.approve ? 'withdrawal.approve' : 'withdrawal.reject', 'withdrawal', done.join(','), { count: done.length });
  res.json({ decided: done });
}));

export default r;
