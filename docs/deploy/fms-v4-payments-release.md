# Release FMS v4 payments (acceptance → production)

Deploy notes for the release that adds payments at the stalling (`amountpaid`, `paymenttypeid`) to v4 managed
transactions, `opentransactionids` on `POST …/occupation`, and `POST …/subscriptions/link`.
Follows [transactions-finish-release.md](transactions-finish-release.md); that release must be on the target first.

Contents:

- [Database changes](#database-changes)
- [Acceptance](#acceptance)
- [Production: before the deploy](#production-before-the-deploy)
- [Production: after the deploy](#production-after-the-deploy)
- [Rollback](#rollback)

## Database changes

[fms-v4-payments-release.sql](fms-v4-payments-release.sql) adds `transacties.AmountPaid` (`DECIMAL(8,2) NOT NULL
DEFAULT 0.00`) and `transacties.PaymentTypeID` (`INT NULL`). Same change as the Prisma migration
`20261201103000_transacties_amount_paid`. Neither acceptance nor production keeps Prisma migration history, so run the
script by hand in Workbench.

- Idempotent: it checks `information_schema` first.
- Additive with defaults. The code on the server now and ColdFusion keep working; their inserts into `transacties`
  name their columns.
- MySQL 8.0.29 and later add these columns `INSTANT`, without a table rebuild.
- The new code needs the columns. Without them every managed transaction fails, and so does
  `GET …/idcodes/{idtype}/{idcode}/history`. Run the script **before** the code goes out.

## Acceptance

1. Run the script on acceptance. The post-check shows two rows `ok`.
   Run [fms-v4-collation-fix.sql](fms-v4-collation-fix.sql) too: acceptance has the same collation mismatch
   (controle-summary returned 500 on 2026-12-03).
2. Deploy the code.
3. `GET …/idcodes/{idtype}/{idcode}/history` is on (`NEXT_PUBLIC_APP_ENV=acceptance`).
4. The acceptance workflow sets `SIM_ACCOUNTS_ENABLED=1`. The stalling simulation can then create, link and log in
   citizen accounts through `/api/fms/v4/simulation/pass-account` and `/account/sim-login`, but only for
   `@example.test` accounts. A pass that belongs to another account shows as linked, without email or login link.
   Acceptance and production must not share `NEXTAUTH_SECRET`: a sim-login token signed on acceptance would
   otherwise also verify on production (where the routes are 404, but the secret is still shared).

Do not add `SIM_ACCOUNTS_ENABLED` to the production workflow. Production refuses it anyway when
`NEXT_PUBLIC_APP_ENV=production`; without that variable it falls back to the local test-database guard, which
fails on Azure.

## Production: before the deploy

Production on 2026-12-03 (read-only check):

- Missing: `transacties.AmountPaid`, `transacties.PaymentTypeID`.
- Missing: `background_schedules`, `background_tasks`, `background_settings`. The app creates them on first use; the
  transactions-finish script creates them too.
- Present: `transacties.ExternalTransactionID` with its unique key and index.
- Collation mismatch: `new_wachtrij_sync`, `new_wachtrij_pasids`, `new_wachtrij_betalingen`,
  `new_wachtrij_managed_transacties` and `new_bezettingsdata_tmp` use `utf8mb4_unicode_ci`, the rest
  `utf8mb4_0900_ai_ci`. The `UNION` of `wachtrij_sync` and `new_wachtrij_sync` then fails
  (`ER_CANT_AGGREGATE_NCOLLATIONS`), and **controle-summary** returns 500. The `new_*` tables were empty, so
  converting them is cheap. Script: [fms-v4-collation-fix.sql](fms-v4-collation-fix.sql) (idempotent; skips
  missing tables and tables that are already right; the post-check returns no rows).

  `createNewFmsTables` (`src/backend/services/database/NewFmsTableActions.ts`) still creates these tables with
  `utf8mb4_unicode_ci`. Change that before a database gets them again.

Steps:

1. Repeat the read-only check; the state above is from 2026-12-03.
2. Run [fms-v4-payments-release.sql](fms-v4-payments-release.sql). Two rows `ok`.
3. Run [fms-v4-collation-fix.sql](fms-v4-collation-fix.sql). The post-check returns no rows.
4. Check that the production workflow writes `NEXT_PUBLIC_APP_ENV=production` (see the transactions-finish notes).
   The history endpoint is off on any production build either way; only acceptance and `next dev` turn it on.

## Production: after the deploy

- `GET …/idcodes/{idtype}/{idcode}/history` returns `404`.
- **Controle-overzicht** (test screen) loads without a 500.
- Keep *Wachtrij verwerken (FMS)* off while ColdFusion processes the production queues.

## Rollback

The columns can stay; the previous code ignores them. Redeploy the previous `main` commit.
