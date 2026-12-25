"""Leitores dos arquivos abertos da CVM (latin-1, separador ';')."""
from __future__ import annotations

import csv
import io
import logging
import re
import zipfile
from datetime import date, datetime
from pathlib import Path
from typing import Iterator
from urllib.parse import quote

log = logging.getLogger("bussola.cvm")

BASE = "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC"
URLS = {
    "DFP": BASE + "/DFP/DADOS/dfp_cia_aberta_{year}.zip",
    "ITR": BASE + "/ITR/DADOS/itr_cia_aberta_{year}.zip",
    "FCA": BASE + "/FCA/DADOS/fca_cia_aberta_{year}.zip",
    "FRE": BASE + "/FRE/DADOS/fre_cia_aberta_{year}.zip",
    "VLMO": BASE + "/VLMO/DADOS/vlmo_cia_aberta_{year}.zip",
    "IPE": BASE + "/IPE/DADOS/ipe_cia_aberta_{year}.zip",
}
FII_INF_MENSAL = "https://dados.cvm.gov.br/dados/FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_{year}.zip"


def cvm_url(kind: str, year: int) -> str:
    return URLS[kind.upper()].format(year=year)


def only_digits(value: str | None) -> str:
    return re.sub(r"\D", "", value or "")


def parse_date(value: str | None) -> date | None:
    if not value:
        return None
    value = value.strip()
    if not value:
        return None
    for fmt in ("%Y-%m-%d", "%Y-%m-%d %H:%M:%S", "%d/%m/%Y"):
        try:
            return datetime.strptime(value[:19], fmt).date()
        except ValueError:
            continue
    return None


def parse_number(value: str | None) -> float | None:
    if value is None:
        return None
    s = value.strip().replace(" ", "")
    if s in ("", "NA", "N/A", "-"):
        return None
    # CVM usa ponto decimal; alguns arquivos podem vir com vírgula decimal
    if "," in s and "." not in s:
        s = s.replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def _iter_csv_member(z: zipfile.ZipFile, member: str) -> Iterator[dict]:
    with z.open(member) as fh:
        text = io.TextIOWrapper(fh, encoding="latin-1", newline="")
        yield from csv.DictReader(text, delimiter=";")


def _find_member(z: zipfile.ZipFile, *needles: str, exclude: tuple[str, ...] = ()) -> str | None:
    for name in z.namelist():
        low = name.lower()
        if all(n.lower() in low for n in needles) and not any(x.lower() in low for x in exclude):
            return name
    return None


# ---------------------------------------------------------------------------
# FCA — cadastro, setor e valores mobiliários (ticker → CNPJ)
# ---------------------------------------------------------------------------

def parse_fca(zip_path: Path) -> tuple[list[dict], list[dict]]:
    """Retorna (companies, tickers) do FCA do ano."""
    companies: dict[str, dict] = {}
    tickers: list[dict] = []
    with zipfile.ZipFile(zip_path) as z:
        geral = _find_member(z, "fca_cia_aberta_geral_")
        if not geral:
            raise ValueError(f"FCA sem arquivo geral: {zip_path}")
        for row in _iter_csv_member(z, geral):
            cnpj = only_digits(row.get("CNPJ_Companhia"))
            if not cnpj:
                continue
            companies[cnpj] = {
                "cnpj": cnpj,
                "cd_cvm": (row.get("Codigo_CVM") or "").strip() or None,
                "name": (row.get("Nome_Empresarial") or "").strip() or None,
                "nome_comercial": None,
                "setor_cvm": (row.get("Setor_Atividade") or "").strip() or None,
                "tipo": (row.get("Descricao_Atividade") or "").strip() or None,
                "situacao": (row.get("Situacao_Emissor") or row.get("Situacao_Registro_CVM") or "").strip() or None,
                "fonte": "CVM FCA",
            }
        valores = _find_member(z, "fca_cia_aberta_valor_mobiliario_")
        if valores:
            seen: set[str] = set()
            for row in _iter_csv_member(z, valores):
                symbol = (row.get("Codigo_Negociacao") or "").strip().upper()
                cnpj = only_digits(row.get("CNPJ_Companhia"))
                if not symbol or not cnpj or symbol in seen:
                    continue
                seen.add(symbol)
                valor = (row.get("Valor_Mobiliario") or "").strip()
                if "Ordinária" in valor or "Ordinarias" in valor or "Ordinárias" in valor:
                    tipo = "ON"
                elif "Preferencia" in valor:
                    tipo = "PN"
                elif "Unit" in valor:
                    tipo = "UNIT"
                else:
                    tipo = valor or None
                tickers.append(
                    {
                        "symbol": symbol,
                        "company_cnpj": cnpj,
                        "name": (row.get("Nome_Empresarial") or "").strip() or None,
                        "tipo": tipo,
                        "especificacao": valor or None,
                        "fonte": "CVM FCA",
                    }
                )
    return list(companies.values()), tickers


