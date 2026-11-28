#!/usr/bin/env bash
# Nightly off-server backup of PixelArt production to Cloudflare R2.
#
#   1. pg_dump (custom format) of the production database into LOCAL_DIR,
#      validated with pg_restore --list before it leaves the server.
#   2. Upload of the dump to R2; dumps older than RETENTION_DAYS are pruned
#      there, and only the newest LOCAL_KEEP stay on the server.
#   3. Mirror of the MinIO assets bucket to R2. Objects that change or
#      disappear are moved to a dated history folder (kept RETENTION_DAYS)
#      instead of being lost. A run aborts before touching the mirror when
#      MinIO lists far fewer objects than the mirror already holds, so an
#      empty or broken MinIO can never wipe the backup.
#
# Any failure emails ADMIN_NOTIFICATION_EMAIL through Resend.
#
# Runs as root from systemd (infra/backup/pixelart-backup.timer). Secrets are
# never printed or passed on a command line: R2 keys come from R2_ENV_FILE,
# everything else from the app's APP_ENV_FILE.
set -Eeuo pipefail

APP_ENV_FILE="${APP_ENV_FILE:-/opt/pixelart/.env.docker.local}"
R2_ENV_FILE="${R2_ENV_FILE:-/etc/pixelart-backup/r2.env}"
R2_BUCKET="${R2_BUCKET:-pixelartbuckups}"
LOCAL_DIR="${LOCAL_DIR:-/var/backups/pixelart}"
STATE_DIR="${STATE_DIR:-/var/lib/pixelart-backup}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
LOCAL_KEEP="${LOCAL_KEEP:-3}"
# Abort the assets mirror when MinIO lists fewer than this % of the objects
# already mirrored (first run, with an empty mirror, is never blocked).
MIN_SOURCE_RATIO="${MIN_SOURCE_RATIO:-90}"
POSTGRES_CONTAINER="${POSTGRES_CONTAINER:-pixelart_postgres}"
MINIO_CONTAINER="${MINIO_CONTAINER:-pixelart_minio}"
RCLONE_IMAGE="${RCLONE_IMAGE:-rclone/rclone:1.68.2}"

step="startup"
WORK_DIR=""

log() { printf '%s [backup] %s\n' "$(date '+%F %T')" "$*"; }

# Reads KEY=value from an env file without sourcing it, so nothing in the
# file is ever executed. Surrounding quotes are stripped.
env_value() {
  sed -n "s/^${2}=//p" "$1" | tail -n 1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

json_escape() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }

send_failure_email() {
  local api_key from to subject text body status
  api_key="$(env_value "$APP_ENV_FILE" RESEND_API_KEY 2>/dev/null || true)"
  from="$(env_value "$APP_ENV_FILE" EMAIL_FROM 2>/dev/null || true)"
  to="$(env_value "$APP_ENV_FILE" ADMIN_NOTIFICATION_EMAIL 2>/dev/null || true)"
  if [[ -z "$api_key" || -z "$from" || -z "$to" ]]; then
    log "cannot send the failure email: Resend settings are missing in $APP_ENV_FILE"
    return
  fi
  subject="[PixelArt] Falló el respaldo nocturno ($(hostname))"
  text="El respaldo a Cloudflare R2 falló en el paso: ${step}. Fecha: $(date '+%F %T %Z'). Revisa el detalle en la VPS con: journalctl -u pixelart-backup --since today"
  body="$(printf '{"from":"%s","to":["%s"],"subject":"%s","text":"%s"}' \
    "$(json_escape "$from")" "$(json_escape "$to")" "$(json_escape "$subject")" "$(json_escape "$text")")"
  # The API key goes through stdin (-H @-) so it never shows up in `ps`.
  status="$(printf 'Authorization: Bearer %s\n' "$api_key" \
    | curl -sS --max-time 20 -o /dev/null -w '%{http_code}' -H @- \
        -H 'Content-Type: application/json' --data-binary "$body" \
        https://api.resend.com/emails || true)"
  log "failure email sent to the admin (HTTP ${status:-none})"
}

on_error() {
  local exit_code=$?
  trap - ERR
  # set -E hands this trap to command substitutions too; only the main shell
  # reports, so a failure inside $(...) does not send two emails.
  if [[ "$BASHPID" != "$$" ]]; then exit "$exit_code"; fi
  log "FAILED during: ${step} (exit ${exit_code})"
  send_failure_email
  exit "$exit_code"
}

cleanup() {
  if [[ -n "$WORK_DIR" ]]; then rm -rf "$WORK_DIR"; fi
}

trap on_error ERR
trap cleanup EXIT

# rclone runs in a throwaway container that shares MinIO's network namespace,
# so MinIO is reachable on 127.0.0.1 without publishing any port.
rclone() {
  docker run --rm --network "container:${MINIO_CONTAINER}" \
    --env-file "$R2_ENV_FILE" --env-file "$WORK_DIR/minio.env" \
    -v "$LOCAL_DIR:/backups:ro" \
    "$RCLONE_IMAGE" "$@"
}

object_count() {
  rclone size --json "$1" | sed -n 's/.*"count":\([0-9]*\).*/\1/p'
}

