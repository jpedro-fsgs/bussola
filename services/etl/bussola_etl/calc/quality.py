"""Qualidade contábil: Piotroski F-Score, Beneish M-Score, Altman Z e accruals.

Todas as funções recebem dicionários canônicos (fs_canonical) e retornam
(resultado, detalhe) ou None quando faltam dados aplicáveis. Financeiras ficam
de fora dos modelos desenhados para não financeiras.
"""
from __future__ import annotations

from typing import Any


def _f(d: dict[str, Any] | None, k: str) -> float | None:
    if not d:
        return None
    v = d.get(k)
    return None if v is None else float(v)


def _div(a: float | None, b: float | None) -> float | None:
    if a is None or b is None or b == 0:
        return None
    return a / b


def is_financeira(d: dict[str, Any] | None) -> bool:
    return bool(d and d.get("tipo_plano") == "financeira")


def accruals(c: dict[str, Any], p: dict[str, Any] | None = None) -> tuple[float | None, str | None]:
    """(lucro líquido − FCO) ÷ ativo total médio. Não financeiras."""
    if is_financeira(c):
        return None, "não se aplica a financeiras"
    lucro, fco, ativo = _f(c, "lucro_liquido"), _f(c, "fco"), _f(c, "ativo_total")
    if lucro is None or fco is None or ativo is None or ativo <= 0:
        return None, "sem lucro, FCO ou ativo total"
    ativo_prev = _f(p, "ativo_total") if p else None
    ativo_medio = (ativo + ativo_prev) / 2 if ativo_prev and ativo_prev > 0 else ativo
    return (lucro - fco) / ativo_medio, None


def piotroski(c: dict[str, Any], p: dict[str, Any] | None) -> tuple[int | None, dict[str, Any]]:
    """F-Score de Piotroski (0–9) usando DFP t e t−1. Exige os dois anos e todos os insumos."""
    det: dict[str, Any] = {"criterios": {}, "faltantes": [], "ano_t": c.get("dt_refer"), "ano_t1": (p or {}).get("dt_refer")}
    if is_financeira(c) or is_financeira(p):
        det["motivo"] = "não se aplica a financeiras"
        return None, det
    if not p:
        det["motivo"] = "sem DFP do ano anterior"
        return None, det

    def need(name: str, v: Any) -> bool:
        if v is None:
            det["faltantes"].append(name)
            return False
        return True

    roa_t = _div(_f(c, "lucro_liquido"), _f(c, "ativo_total"))
    roa_p = _div(_f(p, "lucro_liquido"), _f(p, "ativo_total"))
    fco_t = _f(c, "fco")
    ativo_t = _f(c, "ativo_total")
    div_lp_t, div_lp_p = _f(c, "divida_lp"), _f(p, "divida_lp")
    ativo_p = _f(p, "ativo_total")
    liq_t = _div(_f(c, "ativo_circ"), _f(c, "passivo_circ"))
    liq_p = _div(_f(p, "ativo_circ"), _f(p, "passivo_circ"))
    acoes_t, acoes_p = _f(c, "acoes_total"), _f(p, "acoes_total")
    mb_t = _div(_f(c, "lucro_bruto"), _f(c, "receita"))
    mb_p = _div(_f(p, "lucro_bruto"), _f(p, "receita"))
    giro_t = _div(_f(c, "receita"), ativo_t)
    giro_p = _div(_f(p, "receita"), ativo_p)

    ok = True
    ok &= need("ROA_t", roa_t)
    ok &= need("ROA_t-1", roa_p)
    ok &= need("FCO_t", fco_t)
    ok &= need("ativo_total_t", ativo_t)
    ok &= need("divida_lp_t", div_lp_t)
    ok &= need("divida_lp_t-1", div_lp_p)
    ok &= need("ativo_total_t-1", ativo_p)
    ok &= need("liquidez_corrente_t", liq_t)
    ok &= need("liquidez_corrente_t-1", liq_p)
    ok &= need("acoes_t", acoes_t)
    ok &= need("acoes_t-1", acoes_p)
    ok &= need("margem_bruta_t", mb_t)
    ok &= need("margem_bruta_t-1", mb_p)
    ok &= need("giro_ativo_t", giro_t)
    ok &= need("giro_ativo_t-1", giro_p)
    if not ok or ativo_t <= 0 or ativo_p <= 0 or acoes_p <= 0:
        det["motivo"] = "dados insuficientes para os 9 critérios"
        return None, det

    crit = {
        "roa_positivo": bool(roa_t > 0),
        "fco_positivo": bool(fco_t > 0),
        "delta_roa_positivo": bool(roa_t > roa_p),
        "accrual_qualidade": bool((fco_t / ativo_t) > roa_t),
        "delta_alavancagem_negativo": bool((div_lp_t / ativo_t) < (div_lp_p / ativo_p)),
        "delta_liquidez_positivo": bool(liq_t > liq_p),
        "sem_emissao_acoes": bool(acoes_t <= acoes_p * 1.01),
        "delta_margem_bruta_positivo": bool(mb_t > mb_p),
        "delta_giro_ativo_positivo": bool(giro_t > giro_p),
    }
    det["criterios"] = crit
    det["valores"] = {
        "roa_t": roa_t, "roa_t1": roa_p, "fco_t": fco_t,
        "fco_ativo_t": fco_t / ativo_t,
        "div_lp_ativo_t": div_lp_t / ativo_t, "div_lp_ativo_t1": div_lp_p / ativo_p,
        "liquidez_t": liq_t, "liquidez_t1": liq_p, "acoes_t": acoes_t, "acoes_t1": acoes_p,
        "margem_bruta_t": mb_t, "margem_bruta_t1": mb_p, "giro_ativo_t": giro_t, "giro_ativo_t1": giro_p,
    }
    return int(sum(crit.values())), det


