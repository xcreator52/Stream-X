import { z } from 'zod';

export const UPI = /^[a-z0-9][a-z0-9._-]{1,63}@[a-z]{2,32}$/;
const money = z.string().trim().regex(/^\d{1,7}(\.\d{1,2})?$/, 'Enter an amount like 150 or 150.50');

export function parsePaise(input) {
  const s = String(input ?? '').trim().replace(/[₹,\s]/g, '');
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  const [r, p = ''] = s.split('.');
  return parseInt(r, 10) * 100 + parseInt((p + '00').slice(0, 2), 10);
}

export const schemas = {
  register: z.object({
    name: z.string().trim().min(2).max(30),
    email: z.string().trim().toLowerCase().email().max(120),
    password: z.string().min(8).max(128),
    upiId: z.string().trim().toLowerCase().regex(UPI).optional().or(z.literal(''))
  }),
  login: z.object({
    email: z.string().trim().toLowerCase().email().max(120),
    password: z.string().min(1).max(128)
  }),
  profile: z.object({
    name: z.string().trim().min(2).max(30),
    avatar: z.number().int().min(0).max(7),
    upiId: z.string().trim().toLowerCase().regex(UPI).optional().or(z.literal(''))
  }),
  prefs: z.object({
    sound: z.boolean().optional(), notifRewards: z.boolean().optional(),
    notifWithdraw: z.boolean().optional(), pureBlack: z.boolean().optional()
  }),
  startSession: z.object({ kind: z.enum(['video', 'ad']), contentId: z.string().min(1).max(64) }),
  heartbeat: z.object({ positionMs: z.number().int().min(0).max(7200000) }),
  withdrawal: z.object({ amount: money, upiId: z.string().trim().toLowerCase().regex(UPI) }),
  settings: z.object({
    videoReward: money, adReward: money, minWithdraw: money,
    pendingVerifySeconds: z.number().int().min(5).max(3600),
    dailyVideoLimit: z.number().int().min(1).max(100),
    dailyAdLimit: z.number().int().min(1).max(100)
  }),
  video: z.object({
    title: z.string().trim().min(3).max(90),
    category: z.string().trim().min(2).max(24),
    duration: z.number().int().min(5).max(7200),
    theme: z.string().trim().min(2).max(24),
    description: z.string().trim().max(200).optional().default(''),
    sourceUrl: z.string().trim().url().max(500).optional().or(z.literal('')),
    reward: z.string().trim().optional().default(''),
    enabled: z.boolean()
  }),
  ad: z.object({
    advertiser: z.string().trim().min(2).max(48),
    tagline: z.string().trim().max(80).optional().default(''),
    duration: z.number().int().min(5).max(120),
    hue: z.number().int().min(0).max(360),
    pattern: z.enum(['waves', 'dots', 'stripes']),
    creativeType: z.enum(['generated', 'image', 'video']),
    creativeUrl: z.string().trim().url().max(500).optional().or(z.literal('')),
    destinationUrl: z.string().trim().url().max(500).optional().or(z.literal('')),
    reward: z.string().trim().optional().default(''),
    startDate: z.string().trim().max(10).optional().or(z.literal('')),
    endDate: z.string().trim().max(10).optional().or(z.literal('')),
    enabled: z.boolean()
  }),
  adminUser: z.object({
    name: z.string().trim().min(2).max(30),
    email: z.string().trim().toLowerCase().email().max(120).optional(),
    password: z.string().min(8).max(128).optional(),
    upiId: z.string().trim().toLowerCase().regex(UPI).optional().or(z.literal('')),
    country: z.string().trim().length(2),
    cohort: z.enum(['Standard', 'Creator', 'QA']),
    avatar: z.number().int().min(0).max(7),
    notes: z.string().trim().max(200).optional().default('')
  }),
  suspend: z.object({
    ids: z.array(z.string().min(1)).min(1).max(100),
    reason: z.string().trim().min(3).max(80),
    note: z.string().trim().max(200).optional().default(''),
    durationMs: z.number().int().min(0).max(365 * 86400000)
  }),
  restore: z.object({ ids: z.array(z.string().min(1)).min(1).max(100) }),
  decide: z.object({
    ids: z.array(z.string().min(1)).min(1).max(100),
    approve: z.boolean(),
    reason: z.string().trim().max(160).optional().default('')
  })
};

export function validate(schema, body) {
  const result = schema.safeParse(body ?? {});
  if (result.success) return { ok: true, data: result.data };
  const fields = {};
  for (const issue of result.error.issues) fields[issue.path.join('.') || '_'] = issue.message;
  return { ok: false, fields };
}
