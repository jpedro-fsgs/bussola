"""Job fundamentals: DFP CVM → fs_raw, shares, fs_canonical (10 exercícios)."""
from __future__ import annotations

import logging
import os
from collections import defaultdict
from datetime import date, datetime
from typing import Any, Iterator

from ..calc.canonical import build_canonical
from ..config import TZ
from ..db import connect, copy_upsert, etl_run, record_source_file
from ..http import cached_file
from ..sources import cvm

log = logging.getLogger("bussola.fundamentals")

FSRAW_COLS = ["cnpj", "dt_refer", "versao", "dt_receb", "grupo", "demonstracao", "cd_conta", "ds_conta", "vl", "escala", "ordem", "fonte"]
CANON_COLS = [
    "cnpj", "dt_refer", "versao", "tipo_plano", "dt_receb", "receita", "custo", "lucro_bruto", "ebit", "da",
    "ebitda", "resultado_financeiro", "despesa_financeira", "ebt", "ir_csll", "lucro_liquido", "lucro_controlador",
    "ativo_total", "ativo_circ", "caixa", "contas_receber", "estoque", "imobilizado", "intangivel", "divida_cp",
    "divida_lp", "divida_bruta", "divida_liquida", "passivo_circ", "passivo_total", "pl", "pl_controlador",
    "reservas_lucro", "lucros_prejuizos", "vga", "acoes_total", "fco", "capex", "fcl", "dividendos_jcp_pago",
    "fonte",
]


def _years() -> list[int]:
    env = os.environ.get("BUSSOLA_DFP_YEARS", "").strip()
    if env:
        return [int(x) for x in env.split(",") if x.strip()]
    cy = datetime.now(TZ).year
    return list(range(cy - 10, cy))  # 2016..2025


def _load_year(conn, year: int) -> tuple[int, dict[tuple[str, date, int], date | None]]:
    url = cvm.cvm_url("DFP", year)
    path, downloaded = cached_file("cvm/dfp", f"dfp_cia_aberta_{year}.zip", url, timeout=120.0)
    record_source_file(conn, source="CVM DFP", url=url, path=path, meta={"ano": year, "baixado": downloaded})
    idx = cvm.parse_dfp_index(path)
    dt_receb_map = {k: v.get("dt_receb") for k, v in idx.items()}

    # shares
    try:
        comp = cvm.parse_dfp_composicao(path)
    except Exception as exc:  # noqa: BLE001
        log.warning("DFP %s: composição de capital não lida (%s)", year, exc)
        comp = []
    if comp:
        with conn.cursor() as cur:
            cur.executemany(
                """
                INSERT INTO shares (cnpj, dt_refer, versao, on_qty, pn_qty, total_qty, tesouraria_qty, fonte)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (cnpj, dt_refer, versao) DO UPDATE SET
                  on_qty = EXCLUDED.on_qty, pn_qty = EXCLUDED.pn_qty, total_qty = EXCLUDED.total_qty,
                  tesouraria_qty = EXCLUDED.tesouraria_qty, fonte = EXCLUDED.fonte
                """,
                [(r["cnpj"], r["dt_refer"], r["versao"], r["on_qty"], r["pn_qty"], r["total_qty"], r["tesouraria_qty"],
                  f"CVM DFP {year}") for r in comp],
            )
    conn.commit()

    # statements → fs_raw (dedupe por chave natural para evitar conflito no mesmo lote)
    seen: set[tuple] = set()
    rows: list[tuple] = []
    for r in cvm.parse_dfp_statements(path):
        key = (r["cnpj"], r["dt_refer"], r["versao"], r["demonstracao"], r["cd_conta"], r["ordem"])
        if key in seen:
            continue
        seen.add(key)
        rows.append((
            r["cnpj"], r["dt_refer"], r["versao"], dt_receb_map.get((r["cnpj"], r["dt_refer"], r["versao"])),
            r["grupo"], r["demonstracao"], r["cd_conta"], r["ds_conta"], r["vl"], r["escala"], r["ordem"],
            f"CVM DFP {year}",
        ))
    n = 0
    for i in range(0, len(rows), 60000):
        chunk = rows[i:i + 60000]
        n += copy_upsert(conn, "fs_raw", FSRAW_COLS, chunk, ["cnpj", "dt_refer", "versao", "demonstracao", "cd_conta", "ordem"])
        conn.commit()
    log.info("DFP %s: %s empresas, %s ações (composição), %s lançamentos consolidados", year, len(idx), len(comp), n)
    return n, dt_receb_map


