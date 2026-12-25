#!/usr/bin/env bash
# Teste de restauração: restaura o backup mais recente em um banco TEMPORÁRIO,
# compara contagens com a produção e remove o banco temporário ao final.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[ -f "$ROOT/.env" ] && set -a && . "$ROOT/.env" && set +a
DB_URL="${DATABASE_URL:-postgresql://bussola@127.0.0.1:5433/bussola}"
BACKUP_DIR="${BACKUP_DIR:-$ROOT/data/backups}"
PSQL="${PSQL:-psql}"
PG_RESTORE="${PG_RESTORE:-pg_restore}"
ADMIN_URL="${ADMIN_URL:-postgresql://bussola@127.0.0.1:5433/postgres}"
TEST_DB="bussola_restore_test"
TEST_URL="${ADMIN_URL%/*}/$TEST_DB"
LATEST="$(ls -1t "$BACKUP_DIR"/bussola-*.dump 2>/dev/null | head -1 || true)"
if [ -z "$LATEST" ]; then echo "ERRO: nenhum backup em $BACKUP_DIR; rode scripts/backup.sh" >&2; exit 1; fi
echo "backup usado: $LATEST"
# integridade do dump
"$PG_RESTORE" --list "$LATEST" >/dev/null
echo "pg_restore --list: ok"
"$PSQL" "$ADMIN_URL" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS $TEST_DB WITH (FORCE);" -c "CREATE DATABASE $TEST_DB;"
cleanup() { "$PSQL" "$ADMIN_URL" -q -c "DROP DATABASE IF EXISTS $TEST_DB WITH (FORCE);" >/dev/null 2>&1 || true; }
trap cleanup EXIT
"$PG_RESTORE" --no-owner --no-privileges --exit-on-error -d "$TEST_URL" "$LATEST" >/dev/null
echo "restauração concluída em $TEST_DB"
for table in quotes indicators_fundamentais valuation indicators_tech fs_canonical fs_raw flow_daily alerts; do
  a=$("$PSQL" "$TEST_URL" -tAc "SELECT count(*) FROM $table")
  b=$("$PSQL" "$DB_URL" -tAc "SELECT count(*) FROM $table")
  printf '  %-24s restaurado=%-8s produção=%-8s %s\n' "$table" "$a" "$b" "$([ "$a" = "$b" ] && echo OK || echo DIVERGENTE)"
done
echo "teste de restauração OK"
