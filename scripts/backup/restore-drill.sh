#!/usr/bin/env bash
# Restore drill: proves the newest R2 backup can really be restored.
#
#   1. Downloads the newest database dump from R2 and restores it into a
#      throwaway Postgres container with no network. Production is only read.
#      A newest dump older than MAX_DUMP_AGE_HOURS fails the drill: it means
#      the nightly backups stopped.
#   2. Compares the row count of every table in the restore with production.
#      Rows written after the dump explain small differences. The drill fails
#      when a table is missing, empty while production has rows, or holds
#      far fewer rows than production.
#   3. Checks that every MinIO object exists in the R2 mirror with the same
#      size.
#
# Run as root on the VPS: /opt/pixelart/scripts/backup/restore-drill.sh
set -Eeuo pipefail

# shellcheck source=scripts/backup/lib.sh
source "$(dirname "$(readlink -f "$0")")/lib.sh"

DRILL_CONTAINER="${DRILL_CONTAINER:-pixelart_restore_drill}"
POSTGRES_IMAGE="${POSTGRES_IMAGE:-postgres:16-alpine}"
MAX_DUMP_AGE_HOURS="${MAX_DUMP_AGE_HOURS:-36}"
# A table with at least this many rows in production fails the drill when the
# backup holds less than MIN_ROW_RATIO % of them.
ROW_CHECK_MIN_ROWS="${ROW_CHECK_MIN_ROWS:-20}"
MIN_ROW_RATIO="${MIN_ROW_RATIO:-90}"

log() { printf '%s [drill] %s\n' "$(date '+%F %T')" "$*"; }

WORK_DIR="$(mktemp -d /var/tmp/pixelart-restore-drill.XXXXXX)"
cleanup() {
  docker rm -f "$DRILL_CONTAINER" >/dev/null 2>&1 || true
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT
write_minio_env "$WORK_DIR"

rclone() { run_rclone "$WORK_DIR" "$WORK_DIR" /drill rw "$@"; }

# One "table|rows" line per public table, sorted by name.
TABLE_COUNTS_SQL="SELECT table_name || '|' || (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name"

pg_user="$(env_value "$APP_ENV_FILE" POSTGRES_USER)"; pg_user="${pg_user:-pixelart}"
pg_db="$(env_value "$APP_ENV_FILE" POSTGRES_DB)"; pg_db="${pg_db:-pixelart}"
minio_bucket="$(env_value "$APP_ENV_FILE" MINIO_BUCKET)"; minio_bucket="${minio_bucket:-pixelart-assets}"
failures=0

log "looking for the newest dump in r2:${R2_BUCKET}/postgres/"
latest="$(rclone lsf --files-only "r2:${R2_BUCKET}/postgres/" | grep -E '^pixelart-[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{4}\.dump$' | sort | tail -n 1 || true)"
[[ -n "$latest" ]] || { log "FAIL: there is no dump in R2"; exit 1; }
stamp="${latest#pixelart-}"; stamp="${stamp%.dump}"   # 2026-11-28_0300
dump_day="${stamp%_*}"; dump_time="${stamp#*_}"
age_hours=$(( ( $(date +%s) - $(date -d "${dump_day} ${dump_time:0:2}:${dump_time:2:2}" +%s) ) / 3600 ))
if [[ "$age_hours" -gt "$MAX_DUMP_AGE_HOURS" ]]; then
  log "FAIL: the newest dump is ${age_hours}h old (limit ${MAX_DUMP_AGE_HOURS}h); nightly backups have stopped"
  failures=$((failures + 1))
fi
rclone copyto "r2:${R2_BUCKET}/postgres/${latest}" "/drill/${latest}"
log "downloaded ${latest} ($(du -h "$WORK_DIR/${latest}" | cut -f1), ${age_hours}h old)"

log "starting a throwaway Postgres (no network)"
docker rm -f "$DRILL_CONTAINER" >/dev/null 2>&1 || true
docker run -d --name "$DRILL_CONTAINER" --network none \
  -e POSTGRES_USER="$pg_user" -e POSTGRES_DB="$pg_db" -e POSTGRES_PASSWORD=restore-drill-only \
  "$POSTGRES_IMAGE" >/dev/null
# The image runs a temporary server while it initialises; wait for the real one.
for _ in $(seq 1 90); do
  if docker logs "$DRILL_CONTAINER" 2>&1 | grep -q 'PostgreSQL init process complete' \
    && docker exec "$DRILL_CONTAINER" pg_isready -U "$pg_user" -d "$pg_db" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done
docker exec "$DRILL_CONTAINER" pg_isready -U "$pg_user" -d "$pg_db" >/dev/null

log "restoring the dump"
docker exec -i "$DRILL_CONTAINER" pg_restore -U "$pg_user" -d "$pg_db" \
  --no-owner --no-privileges --exit-on-error < "$WORK_DIR/${latest}"

docker exec "$DRILL_CONTAINER" psql -U "$pg_user" -d "$pg_db" -tA -c "$TABLE_COUNTS_SQL" > "$WORK_DIR/restored.txt"
docker exec "$POSTGRES_CONTAINER" psql -U "$pg_user" -d "$pg_db" -tA -c "$TABLE_COUNTS_SQL" > "$WORK_DIR/production.txt"

tables=0; identical=0; changed=0; bad=0
printf '\n%-44s %12s %12s  %s\n' "table" "backup" "production" "status"
while IFS='|' read -r table prod_rows; do
  tables=$((tables + 1))
  backup_rows="$(sed -n "s/^${table}|//p" "$WORK_DIR/restored.txt")"
  if [[ -z "$backup_rows" ]]; then
    bad=$((bad + 1)); status="FAIL: missing from the backup"
  elif [[ "$backup_rows" == "$prod_rows" ]]; then
    identical=$((identical + 1)); status="ok"
  elif [[ "$prod_rows" -gt 0 && "$backup_rows" -eq 0 ]]; then
    bad=$((bad + 1)); status="FAIL: empty in the backup"
  elif [[ "$prod_rows" -ge "$ROW_CHECK_MIN_ROWS" && $((backup_rows * 100)) -lt $((prod_rows * MIN_ROW_RATIO)) ]]; then
    bad=$((bad + 1)); status="FAIL: far fewer rows than production"
  else
    changed=$((changed + 1)); status="changed since the dump"
  fi
  printf '%-44s %12s %12s  %s\n' "$table" "${backup_rows:--}" "$prod_rows" "$status"
done < "$WORK_DIR/production.txt"
printf '\n'
log "database: ${tables} tables, ${identical} identical, ${changed} changed since the dump, ${bad} failing"
failures=$((failures + bad))

log "checking every MinIO object against the R2 mirror (size)"
if ! rclone check "minio:${minio_bucket}" "r2:${R2_BUCKET}/minio/current" \
  --one-way --size-only --no-unicode-normalization --fast-list > "$WORK_DIR/check.txt" 2>&1; then
  failures=$((failures + 1))
fi
grep -E 'differences found|matching files|ERROR' "$WORK_DIR/check.txt" | tail -n 5 || true

if [[ "$failures" -gt 0 ]]; then
  log "RESULT: FAIL (${failures} problem(s) above)"
  exit 1
fi
log "RESULT: OK — ${latest} restores, matches production and the assets mirror is complete"
