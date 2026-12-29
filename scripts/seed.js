import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { db, now, uid, ensureWallet, DEFAULT_SETTINGS } from '../src/db.js';
import { config } from '../src/config.js';
import { hashPassword } from '../src/security.js';
import { creditAvailable } from '../src/ledger.js';

// Alias db → pool for backward compat with seed script
const db = await import('../src/db.js').then(m => m.pool);

export async function seed({ reset = false } = {}) {
  if (reset) {
    await exec(`TRUNCATE audit_log, withdrawals, ledger, watch_sessions, daily_claims,
                daily_counters, auth_sessions, wallets, users, videos, ads RESTART IDENTITY CASCADE`);
    console.log('[seed] Cleared existing rows.');
  }

  const ts = now(); // ← integer, guaranteed by db.js now()
  const INSERT_USER = `INSERT INTO users
    (id,email,name,password_hash,role,avatar,upi_id,country,cohort,device,status,notes,risk_score,created_at,last_active_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'active','',0,$11,$12)
    ON CONFLICT (email) DO NOTHING`;

  async function makeUser(o) {
    const row = { device: 'Web', cohort: 'Standard', country: 'IN', avatar: 0, upi_id: null, ...o };
    const info = await exec(INSERT_USER, [
      row.id, row.email, row.name, row.passwordHash, row.role, row.avatar,
      row.upi_id, row.country, row.cohort, row.device, row.createdAt, row.lastActiveAt
    ]);
    const user = await one('SELECT * FROM users WHERE email=$1', [row.email]);
    await ensureWallet(user.id);
    return { user, created: info > 0 };
  }

  const admin = await makeUser({
    id: 'SX-ADMIN', email: config.seed.adminEmail, name: 'Stream X Admin',
    passwordHash: hashPassword(config.seed.adminPassword), role: 'admin', avatar: 6,
    country: 'IN', cohort: 'QA', createdAt: ts - 90 * 86400000, lastActiveAt: ts
  });
  const customer = await makeUser({
    id: 'SX-DEMO', email: config.seed.userEmail, name: 'Aarav Sharma',
    passwordHash: hashPassword(config.seed.userPassword), role: 'user', avatar: 0,
    upiId: 'aarav@okdemo', createdAt: ts - 7 * 86400000, lastActiveAt: ts
  });

  const cohort = [
    ['Priya Nair', 'priya@streamx.local', 'Creator', 5, 'IN', 18000],
    ['Rahul Verma', 'rahul@streamx.local', 'Standard', 1, 'IN', 42000],
    ['Sofia Almeida', 'sofia@streamx.local', 'Standard', 2, 'BR', 6 * 60000],
    ['Daniel Okafor', 'daniel@streamx.local', 'Standard', 6, 'NG', 9000],
    ['Mei Lin', 'mei@streamx.local', 'Creator', 4, 'ID', 8 * 60000],
    ['James Whitfield', 'james@streamx.local', 'Standard', 7, 'GB', 3 * 86400000],
    ['Ananya Iyer', 'ananya@streamx.local', 'Standard', 3, 'IN', 25000],
    ['Maria Santos', 'maria@streamx.local', 'Standard', 5, 'PH', 31000]
  ];
  for (const [name, email, coh, avatar, country, ago] of cohort) {
    const { user, created } = await makeUser({
      id: uid('SX'), email, name, passwordHash: hashPassword('Demo@12345'), role: 'user',
      avatar, country, cohort: coh,
      createdAt: ts - Math.floor((20 + Math.random() * 30) * 86400000), lastActiveAt: ts - ago
    });
    if (created) {
      await creditAvailable(user.id, { type: 'bonus', amount: 5000 + Math.floor(Math.random() * 20) * 500, description: 'Welcome bonus', meta: { kind: 'bonus' } });
      for (let i = 0; i < 4; i++) {
        await creditAvailable(user.id, { type: 'video', amount: DEFAULT_SETTINGS.video_reward_paise, description: 'Video reward — seeded session', meta: { seeded: true } });
      }
    }
  }

  const videos = [
    ['Aurora Over Iceland — Night Sky Timelapse', 'Nature', 45, 'aurora', 11, 128400, 10],
    ['Neon City Nights — Tokyo Walk', 'Travel', 60, 'city', 22, 98200, 9],
    ['Deep Focus — Lo-fi Study Session', 'Music', 50, 'pulse', 33, 76900, 8],
    ['Ocean Drift — Calm Waves at Dusk', 'Nature', 40, 'waves', 44, 65300, 7],
    ['Synthwave Drive — Retro Grid Horizon', 'Gaming', 55, 'grid', 55, 59800, 6],
    ['Nebula 4K — Journey Through Deep Space', 'Science', 60, 'nebula', 66, 54100, 5],
    ['Forest Morning — Mist & Fireflies', 'Nature', 35, 'forest', 77, 43700, 4],
    ['Orbital — Satellite Stories', 'Tech', 45, 'orbit', 88, 38900, 3],
    ['Midnight Ramen — Street Food Tour', 'Food', 50, 'city', 99, 31200, 1],
    ['Pulse Cardio — 5-Minute Energy Boost', 'Fitness', 30, 'pulse', 110, 27600, 0.2]
  ];
  for (let i = 0; i < videos.length; i++) {
    const [title, cat, dur, theme, seedVal, views, ageDays] = videos[i];
    await exec(
      `INSERT INTO videos (id,title,category,duration_seconds,theme,seed,source_url,poster_url,description,reward_paise,enabled,views,sort_order,created_at)
       VALUES ($1,$2,$3,$4,$5,$6,NULL,NULL,$7,NULL,TRUE,$8,$9,$10) ON CONFLICT (id) DO NOTHING`,
      ['v' + (i + 1), title, cat, dur, theme, seedVal,
       'Procedurally rendered demo stream. Set source_url to a real MP4 to play actual footage.',
       views, i + 1, ts - Math.floor(ageDays * 86400000)]);
  }

  const ads = [
    ['Zephyr Cola', 'Zero sugar. Full storm.', 15, 150, 'waves', 'https://example.com/zephyr-cola'],
    ['Nova Buds Pro', 'Silence the world. Hear everything.', 20, 210, 'dots', ''],
    ['Pixel Rush', 'Play free today. Rank up tonight.', 25, 285, 'stripes', 'https://example.com/pixel-rush'],
    ['GreenCart', 'Groceries at your door in 10 minutes.', 15, 95, 'dots', ''],
    ['Astra Fit', 'Your pocket coach. Every rep counts.', 20, 25, 'waves', '']
  ];
  for (let i = 0; i < ads.length; i++) {
    const [advertiser, tagline, dur, hue, pattern, dest] = ads[i];
    await exec(
      `INSERT INTO ads (id,advertiser,tagline,duration_seconds,hue,pattern,creative_type,creative_url,destination_url,reward_paise,enabled,start_date,end_date,created_at)
       VALUES ($1,$2,$3,$4,$5,$6,'generated',NULL,$7,NULL,TRUE,NULL,NULL,$8) ON CONFLICT (id) DO NOTHING`,
      ['a' + (i + 1), advertiser, tagline, dur, hue, pattern, dest || null, ts - (8 - i) * 86400000]);
  }

  if (customer.created) {
    await creditAvailable(customer.user.id, { type: 'bonus', amount: 5000, description: 'Welcome bonus — new account', meta: { kind: 'bonus' } });
    await creditAvailable(customer.user.id, { type: 'bonus', amount: 19850, description: 'Seeded watch history balance', meta: { kind: 'bonus', seeded: true } });
  }

  return { admin: admin.user, customer: customer.user, createdAdmin: admin.created, createdCustomer: customer.created };
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (invokedDirectly) {
  try {
    const result = await seed({ reset: process.argv.includes('--reset') });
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
