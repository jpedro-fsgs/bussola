#!/usr/bin/env bash
# Backup lógico do Postgres da Bússola (pg_dump -Fc) com retenção de 14 dias.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[ -f "$ROOT/.env" ] && set -a && . "$ROOT/.env" && set +a
DB_URL="${DATABASE_URL:-postgresql://bussola@127.0.0.1:5433/bussola}"
BACKUP_DIR="${BACKUP_DIR:-$ROOT/data/backups}"
PG_DUMP="${PG_DUMP:-}"
if [ -z "$PG_DUMP" ]; then
  if command -v pg_dump >/dev/null 2>&1; then PG_DUMP="$(command -v pg_dump)"; else PG_DUMP="$ROOT/services/etl/.venv/lib/python3.12/site-packages/pgserver/pginstall/bin/pg_dump"; fi
fi
mkdir -p "$BACKUP_DIR"
STAMP="$(TZ=America/Sao_Paulo date +%Y%m%d-%H%M%S)"
OUT="$BACKUP_DIR/bussola-$STAMP.dump"
"$PG_DUMP" "$DB_URL" --format=custom --no-owner --no-privileges --compress=6 -f "$OUT"
if [ ! -s "$OUT" ]; then echo "ERRO: backup vazio: $OUT" >&2; rm -f "$OUT"; exit 1; fi
( cd "$BACKUP_DIR" && sha256sum "$(basename "$OUT")" > "$(basename "$OUT").sha256" )
chmod 600 "$OUT" "$OUT.sha256" 2>/dev/null || true
# retenção: remove backups e checksums com mais de 14 dias
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'bussola-*.dump' -mtime +14 -delete
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'bussola-*.dump.sha256' -mtime +14 -delete
echo "backup ok: $OUT ($(du -h "$OUT" | cut -f1))"
ls -1t "$BACKUP_DIR"/bussola-*.dump 2>/dev/null | head -5
