import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import { config } from './config.js';
import { pool, q, exec, migrate, ensureDefaultSettings, now } from './db.js';
import { releaseDue } from './ledger.js';
import { attachUser, csrf, notFound, errorHandler } from './middleware.js';
import authRoutes from './routes/auth.js';
import catalogRoutes from './routes/catalog.js';
import earnRoutes from './routes/earn.js';
import walletRoutes from './routes/wallet.js';
import adminRoutes from './routes/admin.js';

// Verify connectivity + apply schema before accepting traffic.
try {
  const version = await migrate();
  await ensureDefaultSettings();
  const probe = await q('SELECT current_database() db, current_user usr');
  console.log(`[db] connected to Supabase as "${probe[0].usr}" on "${probe[0].db}" · schema v${version}`);
} catch (err) {
  console.error('[db] connection or migration failed:', err.message);
  console.error('    Check DATABASE_URL (use the Session pooler string), password URL-encoding, and DB_SSL=true.');
  process.exit(1);
}

if (config.seedOnBoot) {
  const { seed } = await import('../scripts/seed.js');
  const r = await seed({});
  console.log('[seed] boot seed complete — admin:', config.seed.adminEmail, '| customer:', config.seed.userEmail);
  if (r.createdAdmin || r.createdCustomer) {
    console.log('[seed] New accounts created. CHANGE THE SEED PASSWORDS, then set SEED_ON_BOOT=false.');
  }
}

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'https:'],
      mediaSrc: ["'self'", 'https:'],
      connectSrc: ["'self'"],
      frameAncestors: ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"]
    }
  },
  crossOriginEmbedderPolicy: false
}));
app.use(compression());
app.use(express.json({ limit: '128kb' }));
app.use(cookieParser());

if (config.corsOrigins.length) {
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (origin && config.corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'content-type, x-csrf-token, idempotency-key');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
}

app.use('/api', attachUser, csrf);
app.get('/api/health', async (_req, res) => {
  try { await q('SELECT 1'); res.json({ ok: true, db: 'up', time: now(), env: config.env }); }
  catch { res.status(503).json({ ok: false, db: 'down', env: config.env }); }
});
app.use('/api/auth', authRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/earn', earnRoutes);
app.use('/api/wallet', walletRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api', notFound);

app.use(express.static(config.publicDir, { extensions: ['html'], maxAge: config.isProd ? '1h' : 0 }));
app.get('/', (_req, res) => res.sendFile(path.join(config.publicDir, 'users.html')));
app.get('/admin', (_req, res) => res.sendFile(path.join(config.publicDir, 'admin.html')));
app.get('*', (_req, res) => res.sendFile(path.join(config.publicDir, 'users.html')));

app.use(errorHandler);

// Background settlement: pending rewards mature, timed suspensions expire.
// All timestamps compared are already BIGINT integers from the DB.
let sweeping = false;
const sweeper = setInterval(async () => {
  if (sweeping) return;
  sweeping = true;
  try {
    await releaseDue();
    await exec(
      `UPDATE users SET status='active', susp_reason=NULL, susp_note=NULL,
       susp_at=NULL, susp_until=NULL, susp_by=NULL
       WHERE status='suspended' AND susp_until IS NOT NULL AND susp_until <= $1`,
      [now()]
    );
  } catch (err) { console.error('[sweeper]', err.message); }
  finally { sweeping = false; }
}, 5000);

const server = app.listen(config.port, () => {
  console.log(`STREAM X [${config.env}] listening on port ${config.port}`);
  console.log(`  Database: Supabase Postgres (session pooler)`);
  console.log(`  Secure cookies: ${config.cookieSecure}`);
  console.log(`  Customer app → /users.html   Admin console → /admin.html`);
  if (config.isProd && !config.cookieSecure) {
    console.warn('  WARNING: production without COOKIE_SECURE=true.');
  }
});

async function shutdown(signal) {
  console.log(`\n[${signal}] shutting down…`);
  clearInterval(sweeper);
  server.close(async () => { try { await pool.end(); } catch {} process.exit(0); });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
