#!/usr/bin/env bash
# Restore drill: proves the newest R2 backup can really be restored.
#
#   1. Downloads the newest database dump from R2 and restores it into a
#      throwaway Postgres container with no network. Production is only read.
#   2. Compares the row count of every table in the restore with production.
#      Rows written after the dump explain small differences; a table missing
#      from the restore fails the drill.
#   3. Checks that every MinIO object exists in the R2 mirror with the same
#      size.
#
# Run as root on the VPS: sudo /opt/pixelart/scripts/backup/restore-drill.sh
set -Eeuo pipefail

APP_ENV_FILE="${APP_ENV_FILE:-/opt/pixelart/.env.docker.local}"
R2_ENV_FILE="${R2_ENV_FILE:-/etc/pixelart-backup/r2.env}"
R2_BUCKET="${R2_BUCKET:-pixelartbuckups}"
POSTGRES_CONTAINER="${POSTGRES_CONTAINER:-pixelart_postgres}"
MINIO_CONTAINER="${MINIO_CONTAINER:-pixelart_minio}"
DRILL_CONTAINER="${DRILL_CONTAINER:-pixelart_restore_drill}"
POSTGRES_IMAGE="${POSTGRES_IMAGE:-postgres:16-alpine}"
RCLONE_IMAGE="${RCLONE_IMAGE:-rclone/rclone:1.68.2}"

log() { printf '%s [drill] %s\n' "$(date '+%F %T')" "$*"; }

env_value() {
  sed -n "s/^${2}=//p" "$1" | tail -n 1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

WORK_DIR="$(mktemp -d /var/tmp/pixelart-restore-drill.XXXXXX)"
cleanup() {
  docker rm -f "$DRILL_CONTAINER" >/dev/null 2>&1 || true
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

(
  umask 077
  printf '%s\n' \
    "RCLONE_CONFIG_MINIO_TYPE=s3" \
    "RCLONE_CONFIG_MINIO_PROVIDER=Minio" \
    "RCLONE_CONFIG_MINIO_ENDPOINT=http://127.0.0.1:9000" \
    "RCLONE_CONFIG_MINIO_ENV_AUTH=false" \
    "RCLONE_CONFIG_MINIO_ACCESS_KEY_ID=$(env_value "$APP_ENV_FILE" MINIO_ACCESS_KEY)" \
    "RCLONE_CONFIG_MINIO_SECRET_ACCESS_KEY=$(env_value "$APP_ENV_FILE" MINIO_SECRET_KEY)" \
    > "$WORK_DIR/minio.env"
)

rclone() {
  docker run --rm --network "container:${MINIO_CONTAINER}" \
    --env-file "$R2_ENV_FILE" --env-file "$WORK_DIR/minio.env" \
    -v "$WORK_DIR:/drill" \
    "$RCLONE_IMAGE" "$@"
}

# One "table|rows" line per public table, sorted by name.
TABLE_COUNTS_SQL="SELECT table_name || '|' || (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name"

pg_user="$(env_value "$APP_ENV_FILE" POSTGRES_USER)"; pg_user="${pg_user:-pixelart}"
pg_db="$(env_value "$APP_ENV_FILE" POSTGRES_DB)"; pg_db="${pg_db:-pixelart}"
minio_bucket="$(env_value "$APP_ENV_FILE" MINIO_BUCKET)"; minio_bucket="${minio_bucket:-pixelart-assets}"

log "looking for the newest dump in r2:${R2_BUCKET}/postgres/"
latest="$(rclone lsf --files-only "r2:${R2_BUCKET}/postgres/" | grep -E '^pixelart-.*\.dump$' | sort | tail -n 1 || true)"
[[ -n "$latest" ]] || { log "FAIL: there is no dump in R2"; exit 1; }
rclone copyto "r2:${R2_BUCKET}/postgres/${latest}" "/drill/${latest}"
log "downloaded ${latest} ($(du -h "$WORK_DIR/${latest}" | cut -f1))"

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

tables=0; identical=0; differing=0; missing=0
printf '\n%-44s %12s %12s  %s\n' "table" "backup" "production" "status"
while IFS='|' read -r table prod_rows; do
  tables=$((tables + 1))
  backup_rows="$(sed -n "s/^${table}|//p" "$WORK_DIR/restored.txt")"
  if [[ -z "$backup_rows" ]]; then
    missing=$((missing + 1)); status="MISSING FROM BACKUP"
  elif [[ "$backup_rows" == "$prod_rows" ]]; then
    identical=$((identical + 1)); status="ok"
  else
    differing=$((differing + 1)); status="changed since the dump"
  fi
  printf '%-44s %12s %12s  %s\n' "$table" "${backup_rows:--}" "$prod_rows" "$status"
done < "$WORK_DIR/production.txt"
printf '\n'
log "database: ${tables} tables, ${identical} identical, ${differing} changed since the dump, ${missing} missing"

log "checking every MinIO object against the R2 mirror (size)"
assets_ok=true
if ! rclone check "minio:${minio_bucket}" "r2:${R2_BUCKET}/minio/current" \
  --one-way --size-only --no-unicode-normalization --fast-list > "$WORK_DIR/check.txt" 2>&1; then
  assets_ok=false
fi
grep -E 'differences found|matching files|ERROR' "$WORK_DIR/check.txt" | tail -n 5 || true

if [[ "$missing" -gt 0 || "$assets_ok" != true ]]; then
  log "RESULT: FAIL"
  exit 1
fi
log "RESULT: OK — the backup ${latest} restores and the assets mirror is complete"
