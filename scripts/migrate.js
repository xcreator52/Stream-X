import { migrate, pool } from '../src/db.js';

try {
  const version = await migrate();
  const { rows } = await pool.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name`);
  console.log(`Schema applied (v${version}). Tables: ${rows.map(r => r.table_name).join(', ')}`);
  console.log('RLS enabled with no policies — the Supabase Data API has no access; only this server does.');
} catch (err) {
  console.error('Migration failed:', err.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
