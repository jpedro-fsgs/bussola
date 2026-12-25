"""Indicadores fundamentalistas e estatística setorial (mediana/percentil)."""
from __future__ import annotations

import math
import statistics
from datetime import date, timedelta
from typing import Any, Iterable


def _f(d: dict[str, Any] | None, k: str) -> float | None:
    if not d:
        return None
    v = d.get(k)
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _div(a: float | None, b: float | None) -> float | None:
    if a is None or b is None or b == 0:
        return None
    return a / b


def compute_indicators(
    c: dict[str, Any],
    prev: dict[str, Any] | None,
    *,
    price: float | None,
    price_date: date | None,
    dividendos_eventos: list[tuple[date, float]] | None = None,
    eventos_confiaveis: bool = False,
    setor: str | None = None,
) -> dict[str, Any]:
    """Calcula indicadores fundamentalistas de um ativo para o exercício `c`.

    c/prev: registros fs_canonical (dicts). Retorna dict pronto para upsert em
    indicators_fundamentais + chaves `_detalhe` (não persistidas).
    """
    fin = c.get("tipo_plano") == "financeira"
    motivos: dict[str, str] = {}
    acoes = _f(c, "acoes_total")
    pl = _f(c, "pl")
    pl_ctrl = _f(c, "pl_controlador")
    ativo = _f(c, "ativo_total")
    ativo_prev = _f(prev, "ativo_total") if prev else None
    pl_prev = _f(prev, "pl") if prev else None
    lucro = _f(c, "lucro_liquido")
    lucro_ctrl = _f(c, "lucro_controlador")
    receita = _f(c, "receita")
    custo = _f(c, "custo")
    lucro_bruto = _f(c, "lucro_bruto")
    ebit = _f(c, "ebit")
    ebitda = _f(c, "ebitda")
    da = _f(c, "da")
    fco = _f(c, "fco")
    capex = _f(c, "capex")
    fcl = _f(c, "fcl")
    div_pago = _f(c, "dividendos_jcp_pago")
    caixa = _f(c, "caixa")
    div_bruta = _f(c, "divida_bruta")
    div_liq = _f(c, "divida_liquida")
    ativo_circ = _f(c, "ativo_circ")
    passivo_circ = _f(c, "passivo_circ")
    ebt = _f(c, "ebt")
    ir = _f(c, "ir_csll")
    desp_fin = _f(c, "despesa_financeira")

    out: dict[str, Any] = {"tipo_plano": c.get("tipo_plano"), "setor": setor}
    # ------------------------- por ação / preço -------------------------
    lpa = _div(lucro_ctrl, acoes) if acoes and acoes > 0 and lucro_ctrl is not None else None
    if lpa is None:
        motivos["lpa"] = "lucro atribuível ao controlador ou ações indisponíveis"
    vpa_base = pl_ctrl if pl_ctrl is not None else pl
    vpa = _div(vpa_base, acoes) if acoes and acoes > 0 and vpa_base is not None else None
    if vpa is None:
        motivos["vpa"] = "patrimônio líquido atribuível ao controlador ou ações indisponíveis"
    out["lpa"] = lpa
    out["vpa"] = vpa

    market_cap = price * acoes if (price is not None and acoes and acoes > 0) else None
    if market_cap is None:
        motivos["market_cap"] = "preço ou ações indisponíveis"
    out.update(market_cap=market_cap, preco=price, data_preco=price_date,
               fonte_preco="COTAHIST/B3 (fechamento)" if price is not None else None)

    pl_ratio = _div(market_cap, lucro_ctrl if lucro_ctrl is not None else lucro)
    if pl_ratio is not None and pl_ratio <= 0:
        motivos["pl"] = "lucro ≤ 0 (prejuízo)"
        pl_ratio = None
    elif pl_ratio is None:
        motivos["pl"] = "market cap ou lucro indisponível"
    pvp = _div(market_cap, vpa_base)
    if pvp is not None and pvp <= 0:
        motivos["pvp"] = "patrimônio líquido ≤ 0"
        pvp = None
    elif pvp is None:
        motivos["pvp"] = "market cap ou patrimônio líquido indisponível"
    out["pl"] = pl_ratio
    out["pvp"] = pvp

    # ------------------------- dividendos -------------------------
    dy = None
    dy_aprox = False
    if eventos_confiaveis and price and price > 0:
        ref = price_date or date.today()
        start = ref - timedelta(days=365)
        total_ev = sum(v for d, v in (dividendos_eventos or []) if d is not None and start < d <= ref)
        dy = total_ev / price
        if not dividendos_eventos:
            motivos["dy"] = "sem eventos de proventos no período de 12 meses"
    elif price and price > 0 and div_pago is not None and acoes and acoes > 0:
        dy = (div_pago / acoes) / price
        dy_aprox = True
    else:
        motivos["dy"] = "sem eventos por ação nem dividendos/JCP pagos e preço/ações disponíveis"
    out["dy"] = dy
    out["dy_aproximado"] = dy_aprox

    payout = None
    payout_status = None
    if lucro is None:
        payout_status = "sem_lucro"
        motivos["payout"] = "lucro líquido indisponível"
    elif lucro <= 0:
        payout_status = "prejuizo"
        motivos["payout"] = "prejuízo no período (payout não calculado)"
    elif div_pago is None:
        payout_status = "sem_dividendos"
        motivos["payout"] = "dividendos/JCP pagos indisponíveis na DFC"
    else:
        payout = div_pago / lucro
        payout_status = "ok"
    out["payout"] = payout
    out["payout_status"] = payout_status

    # ------------------------- rentabilidade -------------------------
    pl_medio = (pl + pl_prev) / 2 if (pl is not None and pl_prev is not None) else pl
    ativo_medio = (ativo + ativo_prev) / 2 if (ativo is not None and ativo_prev is not None) else ativo
    roe = _div(lucro, pl_medio) if pl_medio and pl_medio > 0 else None
    if roe is None:
        motivos["roe"] = "lucro ou patrimônio líquido médio indisponível/não positivo"
    roa = _div(lucro, ativo_medio) if ativo_medio and ativo_medio > 0 else None
    if roa is None:
        motivos["roa"] = "lucro ou ativo médio indisponível"
    out["roe"] = roe
    out["roa"] = roa

    # ROIC (não financeiras)
    roic = None
    if fin:
        motivos["roic"] = "não se aplica a financeiras"
    elif ebit is None or div_bruta is None or pl is None or caixa is None:
        motivos["roic"] = "EBIT, dívida bruta, PL ou caixa indisponível"
    else:
        if ebt is not None and ebt > 0 and ir is not None:
            t_ef = abs(ir) / ebt
            if not (0 <= t_ef <= 0.50):
                t_ef = 0.34
        else:
            t_ef = 0.34
        capital_investido = div_bruta + pl - caixa
        if capital_investido > 0:
            roic = ebit * (1 - t_ef) / capital_investido
        else:
            motivos["roic"] = "capital investido ≤ 0"
    out["roic"] = roic

    # ------------------------- margens -------------------------
    if fin:
        for k in ("margem_bruta", "margem_ebit", "margem_liquida"):
            out[k] = None
            motivos[k] = "não se aplica a financeiras"
    else:
        if receita is None or receita <= 0:
            for k in ("margem_bruta", "margem_ebit", "margem_liquida"):
                out[k] = None
                motivos[k] = "receita indisponível ou não positiva"
        else:
            out["margem_bruta"] = _div(lucro_bruto, receita)
            out["margem_ebit"] = _div(ebit, receita)
            out["margem_liquida"] = _div(lucro, receita)
            for k in ("margem_bruta", "margem_ebit", "margem_liquida"):
                if out[k] is None:
                    motivos[k] = "conta de resultado indisponível"

    # ------------------------- EV, dívida, cobertura -------------------------
    ev = None
    if fin:
        for k in ("ev_ebitda", "ev_ebit", "div_liquida_ebitda", "cobertura_juros"):
            out[k] = None
            motivos[k] = "não se aplica a financeiras"
    else:
        if market_cap is not None and div_liq is not None:
            ev = market_cap + div_liq
        ev_ebitda = _div(ev, ebitda) if (ev is not None and ebitda is not None and ebitda > 0) else None
        if ev_ebitda is None:
            motivos["ev_ebitda"] = "EV indisponível, EBITDA ≤ 0 ou ausente"
        ev_ebit = _div(ev, ebit) if (ev is not None and ebit is not None and ebit > 0) else None
        if ev_ebit is None:
            motivos["ev_ebit"] = "EV indisponível, EBIT ≤ 0 ou ausente"
        dl_ebitda = _div(div_liq, ebitda) if (div_liq is not None and ebitda is not None and ebitda > 0) else None
        if dl_ebitda is None:
            motivos["div_liquida_ebitda"] = "dívida líquida ou EBITDA indisponível/≤ 0"
        cobertura = _div(ebit, desp_fin) if (ebit is not None and desp_fin is not None and desp_fin > 0) else None
        if cobertura is None:
            motivos["cobertura_juros"] = "EBIT ou despesa financeira indisponível/≤ 0"
        out.update(ev_ebitda=ev_ebitda, ev_ebit=ev_ebit, div_liquida_ebitda=dl_ebitda, cobertura_juros=cobertura)

    liquidez = None
    if fin:
        motivos["liquidez_corrente"] = "não se aplica a financeiras (plano sem circulante)"
    elif ativo_circ is not None and passivo_circ is not None and passivo_circ > 0:
        liquidez = ativo_circ / passivo_circ
    else:
        motivos["liquidez_corrente"] = "ativo circulante ou passivo circulante indisponível/≤ 0"
    out["liquidez_corrente"] = liquidez

    out.update({
        "receita": receita, "lucro_liquido": lucro, "lucro_controlador": lucro_ctrl,
        "ebit": ebit, "ebitda": ebitda, "da": da, "fco": fco, "capex": capex, "fcl": fcl,
        "divida_bruta": div_bruta, "divida_liquida": div_liq, "caixa": caixa, "patrimonio_liquido": pl,
        "ativo_total": ativo, "acoes_total": int(acoes) if acoes else None,
        "dividendos_jcp_pago": div_pago, "motivos": motivos,
    })
    return out


