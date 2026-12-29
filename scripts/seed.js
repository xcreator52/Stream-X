import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { pool, one, exec, now, uid, ensureWallet, ensureDefaultSettings, DEFAULT_SETTINGS } from '../src/db.js';
import { config } from '../src/config.js';
import { hashPassword } from '../src/security.js';
import { creditAvailable } from '../src/ledger.js';

/** Always returns an integer ms timestamp safe for BIGINT columns. */
const intTs = (v) => Math.floor(Number(v));

export async function seed({ reset = false } = {}) {
  await ensureDefaultSettings();

  if (reset) {
    await exec(`TRUNCATE audit_log, withdrawals, ledger, watch_sessions, daily_claims,
                daily_counters, auth_sessions, wallets, users, videos, ads RESTART IDENTITY CASCADE`);
    console.log('[seed] Cleared existing rows.');
  }

  const ts = now();
  const INSERT_USER = `INSERT INTO users
    (id,email,name,password_hash,role,avatar,upi_id,country,cohort,device,status,notes,risk_score,created_at,last_active_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Web','active','',0,$10,$11)
    ON CONFLICT (email) DO NOTHING`;

  async function makeUser(o) {
    const before = await one('SELECT id FROM users WHERE email=$1', [o.email]);
    await exec(INSERT_USER, [
      o.id, o.email, o.name, o.passwordHash, o.role, o.avatar ?? 0,
      o.upiId ?? null, o.country ?? 'IN', o.cohort ?? 'Standard',
      intTs(o.createdAt), intTs(o.lastActiveAt)
    ]);
    const user = await one('SELECT * FROM users WHERE email=$1', [o.email]);
    await ensureWallet(user.id);
    return { user, created: !before };
  }

  const admin = await makeUser({
    id: 'SX-ADMIN', email: config.seed.adminEmail, name: 'Stream X Admin',
    passwordHash: hashPassword(config.seed.adminPassword), role: 'admin', avatar: 6,
    cohort: 'QA', createdAt: ts - 90 * 86400000, lastActiveAt: ts
  });

  const customer = await makeUser({
    id: 'SX-DEMO', email: config.seed.userEmail, name: 'Aarav Sharma',
    passwordHash: hashPassword(config.seed.userPassword), role: 'user', avatar: 0,
    upiId: 'aarav@okdemo', createdAt: ts - 7 * 86400000, lastActiveAt: ts
  });

  // Cohort: [name, email, cohort, avatar, country, msAgo]
  // All msAgo values are pre-computed integers — no floats.
  const cohort = [
    ['Priya Nair',      'priya@streamx.local',   'Creator',  5, 'IN', 18000],
    ['Rahul Verma',     'rahul@streamx.local',   'Standard', 1, 'IN', 42000],
    ['Sofia Almeida',   'sofia@streamx.local',   'Standard', 2, 'BR', 360000],
    ['Daniel Okafor',   'daniel@streamx.local',  'Standard', 6, 'NG', 9000],
    ['Mei Lin',         'mei@streamx.local',     'Creator',  4, 'ID', 480000],
    ['James Whitfield', 'james@streamx.local',   'Standard', 7, 'GB', 259200000],
    ['Ananya Iyer',     'ananya@streamx.local',  'Standard', 3, 'IN', 25000],
    ['Maria Santos',    'maria@streamx.local',   'Standard', 5, 'PH', 31000]
  ];

  for (const [name, email, coh, avatar, country, msAgo] of cohort) {
    // Deterministic integer offset per user — no Math.random() floats
    const offsetMs = msAgo + (hashStr(email) % 86400000);
    const { user, created } = await makeUser({
      id: uid('SX'), email, name,
      passwordHash: hashPassword('Demo@12345'), role: 'user',
      avatar, country, cohort: coh,
      createdAt: intTs(ts - (20 * 86400000) - offsetMs),
      lastActiveAt: intTs(ts - msAgo)
    });
    if (created) {
      await creditAvailable(user.id, {
        type: 'bonus', amount: 5000 + ((hashStr(email) % 20) * 500),
        description: 'Welcome bonus', meta: { kind: 'bonus' }
      });
      for (let i = 0; i < 4; i++) {
        await creditAvailable(user.id, {
          type: 'video', amount: DEFAULT_SETTINGS.video_reward_paise,
          description: 'Video reward — seeded session', meta: { seeded: true }
        });
      }
    }
  }

  // Videos: [title, category, durationSec, theme, seed, views, ageDays]
  // ageDays is always an integer or safely floored.
  const videos = [
    ['Aurora Over Iceland — Night Sky Timelapse', 'Nature',  45, 'aurora', 11,  128400, 10],
    ['Neon City Nights — Tokyo Walk',             'Travel',  60, 'city',   22,  98200,  9],
    ['Deep Focus — Lo-fi Study Session',          'Music',   50, 'pulse',  33,  76900,  8],
    ['Ocean Drift — Calm Waves at Dusk',          'Nature',  40, 'waves',  44,  65300,  7],
    ['Synthwave Drive — Retro Grid Horizon',      'Gaming',  55, 'grid',   55,  59800,  6],
    ['Nebula 4K — Journey Through Deep Space',    'Science', 60, 'nebula', 66,  54100,  5],
    ['Forest Morning — Mist & Fireflies',         'Nature',  35, 'forest', 77,  43700,  4],
    ['Orbital — Satellite Stories',               'Tech',    45, 'orbit',  88,  38900,  3],
    ['Midnight Ramen — Street Food Tour',         'Food',    50, 'city',   99,  31200,  1],
    ['Pulse Cardio — 5-Minute Energy Boost',      'Fitness', 30, 'pulse',  110, 27600,  1]
  ];

  const insVideo = `INSERT INTO videos
    (id,title,category,duration_seconds,theme,seed,source_url,poster_url,description,reward_paise,enabled,views,sort_order,created_at)
    VALUES ($1,$2,$3,$4,$5,$6,NULL,NULL,$7,NULL,TRUE,$8,$9,$10)
    ON CONFLICT (id) DO NOTHING`;

  for (let i = 0; i < videos.length; i++) {
    const [title, cat, dur, theme, seedVal, views, ageDays] = videos[i];
    await exec(insVideo, [
      'v' + (i + 1), title, cat, dur, theme, seedVal,
      'Procedurally rendered demo stream. Set source_url to a real MP4 to play actual footage.',
      views, i + 1, intTs(ts - Math.floor(ageDays) * 86400000)
    ]);
  }

  // Ads: [advertiser, tagline, durationSec, hue, pattern, destinationUrl, ageDays]
  const ads = [
    ['Zephyr Cola',   'Zero sugar. Full storm.',              15, 150, 'waves',   'https://example.com/zephyr-cola', 8],
    ['Nova Buds Pro', 'Silence the world. Hear everything.',  20, 210, 'dots',    '',                                   7],
    ['Pixel Rush',    'Play free today. Rank up tonight.',    25, 285, 'stripes', 'https://example.com/pixel-rush',     6],
    ['GreenCart',     'Groceries at your door in 10 minutes.',15, 95,  'dots',    '',                                   4],
    ['Astra Fit',     'Your pocket coach. Every rep counts.', 20, 25,  'waves',   '',                                   2]
  ];

  const insAd = `INSERT INTO ads
    (id,advertiser,tagline,duration_seconds,hue,pattern,creative_type,creative_url,destination_url,reward_paise,enabled,start_date,end_date,created_at)
    VALUES ($1,$2,$3,$4,$5,$6,'generated',NULL,$7,NULL,TRUE,NULL,NULL,$8)
    ON CONFLICT (id) DO NOTHING`;

  for (let i = 0; i < ads.length; i++) {
    const [advertiser, tagline, dur, hue, pattern, dest, ageDays] = ads[i];
    await exec(insAd, [
      'a' + (i + 1), advertiser, tagline, dur, hue, pattern,
      dest || null, intTs(ts - Math.floor(ageDays) * 86400000)
    ]);
  }

  if (customer.created) {
    await creditAvailable(customer.user.id, {
      type: 'bonus', amount: 5000,
      description: 'Welcome bonus — new account', meta: { kind: 'bonus' }
    });
    await creditAvailable(customer.user.id, {
      type: 'bonus', amount: 19850,
      description: 'Seeded watch history balance', meta: { kind: 'bonus', seeded: true }
    });
  }

  return {
    admin: admin.user, customer: customer.user,
    createdAdmin: admin.created, createdCustomer: customer.created
  };
}

// Simple string hash for deterministic per-user offsets (no floats)
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const invokedDirectly = process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (invokedDirectly) {
  try {
    await seed({ reset: process.argv.includes('--reset') });
    console.log('\nSeed complete.');
    console.log('  Admin    →', config.seed.adminEmail, '/', config.seed.adminPassword, '→ /admin.html');
    console.log('  Customer →', config.seed.userEmail, '/', config.seed.userPassword, '→ /users.html');
    console.log('  Change these passwords before exposing the app.\n');
  } catch (err) {
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
