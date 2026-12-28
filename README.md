# STREAM X — Watch & Earn (Supabase + Express)

Two separate frontends over one API, with **Supabase Postgres** as the database.

- `public/users.html` — customer app
- `public/admin.html` — admin console

No Supabase URL or key appears in any browser file. The browser talks only to
your Express API; the API talks to Postgres. The customer app contains no admin
links or code paths, and `/api/admin/*` is role-gated server-side.

## 1. Create the Supabase project

1. supabase.com → **New project**. Pick a region near your Render region.
   Save the database password.
2. **Project Settings → Database → Connection string** → select **Session pooler**
   (host `aws-0-<region>.pooler.supabase.com`, port **5432**). Copy the URI and
   replace `[YOUR-PASSWORD]`.
3. URL-encode special characters in the password.

**Why session pooler:** the direct connection (`db.<ref>.supabase.co:5432`) is
IPv6-only on free projects and Render cannot reach it. The transaction pooler
(port 6543) is IPv4 but unsuitable for the multi-statement transactions this
ledger relies on. Session pooler on 5432 is IPv4 *and* transaction-safe.

## 2. Configure and initialise

```bash
cd stream-x
cp .env.example .env      # paste DATABASE_URL, set JWT_SECRET
npm install               # also generates package-lock.json — commit it
npm run migrate           # creates tables, indexes, locks down RLS
npm run seed              # admin + customer + catalogue + demo cohort
npm start
```

- Customer → http://localhost:8080/users.html
- Admin    → http://localhost:8080/admin.html
- Health   → http://localhost:8080/api/health

Generate a secret:
`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`

`npm run migrate` is idempotent; the server also runs it on boot.
`npm run reset` truncates and reseeds.

## 3. Verify the lockdown

Supabase → **Table Editor**: every table shows *RLS enabled*. There are
intentionally **no policies**, so the `anon` and `authenticated` Supabase API
roles have zero access. Your server connects as the table owner and bypasses RLS.
Never ship the `service_role` key or `DATABASE_URL` to the browser.

## 4. Deploy to Render

Push to GitHub (`.env` is gitignored), then **New → Web Service** or
**New → Blueprint** with `render.yaml`.

| Setting | Value |
|---|---|
| Build | `npm ci` |
| Start | `npm start` |
| Health check | `/api/health` |
| Disk | **not needed** |

Environment: `NODE_ENV=production`, `NODE_VERSION=20.18.0`, `DATABASE_URL`
(session pooler), `DB_SSL=true`, `DB_POOL_MAX=5`, `COOKIE_SECURE=true`,
`JWT_SECRET`, `SEED_ON_BOOT=true` plus the four `SEED_*` values.

After the first deploy: change the seed passwords, set `SEED_ON_BOOT=false`,
redeploy. Data lives in Supabase, so redeploys and free-tier spin-downs no longer
wipe anything.

## Money-safety model

- All amounts are `BIGINT` **paise**. `pg` parses int8 as Number (values stay far
  below 2^53).
- `ledger` is append-only and is the source of truth. Every mutation re-folds the
  user's balances from it inside the same transaction and refuses to commit a
  negative balance.
- **Invariant:** any code that writes to `ledger` must run inside `tx()` and must
  call `lockWallets()` first. Wallet rows are locked in sorted `user_id` order,
  which serialises per-user money operations and avoids deadlocks in bulk actions.
- Earning credits, the session update, and the daily-claim row commit together,
  so a crash cannot credit money without recording duplicate protection.
- Unique constraints: `ledger.session_id` (partial) and
  `daily_claims(user, day, kind, content)`.
- Serialization failures / deadlocks (`40001`, `40P01`) retry with backoff.

## Placement rules

- **Do not put an `index.html` in `public/`.** `express.static` runs before the
  root route and would serve it instead of `users.html`.
- `public/` holds only the 8 listed files — anything there is publicly downloadable.
- Commit `package-lock.json`; Render's `npm ci` fails without it.
- Folder names are lowercase (`public`, `assets`) — Render runs Linux.

## Not included / still required

- **No SQLite → Supabase data migration.** Start fresh with `npm run seed`, or
  write a one-off export/import for `users`, `wallets`, `ledger`, `withdrawals`,
  `videos`, `ads`.
- **Auth is application-managed** (scrypt + JWT + `auth_sessions`), not Supabase
  Auth. You keep session revocation, CSRF and suspension enforcement, but not
  email verification, password reset, or 2FA.
- `DB_SSL` uses `rejectUnauthorized: false`. To pin the CA, download the Supabase
  certificate and set `ssl: { ca: fs.readFileSync(...), rejectUnauthorized: true }`
  in `src/db.js`.
- Payouts remain **simulated**. Approving a withdrawal marks it paid in the
  ledger; no money moves. Real payouts need a licensed provider plus webhook
  reconciliation.
- Ad completion uses the same server-side watch logic, not signed ad-network
  postbacks.
- Supabase free projects pause after ~7 days of inactivity.
- Still missing for real money: KYC/AML, fraud scoring (`risk_score` is stored but
  never computed), backups/restore drills, monitoring, CI tests, security review.

## Structure
