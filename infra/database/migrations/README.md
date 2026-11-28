# Database migrations

Every deploy applies the `.sql` files in this folder that production has not seen yet. `scripts/deploy.sh` runs `scripts/db-migrate.sh` before the new code starts, and `schema_migrations` records what ran.

## Adding a schema change

1. Create a new file named `YYYYMMDD_short_description.sql`. Files run in name order.
2. Write it **idempotent**, using `IF NOT EXISTS` / `IF EXISTS` and guarded `DO` blocks. CI applies it on top of a fresh `schemaPixelart.sql`, where the change already exists.
3. Make the same change in `schemaPixelart.sql`, so fresh local databases match.
4. Do **not** add `BEGIN`/`COMMIT`: the runner runs each file in one transaction, together with its `schema_migrations` row. A failed file leaves nothing behind and stops the deploy, and the previous version keeps running.

## Rules

- **Additive only.** Add columns, tables and enum values; never drop or rename in the same deploy. A rollback restores the previous code, not the previous schema, so the old code must still work against the new schema.
- **Never edit an applied file.** The runner warns that it changed and skips it. Put the fix in a new file.
- **Statements Postgres refuses inside a transaction** (`CREATE INDEX CONCURRENTLY`) go in a file whose first line is `-- migrate:no-transaction`. Each such file holds one index:
  - first `DROP INDEX CONCURRENTLY IF EXISTS …`, so a retry clears the INVALID index a failed build leaves;
  - then `CREATE INDEX CONCURRENTLY …`.

  These files wait for older transactions, with no lock limit and a 2 h cap (`NO_TXN_STATEMENT_TIMEOUT`). If the cap fires, the next deploy's `DROP INDEX CONCURRENTLY IF EXISTS` clears the half-built index. Every other migration gives up, by default, after 10 s waiting for a lock (`LOCK_TIMEOUT`) and 15 min per statement (`STATEMENT_TIMEOUT`). So a migration stuck behind a long query fails fast instead of freezing the site.

## Run it

- Locally: `npm run db:migrate`
- On the VPS: `bash scripts/db-migrate.sh`

A dump is taken before anything is applied. It goes to `~/pre-migration-backups/`, which keeps the newest 5.

## `archive/`

`archive/` holds the migrations from before this runner existed. They are all applied in production (verified one by one on 2026-11-28) and already part of `schemaPixelart.sql`, so the runner never looks at them. Never move an archived file back into `infra/database/migrations/`. One of them, `…_editor_code_reentry.sql`, is unsafe to re-run, for two reasons:
- it is not idempotent;
- it sorts before the file that creates its table.
