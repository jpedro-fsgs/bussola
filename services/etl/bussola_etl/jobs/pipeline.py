"""Pipeline diário: executa os jobs em sequência, sem parar no primeiro erro.

Uso: python -m bussola_etl daily
Personalização: BUSSOLA_DAILY_JOBS="macro,bdi,vlmo,compute" (lista separada por vírgula).
"""
from __future__ import annotations

import logging
import os
import subprocess
import sys
import time
from typing import Any

from ..config import ROOT
from ..db import etl_run

log = logging.getLogger("bussola.pipeline")

DEFAULT_JOBS = ["catalog", "quotes", "macro", "fundamentals", "bdi", "vlmo", "indices", "brapi", "compute"]


def run() -> int:
    jobs_env = os.environ.get("BUSSOLA_DAILY_JOBS", "").strip()
    jobs = [j.strip() for j in jobs_env.split(",") if j.strip()] if jobs_env else DEFAULT_JOBS
    with etl_run("daily", meta={"jobs": jobs}) as run:
        results: dict[str, Any] = {}
        falhas: list[str] = []
        for job in jobs:
            t0 = time.time()
            log.info("=== daily: iniciando %s ===", job)
            env = dict(os.environ)
            # cada job é um processo próprio: falha/crash não interrompe a sequência
            proc = subprocess.run([sys.executable, "-m", "bussola_etl", job], cwd=str(ROOT), env=env, check=False)
            dur = round(time.time() - t0, 1)
            results[job] = {"rc": proc.returncode, "segundos": dur}
            if proc.returncode != 0:
                falhas.append(job)
                log.error("=== daily: %s terminou com código %s (%ss) ===", job, proc.returncode, dur)
            else:
                run.add(1)
                log.info("=== daily: %s concluído em %ss ===", job, dur)
        run.meta["resultados"] = results
        run.meta["falhas"] = falhas
        if falhas:
            raise RuntimeError("jobs com erro: " + ", ".join(falhas))
    return 0
