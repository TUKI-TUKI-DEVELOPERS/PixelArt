# Off-server backups (Cloudflare R2)

Every night at 03:00 Lima time, `scripts/backup/pixelart-backup.sh` copies production to the client's R2 bucket `pixelartbuckups`. The bucket name really is spelled that way; do not "fix" it.

| What | Where in R2 | Kept |
|---|---|---|
| Database (`pg_dump -Fc`) | `postgres/pixelart-YYYY-MM-DD_HHMM.dump` | 30 days, one per night |
| MinIO bucket `pixelart-assets` | `minio/current/` (mirror) | Always the latest copy |
| Assets that changed or were deleted | `minio/history/YYYY-MM-DD/` | 30 days |

- The newest 3 dumps also stay on the VPS in `/var/backups/pixelart/`.
- A failed run emails `ADMIN_NOTIFICATION_EMAIL` through Resend. This goes through `pixelart-backup-failure.service`, so it also covers timeouts and kills.
- The last good run is recorded in `/var/lib/pixelart-backup/last-success`.

The scripts deploy with the repo; the credentials do not.

## Secrets

- **R2 keys:** in `/etc/pixelart-backup/r2.env` (root only, `600`), using rclone's native variable names:
  ```
  RCLONE_CONFIG_R2_TYPE=s3
  RCLONE_CONFIG_R2_PROVIDER=Cloudflare
  RCLONE_CONFIG_R2_ACCESS_KEY_ID=…
  RCLONE_CONFIG_R2_SECRET_ACCESS_KEY=…
  RCLONE_CONFIG_R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
  RCLONE_CONFIG_R2_ACL=private
  RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
  ```
  The token is scoped to this bucket only, so `rclone lsd r2:` failing is expected.
- **Everything else:** the database user, MinIO keys and Resend settings are read line by line, never sourced, from `/opt/pixelart/.env.docker.local`.

## One-time install (root)

```bash
systemctl link /opt/pixelart/infra/backup/pixelart-backup.service \
               /opt/pixelart/infra/backup/pixelart-backup-failure.service
systemctl enable --now /opt/pixelart/infra/backup/pixelart-backup.timer
systemctl list-timers pixelart-backup.timer
```

- The units are linked from the deployed checkout, so later deploys update them.
- Run `systemctl daemon-reload` after a deploy that changes a unit file.

## Everyday commands (root)

```bash
systemctl start pixelart-backup.service      # run a backup now
journalctl -u pixelart-backup --since today  # what the last run did
cat /var/lib/pixelart-backup/last-success    # when the last good run finished
```

## Restore drill

```bash
/opt/pixelart/scripts/backup/restore-drill.sh
```

1. Restores the newest dump from R2 into a throwaway Postgres with no network. Production is only read.
2. Compares every table's row count with production.
3. Checks that every MinIO object is in the mirror with the same size.

It fails when:
- the newest dump is older than 36 hours;
- a table is missing, or is empty while production has rows;
- a table has far fewer rows than production;
- any asset is missing from the mirror.

Run it after the first backup, and then every few months.

## Real restore (disaster)

`scripts/backup/rclone.sh` runs rclone with both remotes (`r2:` and `minio:`) and the current directory mounted at `/work`.

1. Pick and download a dump:
   ```bash
   cd /var/tmp
   /opt/pixelart/scripts/backup/rclone.sh lsf r2:pixelartbuckups/postgres/
   /opt/pixelart/scripts/backup/rclone.sh copyto r2:pixelartbuckups/postgres/<file> /work/<file>
   ```
2. Stop the app, then restore in one transaction. Any error rolls back the whole restore instead of leaving a half-restored database:
   ```bash
   cd /opt/pixelart
   docker compose --env-file .env.docker.local -f infra/docker/docker-compose.prod.yml stop api web
   docker exec -i pixelart_postgres pg_restore -U pixelart -d pixelart \
     --clean --if-exists --single-transaction --exit-on-error < /var/tmp/<file>
   ```
3. Put the assets back. The `--no-unicode-normalization` flag keeps accented file names exactly as stored:
   ```bash
   /opt/pixelart/scripts/backup/rclone.sh copy r2:pixelartbuckups/minio/current minio:pixelart-assets \
     --no-unicode-normalization
   ```
   A file changed or deleted on a given day is in `r2:pixelartbuckups/minio/history/<date>/`.
4. Start the app again:
   ```bash
   docker compose --env-file .env.docker.local -f infra/docker/docker-compose.prod.yml start api web
   ```
