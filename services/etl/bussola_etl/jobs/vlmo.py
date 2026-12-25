"""Job vlmo: negociações de administradores/controladores (CVM VLMO) → insider_tx, flow_daily, flow_monthly."""
from __future__ import annotations

import logging
import os
from collections import defaultdict
from datetime import date, datetime

from ..config import TZ
from ..db import connect, etl_run, jdumps, record_source_file
from ..http import cached_file
from ..sources import cvm

log = logging.getLogger("bussola.vlmo")


def _years() -> list[int]:
    env = os.environ.get("BUSSOLA_VLMO_YEARS", "").strip()
    if env:
        return [int(x) for x in env.split(",") if x.strip()]
    cy = datetime.now(TZ).year
    return [cy - 1, cy]


def _is_buy(t: str | None) -> bool:
    s = (t or "").strip().lower()
    return s.startswith("compra")


def _is_sell(t: str | None) -> bool:
    s = (t or "").strip().lower()
    return s.startswith("venda")


def run() -> int:
    total = 0
    with etl_run("vlmo") as run:
        with connect() as conn:
            tx_by_key: dict[tuple[str, date], tuple[int, list[dict]]] = {}
            anos_ok: list[int] = []
            for year in _years():
                url = cvm.cvm_url("VLMO", year)
                try:
                    path, downloaded = cached_file("cvm/vlmo", f"vlmo_cia_aberta_{year}.zip", url, timeout=120.0, retries=3)
                except Exception as exc:  # noqa: BLE001
                    log.warning("VLMO %s indisponível: %s", year, exc)
                    run.meta.setdefault("avisos", []).append(f"VLMO {year}: {exc}")
                    continue
                record_source_file(conn, source="CVM VLMO", url=url, path=path, meta={"ano": year, "baixado": downloaded})
                anos_ok.append(year)
                try:
                    by_group: dict[tuple[str, date], dict[int, list[dict]]] = defaultdict(lambda: defaultdict(list))
                    for r in cvm.iter_vlmo(path):
                        if not r["cnpj"] or not r["dt_refer"]:
                            continue
                        by_group[(r["cnpj"], r["dt_refer"])][r["versao"]].append(r)
                    for key, versions in by_group.items():
                        mx = max(versions)
                        tx_by_key[key] = (mx, versions[mx])
                except Exception as exc:  # noqa: BLE001
                    log.warning("VLMO %s: falha ao ler (%s)", year, exc)
                    run.meta.setdefault("avisos", []).append(f"VLMO {year} leitura: {exc}")
            run.meta["anos"] = anos_ok
            if not tx_by_key:
                run.meta["aviso"] = "VLMO sem dados — sem dado público"
                return 0

            # normaliza transações (mantém apenas versão mais recente de cada (CNPJ, data de referência))
            tx_rows = []
            for (cnpj, dt_ref), (versao, rows) in tx_by_key.items():
                for r in rows:
                    tx_rows.append({
                        "company_cnpj": cnpj, "dt_refer": dt_ref, "versao": versao,
                        "tipo_empresa": r["tipo_empresa"], "tipo_cargo": r["tipo_cargo"],
                        "tipo_movimentacao": r["tipo_movimentacao"], "descricao_movimentacao": r["descricao_movimentacao"],
                        "tipo_operacao": r["tipo_operacao"], "tipo_ativo": r["tipo_ativo"],
                        "caracteristica": r["caracteristica"], "data_movimentacao": r["data_movimentacao"],
                        "quantidade": r["quantidade"], "preco_unitario": r["preco_unitario"], "volume": r["volume"],
                    })
            # insiders: somente transações com data (exclui Saldo Inicial e linhas sem movimento)
            tx_com_data = [r for r in tx_rows if r["data_movimentacao"] is not None]
            with conn.cursor() as cur:
                cur.execute("DELETE FROM insider_tx WHERE fonte = 'CVM VLMO'")
                cols = ["company_cnpj", "dt_refer", "versao", "tipo_empresa", "tipo_cargo", "tipo_movimentacao",
                        "descricao_movimentacao", "tipo_operacao", "tipo_ativo", "caracteristica", "data_movimentacao",
                        "quantidade", "preco_unitario", "volume"]
                with cur.copy(f"COPY insider_tx ({', '.join(cols)}) FROM STDIN") as cp:
                    for r in tx_com_data:
                        volume = r["volume"]
                        if volume is None and r["quantidade"] is not None and r["preco_unitario"] is not None:
                            volume = r["quantidade"] * r["preco_unitario"]
                        cp.write_row((
                            r["company_cnpj"], r["dt_refer"], r["versao"], r["tipo_empresa"], r["tipo_cargo"],
                            r["tipo_movimentacao"], r["descricao_movimentacao"], r["tipo_operacao"], r["tipo_ativo"],
                            r["caracteristica"], r["data_movimentacao"], r["quantidade"], r["preco_unitario"], volume,
                        ))
            run.add(len(tx_com_data))
            total += len(tx_com_data)

            # agrega por empresa (CNPJ) e dia
            by_cnpj_day: dict[tuple[str, date], dict[str, float]] = defaultdict(lambda: {"buy_qty": 0.0, "sell_qty": 0.0, "buy_fin": 0.0, "sell_fin": 0.0})
            for r in tx_com_data:
                if r["quantidade"] is None:
                    continue
                d = r["data_movimentacao"]
                k = (r["company_cnpj"], d)
                vol = r["volume"] if r["volume"] is not None else (r["quantidade"] * (r["preco_unitario"] or 0.0))
                if _is_buy(r["tipo_movimentacao"]):
                    by_cnpj_day[k]["buy_qty"] += r["quantidade"]
                    by_cnpj_day[k]["buy_fin"] += vol
                elif _is_sell(r["tipo_movimentacao"]):
                    by_cnpj_day[k]["sell_qty"] += r["quantidade"]
                    by_cnpj_day[k]["sell_fin"] += vol

            # mapeia CNPJ → tickers da companhia
            cnpj_tickers: dict[str, list[str]] = defaultdict(list)
            for t in conn.execute("SELECT symbol, company_cnpj FROM tickers WHERE company_cnpj IS NOT NULL"):
                cnpj_tickers[t["company_cnpj"]].append(t["symbol"])

            daily_rows = []
            monthly: dict[tuple[str, date], dict[str, float]] = defaultdict(lambda: {"bq": 0.0, "sq": 0.0, "bf": 0.0, "sf": 0.0})
            for (cnpj, d), a in by_cnpj_day.items():
                for sym in cnpj_tickers.get(cnpj, []):
                    net_qty = a["buy_qty"] - a["sell_qty"]
                    daily_rows.append((sym, d, a["buy_qty"], a["sell_qty"], net_qty, "CVM VLMO"))
                    m = date(d.year, d.month, 1)
                    mm = monthly[(sym, m)]
                    mm["bq"] += a["buy_qty"]; mm["sq"] += a["sell_qty"]; mm["bf"] += a["buy_fin"]; mm["sf"] += a["sell_fin"]
            if daily_rows:
                with conn.cursor() as cur:
                    cur.executemany(
                        """
                        INSERT INTO flow_daily (symbol, date, insider_buy, insider_sell, insider_net, fonte)
                        VALUES (%s, %s, %s, %s, %s, %s)
                        ON CONFLICT (symbol, date) DO UPDATE SET
                          insider_buy = EXCLUDED.insider_buy, insider_sell = EXCLUDED.insider_sell,
                          insider_net = EXCLUDED.insider_net,
                          fonte = CASE WHEN flow_daily.fonte IS NULL OR flow_daily.fonte NOT LIKE '%%VLMO%%'
                                       THEN COALESCE(flow_daily.fonte || '; ', '') || 'CVM VLMO' ELSE flow_daily.fonte END
                        """,
                        daily_rows,
                    )
                run.add(len(daily_rows))
                total += len(daily_rows)
            if monthly:
                with conn.cursor() as cur:
                    cur.executemany(
                        """
                        INSERT INTO flow_monthly (symbol, month, insider_buy_qty, insider_sell_qty, insider_net_qty,
                                                  insider_buy_fin, insider_sell_fin, insider_net_fin)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                        ON CONFLICT (symbol, month) DO UPDATE SET
                          insider_buy_qty = EXCLUDED.insider_buy_qty, insider_sell_qty = EXCLUDED.insider_sell_qty,
                          insider_net_qty = EXCLUDED.insider_net_qty, insider_buy_fin = EXCLUDED.insider_buy_fin,
                          insider_sell_fin = EXCLUDED.insider_sell_fin, insider_net_fin = EXCLUDED.insider_net_fin
                        """,
                        [(sym, m, v["bq"], v["sq"], v["bq"] - v["sq"], v["bf"], v["sf"], v["bf"] - v["sf"]) for (sym, m), v in monthly.items()],
                    )
            conn.commit()
            run.meta["transacoes_com_data"] = len(tx_com_data)
            run.meta["empresas_com_fluxo"] = len(by_cnpj_day)
            log.info("VLMO: %s transações; %s pares símbolo-dia", len(tx_com_data), len(daily_rows))
    return total
