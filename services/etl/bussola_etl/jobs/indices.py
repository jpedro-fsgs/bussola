"""Job indices: carteiras teóricas B3 (IBOV, IBXX, SMLL, IDIV, IFIX, IFIL) + proxy de variação."""
from __future__ import annotations

import json
import logging
import re
from datetime import date, datetime

from ..config import TZ, settings
from ..db import connect, etl_run, jdumps, record_source_file
from ..sources import b3

log = logging.getLogger("bussola.indices")


def _pt_part(s) -> float | None:
    if s is None:
        return None
    t = str(s).strip().replace("%", "")
    if not t:
        return None
    # pt-BR: ponto = milhar, vírgula = decimal
    t = t.replace(".", "").replace(",", ".")
    try:
        return float(t)
    except ValueError:
        return None


def _pt_qty(s) -> float | None:
    if s is None:
        return None
    t = str(s).strip().replace(".", "").replace(",", ".")
    try:
        return float(t)
    except ValueError:
        return None


def _snapshot(conn, code: str, label: str, value, unit: str, d: date | None, source: str, meta: dict, date_override=None):
    conn.execute(
        """INSERT INTO macro_snapshot (code, label, value, unit, date, source, meta, updated_at)
           VALUES (%s,%s,%s,%s,%s,%s,%s::jsonb,now())
           ON CONFLICT (code) DO UPDATE SET label=EXCLUDED.label, value=EXCLUDED.value, unit=EXCLUDED.unit,
             date=EXCLUDED.date, source=EXCLUDED.source, meta=EXCLUDED.meta, updated_at=now()""",
        (code, label, value, unit, date_override or d, source, jdumps(meta)),
    )


def _proxy(conn, code: str, portfolio_date: date | None) -> tuple[float | None, date | None, dict]:
    """Variação diária do proxy da carteira: Σ peso_i × retorno_i ÷ Σ peso_i (membros com cotação)."""
    members = conn.execute(
        "SELECT symbol, part, theorical_qty FROM index_members WHERE index_symbol=%s AND date=%s",
        (code, portfolio_date),
    ).fetchall()
    if not members:
        return None, None, {"motivo": "sem carteira"}
    syms = [m["symbol"] for m in members]
    # última data de cotação com cobertura razoável da carteira
    row = conn.execute(
        """SELECT q.date, count(*) AS n FROM quotes q
           WHERE q.symbol = ANY(%s) AND q.date <= %s
           GROUP BY q.date ORDER BY q.date DESC LIMIT 1""",
        (syms, portfolio_date or date.today()),
    ).fetchone()
    if not row:
        return None, None, {"motivo": "sem cotações para os membros"}
    d = row["date"]
    prev = conn.execute("SELECT max(date) AS d FROM quotes WHERE date < %s", (d,)).fetchone()["d"]
    if not prev:
        return None, None, {"motivo": "sem pregão anterior"}
    q = conn.execute(
        """SELECT q.symbol, q.close, qp.close AS prev_close, q.volume_fin
           FROM quotes q JOIN quotes qp ON qp.symbol=q.symbol AND qp.date=%s
           WHERE q.date=%s AND q.symbol = ANY(%s)""",
        (prev, d, syms),
    ).fetchall()
    qmap = {r["symbol"]: r for r in q}
    num = den = 0.0
    used = 0
    for m in members:
        r = qmap.get(m["symbol"])
        w = float(m["part"] or 0)
        if not r or not r["prev_close"] or w <= 0:
            continue
        ret = float(r["close"]) / float(r["prev_close"]) - 1.0
        num += w * ret
        den += w
        used += 1
    meta = {
        "tipo": "proxy_carteira", "data_carteira": portfolio_date.isoformat() if portfolio_date else None,
        "data_cotacao": d.isoformat(), "data_cotacao_anterior": prev.isoformat(),
        "n_membros": len(members), "n_com_cotacao": used,
        "cobertura_peso_pct": round(den / sum(float(m["part"] or 0) for m in members) * 100, 2) if members else 0,
        "formula": "Σ(peso_i × (close_i,t / close_i,t−1 − 1)) ÷ Σ(peso_i), membros com cotação",
        "nota": "Não é o nível oficial do índice; é um proxy de variação da carteira vigente com cotações COTAHIST.",
    }
    if den <= 0:
        meta["motivo"] = "nenhum membro com peso e cotação"
        return None, d, meta
    return (num / den) * 100.0, d, meta


def run() -> int:
    total = 0
    with etl_run("indices") as run:
        with connect() as conn:
            raw_dir = settings.raw_dir / "b3" / "indices" / datetime.now(TZ).strftime("%Y-%m-%d")
            raw_dir.mkdir(parents=True, exist_ok=True)
            carregados: dict[str, date | None] = {}
            for code, name in b3.INDICES.items():
                try:
                    data = b3.index_portfolio(code)
                except Exception as exc:  # noqa: BLE001
                    run.meta.setdefault("erros", {})[code] = f"{type(exc).__name__}: {exc}"
                    log.warning("índice %s falhou: %s", code, exc)
                    continue
                results = data["results"]
                if not results:
                    run.meta.setdefault("vazios", []).append(code)
                    log.warning("índice %s retornou carteira vazia", code)
                    continue
                pdate = b3.parse_header_date((data.get("header") or {}).get("date")) or datetime.now(TZ).date()
                path = raw_dir / f"{code}.json"
                path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
                record_source_file(conn, source="B3 indexPortfolio", url=data["url"], path=path,
                                   meta={"indice": code, "data_carteira": pdate.isoformat(), "membros": len(results)})
                conn.execute("INSERT INTO indices (symbol, name) VALUES (%s,%s) ON CONFLICT (symbol) DO UPDATE SET name=EXCLUDED.name", (code, name))
                rows = []
                for r in results:
                    sym = (r.get("cod") or "").strip().upper()
                    if not sym:
                        continue
                    rows.append((code, sym, _pt_part(r.get("part")), _pt_qty(r.get("theoricalQty")), pdate))
                if rows:
                    with conn.cursor() as cur:
                        cur.executemany(
                            """INSERT INTO index_members (index_symbol, symbol, part, theorical_qty, date)
                               VALUES (%s,%s,%s,%s,%s)
                               ON CONFLICT (index_symbol, symbol, date) DO UPDATE SET part=EXCLUDED.part, theorical_qty=EXCLUDED.theorical_qty""",
                            rows,
                        )
                carregados[code] = pdate
                run.add(len(rows))
                total += len(rows)
                conn.commit()
                log.info("índice %s: %s membros (carteira %s)", code, len(rows), pdate)

            # Proxy de variação para os cartões macro (IBOV e IFIX)
            for code, snap_code, label in (("IBOV", "ibov_proxy", "IBOV — proxy da carteira (variação do dia)"),
                                           ("IFIX", "ifix_proxy", "IFIX — proxy da carteira (variação do dia)")):
                if code in carregados:
                    val, d, meta = _proxy(conn, code, carregados[code])
                    _snapshot(conn, snap_code, label, val, "% no dia", d,
                              f"B3 carteira {code} + COTAHIST (proxy)", meta, date_override=d)
            conn.commit()
            run.meta["indices"] = {k: (v.isoformat() if v else None) for k, v in carregados.items()}
    return total
