# Off-server backups (Cloudflare R2)

Every night at 03:00 Lima time, `scripts/backup/pixelart-backup.sh` copies production to the client's R2 bucket `pixelartbuckups`:

| What | Where in R2 | Kept |
|---|---|---|
| Database (`pg_dump -Fc`) | `postgres/pixelart-YYYY-MM-DD_HHMM.dump` | 30 days, one dump per night |
| MinIO bucket `pixelart-assets` | `minio/current/` (mirror) | Always the latest copy |
| Assets that changed or were deleted | `minio/history/YYYY-MM-DD/` | 30 days |

The newest 3 dumps also stay on the VPS in `/var/backups/pixelart/`.

Any failure emails `ADMIN_NOTIFICATION_EMAIL` through Resend. The last successful run is recorded in `/var/lib/pixelart-backup/last-success`.

The scripts are deployed with the repo, like any other code. The credentials are not.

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
- **Everything else:** the database user, MinIO keys and Resend settings are read from `/opt/pixelart/.env.docker.local`. That file is read line by line, never sourced.

## One-time install (root)

```bash
systemctl link /opt/pixelart/infra/backup/pixelart-backup.service
systemctl enable --now /opt/pixelart/infra/backup/pixelart-backup.timer
systemctl list-timers pixelart-backup.timer
```

The units are linked from the deployed checkout, so later deploys update them. Run `systemctl daemon-reload` after a deploy that changes a unit file.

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

The drill does three things:

1. It restores the newest dump from R2 into a throwaway Postgres container with no network. Production is only read.
2. It compares every table's row count with production.
3. It checks that every MinIO object exists in the mirror with the same size.

Run it after the first backup, and from then on every few months.

## Real restore (disaster)

1. Download a dump:
   ```bash
   rclone copyto r2:pixelartbuckups/postgres/<file> ./<file>
   ```
   Run rclone through the same `docker run --env-file /etc/pixelart-backup/r2.env rclone/rclone:1.68.2` wrapper the scripts use.
2. Stop the API, then restore into the database:
   ```bash
   docker exec -i pixelart_postgres pg_restore -U pixelart -d pixelart --clean --if-exists < <file>
   ```
3. Copy the assets back from the mirror:
   ```bash
   rclone sync r2:pixelartbuckups/minio/current minio:pixelart-assets --no-unicode-normalization
   ```
   A deleted file can also be recovered from `minio/history/<date>/`.
