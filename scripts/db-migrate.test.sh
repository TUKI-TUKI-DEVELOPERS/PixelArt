#!/usr/bin/env bash
# Integration tests for scripts/db-migrate.sh against a throwaway Postgres
# container built from schemaPixelart.sql. Needs Docker. Run from anywhere:
#   bash scripts/db-migrate.test.sh
set -Eeuo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONTAINER="pixelart_migrate_test_$$"
TMP="$(mktemp -d)"
failures=0

cleanup() {
  docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap cleanup EXIT

# ── helpers ──────────────────────────────────────────────────────────────────
sql() { docker exec -i "$CONTAINER" psql -U pixelart -d pixelart -X -tA -c "$1"; }

# Runs the migrator on a migrations dir; its output is kept in $TMP/out.
# LOCK_TIMEOUT / BACKUP_KEEP are forwarded only when a test sets them, so the
# script's own defaults are what the other tests exercise.
migrate() {
  local overrides=()
  [[ -n "${LOCK_TIMEOUT:-}" ]] && overrides+=("LOCK_TIMEOUT=$LOCK_TIMEOUT")
  [[ -n "${BACKUP_KEEP:-}" ]] && overrides+=("BACKUP_KEEP=$BACKUP_KEEP")
  env POSTGRES_CONTAINER="$CONTAINER" ENV_FILE="$TMP/env" MIGRATIONS_DIR="$1" \
    BACKUP_DIR="$TMP/backups" LOCK_FILE="$TMP/migrate.lock" ${overrides[@]+"${overrides[@]}"} \
    bash "$ROOT/scripts/db-migrate.sh" > "$TMP/out" 2>&1
}
migrate_fails() { ! migrate "$1"; }
output_has() { grep -q -- "$1" "$TMP/out"; }
query_is() { [[ "$(sql "$1")" == "$2" ]]; }
table_absent() { query_is "SELECT to_regclass('$1') IS NULL" t; }
recorded() { query_is "SELECT count(*) FROM schema_migrations WHERE filename = '$1'" 1; }
not_recorded() { query_is "SELECT count(*) FROM schema_migrations WHERE filename = '$1'" 0; }
backup_count() { find "$TMP/backups" -name 'pre-migration-*.dump' 2>/dev/null | wc -l | tr -d ' '; }

# check <description> <command…>: runs the command and reports ok/FAIL.
check() {
  local description="$1"
  shift
  if "$@"; then
    printf 'ok   - %s\n' "$description"
  else
    printf 'FAIL - %s\n' "$description"
    sed 's/^/       | /' "$TMP/out" 2>/dev/null || true
    failures=$((failures + 1))
  fi
}

new_dir() { mkdir -p "$TMP/$1"; printf '%s' "$TMP/$1"; }

# ── setup ────────────────────────────────────────────────────────────────────
echo "starting a throwaway Postgres…"
docker run -d --name "$CONTAINER" -e POSTGRES_USER=pixelart -e POSTGRES_PASSWORD=test \
  -e POSTGRES_DB=pixelart postgres:16-alpine >/dev/null
for _ in $(seq 1 90); do
  if docker logs "$CONTAINER" 2>&1 | grep -q 'PostgreSQL init process complete' \
    && docker exec "$CONTAINER" pg_isready -U pixelart -d pixelart >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
docker exec -i "$CONTAINER" psql -U pixelart -d pixelart -X -q -v ON_ERROR_STOP=1 < "$ROOT/schemaPixelart.sql" >/dev/null
printf 'POSTGRES_USER=pixelart\nPOSTGRES_DB=pixelart\n' > "$TMP/env"
: > "$TMP/out"

# ── 1. the repo's own migrations ─────────────────────────────────────────────
# They must apply on top of a fresh schemaPixelart.sql (so: idempotent), and a
# second run must find nothing to do.
repo="$ROOT/infra/database/migrations"
# Data the repo migrations are expected to change (seed.ts normally inserts it).
sql "INSERT INTO photobook_themes (name, cover_preview_key, cover_template_key) VALUES ('Bodas', 'themes/bodas/preview.jpg', 'themes/bodas/template.psd')" >/dev/null
# Production lacks this CHECK (audit 2026-11-28); orders keeps the fresh-schema one.
sql "ALTER TABLE photobook_projects DROP CONSTRAINT photobook_projects_rush_fee_cents_check" >/dev/null
rush_fee_checks() {
  query_is "SELECT string_agg(conname, ',') FROM pg_constraint WHERE contype = 'c' AND conrelid = '$1'::regclass AND pg_get_constraintdef(oid) = 'CHECK ((rush_fee_cents >= 0))'" "$2"
}
check "repo migrations apply on a fresh schema" migrate "$repo"
check "the Bodas theme without artwork is hidden" \
  query_is "SELECT is_active FROM photobook_themes WHERE name = 'Bodas'" f
check "a missing rush_fee_cents CHECK is added with the schema's name" \
  rush_fee_checks photobook_projects photobook_projects_rush_fee_cents_check
check "an existing rush_fee_cents CHECK is left alone" \
  rush_fee_checks orders orders_rush_fee_cents_check
check "a second run has nothing to apply" migrate "$repo"
check "  … and says so" output_has "nothing to apply"
archived_names="$(cd "$repo/archive" && printf "'%s'," *.sql)"
check "archived migrations are never run" \
  query_is "SELECT count(*) FROM schema_migrations WHERE filename IN (${archived_names%,})" 0

# ── 2. order, recording, run once ────────────────────────────────────────────
dir="$(new_dir ordered)"
printf 'CREATE TABLE t_a (id int);\n' > "$dir/001_a.sql"
printf 'ALTER TABLE t_a ADD COLUMN b int;\n' > "$dir/002_b.sql"
check "applies pending migrations in name order" migrate "$dir"
check "records the first file" recorded 001_a.sql
check "records the second file" recorded 002_b.sql
check "the later migration saw the earlier one" \
  query_is "SELECT count(*) FROM information_schema.columns WHERE table_name = 't_a' AND column_name = 'b'" 1
check "does not re-apply recorded files" migrate "$dir"
check "  … and says so" output_has "nothing to apply"

# ── 3. a failing file rolls back completely and stops the run ───────────────
dir="$(new_dir failing)"
printf 'CREATE TABLE t_ok (id int);\n' > "$dir/003_ok.sql"
printf 'CREATE TABLE t_half (id int);\nSELECT 1 / 0;\n' > "$dir/004_bad.sql"
printf 'CREATE TABLE t_after (id int);\n' > "$dir/005_after.sql"
check "a failing migration fails the run" migrate_fails "$dir"
check "files before the failure stay applied" recorded 003_ok.sql
check "the failing file leaves no table behind" table_absent t_half
check "the failing file is not recorded" not_recorded 004_bad.sql
check "files after the failure do not run" table_absent t_after

# ── 4. files that manage their own transaction are refused ──────────────────
dir="$(new_dir own_txn)"
printf 'BEGIN;\nCREATE TABLE t_txn (id int);\nCOMMIT;\n' > "$dir/006_txn.sql"
check "refuses a file with its own BEGIN/COMMIT" migrate_fails "$dir"
check "  … and explains why" output_has "BEGIN/COMMIT"
check "the refused file did not run" table_absent t_txn

# ── 5. no-transaction marker ─────────────────────────────────────────────────
dir="$(new_dir no_txn)"
printf 'CREATE TABLE IF NOT EXISTS t_idx (id int);\n' > "$dir/007_table.sql"
printf -- '-- migrate:no-transaction\nCREATE INDEX CONCURRENTLY IF NOT EXISTS t_idx_id ON t_idx (id);\n' > "$dir/008_index.sql"
no_txn_dir="$dir"
check "runs a no-transaction migration" migrate "$no_txn_dir"
check "the concurrent index exists" query_is "SELECT count(*) FROM pg_indexes WHERE indexname = 't_idx_id'" 1

dir="$(new_dir no_txn_bad)"
printf -- '-- migrate:no-transaction\nCREATE INDEX CONCURRENTLY t_missing_idx ON t_missing (id);\n' > "$dir/010_bad_index.sql"
check "a failing no-transaction migration fails the run" migrate_fails "$dir"
check "  … and is not recorded" not_recorded 010_bad_index.sql

# ── 6. backups ───────────────────────────────────────────────────────────────
check "took a backup before applying" test "$(backup_count)" -ge 1
backups_before="$(backup_count)"
check "a fully applied dir runs cleanly" migrate "$no_txn_dir"
check "no backup when nothing is pending" test "$(backup_count)" -eq "$backups_before"

for n in 1 2 3; do
  d="$(new_dir "rotation_$n")"
  printf 'CREATE TABLE IF NOT EXISTS t_rot_%s (id int);\n' "$n" > "$d/02${n}_rot.sql"
  BACKUP_KEEP=2 migrate "$d" || true
done
check "keeps only the newest BACKUP_KEEP backups" test "$(backup_count)" -eq 2

# ── 7. edited applied migration ──────────────────────────────────────────────
printf 'ALTER TABLE t_a ADD COLUMN c int;\n' >> "$TMP/ordered/002_b.sql"
check "an edited applied migration does not fail the run" migrate "$TMP/ordered"
check "  … but is reported" output_has "changed after it was applied"
check "the edit was not applied" \
  query_is "SELECT count(*) FROM information_schema.columns WHERE table_name = 't_a' AND column_name = 'c'" 0

# ── 8. unsafe file names ─────────────────────────────────────────────────────
dir="$(new_dir names)"
printf 'SELECT 1;\n' > "$dir/009_bad'name.sql"
check "refuses a file name with unsafe characters" migrate_fails "$dir"

# ── 9. a migration never waits forever for a lock ────────────────────────────
# A long-running query keeps reading t_a (what a slow report or a stuck
# request looks like). The backup can still read it, but the ALTER needs an
# exclusive lock: it must give up after LOCK_TIMEOUT instead of queueing
# every later query on the table behind it.
docker exec -d "$CONTAINER" psql -U pixelart -d pixelart -c "BEGIN; LOCK TABLE t_a IN ACCESS SHARE MODE; SELECT pg_sleep(20); COMMIT;"
lock_held="SELECT count(*) FROM pg_locks l JOIN pg_class c ON c.oid = l.relation WHERE c.relname = 't_a' AND l.mode = 'AccessShareLock' AND l.granted AND l.pid <> pg_backend_pid()"
for _ in $(seq 1 50); do [[ "$(sql "$lock_held")" -ge 1 ]] && break; sleep 0.2; done
check "test setup: the long query holds its lock" query_is "SELECT ($lock_held) >= 1" t
dir="$(new_dir locked)"
printf 'ALTER TABLE t_a ADD COLUMN locked int;\n' > "$dir/030_locked.sql"
started="$(date +%s)"
migrate_fails_fast() { LOCK_TIMEOUT=2s migrate_fails "$1"; }
check "gives up when a table stays locked" migrate_fails_fast "$dir"
check "  … within seconds, not minutes" test "$(( $(date +%s) - started ))" -lt 15
check "  … because of the lock timeout" output_has "lock timeout"
check "  … and records nothing" not_recorded 030_locked.sql

echo
if (( failures > 0 )); then
  echo "$failures test(s) failed"
  exit 1
fi
echo "all migration tests passed"
