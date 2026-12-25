"""Job bdi: posições em aberto de aluguel (B3 BDI) → flow_daily (short interest)."""
from __future__ import annotations

import json
import logging
from collections import defaultdict
from datetime import date, datetime, timedelta

from ..config import TZ, settings
from ..db import connect, etl_run, record_source_file
from ..sources import b3

log = logging.getLogger("bussola.bdi")
MAX_DIAS_UTEIS = 7


def _weekdays_back(n: int) -> list[date]:
    today = datetime.now(TZ).date()
    out: list[date] = []
    d = today - timedelta(days=1)  # BDI não tem o dia corrente
    while len(out) < n:
        if d.weekday() < 5:
            out.append(d)
        d -= timedelta(days=1)
    return out


def run() -> int:
    total = 0
    with etl_run("bdi") as run:
        with connect() as conn:
            tickers = {r["symbol"]: r for r in conn.execute(
                "SELECT t.symbol, t.company_cnpj, c.acoes_total FROM tickers t "
                "LEFT JOIN LATERAL (SELECT acoes_total FROM fs_canonical fc WHERE fc.cnpj = t.company_cnpj "
                "AND acoes_total IS NOT NULL ORDER BY dt_refer DESC, versao DESC LIMIT 1) c ON true"
            )}
            fontes = []
            dias_ok = 0
            dias_vazios = []
            raw_dir = settings.raw_dir / "b3" / "bdi" / datetime.now(TZ).strftime("%Y-%m-%d")
            raw_dir.mkdir(parents=True, exist_ok=True)
            for day in _weekdays_back(MAX_DIAS_UTEIS):
                try:
                    vals = b3.bdi_lending_day(day)
                except Exception as exc:  # noqa: BLE001
                    log.warning("BDI %s falhou: %s", day, exc)
                    dias_vazios.append({"data": day.isoformat(), "motivo": f"erro: {type(exc).__name__}"})
                    continue
                if not vals:
                    dias_vazios.append({"data": day.isoformat(), "motivo": "sem arquivo (feriado/fim de semana/janela)"})
                    continue
                dias_ok += 1
                raw_path = raw_dir / f"BTBLendingOpenPosition_{day.isoformat()}.json"
                raw_path.write_text(json.dumps(vals, ensure_ascii=False), encoding="utf-8")
                fontes.append({"data": day.isoformat(), "linhas": len(vals), "sha256": record_source_file(
                    conn, source="B3 BDI", url=f"{b3.BDI_TABLE_URL.format(table='BTBLendingOpenPosition', start=day, end=day, page=1, size=1000)}",
                    path=raw_path, meta={"data": day.isoformat(), "tabela": "BTBLendingOpenPosition"})})
                agg: dict[str, float] = defaultdict(float)
                for row in vals:
                    # colunas: RptDt, DtRef, TckrSymb, ISIN, Company, Type, Market, StockBalance, AvgPric, Balance
                    if len(row) < 8:
                        continue
                    sym = str(row[2]).strip().upper()
                    typ = str(row[5]).strip().lower()
                    if typ == "total":
                        continue
                    if sym not in tickers:
                        continue
                    try:
                        qty = float(row[7] or 0)
                    except (TypeError, ValueError):
                        qty = 0.0
                    agg[sym] += qty
                rows = []
                for sym, qty in agg.items():
                    acoes = tickers[sym].get("acoes_total")
                    pct = (qty / float(acoes)) if (acoes and float(acoes) > 0) else None
                    basis = "ações emitidas (free float indisponível)" if pct is not None else "ações emitidas indisponíveis"
                    rows.append((sym, day, qty, pct, basis, "B3 BDI BTBLendingOpenPosition"))
                if rows:
                    with conn.cursor() as cur:
                        cur.executemany(
                            """
                            INSERT INTO flow_daily (symbol, date, short_qty, short_pct, short_pct_basis, fonte)
                            VALUES (%s, %s, %s, %s, %s, %s)
                            ON CONFLICT (symbol, date) DO UPDATE SET
                              short_qty = EXCLUDED.short_qty, short_pct = EXCLUDED.short_pct,
                              short_pct_basis = EXCLUDED.short_pct_basis, fonte = EXCLUDED.fonte
                            """,
                            rows,
                        )
                conn.commit()
                total += len(rows)
                run.add(len(rows))
            run.meta.update({"dias_com_dado": dias_ok, "dias_sem_dado": dias_vazios, "fontes": fontes})
            if dias_ok == 0:
                run.meta["aviso"] = "BDI não retornou posições de aluguel na janela — sem dado público"
    return total