# ---------------------------------------------------------------------------
# DFP — demonstrações financeiras padronizadas
# ---------------------------------------------------------------------------

STATEMENT_FILES = {
    "DRE": "DRE_con",
    "BPA": "BPA_con",
    "BPP": "BPP_con",
    "DFC_MI": "DFC_MI_con",
    "DVA": "DVA_con",
}


def parse_dfp_index(zip_path: Path) -> dict[tuple[str, date, int], dict]:
    """Índice da DFP: (cnpj, dt_refer, versao) → metadados (dt_receb, link, denominacao)."""
    out: dict[tuple[str, date, int], dict] = {}
    with zipfile.ZipFile(zip_path) as z:
        idx = _find_member(z, "dfp_cia_aberta_", exclude=("_con_", "_ind_", "composicao", "parecer"))
        if not idx:
            raise ValueError(f"DFP sem índice: {zip_path}")
        for row in _iter_csv_member(z, idx):
            cnpj = only_digits(row.get("CNPJ_CIA"))
            dt = parse_date(row.get("DT_REFER"))
            versao = int(float(row.get("VERSAO") or 0))
            if not cnpj or not dt:
                continue
            out[(cnpj, dt, versao)] = {
                "cnpj": cnpj,
                "dt_refer": dt,
                "versao": versao,
                "dt_receb": parse_date(row.get("DT_RECEB")),
                "denom_cia": (row.get("DENOM_CIA") or "").strip(),
                "cd_cvm": (row.get("CD_CVM") or "").strip(),
                "link_doc": (row.get("LINK_DOC") or "").strip() or None,
                "id_doc": (row.get("ID_DOC") or "").strip() or None,
            }
    return out


def parse_dfp_composicao(zip_path: Path) -> list[dict]:
    out: list[dict] = []
    with zipfile.ZipFile(zip_path) as z:
        name = _find_member(z, "composicao_capital")
        if not name:
            return out
        for row in _iter_csv_member(z, name):
            cnpj = only_digits(row.get("CNPJ_CIA"))
            dt = parse_date(row.get("DT_REFER") or row.get("DT_REFER"))
            if not cnpj or not dt:
                continue
            out.append(
                {
                    "cnpj": cnpj,
                    "dt_refer": dt,
                    "versao": int(float(row.get("VERSAO") or 0)),
                    "on_qty": int(parse_number(row.get("QT_ACAO_ORDIN_CAP_INTEGR")) or 0),
                    "pn_qty": int(parse_number(row.get("QT_ACAO_PREF_CAP_INTEGR")) or 0),
                    "total_qty": int(parse_number(row.get("QT_ACAO_TOTAL_CAP_INTEGR")) or 0),
                    "tesouraria_qty": int(
                        (parse_number(row.get("QT_ACAO_ORDIN_TESOURO")) or 0)
                        + (parse_number(row.get("QT_ACAO_PREF_TESOURO")) or 0)
                    ),
                }
            )
    return out


