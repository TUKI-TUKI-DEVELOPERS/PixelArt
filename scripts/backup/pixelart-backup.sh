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
# Alerts: a failed step records itself in STATE_DIR/last-failure and the run
# exits non-zero. systemd then starts pixelart-backup-failure.service, which
# calls this script with --notify-failure to email the admin through Resend.
# Going through systemd also covers runs that never reach a trap: timeouts,
# out-of-memory kills, a stop during shutdown.
#
# Runs as root from systemd (infra/backup/). Secrets are never printed or
# passed on a command line.
set -Eeuo pipefail

# shellcheck source=scripts/backup/lib.sh
source "$(dirname "$(readlink -f "$0")")/lib.sh"

LOCAL_DIR="${LOCAL_DIR:-/var/backups/pixelart}"
STATE_DIR="${STATE_DIR:-/var/lib/pixelart-backup}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
LOCAL_KEEP="${LOCAL_KEEP:-3}"
# Abort the assets mirror when MinIO lists fewer than this % of the objects
# already mirrored (first run, with an empty mirror, is never blocked).
MIN_SOURCE_RATIO="${MIN_SOURCE_RATIO:-90}"

step="startup"
WORK_DIR=""

log() { printf '%s [backup] %s\n' "$(date '+%F %T')" "$*"; }

json_escape() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }

# --notify-failure: called by pixelart-backup-failure.service after a failed
# run. Names the failed step when the run recorded one in the last few hours;
# otherwise the run was killed before it could say where it stopped.
notify_failure() {
  local failed_step api_key from to subject text body status
  failed_step="$(find "$STATE_DIR" -maxdepth 1 -name last-failure -mmin -240 -exec cat {} + 2>/dev/null || true)"
  failed_step="${failed_step:-el proceso se detuvo antes de terminar (tiempo límite, falta de memoria o reinicio)}"
  api_key="$(env_value "$APP_ENV_FILE" RESEND_API_KEY 2>/dev/null || true)"
  from="$(env_value "$APP_ENV_FILE" EMAIL_FROM 2>/dev/null || true)"
  to="$(env_value "$APP_ENV_FILE" ADMIN_NOTIFICATION_EMAIL 2>/dev/null || true)"
  if [[ -z "$api_key" || -z "$from" || -z "$to" ]]; then
    log "cannot send the failure email: Resend settings are missing in $APP_ENV_FILE"
    exit 1
  fi
  subject="[PixelArt] Falló el respaldo nocturno ($(hostname))"
  text="El respaldo a Cloudflare R2 falló. Paso: ${failed_step}. Fecha: $(date '+%F %T %Z'). Detalle en la VPS: journalctl -u pixelart-backup --since yesterday"
  body="$(printf '{"from":"%s","to":["%s"],"subject":"%s","text":"%s"}' \
    "$(json_escape "$from")" "$(json_escape "$to")" "$(json_escape "$subject")" "$(json_escape "$text")")"
  # The API key goes through stdin (-H @-) so it never shows up in `ps`.
  status="$(printf 'Authorization: Bearer %s\n' "$api_key" \
    | curl -sS --max-time 20 -o /dev/null -w '%{http_code}' -H @- \
        -H 'Content-Type: application/json' --data-binary "$body" \
        https://api.resend.com/emails || true)"
  log "failure email to the admin: HTTP ${status:-none}"
  # A non-2xx answer fails pixelart-backup-failure.service, so an alert that
  # could not be delivered still shows up in `systemctl --failed`.
  if [[ "$status" != 2* ]]; then
    return 1
  fi
}

on_error() {
  local exit_code=$?
  trap - ERR
  # set -E hands this trap to command substitutions too; only the main shell
  # records the failure.
  if [[ "$BASHPID" != "$$" ]]; then exit "$exit_code"; fi
  log "FAILED during: ${step} (exit ${exit_code})"
  if [[ -d "$STATE_DIR" ]]; then printf '%s\n' "$step" > "$STATE_DIR/last-failure"; fi
  exit "$exit_code"
}

