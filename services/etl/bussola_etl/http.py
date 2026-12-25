from __future__ import annotations

import logging
import time
from datetime import date, datetime
from pathlib import Path
from typing import Any

import httpx

from .config import TZ, settings

log = logging.getLogger("bussola.http")

RETRY_STATUS = {429, 500, 502, 503, 504}


def _retry_delay(attempt: int, base: float = 1.5) -> float:
    return min(base * (2 ** attempt), 20.0)


def client(timeout: float | None = None, headers: dict[str, str] | None = None) -> httpx.Client:
    h = {"User-Agent": settings.user_agent, "Accept": "*/*"}
    if headers:
        h.update(headers)
    return httpx.Client(
        timeout=httpx.Timeout(timeout or settings.timeout, connect=15.0),
        follow_redirects=True,
        headers=h,
    )


def request(method: str, url: str, *, params: dict[str, Any] | None = None, json: Any = None,
            headers: dict[str, str] | None = None, timeout: float | None = None, retries: int = 3) -> httpx.Response:
    last: Exception | None = None
    for attempt in range(retries + 1):
        try:
            with client(timeout=timeout, headers=headers) as c:
                r = c.request(method, url, params=params, json=json)
            if r.status_code in RETRY_STATUS and attempt < retries:
                log.warning("HTTP %s em %s (tentativa %s/%s)", r.status_code, url, attempt + 1, retries + 1)
                time.sleep(_retry_delay(attempt))
                continue
            return r
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            last = exc
            if attempt < retries:
                log.warning("falha de rede em %s: %s (tentativa %s/%s)", url, exc, attempt + 1, retries + 1)
                time.sleep(_retry_delay(attempt))
                continue
            raise
    raise last if last else RuntimeError("falha HTTP desconhecida")


def get_json(url: str, **kw: Any) -> Any:
    r = request("GET", url, **kw)
    r.raise_for_status()
    return r.json()


def _today_raw_dir(source: str) -> Path:
    d = settings.raw_dir / source / datetime.now(TZ).strftime("%Y-%m-%d")
    d.mkdir(parents=True, exist_ok=True)
    return d


def cached_file(source: str, filename: str, url: str, *, force: bool = False,
                headers: dict[str, str] | None = None, raw_dir: str | None = None,
                retries: int = 4, timeout: float | None = None, allow_legacy: bool = True) -> tuple[Path, bool]:
    """Baixa para data/raw/<source>/<AAAA-MM-DD>/<filename> com retry.

    Retorna (caminho, baixou_agora). Se já existe no diretório do dia, reutiliza.
    `allow_legacy` reaproveita arquivo em data/raw/<source>/<filename> (downloads
    feitos antes da estrutura datada). Arquivos .part não são considerados válidos.
    """
    base = settings.raw_dir / source
    legacy = base / filename
    dest_dir = base / (raw_dir or datetime.now(TZ).strftime("%Y-%m-%d"))
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / filename
    if dest.exists() and dest.stat().st_size > 0 and not force:
        return dest, False
    if allow_legacy and legacy.exists() and legacy.stat().st_size > 0 and not force and not any(base.glob(f"*/{filename}")):
        # mantém uma cópia datada para trilha de auditoria (hardlink quando possível)
        try:
            if not dest.exists():
                dest.hardlink_to(legacy)
        except OSError:
            pass
        return (dest if dest.exists() else legacy), False
    if legacy.exists() and force and raw_dir is None:
        dest = legacy
    part = dest.with_suffix(dest.suffix + ".part")
    last: Exception | None = None
    for attempt in range(retries + 1):
        try:
            h = {"User-Agent": settings.user_agent}
            if headers:
                h.update(headers)
            with httpx.Client(timeout=httpx.Timeout(timeout or 60.0, connect=20.0), follow_redirects=True, headers=h) as c:
                with c.stream("GET", url) as r:
                    if r.status_code != 200:
                        raise httpx.HTTPStatusError(f"HTTP {r.status_code}", request=r.request, response=r)
                    total = 0
                    with part.open("wb") as f:
                        for chunk in r.iter_bytes(chunk_size=1024 * 256):
                            f.write(chunk)
                            total += len(chunk)
                if total == 0:
                    raise httpx.TransportError("resposta vazia")
            part.replace(dest)
            log.info("baixado %s (%s bytes)", dest, total)
            return dest, True
        except Exception as exc:  # noqa: BLE001
            last = exc
            try:
                part.unlink(missing_ok=True)
            except OSError:
                pass
            if attempt < retries:
                log.warning("download falhou %s: %s (tentativa %s/%s)", url, exc, attempt + 1, retries + 1)
                time.sleep(_retry_delay(attempt, 2.0))
    raise RuntimeError(f"não foi possível baixar {url}: {last}")


def write_fixture(source: str, filename: str, content: bytes | str) -> Path:
    d = _today_raw_dir(source)
    p = d / filename
    if isinstance(content, str):
        p.write_text(content, encoding="utf-8")
    else:
        p.write_bytes(content)
    return p
