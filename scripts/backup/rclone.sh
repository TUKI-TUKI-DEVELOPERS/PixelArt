#!/usr/bin/env bash
# Runs rclone with the same two remotes the backups use, "r2:" (Cloudflare
# R2) and "minio:" (production MinIO), plus the current directory mounted at
# /work. Meant for manual checks and for restoring after a disaster:
#
#   cd /var/tmp && /opt/pixelart/scripts/backup/rclone.sh lsf r2:pixelartbuckups/postgres/
#   /opt/pixelart/scripts/backup/rclone.sh copyto r2:pixelartbuckups/postgres/<file> /work/<file>
#
# Run as root on the VPS (it reads the root-only R2 credentials).
set -Eeuo pipefail

# shellcheck source=scripts/backup/lib.sh
source "$(dirname "$(readlink -f "$0")")/lib.sh"

settings_dir="$(mktemp -d /run/pixelart-rclone.XXXXXX)"
trap 'rm -rf "$settings_dir"' EXIT
write_minio_env "$settings_dir"
run_rclone "$settings_dir" "$PWD" /work rw "$@"