# ---------------------------------------------------------------------------
# Estatística setorial
# ---------------------------------------------------------------------------

def _clean(vals: Iterable[Any]) -> list[float]:
    out = []
    for v in vals:
        if v is None:
            continue
        try:
            f = float(v)
        except (TypeError, ValueError):
            continue
        if math.isfinite(f):
            out.append(f)
    return out


def mediana_percentil(valores: Iterable[Any], valor: Any, *, minimo: int = 3) -> dict[str, Any]:
    """Mediana e percentil (0–100) de `valor` no conjunto setorial.

    Exige pelo menos `minimo` observações válidas (incluindo a própria empresa).
    Percentil = (n_menores + 0,5·n_iguais) ÷ n × 100.
    """
    vals = _clean(valores)
    n = len(vals)
    v = None if valor is None else float(valor)
    if n < minimo or v is None:
        return {"valor": v, "mediana": None, "percentil": None, "n": n,
                "motivo": "sem setor classificado" if n < minimo else "valor indisponível"}
    menores = sum(1 for x in vals if x < v - 1e-12)
    iguais = sum(1 for x in vals if abs(x - v) <= 1e-12)
    perc = (menores + 0.5 * iguais) / n * 100.0
    return {"valor": v, "mediana": float(statistics.median(vals)), "percentil": round(perc, 1), "n": n, "motivo": None}
