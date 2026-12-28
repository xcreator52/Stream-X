/**
 * Supabase Postgres access layer.
 *
 * Concurrency contract: every mutation of a user's ledger MUST run inside
 * tx() and MUST first take lockWallets() for that user. Wallet rows are
 * always locked in sorted user_id order, which serialises per-user money
 * operations and prevents deadlocks across multi-user batches.
 */
import fs from 'node:fs';
import pg from 'pg';
import { config, DEFAULT_SETTINGS } from './config.js';

// BIGINT arrives as a string by default. Paise and ms timestamps are far below
// Number.MAX_SAFE_INTEGER, so parsing to Number is exact and keeps API JSON numeric.
pg.types.setTypeParser(20, v => (v === null ? null : Number(v)));

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: config.poolMax,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 15000,
  allowExitOnIdle: false,
  ssl: config.dbSsl ? { rejectUnauthorized: false } : false
});

pool.on('error', err => console.error('[pg idle client error]', err.message));

export const now = () => Date.now();
export const dayKey = (ts = Date.now()) => new Date(ts).toLocaleDateString('en-CA');

export function uid(prefix) {
  const t = Date.now().toString(36).toUpperCase().slice(-6);
  const r = Math.floor(Math.random() * 46656).toString(36).toUpperCase().padStart(3, '0');
  return `${prefix}-${t}${r}`;
}

const bind = client => ({
  q: async (sql, params = []) => (await client.query(sql, params)).rows,
  one: async (sql, params = []) => (await client.query(sql, params)).rows[0] || null,
  exec: async (sql, params = []) => (await client.query(sql, params)).rowCount
});

export const { q, one, exec } = bind(pool);

const RETRYABLE = new Set(['40001', '40P01']); // serialization_failure, deadlock_detected
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Run fn inside a transaction with automatic retry on serialization conflicts. */
export async function tx(fn, { retries = 4 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      const result = await fn(bind(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch {}
      lastErr = err;
      if (RETRYABLE.has(err.code) && attempt < retries) {
        await sleep(25 * Math.pow(2, attempt) + Math.random() * 40);
        continue;
      }
      throw err;
    } finally {
      client.release();
    }
  }
  throw lastErr;
}

export async function migrate() {
  const sql = fs.readFileSync(config.schemaPath, 'utf8');
  await pool.query(sql);
  const v = await one(`SELECT value FROM schema_meta WHERE key='version'`);
  return v?.value || 'unknown';
}

/* ---------- settings (short-lived cache) ---------- */
let cache = { at: 0, value: null };
export async function getSettings() {
  if (cache.value && now() - cache.at < 5000) return cache.value;
  const rows = await q('SELECT key, value FROM settings');
  const out = { ...DEFAULT_SETTINGS };
  for (const r of rows) out[r.key] = Number(r.value);
  cache = { at: now(), value: out };
  return out;
}
export async function setSettings(patch) {
  await tx(async t => {
    for (const [k, v] of Object.entries(patch)) {
      await t.exec(
        `INSERT INTO settings (key, value) VALUES ($1,$2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [k, String(v)]);
    }
  });
  cache = { at: 0, value: null };
  return getSettings();
}
export async function ensureDefaultSettings() {
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    await exec('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO NOTHING', [k, String(v)]);
  }
}

export async function audit(actor, action, targetType, targetId, detail = {}) {
  try {
    await exec(
      `INSERT INTO audit_log (id, actor_id, actor_name, action, target_type, target_id, detail_json, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [uid('AUD'), actor?.id || null, actor?.name || 'system', action, targetType || null,
       targetId || null, JSON.stringify(detail), now()]);
  } catch (err) { console.error('[audit]', err.message); }
}

export async function ensureWallet(userId) {
  await exec('INSERT INTO wallets (user_id, updated_at) VALUES ($1,$2) ON CONFLICT (user_id) DO NOTHING', [userId, now()]);
}
