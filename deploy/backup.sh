#!/usr/bin/env bash
# Nightly backup (cron: 0 3 * * * /srv/turfzone/deploy/backup.sh). Keeps 30 days.
set -euo pipefail
cd /srv/turfzone
set -a; source .env; set +a
DEST=/var/backups/turfzone; mkdir -p "$DEST"
STAMP=$(date +%F)
mysqldump --single-transaction --routines -h "$DB_HOST" -P "$DB_PORT" -u "$DB_USER" -p"$DB_PASSWORD" "$DB_NAME" | gzip > "$DEST/db-$STAMP.sql.gz"
tar -czf "$DEST/media-$STAMP.tar.gz" media
find "$DEST" -type f -mtime +30 -delete
