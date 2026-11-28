#!/usr/bin/env bash
# Applies pending SQL migrations from infra/database/migrations/ to the
# Postgres container, in file-name order, each exactly once.
#
# - Each file runs in one transaction together with its row in
#   schema_migrations, so a failed file leaves no trace and stops the run.
# - A file whose first line is `-- migrate:no-transaction` runs as-is, for the
#   few statements Postgres refuses inside a transaction (CREATE INDEX
#   CONCURRENTLY). Keep such a file to a single statement.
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
STATEMENT_TIMEOUT="${STATEMENT_TIMEOUT:-15min}"
LOCK_FILE="${LOCK_FILE:-/tmp/pixelart-db-migrate.lock}"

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

psql_exec() {
  docker exec -i \
    -e PGOPTIONS="-c client_min_messages=warning -c lock_timeout=${LOCK_TIMEOUT} -c statement_timeout=${STATEMENT_TIMEOUT}" \
    "$POSTGRES_CONTAINER" psql -U "$pg_user" -d "$pg_db" -X -q -v ON_ERROR_STOP=1 "$@"
}

# One run at a time on this host (overlapping deploys, a manual run).
if command -v flock >/dev/null 2>&1; then
  exec 8>"$LOCK_FILE"
  flock -w 300 8 || { log "another migration run is still going; giving up"; exit 1; }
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
# Keep only the newest BACKUP_KEEP pre-migration dumps.
while IFS= read -r old; do rm -f -- "$old"; done \
  < <(find "$BACKUP_DIR" -maxdepth 1 -name 'pre-migration-*.dump' | sort -r | tail -n +"$((BACKUP_KEEP + 1))")

for i in "${!pending[@]}"; do
  file="${pending[$i]}"
  name="$(basename "$file")"
  sum="${pending_sums[$i]}"
  log "applying ${name}"
  if head -n 1 "$file" | grep -q -- '-- migrate:no-transaction'; then
    psql_exec < "$file"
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
