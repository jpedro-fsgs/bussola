""" APIs públicas da B3: BDI (aluguel) e carteiras de índices."""
from __future__ import annotations

import base64
import json
from datetime import date
from typing import Any

from ..http import get_json, request

BDI_TABLE_URL = "https://arquivos.b3.com.br/bdi/table/{table}/{start}/{end}/{page}/{size}"
INDEX_PORTFOLIO_URL = "https://sistemaswebb3-listados.b3.com.br/indexProxy/indexCall/GetPortfolioDay/{b64}"

INDICES = {
    "IBOV": "Ibovespa",
    "IBXX": "IBrX 100",
    "SMLL": "Small Caps",
    "IDIV": "IDIV",
    "IFIX": "IFIX",
    "IFIL": "IFIL",
}


def bdi_table(table: str, start: date, end: date, page: int = 1, size: int = 1000) -> dict[str, Any]:
    url = BDI_TABLE_URL.format(table=table, start=start.isoformat(), end=end.isoformat(), page=page, size=size)
    r = request("POST", url, json={}, headers={"Content-Type": "application/json"}, timeout=40.0)
    if r.status_code != 200:
        return {"table": {}, "values": [], "http": r.status_code}
    try:
        data = r.json()
    except Exception:  # noqa: BLE001
        return {"table": {}, "values": [], "http": r.status_code}
    t = data.get("table") or {}
    return {"table": t, "values": t.get("values") or [], "pageCount": t.get("pageCount") or 0, "http": r.status_code}


def bdi_lending_day(day: date, *, max_pages: int = 20) -> list[list[Any]]:
    """Baixa todas as páginas de BTBLendingOpenPosition para um dia (size 1000)."""
    first = bdi_table("BTBLendingOpenPosition", day, day, 1, 1000)
    vals = list(first.get("values") or [])
    pages = int(first.get("pageCount") or 0)
    for p in range(2, min(pages, max_pages) + 1):
        nxt = bdi_table("BTBLendingOpenPosition", day, day, p, 1000)
        if not nxt.get("values"):
            break
        vals.extend(nxt["values"])
    return vals


def bdi_columns(day: date) -> list[str]:
    t = bdi_table("BTBLendingOpenPosition", day, day, 1, 1).get("table") or {}
    return [c.get("name") for c in (t.get("columns") or [])]


def index_portfolio(index: str) -> dict[str, Any]:
    payload = json.dumps({"index": index, "language": "pt-br"}, separators=(",", ":")).encode("utf-8")
    b64 = base64.b64encode(payload).decode("ascii")
    url = INDEX_PORTFOLIO_URL.format(b64=b64)
    r = request("GET", url, timeout=40.0)
    if r.status_code != 200:
        raise RuntimeError(f"indexCall {index}: HTTP {r.status_code}")
    data = r.json()
    if not data.get("results"):
        # Alguns códigos retornam 200 vazio (ex.: IBRX100 em vez de IBXX)
        return {"header": data.get("header") or {}, "results": [], "url": url}
    return {"header": data.get("header") or {}, "results": data.get("results") or [], "url": url}


def parse_header_date(s: str | None) -> date | None:
    if not s:
        return None
    from datetime import datetime

    for fmt in ("%d/%m/%y", "%d/%m/%Y", "%Y-%m-%d"):
        try:
            return datetime.strptime(s.strip(), fmt).date()
        except ValueError:
            continue
    return None
