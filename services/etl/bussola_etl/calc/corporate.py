"""Ajuste de preços por proventos/eventos corporativos.

Fórmula do §4.2: fator_diário = 1 + provento_por_ação / close_anterior.
Para manter o último fechamento ajustado igual ao fechamento bruto, a série
histórica é retroajustada: close_adj_t = close_t ÷ ∏ fator_s para eventos com
data-ex posterior a t. Sem eventos por ação, close_adj = close (série bruta).
"""
from __future__ import annotations

import logging
from collections import defaultdict
from datetime import date

log = logging.getLogger("bussola.corporate")

CASH_TYPES = {"DIV", "JCP", "RENDIMENTO"}
SPLIT_TYPES = {"SPLIT", "BONIF", "AGRUP", "SUBSCR"}


def recompute_adjusted(conn, symbols: list[str] | None = None) -> int:
    """Recalcula quotes.close_adj para símbolos com eventos em corporate_actions."""
    params: list = []
    where = ""
    if symbols:
        where = "WHERE symbol = ANY(%s)"
        params.append(symbols)
    acts = conn.execute(
        f"SELECT symbol, type, ex_date, value_per_share, factor FROM corporate_actions {where} "
        "AND ex_date IS NOT NULL" if where else
        "SELECT symbol, type, ex_date, value_per_share, factor FROM corporate_actions WHERE ex_date IS NOT NULL",
        params,
    ).fetchall()
    by_sym: dict[str, list[dict]] = defaultdict(list)
    for a in acts:
        if a["type"] in CASH_TYPES and a["value_per_share"] is not None:
            by_sym[a["symbol"]].append(a)
        elif a["type"] in SPLIT_TYPES and a["factor"] is not None:
            by_sym[a["symbol"]].append(a)
    if not by_sym:
        return 0
    updated = 0
    for sym, evs in by_sym.items():
        quotes = conn.execute("SELECT date, close, close_adj FROM quotes WHERE symbol=%s ORDER BY date", (sym,)).fetchall()
        if len(quotes) < 2:
            continue
        dates = [q["date"] for q in quotes]
        cash_by_day: dict[date, float] = defaultdict(float)
        split_by_day: dict[date, float] = defaultdict(lambda: 1.0)
        for ev in evs:
            ex = ev["ex_date"]
            if ev["type"] in CASH_TYPES:
                # close anterior à data-ex
                prev = None
                for q in quotes:
                    if q["date"] < ex:
                        prev = q
                    else:
                        break
                if prev is not None and prev["close"] and float(prev["close"]) > 0:
                    cash_by_day[ex] += float(ev["value_per_share"])
            elif ev["type"] in SPLIT_TYPES and ev["factor"]:
                split_by_day[ex] *= float(ev["factor"])
        # fator por data-ex (precisa do close anterior)
        ratio_by_day: dict[date, float] = {}
        for ex, cash in cash_by_day.items():
            prev = None
            for q in quotes:
                if q["date"] < ex:
                    prev = q
                else:
                    break
            if prev is not None and prev["close"] and float(prev["close"]) > 0:
                ratio_by_day[ex] = 1.0 + cash / float(prev["close"])
        for ex, factor in split_by_day.items():
            if factor and factor != 1.0:
                ratio_by_day[ex] = ratio_by_day.get(ex, 1.0) * factor
        if not ratio_by_day:
            continue
        # ordena eventos por data-ex; para cada cotação, aplica eventos futuros (ex > t)
        ev_sorted = sorted(ratio_by_day.items())
        updates = []
        for q in quotes:
            t = q["date"]
            cum = 1.0
            for ex, r in ev_sorted:
                if ex > t:
                    cum *= r
                else:
                    break
            # a lista está em ordem crescente; eventos com ex <= t não afetam; os com ex > t são todos os restantes
            # (recalcula de forma explícita para evitar ambiguidade)
            cum = 1.0
            for ex, r in ev_sorted:
                if ex > t:
                    cum *= r
            adj = float(q["close"]) / cum if cum else float(q["close"])
            updates.append((round(adj, 4), sym, t))
        if updates:
            with conn.cursor() as cur:
                cur.executemany("UPDATE quotes SET close_adj=%s WHERE symbol=%s AND date=%s", updates)
            updated += len(updates)
    if updated:
        conn.commit()
    return updated
