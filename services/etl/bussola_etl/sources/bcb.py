"""Fontes de dados abertos do Banco Central (SGS e Olinda/PTAX)."""
from __future__ import annotations

from datetime import date, datetime
from typing import Any

from ..http import get_json, request

SGS_URL = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.{code}/dados/ultimos/{n}?formato=json"

SERIES = {
    11: ("selic_diaria", "Selic diária (SGS 11)", "% a.d."),
    12: ("cdi_diaria", "CDI diário (SGS 12)", "% a.d."),
    433: ("ipca_mensal", "IPCA mensal (SGS 433)", "% a.m."),
    1: ("ptax_usd", "PTAX venda USD/BRL (SGS 1)", "BRL/USD"),
}


def _parse_data(s: str) -> date:
    return datetime.strptime(s.strip(), "%d/%m/%Y").date()


def _parse_valor(v: Any) -> float | None:
    if v is None:
        return None
    s = str(v).strip().replace(",", ".")
    if s == "":
        return None
    try:
        return float(s)
    except ValueError:
        return None


def fetch_sgs(code: int, n: int) -> list[tuple[date, float | None]]:
    url = SGS_URL.format(code=code, n=n)
    data = get_json(url)
    return _parse_sgs(data)


def fetch_sgs_range(code: int, start: date, end: date) -> list[tuple[date, float | None]]:
    """Série SGS por intervalo de datas (a API limita `ultimos` a 20 valores)."""
    url = (
        f"https://api.bcb.gov.br/dados/serie/bcdata.sgs.{code}/dados?formato=json"
        f"&dataInicial={start.strftime('%d/%m/%Y')}&dataFinal={end.strftime('%d/%m/%Y')}"
    )
    r = request("GET", url, timeout=40.0)
    r.raise_for_status()
    return _parse_sgs(r.json())


def _parse_sgs(data: Any) -> list[tuple[date, float | None]]:
    out: list[tuple[date, float | None]] = []
    for item in data or []:
        try:
            out.append((_parse_data(item["data"]), _parse_valor(item.get("valor"))))
        except Exception:  # noqa: BLE001
            continue
    return out


def fetch_ptax_olinda(days_back: int = 10) -> tuple[float | None, date | None, str | None]:
    """Fallback PTAX via Olinda (CotacaoDolarPeriodo) quando o SGS 1 vem vazio."""
    from datetime import timedelta

    today = date.today()
    d0 = (today - timedelta(days=days_back)).strftime("%m-%d-%Y")
    d1 = today.strftime("%m-%d-%Y")
    url = (
        "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarPeriodo("
        f"dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)?@dataInicial='{d0}'&@dataFinalCotacao='{d1}'"
        "&$top=100&$format=json&$select=cotacaoVenda,dataHoraCotacao"
    )
    try:
        r = request("GET", url, timeout=25.0, retries=1)
        if r.status_code != 200:
            return None, None, f"Olinda PTAX HTTP {r.status_code}"
        vals = r.json().get("value", [])
        if not vals:
            return None, None, "Olinda PTAX sem cotações no período"
        last = vals[-1]
        dt = datetime.strptime(last["dataHoraCotacao"][:10], "%Y-%m-%d").date()
        return float(last["cotacaoVenda"]), dt, None
    except Exception as exc:  # noqa: BLE001
        return None, None, f"Olinda PTAX indisponível: {type(exc).__name__}"