def _quarantine(row: dict, reason: str) -> None:
    from ..config import settings

    qdir = settings.quarentena_dir / "cvm_dfp"
    qdir.mkdir(parents=True, exist_ok=True)
    f = qdir / f"{datetime.now().strftime('%Y-%m-%d')}.csv"
    new = not f.exists()
    with f.open("a", encoding="utf-8", newline="") as fh:
        w = csv.writer(fh)
        if new:
            w.writerow(["motivo", "cnpj", "dt_refer", "versao", "demonstracao", "cd_conta", "ds_conta", "vl_conta"])
        w.writerow([reason, row.get("CNPJ_CIA"), row.get("DT_REFER"), row.get("VERSAO"), row.get("_demo"),
                    row.get("CD_CONTA"), row.get("DS_CONTA"), row.get("VL_CONTA")])


def parse_dfp_statements(zip_path: Path) -> Iterator[dict]:
    """Itera lançamentos consolidados (ÚLTIMO) de DRE/BPA/BPP/DFC_MI/DVA.

    `vl` é normalizado para reais (milhares × 1.000 quando ESCALA_MOEDA=MIL).
    Valores com |VL_CONTA| > 1e15 vão para quarentena e não são emitidos.
    """
    with zipfile.ZipFile(zip_path) as z:
        for demo, needle in STATEMENT_FILES.items():
            member = _find_member(z, f"{needle}_")
            if not member:
                log.warning("DFP %s sem membro %s", zip_path.name, needle)
                continue
            for row in _iter_csv_member(z, member):
                if (row.get("ORDEM_EXERC") or "").strip().upper() != "ÚLTIMO":
                    continue
                raw_vl = parse_number(row.get("VL_CONTA"))
                if raw_vl is None:
                    continue
                if abs(raw_vl) > 1e15:
                    row["_demo"] = demo
                    _quarantine(row, "|VL_CONTA| > 1e15")
                    continue
                escala = (row.get("ESCALA_MOEDA") or "").strip().upper()
                vl = raw_vl * 1000.0 if escala == "MIL" else raw_vl
                cnpj = only_digits(row.get("CNPJ_CIA"))
                dt = parse_date(row.get("DT_REFER"))
                if not cnpj or not dt:
                    continue
                yield {
                    "cnpj": cnpj,
                    "dt_refer": dt,
                    "versao": int(float(row.get("VERSAO") or 0)),
                    "grupo": (row.get("GRUPO_DFP") or "").strip() or None,
                    "demonstracao": demo,
                    "cd_conta": (row.get("CD_CONTA") or "").strip(),
                    "ds_conta": (row.get("DS_CONTA") or "").strip() or None,
                    "vl": vl,
                    "escala": escala or None,
                    "ordem": "ÚLTIMO",
                }


# ---------------------------------------------------------------------------
# VLMO — negociações de administradores/controladores
# ---------------------------------------------------------------------------

def iter_vlmo(zip_path: Path) -> Iterator[dict]:
    """Lê o arquivo consolidado (`vlmo_cia_aberta_con_YYYY.csv`)."""
    with zipfile.ZipFile(zip_path) as z:
        member = _find_member(z, "vlmo_cia_aberta_con_")
        if not member:
            raise ValueError(f"VLMO sem arquivo _con_: {zip_path}")
        for row in _iter_csv_member(z, member):
            yield {
                "cnpj": only_digits(row.get("CNPJ_Companhia")),
                "dt_refer": parse_date(row.get("Data_Referencia")),
                "versao": int(parse_number(row.get("Versao")) or 0),
                "tipo_empresa": (row.get("Tipo_Empresa") or "").strip() or None,
                "tipo_cargo": (row.get("Tipo_Cargo") or "").strip() or None,
                "tipo_movimentacao": (row.get("Tipo_Movimentacao") or "").strip() or None,
                "descricao_movimentacao": (row.get("Descricao_Movimentacao") or "").strip() or None,
                "tipo_operacao": (row.get("Tipo_Operacao") or "").strip() or None,
                "tipo_ativo": (row.get("Tipo_Ativo") or "").strip() or None,
                "caracteristica": (row.get("Caracteristica_Valor_Mobiliario") or "").strip() or None,
                "data_movimentacao": parse_date(row.get("Data_Movimentacao")),
                "quantidade": parse_number(row.get("Quantidade")),
                "preco_unitario": parse_number(row.get("Preco_Unitario")),
                "volume": parse_number(row.get("Volume")),
            }


def quote_url(url: str) -> str:
    return quote(url, safe=":/?&=%")
