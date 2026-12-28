import { Router } from 'express';
import { q, one, dayKey, getSettings } from '../db.js';
import { requireAuth, wrap, fail } from '../middleware.js';

const r = Router();

const videoRow = (v, s) => ({
  id: v.id, title: v.title, category: v.category, duration: v.duration_seconds,
  theme: v.theme, seed: v.seed, sourceUrl: v.source_url, posterUrl: v.poster_url,
  description: v.description, reward: v.reward_paise ?? s.video_reward_paise,
  requiredSeconds: Math.max(5, Math.ceil(v.duration_seconds * s.watch_required_ratio)),
  enabled: v.enabled, views: v.views, createdAt: v.created_at, sortOrder: v.sort_order
});

const adRow = (a, s) => ({
  id: a.id, advertiser: a.advertiser, tagline: a.tagline, duration: a.duration_seconds,
  hue: a.hue, pattern: a.pattern, creativeType: a.creative_type, creativeUrl: a.creative_url,
  destinationUrl: a.destination_url, reward: a.reward_paise ?? s.ad_reward_paise,
  enabled: a.enabled, startDate: a.start_date, endDate: a.end_date
});

const inSchedule = (a, k) => (!a.start_date || k >= a.start_date) && (!a.end_date || k <= a.end_date);

r.get('/videos', requireAuth, wrap(async (req, res) => {
  const s = await getSettings(), day = dayKey();
  const rows = await q('SELECT * FROM videos WHERE enabled = TRUE ORDER BY sort_order ASC, created_at DESC');
  const claimed = new Set((await q(`SELECT content_id FROM daily_claims WHERE user_id=$1 AND day=$2 AND kind='video'`, [req.user.id, day])).map(x => x.content_id));
  const counter = await one('SELECT video_count FROM daily_counters WHERE user_id=$1 AND day=$2', [req.user.id, day]);
  res.json({
    videos: rows.map(v => ({ ...videoRow(v, s), earnedToday: claimed.has(v.id) })),
    daily: { used: counter?.video_count || 0, limit: s.daily_video_limit }
  });
}));

r.get('/videos/:id', requireAuth, wrap(async (req, res, next) => {
  const v = await one('SELECT * FROM videos WHERE id=$1 AND enabled = TRUE', [req.params.id]);
  if (!v) return next(fail(404, 'NOT_FOUND', 'Video unavailable.'));
  res.json({ video: videoRow(v, await getSettings()) });
}));

r.get('/ads', requireAuth, wrap(async (req, res) => {
  const s = await getSettings(), day = dayKey();
  const rows = (await q('SELECT * FROM ads WHERE enabled = TRUE ORDER BY created_at DESC')).filter(a => inSchedule(a, day));
  const claimed = new Set((await q(`SELECT content_id FROM daily_claims WHERE user_id=$1 AND day=$2 AND kind='ad'`, [req.user.id, day])).map(x => x.content_id));
  const counter = await one('SELECT ad_count FROM daily_counters WHERE user_id=$1 AND day=$2', [req.user.id, day]);
  res.json({
    ads: rows.map(a => ({ ...adRow(a, s), earnedToday: claimed.has(a.id) })),
    daily: { used: counter?.ad_count || 0, limit: s.daily_ad_limit }
  });
}));

export default r;
