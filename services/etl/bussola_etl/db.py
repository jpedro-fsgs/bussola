from __future__ import annotations

import hashlib
import json
import logging
import sys
from contextlib import contextmanager
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any, Iterable, Iterator

import psycopg
from psycopg.rows import dict_row

from .config import ROOT, settings

log = logging.getLogger("bussola")


def setup_logging(verbose: bool = True) -> None:
    logging.basicConfig(
        level=logging.INFO if verbose else logging.WARNING,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        stream=sys.stdout,
        force=True,
    )


def connect() -> psycopg.Connection:
    return psycopg.connect(settings.database_url, row_factory=dict_row, connect_timeout=8)


def json_default(o: Any) -> Any:
    if isinstance(o, (date, datetime)):
        return o.isoformat()
    if isinstance(o, Decimal):
        return float(o)
    if isinstance(o, Path):
        return str(o)
    raise TypeError(f"tipo não serializável: {type(o)}")


def jdumps(o: Any) -> str:
    return json.dumps(o, ensure_ascii=False, default=json_default, separators=(",", ":"))


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def run_migrations() -> list[str]:
    """Aplica db/migrations/*.sql ainda não registradas em schema_migrations."""
    mig_dir = ROOT / "db" / "migrations"
    applied: list[str] = []
    with connect() as conn:
        conn.execute(
            """CREATE TABLE IF NOT EXISTS schema_migrations (
                   version text PRIMARY KEY,
                   applied_at timestamptz NOT NULL DEFAULT now()
               )"""
        )
        conn.commit()
        done = {r["version"] for r in conn.execute("SELECT version FROM schema_migrations")}
        for path in sorted(mig_dir.glob("*.sql")):
            version = path.name
            if version in done:
                continue
            log.info("aplicando migração %s", version)
            conn.execute(path.read_text(encoding="utf-8"))
            conn.execute("INSERT INTO schema_migrations (version) VALUES (%s)", (version,))
            conn.commit()
            applied.append(version)
    return applied


def record_source_file(
    conn: psycopg.Connection,
    *,
    source: str,
    url: str,
    path: Path,
    meta: dict[str, Any] | None = None,
) -> int:
    digest = sha256_file(path)
    size = path.stat().st_size
    row = conn.execute(
        """
        INSERT INTO source_files (source, url, sha256, bytes, path, meta)
        VALUES (%s, %s, %s, %s, %s, %s::jsonb)
        ON CONFLICT (sha256) DO UPDATE
          SET source = EXCLUDED.source, url = EXCLUDED.url, bytes = EXCLUDED.bytes,
              path = EXCLUDED.path, meta = EXCLUDED.meta, fetched_at = now()
        RETURNING id
        """,
        (source, url, digest, size, str(path), jdumps(meta or {})),
    ).fetchone()
    return int(row["id"])


class Run:
    """Contexto de execução de um job: registra etl_runs e acumula contagem."""

    def __init__(self, job: str, meta: dict[str, Any] | None = None):
        self.job = job
        self.rows = 0
        self.meta: dict[str, Any] = dict(meta or {})

    def add(self, n: int) -> None:
        self.rows += int(n or 0)


@contextmanager
def etl_run(job: str, meta: dict[str, Any] | None = None, *, rethrow: bool = True) -> Iterator[Run]:
    """Registra um job em etl_runs; falhas atualizam status='error' e propagam."""
    setup_logging()
    run = Run(job, meta)
    started = datetime.now().astimezone()
    with connect() as conn:
        run_id = conn.execute(
            "INSERT INTO etl_runs (job, started_at, status, meta) VALUES (%s, %s, 'running', %s::jsonb) RETURNING id",
            (job, started, jdumps(run.meta)),
        ).fetchone()["id"]
        conn.commit()
    try:
        yield run
    except Exception as exc:  # noqa: BLE001
        msg = f"{type(exc).__name__}: {exc}"[:2000]
        log.error("job %s falhou: %s", job, msg)
        with connect() as conn:
            conn.execute(
                "UPDATE etl_runs SET finished_at = now(), status = 'error', rows = %s, error = %s, meta = %s::jsonb WHERE id = %s",
                (run.rows, msg, jdumps(run.meta), run_id),
            )
            conn.commit()
        if rethrow:
            raise
    else:
        with connect() as conn:
            conn.execute(
                "UPDATE etl_runs SET finished_at = now(), status = 'success', rows = %s, error = NULL, meta = %s::jsonb WHERE id = %s",
                (run.rows, jdumps(run.meta), run_id),
            )
            conn.commit()
        log.info("job %s concluído: %s linhas", job, run.rows)


def copy_upsert(
    conn: psycopg.Connection,
    table: str,
    columns: list[str],
    rows: Iterable[tuple[Any, ...]],
    conflict_cols: list[str],
    *,
    update_cols: list[str] | None = None,
) -> int:
    """COPY em tabela temporária + INSERT ... ON CONFLICT. Eficiente para lotes grandes."""
    cols_sql = ", ".join(columns)
    temp = f"tmp_{table}"
    with conn.cursor() as cur:
        cur.execute(f"DROP TABLE IF EXISTS {temp}")
        cur.execute(f"CREATE TEMP TABLE {temp} (LIKE {table} INCLUDING DEFAULTS) ON COMMIT DROP")
        with cur.copy(f"COPY {temp} ({cols_sql}) FROM STDIN") as copy:
            n = 0
            for row in rows:
                copy.write_row(row)
                n += 1
        if n == 0:
            return 0
        conflict = ", ".join(conflict_cols)
        if update_cols is None:
            update_cols = [c for c in columns if c not in conflict_cols]
        if update_cols:
            sets = ", ".join(f"{c} = EXCLUDED.{c}" for c in update_cols)
            cur.execute(
                f"INSERT INTO {table} ({cols_sql}) SELECT {cols_sql} FROM {temp} "
                f"ON CONFLICT ({conflict}) DO UPDATE SET {sets}"
            )
        else:
            cur.execute(
                f"INSERT INTO {table} ({cols_sql}) SELECT {cols_sql} FROM {temp} "
                f"ON CONFLICT ({conflict}) DO NOTHING"
            )
        return n
