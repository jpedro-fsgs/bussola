from __future__ import annotations

import argparse
import json
import sys
import time
from typing import Callable

from . import __version__
from .db import connect, run_migrations, setup_logging


def cmd_ping(_args: argparse.Namespace) -> int:
    t0 = time.time()
    try:
        with connect() as conn:
            row = conn.execute("SELECT 1 AS ok, current_database() AS db, version() AS versao").fetchone()
        print(json.dumps({"ok": True, "db": "up", "database": row["db"], "latency_ms": round((time.time() - t0) * 1000, 1),
                          "versao": __version__}, ensure_ascii=False))
        return 0
    except Exception as exc:  # noqa: BLE001
        print(json.dumps({"ok": False, "db": "down", "error": str(exc)}, ensure_ascii=False))
        return 1


def cmd_migrate(_args: argparse.Namespace) -> int:
    applied = run_migrations()
    print(json.dumps({"ok": True, "applied": applied}, ensure_ascii=False))
    return 0


def _lazy(module: str, func: str = "run") -> Callable[[argparse.Namespace], int]:
    def _run(args: argparse.Namespace) -> int:
        import importlib

        mod = importlib.import_module(module)
        fn = getattr(mod, func)
        try:
            result = fn(args)
        except TypeError:
            result = fn()
        if isinstance(result, int):
            return 0
        return 0

    return _run


COMMANDS: dict[str, tuple[str, Callable[[argparse.Namespace], int]]] = {
    "ping": ("testa conexão com o Postgres", cmd_ping),
    "migrate": ("aplica migrações SQL pendentes", cmd_migrate),
    "catalog": ("catálogo CVM (FCA/DFP): empresas, tickers, setores", _lazy("bussola_etl.jobs.catalog")),
    "quotes": ("COTAHIST B3: cotações históricas", _lazy("bussola_etl.jobs.quotes")),
    "fundamentals": ("DFP CVM → fs_raw/fs_canonical/shares e indicadores", _lazy("bussola_etl.jobs.fundamentals")),
    "brapi": ("proventos por evento via brapi (requer BRAPI_TOKEN; opcional)", _lazy("bussola_etl.jobs.brapi")),
    "macro": ("BCB SGS, Tesouro Transparente e focus → macro", _lazy("bussola_etl.jobs.macro")),
    "bdi": ("B3 BDI: aluguel/short interest", _lazy("bussola_etl.jobs.bdi")),
    "vlmo": ("CVM VLMO: negociações de insiders", _lazy("bussola_etl.jobs.vlmo")),
    "indices": ("carteiras dos índices B3 (IBOV/IBrX/SMLL/IDIV/IFIX)", _lazy("bussola_etl.jobs.indices")),
    "fii": ("FIIs: informes mensais CVM (opcional)", _lazy("bussola_etl.jobs.fii")),
    "compute": ("indicadores, valuation, técnica, fluxo e alertas", _lazy("bussola_etl.jobs.compute")),
    "daily": ("executa a sequência diária de ETLs", _lazy("bussola_etl.jobs.pipeline")),
}


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="python -m bussola_etl", description="Bússola — ETL de dados públicos")
    p.add_argument("--version", action="version", version=f"bussola-etl {__version__}")
    p.add_argument("-v", "--verbose", action="store_true")
    sub = p.add_subparsers(dest="cmd", required=True)
    for name, (desc, fn) in COMMANDS.items():
        sp = sub.add_parser(name, help=desc, description=desc)
        sp.set_defaults(func=fn)
        if name == "quotes":
            sp.add_argument("--years", help="lista de anos separada por vírgula (sobrepõe BUSSOLA_QUOTES_YEARS)")
        if name == "catalog":
            sp.add_argument("--fca-years", help="anos FCA separados por vírgula")
            sp.add_argument("--dfp-years", help="anos DFP separados por vírgula")
        if name == "fundamentals":
            sp.add_argument("--canonical-only", action="store_true", help="não rebaixa DFP; só reconstrói fs_canonical a partir de fs_raw")
        if name == "compute":
            sp.add_argument("--skip-tech", action="store_true", help="não recalcula indicadores técnicos/volume profile")
    return p


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    setup_logging(True)
    if getattr(args, "years", None):
        import os

        os.environ["BUSSOLA_QUOTES_YEARS"] = args.years
    if getattr(args, "fca_years", None):
        import os

        os.environ["BUSSOLA_FCA_YEARS"] = args.fca_years
    if getattr(args, "dfp_years", None):
        import os

        os.environ["BUSSOLA_DFP_YEARS"] = args.dfp_years
    if getattr(args, "canonical_only", False):
        import os

        os.environ["BUSSOLA_CANONICAL_ONLY"] = "1"
    if getattr(args, "skip_tech", False):
        import os

        os.environ["BUSSOLA_SKIP_TECH"] = "1"
    try:
        return int(args.func(args) or 0)
    except KeyboardInterrupt:
        return 130
    except Exception as exc:  # noqa: BLE001
        print(f"ERRO: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