# Deletes the dated entries under an R2 prefix whose YYYY-MM-DD name is older
# than the retention window. Dates come from the names, not from object
# timestamps: a mirrored file keeps its original mtime when it moves to the
# history, so an age filter would drop it on the very next run.
prune_dated() {
  local prefix="$1" kind="$2" cutoff entry entry_date
  cutoff="$(date -d "-${RETENTION_DAYS} days" +%F)"
  while IFS= read -r entry; do
    entry_date="$(printf '%s' "$entry" | grep -oE '[0-9]{4}-[0-9]{2}-[0-9]{2}' | head -n 1 || true)"
    [[ -n "$entry_date" && "$entry_date" < "$cutoff" ]] || continue
    log "pruning ${prefix}${entry} (older than ${cutoff})"
    if [[ "$kind" == "dirs" ]]; then
      rclone purge "${prefix}${entry%/}"
    else
      rclone deletefile "${prefix}${entry}"
    fi
  done < <(if [[ "$kind" == "dirs" ]]; then rclone lsf --dirs-only "$prefix"; else rclone lsf --files-only "$prefix"; fi)
}

main() {
  exec 9>/run/pixelart-backup.lock
  if ! flock -n 9; then
    log "another backup is still running; skipping this one"
    exit 0
  fi

  step="preflight"
  [[ -r "$APP_ENV_FILE" ]] || { log "missing $APP_ENV_FILE"; false; }
  [[ -r "$R2_ENV_FILE" ]] || { log "missing $R2_ENV_FILE"; false; }
  for container in "$POSTGRES_CONTAINER" "$MINIO_CONTAINER"; do
    [[ "$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null)" == "true" ]] \
      || { log "container $container is not running"; false; }
  done
  install -d -m 700 "$LOCAL_DIR" "$STATE_DIR"
  WORK_DIR="$(mktemp -d /run/pixelart-backup.XXXXXX)"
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
  local pg_user pg_db minio_bucket stamp dump_name started
  pg_user="$(env_value "$APP_ENV_FILE" POSTGRES_USER)"; pg_user="${pg_user:-pixelart}"
  pg_db="$(env_value "$APP_ENV_FILE" POSTGRES_DB)"; pg_db="${pg_db:-pixelart}"
  minio_bucket="$(env_value "$APP_ENV_FILE" MINIO_BUCKET)"; minio_bucket="${minio_bucket:-pixelart-assets}"
  stamp="$(date +%F_%H%M)"
  dump_name="pixelart-${stamp}.dump"
  started="$(date +%s)"
  docker pull -q "$RCLONE_IMAGE" >/dev/null

  step="database dump"
  log "dumping database ${pg_db}"
  docker exec "$POSTGRES_CONTAINER" pg_dump -U "$pg_user" -d "$pg_db" -Fc > "$LOCAL_DIR/${dump_name}.partial"
  [[ -s "$LOCAL_DIR/${dump_name}.partial" ]] || { log "the dump is empty"; false; }
  docker exec -i "$POSTGRES_CONTAINER" pg_restore --list < "$LOCAL_DIR/${dump_name}.partial" > /dev/null
  mv "$LOCAL_DIR/${dump_name}.partial" "$LOCAL_DIR/${dump_name}"
  log "dump ok: ${dump_name} ($(du -h "$LOCAL_DIR/${dump_name}" | cut -f1))"

  step="database upload"
  rclone copyto "/backups/${dump_name}" "r2:${R2_BUCKET}/postgres/${dump_name}"
  log "dump uploaded to r2:${R2_BUCKET}/postgres/"

  step="database retention"
  prune_dated "r2:${R2_BUCKET}/postgres/" files
  find "$LOCAL_DIR" -maxdepth 1 -name 'pixelart-*.dump' -printf '%T@ %p\n' \
    | sort -rn | tail -n +"$((LOCAL_KEEP + 1))" | cut -d' ' -f2- | xargs -r rm -f --

  step="assets safety check"
  local source_count mirror_count
  source_count="$(object_count "minio:${minio_bucket}")"
  mirror_count="$(object_count "r2:${R2_BUCKET}/minio/current")"
  log "assets: ${source_count:-?} objects in MinIO, ${mirror_count:-0} in the mirror"
  [[ -n "$source_count" && "$source_count" -gt 0 ]] || { log "MinIO lists no objects; refusing to mirror"; false; }
  if [[ "${mirror_count:-0}" -gt 0 && "$((source_count * 100))" -lt "$((mirror_count * MIN_SOURCE_RATIO))" ]]; then
    log "MinIO lists far fewer objects than the mirror holds; refusing to mirror"
    false
  fi

  step="assets mirror"
  # --no-unicode-normalization keeps accented keys byte-for-byte (MinIO holds
  # some of them in NFD); without it rclone could match them to other names.
  rclone sync "minio:${minio_bucket}" "r2:${R2_BUCKET}/minio/current" \
    --backup-dir "r2:${R2_BUCKET}/minio/history/$(date +%F)" \
    --no-unicode-normalization --fast-list --transfers 8 \
    --stats 0 --stats-one-line --stats-log-level NOTICE
  log "assets mirrored to r2:${R2_BUCKET}/minio/current"

  step="assets retention"
  prune_dated "r2:${R2_BUCKET}/minio/history/" dirs

  step="done"
  date -Is > "$STATE_DIR/last-success"
  log "backup finished in $(( $(date +%s) - started ))s"
}

main "$@"
