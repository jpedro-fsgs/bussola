"""Job brapi (opcional): eventos de proventos por ação. Sem BRAPI_TOKEN, não usa dados do brapi."""
from __future__ import annotations

import json
import logging
import os
from datetime import datetime

from ..config import TZ, settings
from ..db import connect, etl_run, record_source_file
from ..http import request

log = logging.getLogger("bussola.brapi")
BASE = "https://brapi.dev/api/quote/{ticker}"


def _tickers(conn) -> list[str]:
    env = os.environ.get("BUSSOLA_BRAPI_TICKERS", "").strip()
    if env:
        return [t.strip().upper() for t in env.split(",") if t.strip()]
    rows = conn.execute(
        "SELECT symbol FROM watchlist WHERE user_id=%s "
        "UNION SELECT symbol FROM (SELECT q.symbol, sum(q.volume_fin) v FROM quotes q JOIN tickers t ON t.symbol=q.symbol "
        "WHERE q.date=(SELECT max(date) FROM quotes) AND t.ativo GROUP BY q.symbol ORDER BY v DESC LIMIT 25) top",
        (settings.local_user,),
    ).fetchall()
    return [r["symbol"] for r in rows]


def run() -> int:
    with etl_run("brapi") as run:
        if not settings.brapi_token:
            run.meta["ignorado"] = "BRAPI_TOKEN ausente: eventos por ação indisponíveis; DY usa CVM (aproximado)"
            log.info("brapi ignorado (sem token)")
            return 0
        total = 0
        with connect() as conn:
            tickers = _tickers(conn)
            run.meta["tickers"] = tickers
            raw_dir = settings.raw_dir / "brapi" / datetime.now(TZ).strftime("%Y-%m-%d")
            raw_dir.mkdir(parents=True, exist_ok=True)
            for sym in tickers:
                try:
                    url = BASE.format(ticker=sym)
                    r = request("GET", url, params={"range": "1y", "interval": "1d", "dividends": "true"},
                                headers={"Authorization": f"Bearer {settings.brapi_token}"}, timeout=40.0)
                    if r.status_code != 200:
                        run.meta.setdefault("erros", {})[sym] = f"HTTP {r.status_code}"
                        continue
                    data = r.json()
                    path = raw_dir / f"{sym}.json"
                    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
                    record_source_file(conn, source="brapi", url=url, path=path, meta={"symbol": sym})
                    results = data.get("results") or []
                    if not results:
                        continue
                    divs = (results[0].get("dividendsData") or {}).get("cashDividends") or []
                    actions = []
                    for d in divs:
                        rate = d.get("rate")
                        ex = (d.get("exDate") or "")[:10] or None
                        pay = (d.get("paymentDate") or "")[:10] or None
                        if rate is None or ex is None:
                            continue
                        label = (d.get("label") or d.get("type") or "").upper()
                        typ = "JCP" if ("JCP" in label or "JUROS" in label) else "DIV"
                        actions.append((sym, typ, ex, pay, float(rate), "brapi", json.dumps(d, ensure_ascii=False)))
                    with conn.cursor() as cur:
                        cur.execute("DELETE FROM corporate_actions WHERE symbol=%s AND source='brapi'", (sym,))
                        if actions:
                            cur.executemany(
                                "INSERT INTO corporate_actions (symbol, type, ex_date, payment_date, value_per_share, source, raw) "
                                "VALUES (%s,%s,%s,%s,%s,%s,%s::jsonb)",
                                actions,
                            )
                    total += len(actions)
                    conn.commit()
                except Exception as exc:  # noqa: BLE001
                    run.meta.setdefault("erros", {})[sym] = f"{type(exc).__name__}: {exc}"
                    log.warning("brapi %s falhou: %s", sym, exc)
            run.add(total)
    return total