def _build_canonical_all() -> int:
    read = connect()
    write = connect()
    try:
        shares: dict[tuple[str, date], dict] = {}
        cur = write.cursor()
        cur.execute("SELECT cnpj, dt_refer, versao, total_qty, tesouraria_qty FROM shares ORDER BY cnpj, dt_refer, versao")
        for r in cur.fetchall():
            # fica com a maior versão por (cnpj, dt_refer)
            shares[(r["cnpj"], r["dt_refer"])] = r
        cur.close()

        out_buf: list[tuple] = []
        total = 0
        last_key = None
        group: list[dict] = []

        def flush_group(key, rows):
            nonlocal total
            if not key:
                return
            cnpj, dt_refer, versao = key
            sh = shares.get((cnpj, dt_refer))
            if sh is not None and sh["versao"] != versao:
                # usa a composição da versão exata se existir; senão a mais recente do exercício
                exact = write.execute("SELECT * FROM shares WHERE cnpj=%s AND dt_refer=%s AND versao=%s", key).fetchone()
                sh = exact or sh
            canon = build_canonical(rows, sh, dt_receb=rows[0].get("dt_receb") if rows else None)
            vals = []
            for c in CANON_COLS:
                if c in ("cnpj", "dt_refer", "versao"):
                    vals.append({"cnpj": cnpj, "dt_refer": dt_refer, "versao": versao}[c])
                elif c == "fonte":
                    vals.append("CVM DFP")
                else:
                    vals.append(canon.get(c))
            out_buf.append(tuple(vals))

        srv = read.cursor(name="fs_raw_stream")
        srv.itersize = 30000
        srv.execute(
            "SELECT cnpj, dt_refer, versao, dt_receb, demonstracao, cd_conta, ds_conta, vl FROM fs_raw "
            "ORDER BY cnpj, dt_refer, versao, demonstracao, cd_conta, ordem"
        )
        for r in srv:
            key = (r["cnpj"], r["dt_refer"], r["versao"])
            if key != last_key:
                flush_group(last_key, group)
                group = []
                last_key = key
                if len(out_buf) >= 5000:
                    total += copy_upsert(write, "fs_canonical", CANON_COLS, out_buf, ["cnpj", "dt_refer", "versao"])
                    write.commit()
                    out_buf.clear()
            group.append(r)
        flush_group(last_key, group)
        if out_buf:
            total += copy_upsert(write, "fs_canonical", CANON_COLS, out_buf, ["cnpj", "dt_refer", "versao"])
            write.commit()
        srv.close()
        log.info("fs_canonical: %s empresas-exercício processadas", total)
        return total
    finally:
        read.close()
        write.close()


def run() -> int:
    """Baixa DFPs dos últimos 10 anos, popula fs_raw/shares e reconstrói fs_canonical."""
    with etl_run("fundamentals") as run:
        years = _years()
        run.meta["anos"] = years
        with connect() as conn:
            total_raw = 0
            if os.environ.get("BUSSOLA_CANONICAL_ONLY") != "1":
                for year in years:
                    n, _ = _load_year(conn, year)
                    total_raw += n
                    run.add(n)
            else:
                run.meta["modo"] = "canonical-only"
            run.meta["fs_raw_linhas"] = total_raw
        n_canon = _build_canonical_all()
        run.add(n_canon)
        run.meta["fs_canonical"] = n_canon
    return n_canon
