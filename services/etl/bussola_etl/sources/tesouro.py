"""Tesouro Transparente — taxas dos títulos ofertados (Tesouro Direto), CSV via CKAN."""
from __future__ import annotations

import csv
import io
import logging
from datetime import date, datetime
from pathlib import Path

log = logging.getLogger("bussola.tesouro")

PACKAGE_SHOW = "https://www.tesourotransparente.gov.br/ckan/api/3/action/package_show?id=df56aa42-484a-4a59-8184-7676580c81e3"
RESOURCE_FALLBACK = "https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/precotaxatesourodireto.csv"


def _num(s: str | None) -> float | None:
    if s is None:
        return None
    s = s.strip()
    if not s:
        return None
    try:
        return float(s.replace(".", "").replace(",", "."))
    except ValueError:
        try:
            return float(s.replace(",", "."))
        except ValueError:
            return None


def _date(s: str | None) -> date | None:
    if not s:
        return None
    try:
        return datetime.strptime(s.strip(), "%d/%m/%Y").date()
    except ValueError:
        return None


def parse_tesouro_csv(path: Path) -> tuple[date | None, list[dict]]:
    """Retorna (data_base_max, linhas da data_base mais recente).

    CSV latin-1, separador ';', decimais com vírgula. Cada linha:
    Tipo Titulo; Data Vencimento; Data Base; Taxa Compra Manha; Taxa Venda Manha; ...
    """
    latest: date | None = None
    rows: list[dict] = []
    with path.open("r", encoding="latin-1", newline="") as fh:
        reader = csv.DictReader(fh, delimiter=";")
        for r in reader:
            db = _date(r.get("Data Base"))
            if db is None:
                continue
            if latest is None or db > latest:
                latest = db
                rows = []
            if db == latest:
                rows.append({
                    "date": db,
                    "bond": (r.get("Tipo Titulo") or "").strip(),
                    "vencimento": _date(r.get("Data Vencimento")),
                    "taxa_compra": _num(r.get("Taxa Compra Manha")),
                    "taxa_venda": _num(r.get("Taxa Venda Manha")),
                })
    return latest, rows


def pick_ntnb(rows: list[dict], base_date: date) -> dict:
    """Seleciona NTN-B Principal (Tesouro IPCA+) longa e NTN-B ~10 anos.

    Considera apenas 'Tesouro IPCA+' (principal, sem juros semestrais).
    - ntnb_longa: maior vencimento;
    - ntnb_10a: vencimento mais próximo de base_date + 10 anos.
    """
    ipca_plus = [r for r in rows if r["bond"] == "Tesouro IPCA+" and r["vencimento"] and r["taxa_venda"] is not None]
    if not ipca_plus:
        return {"ntnb_longa": None, "ntnb_10a": None, "motivo": "sem Tesouro IPCA+ na data-base"}
    longa = max(ipca_plus, key=lambda r: r["vencimento"])
    alvo = date(base_date.year + 10, base_date.month, min(base_date.day, 28))
    dez = min(ipca_plus, key=lambda r: abs((r["vencimento"] - alvo).days))
    return {
        "ntnb_longa": {"taxa_venda": longa["taxa_venda"], "taxa_compra": longa["taxa_compra"],
                       "vencimento": longa["vencimento"], "data_base": base_date, "bond": longa["bond"]},
        "ntnb_10a": {"taxa_venda": dez["taxa_venda"], "taxa_compra": dez["taxa_compra"],
                     "vencimento": dez["vencimento"], "data_base": base_date, "bond": dez["bond"]},
    }
