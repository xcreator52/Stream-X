/**
 * Wallet engine on Postgres. Balances are re-folded from the append-only
 * ledger inside the same transaction that writes it, under a wallet row lock.
 * All amounts are integer paise.
 */
import { q, one, tx, now, uid, getSettings } from './db.js';

const CREDIT = new Set(['video', 'ad', 'bonus']);

export class LedgerError extends Error {
  constructor(message, code = 'LEDGER_ERROR', status = 400) { super(message); this.code = code; this.status = status; }
}

/** Create missing wallet rows, then lock them in deterministic order. */
export async function lockWallets(t, userIds) {
  const ids = [...new Set(userIds.filter(Boolean))].sort();
  if (!ids.length) return ids;
  for (const id of ids) {
    await t.exec('INSERT INTO wallets (user_id, updated_at) VALUES ($1,$2) ON CONFLICT (user_id) DO NOTHING', [id, now()]);
  }
  await t.q('SELECT user_id FROM wallets WHERE user_id = ANY($1::text[]) ORDER BY user_id FOR UPDATE', [ids]);
  return ids;
}

export async function foldWallet(t, userId) {
  const rows = await t.q('SELECT type, amount_paise, status FROM ledger WHERE user_id = $1', [userId]);
  const w = { available: 0, pending: 0, lifetime: 0, withdrawn: 0, reserved: 0 };
  for (const r of rows) {
    const a = r.amount_paise;
    if (CREDIT.has(r.type)) {
      w.lifetime += a;
      if (r.status === 'pending') w.pending += a;
      else if (r.status === 'completed' || r.status === 'reversed') w.available += a;
    } else if (r.type === 'reversal') {
      w.available -= a;
    } else if (r.type === 'withdrawal') {
      if (r.status === 'processing') { w.available -= a; w.reserved += a; }
      else if (r.status === 'completed') { w.available -= a; w.withdrawn += a; }
    }
  }
  return w;
}

export async function persistWallet(t, userId) {
  const w = await foldWallet(t, userId);
  if (w.available < 0 || w.pending < 0 || w.reserved < 0) {
    throw new LedgerError('Operation would create a negative balance.', 'NEGATIVE_BALANCE', 409);
  }
  await t.exec(
    `UPDATE wallets SET available_paise=$1, pending_paise=$2, lifetime_paise=$3,
     withdrawn_paise=$4, reserved_paise=$5, updated_at=$6 WHERE user_id=$7`,
    [w.available, w.pending, w.lifetime, w.withdrawn, w.reserved, now(), userId]);
  return w;
}

