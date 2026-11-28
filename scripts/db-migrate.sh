#!/usr/bin/env bash
# Applies pending SQL migrations from infra/database/migrations/ to the
# Postgres container, in file-name order, each exactly once.
#
# - Each file runs in one transaction together with its row in
#   schema_migrations, so a failed file leaves no trace and stops the run.
# - A file whose first line is `-- migrate:no-transaction` runs as-is, for the
#   few statements Postgres refuses inside a transaction (CREATE INDEX
#   CONCURRENTLY). Keep such a file to one index: DROP INDEX CONCURRENTLY IF
#   EXISTS, then CREATE INDEX CONCURRENTLY, so a retry cleans up the INVALID
#   index a failed build leaves behind.
# - Files must not contain BEGIN/COMMIT; the runner provides the transaction.
# - Before applying anything, the database is dumped to BACKUP_DIR.
# - Migrations must be backward compatible (add, never remove or rename): a
#   deploy rollback restores the previous code, not the previous schema.
#
# Production: called by scripts/deploy.sh before the new code starts.
# Local:      npm run db:migrate
set -Eeuo pipefail
export LC_ALL=C   # file-name order must not depend on the server locale

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${ENV_FILE:-$ROOT/.env.docker.local}"
MIGRATIONS_DIR="${MIGRATIONS_DIR:-$ROOT/infra/database/migrations}"
POSTGRES_CONTAINER="${POSTGRES_CONTAINER:-pixelart_postgres}"
BACKUP_DIR="${BACKUP_DIR:-$HOME/pre-migration-backups}"
BACKUP_KEEP="${BACKUP_KEEP:-5}"
# A migration runs while the previous version still serves traffic. Never let
# an ALTER wait behind a long query: it would queue every later query on that
# table. Fail fast instead; the deploy stops and can simply be retried.
LOCK_TIMEOUT="${LOCK_TIMEOUT:-10s}"
# Upper bound for one transactional migration; a data backfill that needs
# longer should be split into batches rather than raise this.
STATEMENT_TIMEOUT="${STATEMENT_TIMEOUT:-15min}"
# Lives in the checkout (gitignored), so every account that runs migrations on
# this checkout (the deploy user, a manual root run) shares one lock, and it
# is not in a world-writable directory.
LOCK_FILE="${LOCK_FILE:-$ROOT/.db-migrate.lock}"
# No-transaction files (index builds) wait for older transactions instead of
# failing fast; this generous cap still stops one stuck session from holding
# the deploy forever. Their DROP ... IF EXISTS + CREATE pattern makes a retry
# after the cap safe.
NO_TXN_STATEMENT_TIMEOUT="${NO_TXN_STATEMENT_TIMEOUT:-2h}"
LOCK_WAIT_SECONDS="${LOCK_WAIT_SECONDS:-300}"

log() { printf '[migrate] %s\n' "$*"; }

