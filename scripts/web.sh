#!/usr/bin/env bash
# Controle do Next.js local em 127.0.0.1:3100 (fallback sem Docker).
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOG="$ROOT/data/logs/web.log"
PIDFILE="$ROOT/data/logs/web.pid"
URL="http://127.0.0.1:3100/api/health"
mkdir -p "$ROOT/data/logs"
cmd="${1:-status}"

stop() {
  if [ -f "$PIDFILE" ]; then kill "$(cat "$PIDFILE")" 2>/dev/null || true; fi
  for p in $(pgrep -f 'next start -H 127\.0\.0\.1 -p 3100' 2>/dev/null || true); do
    pkill -P "$p" 2>/dev/null || true
    kill "$p" 2>/dev/null || true
  done
  # o Next 15.5.31 é o único next-server dessa versão nesta VPS (o serviço existente usa 16.x)
  for p in $(pgrep -f 'next-server \(v15\.5\.31\)' 2>/dev/null || true); do kill "$p" 2>/dev/null || true; done
  sleep 1
  rm -f "$PIDFILE"
}

start() {
  if curl -fsS -m 3 "$URL" >/dev/null 2>&1; then echo "web já está saudável em 127.0.0.1:3100"; return 0; fi
  if [ ! -f "$ROOT/apps/web/.next/BUILD_ID" ]; then
    echo "build ausente; rode: npm --prefix apps/web run build" >&2
    return 1
  fi
  (cd "$ROOT/apps/web" && nohup npm run start >> "$LOG" 2>&1 & echo $! > "$PIDFILE")
  for _ in $(seq 1 30); do
    sleep 1
    if curl -fsS -m 3 "$URL" >/dev/null 2>&1; then echo "web pronto em http://127.0.0.1:3100"; return 0; fi
  done
  echo "web não respondeu em 30s; veja $LOG" >&2
  return 1
}

case "$cmd" in
  start) start ;;
  stop) stop; echo "web parado" ;;
  restart) stop; start ;;
  status) curl -sS -m 5 "$URL" || { echo "web indisponível"; exit 1; } ;;
  *) echo "uso: scripts/web.sh {start|stop|restart|status}" >&2; exit 2 ;;
esac
