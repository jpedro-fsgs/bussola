#!/usr/bin/env bash
# PostgreSQL 16 local do projeto (fallback sem Docker).
# Usa os binários empacotados por pgserver no venv do ETL.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGDATA="${PGDATA:-$ROOT/data/pg}"
PGPORT="${PGPORT:-5433}"
PGUSER="${PGUSER:-bussola}"
PGDB="${PGDB:-bussola}"
PG_BIN="${PG_BIN:-$ROOT/services/etl/.venv/lib/python3.12/site-packages/pgserver/pginstall/bin}"
if [ ! -x "$PG_BIN/pg_ctl" ]; then
  echo "Binários do PostgreSQL não encontrados em $PG_BIN (instale pgserver no venv)." >&2
  exit 1
fi
cmd="${1:-status}"
case "$cmd" in
  init)
    if [ ! -f "$PGDATA/PG_VERSION" ]; then
      mkdir -p "$PGDATA"
      "$PG_BIN/initdb" -D "$PGDATA" -U "$PGUSER" --auth=trust --encoding=UTF8 --locale=C.UTF-8 --no-sync >/dev/null
      cat >> "$PGDATA/postgresql.conf" <<EOF
listen_addresses = '127.0.0.1'
port = $PGPORT
unix_socket_directories = '/tmp'
max_connections = 50
shared_buffers = 128MB
work_mem = 8MB
logging_collector = off
EOF
      echo "cluster inicializado em $PGDATA"
    else
      echo "cluster já existe em $PGDATA"
    fi
    ;;
  start)
    "$0" init
    if "$PG_BIN/pg_ctl" -D "$PGDATA" status >/dev/null 2>&1; then
      echo "postgres já está rodando"
    else
      "$PG_BIN/pg_ctl" -D "$PGDATA" -l "$ROOT/data/pg.log" -o "-p $PGPORT" -w start >/dev/null
    fi
    if ! "$PG_BIN/psql" -h 127.0.0.1 -p "$PGPORT" -U "$PGUSER" -d postgres -tAc "select 1 from pg_database where datname='$PGDB'" | grep -q 1; then
      "$PG_BIN/createdb" -h 127.0.0.1 -p "$PGPORT" -U "$PGUSER" "$PGDB"
    fi
    echo "postgres pronto em 127.0.0.1:$PGPORT/$PGDB"
    ;;
  stop)
    "$PG_BIN/pg_ctl" -D "$PGDATA" -m fast stop >/dev/null 2>&1 && echo "postgres parado" || echo "postgres não estava rodando"
    ;;
  status)
    "$PG_BIN/pg_ctl" -D "$PGDATA" status 2>&1 | head -1
    ;;
  psql)
    shift
    exec "$PG_BIN/psql" -h 127.0.0.1 -p "$PGPORT" -U "$PGUSER" -d "$PGDB" "$@"
    ;;
  *)
    echo "uso: scripts/pg.sh {init|start|stop|status|psql}" >&2
    exit 2
    ;;
esac
