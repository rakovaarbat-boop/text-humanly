#!/usr/bin/env bash
#
# Бэкап базы SQLite без остановки приложения.
# Запуск на ВМ из корня проекта:  bash deploy/backup.sh
# Cron (каждый день в 3:15):
#   15 3 * * * cd /opt/text-humanly && bash deploy/backup.sh >> /var/log/text-humanly-backup.log 2>&1
#
set -euo pipefail
cd "$(dirname "$0")/.."

BACKUP_DIR="${BACKUP_DIR:-./backups}"
KEEP_DAYS="${KEEP_DAYS:-7}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "$BACKUP_DIR"

# 1. Консистентная копия штатной командой SQLite, сервис не останавливаем.
docker compose exec -T app \
  sqlite3 /data/app.sqlite ".backup '/data/backup.sqlite'"

# 2. Забираем копию из тома на хост и сжимаем.
docker compose cp app:/data/backup.sqlite "$BACKUP_DIR/app-$STAMP.sqlite"
docker compose exec -T app rm -f /data/backup.sqlite
gzip -f "$BACKUP_DIR/app-$STAMP.sqlite"

# 3. Ротация локальных копий.
find "$BACKUP_DIR" -name 'app-*.sqlite.gz' -mtime "+$KEEP_DAYS" -delete

# 4. Опционально — отправка в Object Storage (S3-совместимый API).
#    Нужен aws-cli и переменная S3_BUCKET в .env.
if [ -n "${S3_BUCKET:-}" ]; then
  aws --endpoint-url https://storage.yandexcloud.net \
    s3 cp "$BACKUP_DIR/app-$STAMP.sqlite.gz" \
    "s3://$S3_BUCKET/text-humanly/app-$STAMP.sqlite.gz"
fi

echo "backup: $BACKUP_DIR/app-$STAMP.sqlite.gz"
