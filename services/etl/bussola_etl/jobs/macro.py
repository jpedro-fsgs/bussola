"""Job macro: BCB SGS (Selic, CDI, IPCA, PTAX) + Tesouro Transparente (NTN-B)."""
from __future__ import annotations

import logging
from datetime import date

from ..config import settings
from ..db import connect, etl_run, jdumps, record_source_file
from ..http import cached_file
from ..sources import bcb, tesouro

log = logging.getLogger("bussola.macro")

SNAPSHOT_UPSERT = """
INSERT INTO macro_snapshot (code, label, value, unit, date, source, meta, updated_at)
VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb, now())
ON CONFLICT (code) DO UPDATE SET label = EXCLUDED.label, value = EXCLUDED.value, unit = EXCLUDED.unit,
  date = EXCLUDED.date, source = EXCLUDED.source, meta = EXCLUDED.meta, updated_at = now()
"""


def run() -> int:
    total = 0
    with etl_run("macro") as run:
        with connect() as conn:
            avisos: list[str] = []

            def put_series(code: str, name: str, unit: str, source: str, values: list[tuple[date, float | None]]):
                conn.execute(
                    "INSERT INTO macro_series (code, name, unit, source) VALUES (%s, %s, %s, %s) "
                    "ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, unit = EXCLUDED.unit, source = EXCLUDED.source",
                    (code, name, unit, source),
                )
                rows = [(code, d, v) for d, v in values if v is not None]
                if rows:
                    with conn.cursor() as cur:
                        cur.executemany(
                            "INSERT INTO macro_values (code, date, value) VALUES (%s, %s, %s) "
                            "ON CONFLICT (code, date) DO UPDATE SET value = EXCLUDED.value",
                            rows,
                        )
                return rows

            # ------------------------- SGS -------------------------
            fetched: dict[int, list[tuple[date, float | None]]] = {}
            for code, n in ((11, 10), (12, 10), (433, 12), (1, 10)):
                key, name, unit = bcb.SERIES[code]
                try:
                    vals = bcb.fetch_sgs(code, n)
                    fetched[code] = vals
                    total += len(put_series(key, name, unit, f"BCB SGS {code}", vals))
                except Exception as exc:  # noqa: BLE001
                    avisos.append(f"SGS {code}: {type(exc).__name__}: {exc}")
                    log.warning("SGS %s falhou: %s", code, exc)

            # Histórico diário de CDI e Selic para benchmarks de carteira e janelas longas
            # (a API `ultimos` devolve no máximo 20 valores; aqui buscamos ~3 anos).
            try:
                from datetime import date, timedelta

                end = date.today()
                start = end - timedelta(days=3 * 365)
                for code in (11, 12):
                    key, name, unit = bcb.SERIES[code]
                    try:
                        hist = bcb.fetch_sgs_range(code, start, end)
                        fetched[code] = hist or fetched.get(code, [])
                        total += len(put_series(key, name, unit, f"BCB SGS {code}", hist))
                    except Exception as exc:  # noqa: BLE001
                        avisos.append(f"SGS {code} histórico: {type(exc).__name__}: {exc}")
            except Exception as exc:  # noqa: BLE001
                avisos.append(f"SGS histórico: {type(exc).__name__}: {exc}")

            conn.execute(
                "INSERT INTO macro_series (code, name, unit, source) VALUES ('focus', 'Focus (medianas)', 'texto', 'BCB Olinda') "
                "ON CONFLICT (code) DO NOTHING"
            )

            def snapshot(code: str, label: str, value: float | None, unit: str, d: date | None, source: str, meta: dict | None = None):
                conn.execute(SNAPSHOT_UPSERT, (code, label, value, unit, d, source, jdumps(meta or {})))

            # Selic e CDI anualizados: (1 + v/100)^252 − 1
            for code, snap_code, label in ((11, "selic_aa", "Selic a.a."), (12, "cdi_aa", "CDI a.a.")):
                vals = [(d, v) for d, v in fetched.get(code, []) if v is not None]
                if vals:
                    d, v = vals[-1]
                    aa = ((1 + v / 100.0) ** 252 - 1) * 100.0
                    snapshot(snap_code, label, aa, "% a.a.", d, f"BCB SGS {code}",
                             {"taxa_diaria_pct": v, "formula": "(1 + taxa_diária/100)^252 − 1", "data_ultima": d.isoformat()})
                else:
                    snapshot(snap_code, label, None, "% a.a.", None, f"BCB SGS {code}", {"motivo": "sem dado na série"})

            # IPCA 12m: produto dos últimos 12 meses − 1
            ipca = [(d, v) for d, v in fetched.get(433, []) if v is not None]
            if len(ipca) >= 12:
                last12 = ipca[-12:]
                prod = 1.0
                for _, v in last12:
                    prod *= 1 + v / 100.0
                snapshot("ipca_12m", "IPCA 12 meses", (prod - 1) * 100.0, "% 12m", last12[-1][0], "BCB SGS 433",
                         {"meses": [d.strftime("%Y-%m") for d, _ in last12], "valores_mensais_pct": [v for _, v in last12],
                          "formula": "∏(1 + IPCA_mensal/100) − 1 nos últimos 12 meses"})
            else:
                snapshot("ipca_12m", "IPCA 12 meses", None, "% 12m", None, "BCB SGS 433", {"motivo": "menos de 12 meses na série"})

            # PTAX: SGS 1; se vazio, Olinda
            ptax_vals = [(d, v) for d, v in fetched.get(1, []) if v is not None]
            if ptax_vals:
                d, v = ptax_vals[-1]
                snapshot("ptax_usd", "PTAX venda (USD/BRL)", v, "BRL/USD", d, "BCB SGS 1", {"origem": "SGS 1"})
            else:
                v, d, err = bcb.fetch_ptax_olinda()
                if v is not None:
                    snapshot("ptax_usd", "PTAX venda (USD/BRL)", v, "BRL/USD", d, "BCB Olinda PTAX", {"origem": "Olinda"})
                else:
                    avisos.append(f"PTAX: {err}")
                    snapshot("ptax_usd", "PTAX venda (USD/BRL)", None, "BRL/USD", None, "BCB SGS 1 / Olinda", {"motivo": err or "sem dado público"})

            # ------------------------- Tesouro Transparente -------------------------
            try:
                path, downloaded = cached_file("tesouro", "precotaxatesourodireto.csv", tesouro.RESOURCE_FALLBACK, timeout=120.0, retries=4)
                record_source_file(conn, source="Tesouro Transparente", url=tesouro.RESOURCE_FALLBACK, path=path,
                                   meta={"baixado": downloaded, "licenca": "ODbL"})
                base, rows = tesouro.parse_tesouro_csv(path)
                if base and rows:
                    with conn.cursor() as cur:
                        cur.executemany(
                            "INSERT INTO tesouro_rates (date, bond, vencimento, taxa_compra, taxa_venda) VALUES (%s, %s, %s, %s, %s) "
                            "ON CONFLICT (date, bond, vencimento) DO UPDATE SET taxa_compra = EXCLUDED.taxa_compra, taxa_venda = EXCLUDED.taxa_venda",
                            [(r["date"], r["bond"], r["vencimento"], r["taxa_compra"], r["taxa_venda"]) for r in rows],
                        )
                    total += len(rows)
                    pick = tesouro.pick_ntnb(rows, base)
                    for code, label, key in (("ntnb_10a", "NTN-B ~10 anos (taxa venda)", "ntnb_10a"),
                                             ("ntnb_longa", "NTN-B longa (taxa venda)", "ntnb_longa")):
                        item = pick.get(key)
                        if item:
                            snapshot(code, label, item["taxa_venda"], "% a.a. real", base, "Tesouro Transparente (Tesouro Direto)",
                                     {**item, "vencimento": item["vencimento"].isoformat() if item["vencimento"] else None,
                                      "data_base": base.isoformat()})
                        else:
                            snapshot(code, label, None, "% a.a. real", base, "Tesouro Transparente", {"motivo": pick.get("motivo")})
                    run.meta["tesouro_data_base"] = base.isoformat()
                else:
                    avisos.append("Tesouro: CSV sem linhas na data-base")
            except Exception as exc:  # noqa: BLE001
                avisos.append(f"Tesouro: {type(exc).__name__}: {exc}")
                log.warning("Tesouro indisponível: %s", exc)
            conn.commit()
            run.add(total)
            run.meta["avisos"] = avisos
            run.meta["series"] = {str(k): len(v) for k, v in fetched.items()}
    return total