cleanup() {
  if [[ -n "$WORK_DIR" ]]; then rm -rf "$WORK_DIR"; fi
  # A dump that failed halfway never reaches its final name; drop it so
  # repeated failures cannot fill the disk.
  rm -f "$LOCAL_DIR"/*.partial 2>/dev/null || true
}

rclone() { run_rclone "$WORK_DIR" "$LOCAL_DIR" /backups ro "$@"; }

object_count() {
  rclone size --json "$1" | sed -n 's/.*"count":\([0-9]*\).*/\1/p'
}

# Deletes the dated entries under an R2 prefix whose YYYY-MM-DD name is older
# than the retention window. Dates come from the names, not from object
# timestamps: a mirrored file keeps its original mtime when it moves to the
# history, so an age filter would drop it on the very next run. The listing
# is captured first so a failed listing fails the run instead of silently
# skipping retention.
prune_dated() {
  local prefix="$1" kind="$2" cutoff listing entry entry_date
  cutoff="$(date -d "-${RETENTION_DAYS} days" +%F)"
  if [[ "$kind" == "dirs" ]]; then
    listing="$(rclone lsf --dirs-only "$prefix")"
  else
    listing="$(rclone lsf --files-only "$prefix")"
  fi
  while IFS= read -r entry; do
    [[ -n "$entry" ]] || continue
    entry_date="$(printf '%s' "$entry" | grep -oE '[0-9]{4}-[0-9]{2}-[0-9]{2}' | head -n 1 || true)"
    [[ -n "$entry_date" && "$entry_date" < "$cutoff" ]] || continue
    log "pruning ${prefix}${entry} (older than ${cutoff})"
    if [[ "$kind" == "dirs" ]]; then
      rclone purge "${prefix}${entry%/}"
    else
      rclone deletefile "${prefix}${entry}"
    fi
  done <<< "$listing"
}

backup() {
  trap on_error ERR

  exec 9>/run/pixelart-backup.lock
  if ! flock -n 9; then
    log "another backup is still running; skipping this one"
    exit 0
  fi
  # Only the run holding the lock may clean up: a run that lost the lock
  # must not delete the .partial dump the running one is still writing.
  trap cleanup EXIT

  step="preflight"
  install -d -m 700 "$LOCAL_DIR" "$STATE_DIR"
  [[ -r "$APP_ENV_FILE" ]] || { log "missing $APP_ENV_FILE"; false; }
  [[ -r "$R2_ENV_FILE" ]] || { log "missing $R2_ENV_FILE"; false; }
  for container in "$POSTGRES_CONTAINER" "$MINIO_CONTAINER"; do
    [[ "$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null)" == "true" ]] \
      || { log "container $container is not running"; false; }
  done
  WORK_DIR="$(mktemp -d /run/pixelart-backup.XXXXXX)"
  write_minio_env "$WORK_DIR"
  local pg_user pg_db minio_bucket dump_name started
  pg_user="$(env_value "$APP_ENV_FILE" POSTGRES_USER)"; pg_user="${pg_user:-pixelart}"
  pg_db="$(env_value "$APP_ENV_FILE" POSTGRES_DB)"; pg_db="${pg_db:-pixelart}"
  minio_bucket="$(env_value "$APP_ENV_FILE" MINIO_BUCKET)"; minio_bucket="${minio_bucket:-pixelart-assets}"
  dump_name="pixelart-$(date +%F_%H%M).dump"
  started="$(date +%s)"
  docker pull -q "$RCLONE_IMAGE" >/dev/null

  step="database dump"
  log "dumping database ${pg_db}"
  docker exec "$POSTGRES_CONTAINER" nice -n 10 pg_dump -U "$pg_user" -d "$pg_db" -Fc > "$LOCAL_DIR/${dump_name}.partial"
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
    --no-unicode-normalization --fast-list --transfers 4 \
    --stats 0 --stats-one-line --stats-log-level NOTICE
  log "assets mirrored to r2:${R2_BUCKET}/minio/current"

  step="assets retention"
  prune_dated "r2:${R2_BUCKET}/minio/history/" dirs

  step="done"
  date -Is > "$STATE_DIR/last-success"
  rm -f "$STATE_DIR/last-failure"
  log "backup finished in $(( $(date +%s) - started ))s"
}

case "${1:-}" in
  --notify-failure) notify_failure ;;
  "") backup ;;
  *) echo "usage: $0 [--notify-failure]" >&2; exit 2 ;;
esac