def beneish(c: dict[str, Any], p: dict[str, Any] | None) -> tuple[float | None, dict[str, Any]]:
    """Beneish M-Score (8 variáveis). Não financeiras; exige dois anos."""
    det: dict[str, Any] = {"faltantes": []}
    if is_financeira(c) or is_financeira(p):
        det["motivo"] = "não se aplica a financeiras"
        return None, det
    if not p:
        det["motivo"] = "sem DFP do ano anterior"
        return None, det

    def idx(d: dict[str, Any], name: str) -> float | None:
        if name == "DSRI":
            return _div(_div(_f(d, "contas_receber"), _f(d, "receita")), 1.0)
        if name == "GMI":
            return _div(_f(d, "lucro_bruto"), _f(d, "receita"))
        if name == "AQI":
            at = _f(d, "ativo_total")
            if at is None or at <= 0:
                return None
            ac = _f(d, "ativo_circ") or 0.0
            imob = _f(d, "imobilizado") or 0.0
            return 1.0 - (ac + imob) / at
        if name == "SGI":
            return _f(d, "receita")
        if name == "DEP":
            return _div(_f(d, "da"), _f(d, "ativo_total"))
        if name == "SGAI":
            return _div(_f(d, "vga"), _f(d, "receita"))
        if name == "LVGI":
            at, pl, pt = _f(d, "ativo_total"), _f(d, "pl"), _f(d, "passivo_total")
            if at is None or at <= 0 or pl is None or pt is None:
                return None
            return (pt - pl) / at
        if name == "TATA":
            at = _f(d, "ativo_total")
            if not at or at <= 0:
                return None
            lucro, fco = _f(d, "lucro_liquido"), _f(d, "fco")
            if lucro is None or fco is None:
                return None
            return (lucro - fco) / at
        raise KeyError(name)

    cur = {k: idx(c, k) for k in ("DSRI", "GMI", "AQI", "SGI", "DEP", "SGAI", "LVGI", "TATA")}
    prev = {k: idx(p, k) for k in ("DSRI", "GMI", "AQI", "SGI", "DEP", "SGAI", "LVGI")}
    # AQI é inverso no índice original: AQI = qualidade_t-1 / qualidade_t
    aqi = _div(prev["AQI"], cur["AQI"])
    ratios: dict[str, float | None] = {
        "DSRI": _div(cur["DSRI"], prev["DSRI"]),
        "GMI": _div(prev["GMI"], cur["GMI"]),
        "AQI": aqi,
        "SGI": _div(cur["SGI"], prev["SGI"]),
        "DEPI": _div(prev["DEP"], cur["DEP"]),
        "SGAI": _div(cur["SGAI"], prev["SGAI"]),
        "TATA": cur["TATA"],
        "LVGI": _div(cur["LVGI"], prev["LVGI"]),
    }
    missing = [k for k, v in ratios.items() if v is None]
    if missing:
        det["faltantes"] = missing
        det["motivo"] = "dados insuficientes: " + ", ".join(missing)
        return None, det
    dsri, gmi, aqi_v, sgi, depi, sgai, tata, lvgi = (ratios[k] for k in ("DSRI", "GMI", "AQI", "SGI", "DEPI", "SGAI", "TATA", "LVGI"))
    m = (
        -4.84 + 0.920 * dsri + 0.528 * gmi + 0.404 * aqi_v + 0.892 * sgi
        + 0.115 * depi - 0.172 * sgai + 4.679 * tata - 0.327 * lvgi
    )
    det["variaveis"] = ratios
    det["threshold_suspeito"] = -1.78
    det["threshold_conservador"] = -2.22
    det["flag"] = bool(m > -1.78)
    return float(m), det


def altman_z(c: dict[str, Any], market_cap: float | None) -> tuple[float | None, dict[str, Any]]:
    """Altman Z-Score (versão para companhias abertas não financeiras)."""
    det: dict[str, Any] = {}
    if is_financeira(c):
        det["motivo"] = "não se aplica a financeiras"
        return None, det
    at, ac, pc = _f(c, "ativo_total"), _f(c, "ativo_circ"), _f(c, "passivo_circ")
    ebit, receita, pt = _f(c, "ebit"), _f(c, "receita"), _f(c, "passivo_total")
    if not at or at <= 0 or ac is None or pc is None or ebit is None or receita is None or not pt or pt <= 0 or market_cap is None:
        det["motivo"] = "dados insuficientes (ativo, capital de giro, EBIT, receita, passivo ou market cap)"
        return None, det
    cg = ac - pc
    reservas = _f(c, "reservas_lucro")
    lucros = _f(c, "lucros_prejuizos")
    if reservas is None and lucros is None:
        det["motivo"] = "sem reservas de lucro/lucros acumulados"
        return None, det
    retidos = (reservas or 0.0) + (lucros or 0.0)
    det["x2_base"] = "reservas de lucro + lucros/prejuízos acumulados" if lucros is not None else "apenas reservas de lucro (lucros acumulados indisponíveis)"
    x1, x2, x3, x4, x5 = cg / at, retidos / at, ebit / at, market_cap / pt, receita / at
    z = 1.2 * x1 + 1.4 * x2 + 3.3 * x3 + 0.6 * x4 + 1.0 * x5
    det.update({"x1": x1, "x2": x2, "x3": x3, "x4": x4, "x5": x5, "z": z,
                "zona": "segura" if z > 2.99 else ("cinza" if z >= 1.81 else "alerta")})
    return float(z), det
