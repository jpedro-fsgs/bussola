"""Job quotes: COTAHIST anual da B3 → tickers + quotes (preço bruto e ajustado)."""
from __future__ import annotations

import logging
import os
import zipfile
from collections import defaultdict
from datetime import date, datetime

from ..config import TZ
from ..db import connect, copy_upsert, etl_run, record_source_file
from ..http import cached_file
from ..sources.cotahist import BDI_ACOES, BDI_ETFS, BDI_FIIS, iter_cotahist

log = logging.getLogger("bussola.quotes")
COTAHIST_URL = "https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A{year}.zip"
QUOTE_COLS = ["symbol", "date", "open", "high", "low", "avg", "close", "close_adj",
              "volume", "volume_fin", "trades", "bdi", "fonte"]


def _years() -> list[int]:
    env = os.environ.get("BUSSOLA_QUOTES_YEARS", "").strip()
    if env:
        return [int(x) for x in env.split(",") if x.strip()]
    cy = datetime.now(TZ).year
    return [cy - 1, cy]


def _tipo_from_cotahist(bdi: str, espec: str) -> str:
    if bdi == BDI_FIIS:
        return "FII"
    if bdi == BDI_ETFS:
        return "ETF"
    token = (espec or "").split()[0].upper() if (espec or "").strip() else ""
    if token.startswith("UNT") or token.startswith("UNIT"):
        return "UNIT"
    if token.startswith("PN"):
        return "PN"
    if token.startswith("ON"):
        return "ON"
    return "ACAO"


def run() -> int:
    """Baixa os COTAHIST anuais, popula quotes/tickers e registra arquivos-fonte."""
    total_rows = 0
    years = _years()
    with etl_run("quotes", meta={"anos": years}) as run:
        with connect() as conn:
            meta_syms: dict[str, dict] = {}
            for year in years:
                url = COTAHIST_URL.format(year=year)
                log.info("obtendo COTAHIST %s", year)
                path, downloaded = cached_file("b3/cotahist", f"COTAHIST_A{year}.zip", url,
                                               timeout=300.0, retries=6)
                # valida ZIP antes de registrar
                with zipfile.ZipFile(path) as z:
                    bad = z.testzip()
                    if bad:
                        raise ValueError(f"ZIP corrompido ({bad}): {path}")
                record_source_file(conn, source="B3 COTAHIST", url=url, path=path, meta={"ano": year, "baixado": downloaded})
                conn.commit()

                batch: list[tuple] = []
                year_rows = 0
                year_dates: set[date] = set()
                for r in iter_cotahist(path):
                    sym = r["symbol"]
                    batch.append((sym, r["date"], r["open"], r["high"], r["low"], r["avg"], r["close"],
                                  r["close"], r["quantity"], r["volume_fin"], r["trades"], r["bdi"], "COTAHIST/B3"))
                    year_dates.add(r["date"])
                    m = meta_syms.get(sym)
                    if m is None:
                        meta_syms[sym] = {"bdi": r["bdi"], "name": r["name"], "espec": r["espec"], "isin": r["isin"], "first": r["date"], "last": r["date"]}
                    else:
                        if r["date"] < m["first"]:
                            m["first"] = r["date"]
                        if r["date"] > m["last"]:
                            m["last"] = r["date"]
                        if not m["isin"] and r["isin"]:
                            m["isin"] = r["isin"]
                    if len(batch) >= 50000:
                        copy_upsert(conn, "quotes", QUOTE_COLS, batch, ["symbol", "date"])
                        conn.commit()
                        year_rows += len(batch)
                        batch.clear()
                if batch:
                    copy_upsert(conn, "quotes", QUOTE_COLS, batch, ["symbol", "date"])
                    conn.commit()
                    year_rows += len(batch)
                    batch.clear()
                total_rows += year_rows
                run.add(year_rows)
                log.info("COTAHIST %s: %s cotações em %s pregões", year, year_rows, len(year_dates))

            # tickers: atualiza metadados sem apagar vínculo/CNPJ do catálogo CVM
            for sym, m in meta_syms.items():
                tipo = _tipo_from_cotahist(m["bdi"], m["espec"])
                espec = (m["espec"] or "").strip() or None
                conn.execute(
                    """
                    INSERT INTO tickers (symbol, name, tipo, especificacao, isin, ativo, first_date, last_date, fonte, updated_at)
                    VALUES (%s, %s, %s, %s, %s, true, %s, %s, 'COTAHIST/B3', now())
                    ON CONFLICT (symbol) DO UPDATE SET
                      name = COALESCE(tickers.name, EXCLUDED.name),
                      tipo = COALESCE(tickers.tipo, EXCLUDED.tipo),
                      especificacao = COALESCE(tickers.especificacao, EXCLUDED.especificacao),
                      isin = COALESCE(EXCLUDED.isin, tickers.isin),
                      first_date = LEAST(COALESCE(tickers.first_date, EXCLUDED.first_date), EXCLUDED.first_date),
                      last_date = GREATEST(COALESCE(tickers.last_date, EXCLUDED.last_date), EXCLUDED.last_date),
                      ativo = true,
                      updated_at = now()
                    """,
                    (sym, m["name"], tipo, espec, m["isin"], m["first"], m["last"]),
                )
            run.add(len(meta_syms))

            # setores para FIIs/ETFs sem empresa CVM
            for sector, bdi in (("FIIs", BDI_FIIS), ("ETFs", BDI_ETFS)):
                conn.execute("INSERT INTO sectors (name) VALUES (%s) ON CONFLICT DO NOTHING", (sector,))
                syms = [s for s, m in meta_syms.items() if m["bdi"] == bdi]
                for s in syms:
                    conn.execute(
                        """
                        INSERT INTO sector_members (symbol, sector)
                        SELECT %s, %s WHERE NOT EXISTS (SELECT 1 FROM sector_members sm WHERE sm.symbol = %s)
                        ON CONFLICT DO NOTHING
                        """,
                        (s, sector, s),
                    )
            # ativa somente quem negociou nos últimos 45 dias corridos do último pregão disponível;
            # tickers do FCA sem nenhuma cotação na COTAHIST (nunca negociados ou fora da B3) ficam inativos
            conn.execute(
                """
                UPDATE tickers t SET ativo = (t.last_date IS NOT NULL AND t.last_date >= (SELECT max(date) FROM quotes) - 45),
                  first_date = q.primeiro, last_date = q.ultimo
                FROM (SELECT symbol, min(date) AS primeiro, max(date) AS ultimo FROM quotes GROUP BY symbol) q
                WHERE t.symbol = q.symbol
                """
            )
            conn.execute(
                "UPDATE tickers SET ativo = false WHERE last_date IS NULL OR last_date < (SELECT max(date) FROM quotes) - 45"
            )
            conn.commit()
            run.meta["total_linhas"] = total_rows
    return total_rows
