"""Job catalog: cadastro CVM (FCA), setores e vínculo ticker → CNPJ; índice DFP."""
from __future__ import annotations

import logging
from datetime import datetime

from ..config import TZ, settings
from ..db import connect, etl_run, record_source_file
from ..http import cached_file
from ..sources import cvm

log = logging.getLogger("bussola.catalog")


def _fca_years() -> list[int]:
    import os

    env = os.environ.get("BUSSOLA_FCA_YEARS", "").strip()
    if env:
        return [int(x) for x in env.split(",") if x.strip()]
    return [datetime.now(TZ).year - 1, datetime.now(TZ).year]


def run() -> int:
    """Baixa/processa FCA e índice da DFP; popula companies, tickers e sector_members."""
    total = 0
    with etl_run("catalog") as run:
        with connect() as conn:
            for year in _fca_years():
                url = cvm.cvm_url("FCA", year)
                path, downloaded = cached_file("cvm/fca", f"fca_cia_aberta_{year}.zip", url)
                record_source_file(conn, source="CVM FCA", url=url, path=path, meta={"ano": year})
                try:
                    companies, tickers = cvm.parse_fca(path)
                except Exception as exc:  # noqa: BLE001
                    log.warning("FCA %s indisponível (%s); seguindo", year, exc)
                    continue
                for c in companies:
                    conn.execute(
                        """
                        INSERT INTO companies (cnpj, cd_cvm, name, nome_comercial, setor_cvm, tipo, situacao, updated_at)
                        VALUES (%(cnpj)s, %(cd_cvm)s, %(name)s, %(nome_comercial)s, %(setor_cvm)s, %(tipo)s, %(situacao)s, now())
                        ON CONFLICT (cnpj) DO UPDATE SET
                          cd_cvm = COALESCE(EXCLUDED.cd_cvm, companies.cd_cvm),
                          name = COALESCE(EXCLUDED.name, companies.name),
                          setor_cvm = COALESCE(EXCLUDED.setor_cvm, companies.setor_cvm),
                          tipo = COALESCE(EXCLUDED.tipo, companies.tipo),
                          situacao = COALESCE(EXCLUDED.situacao, companies.situacao),
                          updated_at = now()
                        """,
                        c,
                    )
                run.add(len(companies))
                total += len(companies)
                for t in tickers:
                    conn.execute(
                        """
                        INSERT INTO tickers (symbol, company_cnpj, name, tipo, especificacao, ativo, fonte, updated_at)
                        VALUES (%(symbol)s, %(company_cnpj)s, %(name)s, %(tipo)s, %(especificacao)s, true, 'CVM FCA', now())
                        ON CONFLICT (symbol) DO UPDATE SET
                          company_cnpj = COALESCE(EXCLUDED.company_cnpj, tickers.company_cnpj),
                          name = COALESCE(EXCLUDED.name, tickers.name),
                          tipo = COALESCE(EXCLUDED.tipo, tickers.tipo),
                          especificacao = COALESCE(tickers.especificacao, EXCLUDED.especificacao),
                          updated_at = now()
                        """,
                        {**t, "especificacao": t.get("especificacao")},
                    )
                run.add(len(tickers))
                total += len(tickers)
                conn.commit()
                log.info("FCA %s: %s companies, %s tickers", year, len(companies), len(tickers))

            # setores + membros a partir do vínculo ticker → company
            conn.execute("INSERT INTO sectors (name) SELECT DISTINCT setor_cvm FROM companies WHERE setor_cvm IS NOT NULL ON CONFLICT DO NOTHING")
            cur = conn.execute(
                """
                INSERT INTO sector_members (symbol, sector, subsector, segment)
                SELECT t.symbol, c.setor_cvm, c.tipo, NULL
                FROM tickers t JOIN companies c ON c.cnpj = t.company_cnpj
                WHERE c.setor_cvm IS NOT NULL
                ON CONFLICT (symbol, sector) DO UPDATE SET subsector = EXCLUDED.subsector
                """
            )
            run.add(cur.rowcount or 0)

            # Índice da DFP (metadados de documentos; também garante companies para emissores sem FCA)
            for year in _dfp_years():
                url = cvm.cvm_url("DFP", year)
                try:
                    path, _ = cached_file("cvm/dfp", f"dfp_cia_aberta_{year}.zip", url, timeout=120.0)
                except Exception as exc:  # noqa: BLE001
                    log.warning("DFP %s indisponível: %s", year, exc)
                    run.meta.setdefault("avisos", []).append(f"DFP {year}: {exc}")
                    continue
                record_source_file(conn, source="CVM DFP", url=url, path=path, meta={"ano": year})
                idx = cvm.parse_dfp_index(path)
                for (cnpj, dt, versao), meta in idx.items():
                    conn.execute(
                        """
                        INSERT INTO companies (cnpj, cd_cvm, name, updated_at)
                        VALUES (%s, %s, %s, now())
                        ON CONFLICT (cnpj) DO UPDATE SET
                          cd_cvm = COALESCE(companies.cd_cvm, EXCLUDED.cd_cvm),
                          name = COALESCE(companies.name, EXCLUDED.name),
                          updated_at = now()
                        """,
                        (cnpj, meta.get("cd_cvm"), meta.get("denom_cia")),
                    )
                run.add(len(idx))
                conn.commit()
            run.meta["total_catalog"] = total
    return total


def _dfp_years() -> list[int]:
    import os

    env = os.environ.get("BUSSOLA_DFP_YEARS", "").strip()
    if env:
        return [int(x) for x in env.split(",") if x.strip()]
    cy = datetime.now(TZ).year
    return list(range(cy - 10, cy))  # 2016..2025 em 2026
