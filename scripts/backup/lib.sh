# Shared helpers for the backup scripts. Source it; do not run it.
# shellcheck shell=bash

APP_ENV_FILE="${APP_ENV_FILE:-/opt/pixelart/.env.docker.local}"
R2_ENV_FILE="${R2_ENV_FILE:-/etc/pixelart-backup/r2.env}"
# The real R2 bucket is spelled "pixelartbuckups". Do not "fix" the typo:
# a different name would point the backups at a bucket that does not exist.
R2_BUCKET="${R2_BUCKET:-pixelartbuckups}"
POSTGRES_CONTAINER="${POSTGRES_CONTAINER:-pixelart_postgres}"
MINIO_CONTAINER="${MINIO_CONTAINER:-pixelart_minio}"
# Pinned by digest: this container receives the R2 and MinIO keys, so a
# republished tag must never be able to change the code that handles them.
RCLONE_IMAGE="${RCLONE_IMAGE:-rclone/rclone:1.68.2@sha256:74c51b8817e5431bd6d7ed27cb2a50d8ee78d77f6807b72a41ef6f898845942b}"

# Reads KEY=value from an env file without sourcing it, so nothing in the
# file is ever executed. Surrounding quotes are stripped.
env_value() {
  sed -n "s/^${2}=//p" "$1" | tail -n 1 | sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/"
}

# Writes the rclone settings for the "minio:" remote into $1/minio.env
# (mode 600). MinIO is reached on 127.0.0.1 because rclone shares the MinIO
# container's network namespace (see run_rclone).
write_minio_env() {
  (
    umask 077
    printf '%s\n' \
      "RCLONE_CONFIG_MINIO_TYPE=s3" \
      "RCLONE_CONFIG_MINIO_PROVIDER=Minio" \
      "RCLONE_CONFIG_MINIO_ENDPOINT=http://127.0.0.1:9000" \
      "RCLONE_CONFIG_MINIO_ENV_AUTH=false" \
      "RCLONE_CONFIG_MINIO_ACCESS_KEY_ID=$(env_value "$APP_ENV_FILE" MINIO_ACCESS_KEY)" \
      "RCLONE_CONFIG_MINIO_SECRET_ACCESS_KEY=$(env_value "$APP_ENV_FILE" MINIO_SECRET_KEY)" \
      > "$1/minio.env"
  )
}

# run_rclone <settings dir> <host dir> <container dir> <mount mode> <rclone args…>
# Runs rclone in a throwaway container that knows two remotes, "r2:" and
# "minio:", with <host dir> mounted at <container dir>. Low CPU priority keeps
# it out of the way of live traffic.
run_rclone() {
  local settings_dir="$1" host_dir="$2" container_dir="$3" mode="$4"
  shift 4
  docker run --rm --cpu-shares 256 --network "container:${MINIO_CONTAINER}" \
    --env-file "$R2_ENV_FILE" --env-file "${settings_dir}/minio.env" \
    -v "${host_dir}:${container_dir}:${mode}" \
    "$RCLONE_IMAGE" "$@"
}
