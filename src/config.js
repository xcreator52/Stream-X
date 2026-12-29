import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const env = process.env;
const prod = env.NODE_ENV === 'production';

export const config = {
  root,
  publicDir: path.join(root, 'public'),
  schemaPath: path.join(root, 'db', 'schema.sql'),
  env: env.NODE_ENV || 'development',
  isProd: prod,
  port: Number(env.PORT || 8080),
  databaseUrl: env.DATABASE_URL || '',
  dbSsl: env.DB_SSL !== 'false',
  poolMax: Number(env.DB_POOL_MAX || 10),
  jwtSecret: env.JWT_SECRET || '',
  cookieSecure: env.COOKIE_SECURE === 'true',
  sessionDays: Number(env.SESSION_DAYS || 7),
  seedOnBoot: env.SEED_ON_BOOT === 'true',
  corsOrigins: (env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean),
  seed: {
    adminEmail: env.SEED_ADMIN_EMAIL || 'admin@streamx.local',
    adminPassword: env.SEED_ADMIN_PASSWORD || 'Admin@12345',
    userEmail: env.SEED_USER_EMAIL || 'aarav@streamx.local',
    userPassword: env.SEED_USER_PASSWORD || 'User@12345'
  }
};

export const DEFAULT_SETTINGS = {
  video_reward_paise: 200,
  ad_reward_paise: 50,
  min_withdraw_paise: 10000,
  daily_video_limit: 10,
  daily_ad_limit: 8,
  pending_verify_seconds: 60,
  watch_required_ratio: 0.8
};

if (!config.databaseUrl) { console.error('FATAL: DATABASE_URL is not set.'); process.exit(1); }
if (!/^postgres(ql)?:\/\//.test(config.databaseUrl)) { console.error('FATAL: DATABASE_URL must start with postgresql://'); process.exit(1); }
if (!config.jwtSecret || config.jwtSecret.length < 24 || config.jwtSecret.startsWith('change-me')) {
  if (prod) { console.error('FATAL: JWT_SECRET must be a long random value in production.'); process.exit(1); }
  config.jwtSecret = 'dev-only-insecure-secret-change-me-0123456789';
  console.warn('[config] Using an insecure development JWT_SECRET.');
}