# Reads KEY=value from an env file without sourcing it.
env_value() {
  [[ -r "$ENV_FILE" ]] || return 0
  sed -n "s/^${1}=//p" "$ENV_FILE" | tail -n 1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

file_checksum() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

pg_user="$(env_value POSTGRES_USER)"; pg_user="${pg_user:-pixelart}"
pg_db="$(env_value POSTGRES_DB)"; pg_db="${pg_db:-pixelart}"

# psql_with_limits <lock_timeout> <statement_timeout> <psql args…>
psql_with_limits() {
  local lock_limit="$1" statement_limit="$2"
  shift 2
  docker exec -i \
    -e PGOPTIONS="-c client_min_messages=warning -c lock_timeout=${lock_limit} -c statement_timeout=${statement_limit}" \
    "$POSTGRES_CONTAINER" psql -U "$pg_user" -d "$pg_db" -X -q -v ON_ERROR_STOP=1 "$@"
}
psql_exec() { psql_with_limits "$LOCK_TIMEOUT" "$STATEMENT_TIMEOUT" "$@"; }
# CREATE INDEX CONCURRENTLY never blocks reads or writes but waits for older
# transactions, so it gets no lock limit and only the generous cap above.
# Forwards its arguments like psql_exec, even though today's only caller
# passes the file on stdin.
# shellcheck disable=SC2120
psql_no_txn() { psql_with_limits 0 "$NO_TXN_STATEMENT_TIMEOUT" "$@"; }

# One run at a time on this host (overlapping deploys, a manual run). The
# second run waits up to LOCK_WAIT_SECONDS for the first, then gives up.
# The fd is opened read-only (flock does not need write access), so whichever
# account created the file first, root or deploy, every later run can lock it.
if command -v flock >/dev/null 2>&1; then
  [[ -e "$LOCK_FILE" ]] || ( umask 000; : > "$LOCK_FILE" ) 2>/dev/null || true
  exec 8<"$LOCK_FILE"
  flock -w "$LOCK_WAIT_SECONDS" 8 || { log "another migration run is still going; giving up"; exit 1; }
else
  log "WARNING: flock is not installed; overlapping runs are not prevented on this host"
fi

psql_exec <<'SQL'
CREATE TABLE IF NOT EXISTS schema_migrations (
  filename   TEXT        PRIMARY KEY,
  checksum   TEXT        NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
SQL

applied="$(psql_exec -tA -c "SELECT filename || '|' || checksum FROM schema_migrations")"

pending=()
pending_sums=()
shopt -s nullglob
for file in "$MIGRATIONS_DIR"/*.sql; do
  name="$(basename "$file")"
  # The name ends up inside SQL; only allow characters that need no quoting.
  if [[ ! "$name" =~ ^[A-Za-z0-9_.-]+\.sql$ ]]; then
    log "refusing ${name}: use only letters, digits, '_', '-' and '.' in migration names"
    exit 1
  fi
  sum="$(file_checksum "$file")"
  recorded="$(printf '%s\n' "$applied" | awk -F'|' -v n="$name" '$1 == n { print $2 }')"
  if [[ -n "$recorded" ]]; then
    if [[ "$recorded" != "$sum" ]]; then
      log "WARNING: ${name} changed after it was applied; the change is NOT applied. Put it in a new migration instead."
    fi
    continue
  fi
  if grep -qiE '^[[:space:]]*(BEGIN|COMMIT|ROLLBACK|START[[:space:]]+TRANSACTION)[[:space:]]*;' "$file"; then
    log "refusing ${name}: it must not contain BEGIN/COMMIT, the runner wraps each file in a transaction"
    exit 1
  fi
  pending+=("$file")
  pending_sums+=("$sum")
done

if (( ${#pending[@]} == 0 )); then
  log "database is up to date (nothing to apply)"
  exit 0
fi

log "${#pending[@]} pending migration(s); backing up the database first"
install -d -m 700 "$BACKUP_DIR"
backup="$BACKUP_DIR/pre-migration-$(date +%Y%m%d-%H%M%S)-$$.dump"
docker exec "$POSTGRES_CONTAINER" pg_dump -U "$pg_user" -d "$pg_db" -Fc --lock-wait-timeout="$LOCK_TIMEOUT" > "$backup"
[[ -s "$backup" ]] || { log "the backup is empty; nothing was applied"; exit 1; }
log "backup: $backup"
# Keep only the newest BACKUP_KEEP pre-migration dumps (newest by mtime; the
# names are generated here and never contain spaces).
# shellcheck disable=SC2012
while IFS= read -r old; do rm -f -- "$old"; done \
  < <(ls -1t "$BACKUP_DIR"/pre-migration-*.dump 2>/dev/null | tail -n +"$((BACKUP_KEEP + 1))")

for i in "${!pending[@]}"; do
  file="${pending[$i]}"
  name="$(basename "$file")"
  sum="${pending_sums[$i]}"
  log "applying ${name}"
  if head -n 1 "$file" | grep -q -- '-- migrate:no-transaction'; then
    psql_no_txn < "$file"
    psql_exec -c "INSERT INTO schema_migrations (filename, checksum) VALUES ('${name}', '${sum}')"
  else
    {
      printf 'BEGIN;\n'
      cat "$file"
      printf '\n;\nINSERT INTO schema_migrations (filename, checksum) VALUES (%s, %s);\nCOMMIT;\n' "'${name}'" "'${sum}'"
    } | psql_exec
  fi
done

log "done: ${#pending[@]} migration(s) applied"