async function insertLedger(t, e) {
  await t.exec(
    `INSERT INTO ledger (id,user_id,type,amount_paise,status,description,meta_json,session_id,created_at,release_at,released_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [e.id, e.userId, e.type, e.amount, e.status, e.description, JSON.stringify(e.meta || {}),
     e.sessionId || null, e.createdAt, e.releaseAt ?? null, e.releasedAt ?? null]);
  return e.id;
}

/** Composable credit — caller must already hold lockWallets for userId. */
export async function creditIn(t, userId, { type, amount, description, meta = {}, sessionId = null, settle = 'available' }) {
  if (!CREDIT.has(type)) throw new LedgerError('Invalid credit type.');
  if (!Number.isInteger(amount) || amount <= 0) throw new LedgerError('Invalid reward amount.');
  const ts = now(), id = uid('TXN');
  if (settle === 'pending') {
    const secs = (await getSettings()).pending_verify_seconds;
    await insertLedger(t, { id, userId, type, amount, status: 'pending', description, meta, sessionId, createdAt: ts, releaseAt: ts + secs * 1000 });
    return { id, releaseAt: ts + secs * 1000, wallet: await persistWallet(t, userId) };
  }
  await insertLedger(t, { id, userId, type, amount, status: 'completed', description, meta, sessionId, createdAt: ts, releasedAt: ts });
  return { id, releaseAt: null, wallet: await persistWallet(t, userId) };
}

export const creditAvailable = (userId, opts) =>
  tx(async t => { await lockWallets(t, [userId]); return creditIn(t, userId, { ...opts, settle: 'available' }); });

export const creditPending = (userId, opts) =>
  tx(async t => { await lockWallets(t, [userId]); return creditIn(t, userId, { ...opts, settle: 'pending' }); });

export async function getWallet(userId) {
  const r = await one('SELECT * FROM wallets WHERE user_id = $1', [userId]);
  if (!r) return { available: 0, pending: 0, lifetime: 0, withdrawn: 0, reserved: 0 };
  return { available: r.available_paise, pending: r.pending_paise, lifetime: r.lifetime_paise, withdrawn: r.withdrawn_paise, reserved: r.reserved_paise };
}

export async function releaseDue(limit = 200) {
  return tx(async t => {
    const due = await t.q(
      `SELECT id, user_id FROM ledger WHERE status='pending' AND release_at IS NOT NULL AND release_at <= $1
       ORDER BY release_at LIMIT $2`, [now(), limit]);
    if (!due.length) return 0;
    await lockWallets(t, due.map(d => d.user_id));
    const ts = now(), touched = new Set();
    for (const r of due) {
      const n = await t.exec(`UPDATE ledger SET status='completed', released_at=$1 WHERE id=$2 AND status='pending'`, [ts, r.id]);
      if (n) touched.add(r.user_id);
    }
    for (const u of touched) await persistWallet(t, u);
    return touched.size ? due.length : 0;
  });
}

export async function releaseNow(ledgerId) {
  return tx(async t => {
    const row = await t.one('SELECT * FROM ledger WHERE id = $1', [ledgerId]);
    if (!row || !CREDIT.has(row.type) || row.status !== 'pending') throw new LedgerError('Reward is not pending.', 'NOT_PENDING', 409);
    await lockWallets(t, [row.user_id]);
    await t.exec(`UPDATE ledger SET status='completed', released_at=$1 WHERE id=$2`, [now(), ledgerId]);
    return persistWallet(t, row.user_id);
  });
}

export async function reverseCredit(ledgerId, reason, actor) {
  return tx(async t => {
    const row = await t.one('SELECT * FROM ledger WHERE id = $1', [ledgerId]);
    if (!row || !CREDIT.has(row.type)) throw new LedgerError('Only reward credits can be reversed.');
    if (row.status === 'reversed') throw new LedgerError('Reward already reversed.', 'ALREADY_REVERSED', 409);
    if (row.status !== 'completed') throw new LedgerError('Only verified rewards can be reversed.', 'NOT_COMPLETED', 409);
    await lockWallets(t, [row.user_id]);
    const ts = now(), revId = uid('TXN');
    await insertLedger(t, {
      id: revId, userId: row.user_id, type: 'reversal', amount: row.amount_paise, status: 'completed',
      description: 'Reward reversal — ' + row.description.slice(0, 80),
      meta: { origId: row.id, reason, by: actor?.name || 'admin' }, createdAt: ts, releasedAt: ts
    });
    await t.exec(`UPDATE ledger SET status='reversed', decided_at=$1 WHERE id=$2`, [ts, ledgerId]);
    return { reversalId: revId, wallet: await persistWallet(t, row.user_id) };
  });
}

export async function reserveWithdrawal(userId, { amount, upiId, idempotencyKey }) {
  const s = await getSettings();
  if (!Number.isInteger(amount) || amount <= 0) throw new LedgerError('Enter a valid amount.');
  if (amount < s.min_withdraw_paise) throw new LedgerError(`Minimum withdrawal is ${s.min_withdraw_paise} paise.`, 'BELOW_MINIMUM');
  return tx(async t => {
    if (idempotencyKey) {
      const prior = await t.one('SELECT * FROM withdrawals WHERE idempotency_key=$1 AND user_id=$2', [idempotencyKey, userId]);
      if (prior) return { id: prior.id, ledgerId: prior.ledger_id, duplicate: true, wallet: await getWallet(userId) };
    }
    await lockWallets(t, [userId]);
    const w = await foldWallet(t, userId);
    if (amount > w.available) throw new LedgerError('Amount exceeds your available balance.', 'INSUFFICIENT_FUNDS', 409);
    const ts = now(), ledgerId = uid('TXN'), wdId = uid('WD');
    await insertLedger(t, {
      id: ledgerId, userId, type: 'withdrawal', amount, status: 'processing',
      description: 'UPI withdrawal to ' + upiId, meta: { upiId, withdrawalId: wdId }, createdAt: ts
    });
    await t.exec(
      `INSERT INTO withdrawals (id,user_id,ledger_id,amount_paise,upi_id,status,idempotency_key,created_at)
       VALUES ($1,$2,$3,$4,$5,'processing',$6,$7)`,
      [wdId, userId, ledgerId, amount, upiId, idempotencyKey || null, ts]);
    return { id: wdId, ledgerId, wallet: await persistWallet(t, userId) };
  });
}

export async function decideWithdrawals(ids, approve, reason, actor) {
  return tx(async t => {
    const sorted = [...new Set(ids)].sort();
    const rows = [];
    for (const id of sorted) {
      const r = await t.one('SELECT * FROM withdrawals WHERE id = $1 FOR UPDATE', [id]);
      if (r) rows.push(r);
    }
    const eligible = rows.filter(r => r.status === 'processing');
    if (!eligible.length) throw new LedgerError('No processing requests selected (already decided?).', 'NOTHING_TO_DECIDE', 409);
    await lockWallets(t, eligible.map(r => r.user_id));
    const ts = now(), done = [], touched = new Set();
    for (const r of eligible) {
      const ledger = await t.one('SELECT status FROM ledger WHERE id=$1', [r.ledger_id]);
      if (!ledger || ledger.status !== 'processing') continue;
      if (approve) {
        await t.exec(`UPDATE withdrawals SET status='approved', decided_at=$1, decided_by=$2 WHERE id=$3`, [ts, actor?.id || null, r.id]);
        await t.exec(`UPDATE ledger SET status='completed', decided_at=$1 WHERE id=$2`, [ts, r.ledger_id]);
      } else {
        const why = reason || 'Rejected by admin — reserved funds returned';
        await t.exec(`UPDATE withdrawals SET status='rejected', reason=$1, decided_at=$2, decided_by=$3 WHERE id=$4`, [why, ts, actor?.id || null, r.id]);
        await t.exec(`UPDATE ledger SET status='failed', decided_at=$1 WHERE id=$2`, [ts, r.ledger_id]);
      }
      touched.add(r.user_id); done.push(r.id);
    }
    if (!done.length) throw new LedgerError('No processing requests selected (already decided?).', 'NOTHING_TO_DECIDE', 409);
    for (const u of touched) await persistWallet(t, u);
    return done;
  });
}

export async function listLedger(userId, { limit = 100, offset = 0 } = {}) {
  const rows = await q('SELECT * FROM ledger WHERE user_id=$1 ORDER BY created_at DESC LIMIT $2 OFFSET $3', [userId, limit, offset]);
  return rows.map(r => ({
    id: r.id, type: r.type, amount: r.amount_paise, status: r.status, description: r.description,
    meta: JSON.parse(r.meta_json || '{}'), createdAt: r.created_at, releaseAt: r.release_at, releasedAt: r.released_at
  }));
}
