"""Modelos de valuation da Bússola (Graham, Bazin, RIM, DCF FCFF e Reverse DCF).

Nenhuma função devolve "preço justo" único: os modelos geram faixas e cenários.
Premissas ficam explícitas nos dicionários de saída para serem exibidas na UI.
"""
from __future__ import annotations

import math
from typing import Any, Callable

ERP_BR = 0.073          # prêmio de risco de mercado Brasil (constante documentada; data-base 2025/2026)
BETA_PADRAO = 1.0
Y_FALLBACK = 6.5        # % a.a. real — usado apenas se o Tesouro Transparente falhar (rotulado)
G_PADRAO = 10.0         # % a.a. — Graham revisado
BAZIN_YIELD_PADRAO = 6.0
TETO_BAZIN_OPCOES = (6.0, 8.0, 10.0, 12.0)


def _safe(v: Any) -> float | None:
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if math.isfinite(f) else None


def _valid(v: float | None) -> bool:
    return v is not None and math.isfinite(v)


# ---------------------------------------------------------------------------
# Graham
# ---------------------------------------------------------------------------

def graham_number(lpa: float | None, vpa: float | None) -> tuple[float | None, str | None]:
    lpa, vpa = _safe(lpa), _safe(vpa)
    if lpa is None or vpa is None:
        return None, "sem LPA ou VPA"
    if lpa <= 0:
        return None, "LPA ≤ 0 (prejuízo)"
    if vpa <= 0:
        return None, "VPA ≤ 0 (patrimônio líquido negativo)"
    return math.sqrt(22.5 * lpa * vpa), None


def graham_revisado(lpa: float | None, g_pct: float = G_PADRAO, y_pct: float = Y_FALLBACK) -> tuple[float | None, str | None]:
    """Fórmula de Graham revisada: LPA × (8,5 + 2g) × 4,4 ÷ Y. g e Y em % a.a."""
    lpa, g, y = _safe(lpa), _safe(g_pct), _safe(y_pct)
    if lpa is None or lpa <= 0:
        return None, "LPA ≤ 0 (prejuízo) ou indisponível"
    if g is None or not (0 <= g <= 15):
        return None, "g fora da faixa 0–15% a.a."
    if y is None or y <= 0:
        return None, "Y (yield real) inválido"
    return lpa * (8.5 + 2.0 * g) * 4.4 / y, None


def graham_defensivos(
    *,
    market_cap: float | None,
    receita: float | None,
    ativo_circ: float | None,
    passivo_circ: float | None,
    divida_lp: float | None,
    lucros_10a: list[float | None],
    lpa_atual: float | None,
    lpa_3a: float | None,
    lpa_10a: float | None,
    pl: float | None,
    pvp: float | None,
    n_anos_10: int = 10,
) -> dict[str, Any]:
    """Sete testes defensivos de Graham. Cada teste: status pass/fail/na + valor + como foi calculado.

    Adaptações documentadas:
      - porte: receita líquida anual ≥ R$ 1 bilhão (limiar adaptado e configurável);
      - P/L: usa o P/L corrente como proxy do P/L médio (não há série histórica de preços no contrato v1);
      - teste 5: LPA atual > LPA de 3 anos atrás; se indisponível, crescimento ≥ 33% em 10 anos.
    """
    tests: list[dict[str, Any]] = []

    def add(tid: str, label: str, status: str, value: Any, como: str) -> None:
        tests.append({"id": tid, "label": label, "status": status, "value": value, "como": como})

    # 1. Porte
    if receita is None:
        add("porte", "Porte adequado", "na", None, "Receita líquida anual indisponível (para financeiras, receita de intermediação não é comparável).")
    elif _valid(receita) and receita >= 0:
        add("porte", "Porte adequado", "pass" if receita >= 1e9 else "fail", receita,
            "Receita líquida anual ≥ R$ 1 bilhão (limiar adaptado; premissa metodológica).")
    else:
        add("porte", "Porte adequado", "na", None, "Receita inválida.")

    # 2. Liquidez corrente ≥ 2
    if ativo_circ is None or passivo_circ is None or passivo_circ <= 0:
        add("liquidez", "Liquidez corrente ≥ 2", "na", None, "Ativo circulante ou passivo circulante indisponível (plano financeiro não segrega circulante).")
    else:
        lc = ativo_circ / passivo_circ
        add("liquidez", "Liquidez corrente ≥ 2", "pass" if lc >= 2 else "fail", lc,
            "Ativo circulante ÷ passivo circulante ≥ 2.")

    # 3. Dívida de longo prazo < capital de giro líquido
    if ativo_circ is None or passivo_circ is None or divida_lp is None:
        add("divida_lp", "Dívida de longo prazo < capital de giro líquido", "na", None,
            "Dívida de longo prazo, ativo circulante ou passivo circulante indisponível.")
    else:
        cgl = ativo_circ - passivo_circ
        add("divida_lp", "Dívida de longo prazo < capital de giro líquido", "pass" if divida_lp < cgl else "fail",
            {"divida_lp": divida_lp, "capital_giro_liquido": cgl},
            "Empréstimos e financiamentos não circulantes < (ativo circulante − passivo circulante).")

    # 4. Lucro positivo nos últimos 10 anos
    vals = list(lucros_10a or [])
    if len(vals) < n_anos_10 or any(v is None for v in vals[-n_anos_10:]):
        add("lucros_10a", f"Lucro positivo nos últimos {n_anos_10} anos", "na", None,
            f"Série completa de {n_anos_10} exercícios com lucro líquido indisponível ({sum(v is not None for v in vals)} de {n_anos_10}).")
    else:
        neg = [v for v in vals[-n_anos_10:] if v <= 0]
        add("lucros_10a", f"Lucro positivo nos últimos {n_anos_10} anos", "pass" if not neg else "fail",
            {"anos_com_lucro": n_anos_10 - len(neg), "anos": n_anos_10},
            f"Lucro líquido consolidado > 0 em cada um dos últimos {n_anos_10} exercícios da DFP.")

    # 5. LPA atual > LPA 3 anos atrás (ou crescimento ≥ 33% em 10 anos)
    lpa_atual, lpa_3a, lpa_10a = _safe(lpa_atual), _safe(lpa_3a), _safe(lpa_10a)
    if lpa_atual is not None and lpa_3a is not None:
        add("crescimento_lpa", "LPA atual > LPA de 3 anos atrás", "pass" if lpa_atual > lpa_3a else "fail",
            {"lpa_atual": lpa_atual, "lpa_3a": lpa_3a}, "LPA atual comparado ao LPA de 3 exercícios antes.")
    elif lpa_atual is not None and lpa_10a is not None and lpa_10a > 0:
        growth = lpa_atual / lpa_10a - 1.0
        add("crescimento_lpa", "Crescimento do LPA ≥ 33% em 10 anos", "pass" if growth >= 0.33 else "fail",
            {"lpa_atual": lpa_atual, "lpa_10a": lpa_10a, "crescimento_10a": growth},
            "LPA atual ≥ LPA de 10 anos atrás × 1,33 (usado quando o LPA de 3 anos não está disponível).")
    else:
        add("crescimento_lpa", "LPA atual > LPA de 3 anos atrás", "na", None, "Sem LPA atual ou histórico suficiente.")

    # 6. P/L ≤ 15 (proxy corrente do P/L médio)
    plv = _safe(pl)
    if plv is None or plv <= 0:
        add("pl", "P/L ≤ 15", "na", plv, "P/L indisponível ou negativo (prejuízo).")
    else:
        add("pl", "P/L ≤ 15", "pass" if plv <= 15 else "fail", plv,
            "P/L corrente (market cap ÷ lucro) ≤ 15; proxy do P/L médio — sem série histórica de preços na v1.")

    # 7. P/VP ≤ 1,5 ou P/L × P/VP ≤ 22,5
    pvpv = _safe(pvp)
    if plv is None or pvpv is None or plv <= 0 or pvpv <= 0:
        add("pvp", "P/VP ≤ 1,5 ou P/L × P/VP ≤ 22,5", "na", {"pl": plv, "pvp": pvpv},
            "P/L e P/VP positivos indisponíveis.")
    else:
        prod = plv * pvpv
        passed = pvpv <= 1.5 or prod <= 22.5
        add("pvp", "P/VP ≤ 1,5 ou P/L × P/VP ≤ 22,5", "pass" if passed else "fail",
            {"pvp": pvpv, "pl": plv, "pl_x_pvp": prod},
            "P/VP ≤ 1,5 OU (P/L × P/VP) ≤ 22,5.")

    passed_n = sum(1 for t in tests if t["status"] == "pass")
    failed_n = sum(1 for t in tests if t["status"] == "fail")
    na_n = sum(1 for t in tests if t["status"] == "na")
    return {"testes": tests, "aprovados": passed_n, "reprovados": failed_n, "na": na_n, "total": len(tests)}


# ---------------------------------------------------------------------------
# Bazin
# ---------------------------------------------------------------------------

def bazin_media(dpa_por_ano: list[tuple[int, float | None]]) -> dict[str, Any]:
    """Média dos dividendos/JCP por ação dos últimos até 5 exercícios disponíveis."""
    vals = [(ano, _safe(v)) for ano, v in dpa_por_ano]
    vals = sorted(vals, key=lambda x: x[0])[-5:]
    valid = [v for _, v in vals if v is not None]
    if not valid:
        return {"media": None, "anos": 0, "n_anos_com_dado": 0, "valores": vals}
    media = sum(valid) / len(valid)
    return {"media": media, "anos": len(valid), "n_anos_com_dado": len(valid), "valores": vals}


def bazin_teto(media_dpa: float | None, yield_alvo: float) -> float | None:
    """Preço-teto de Bazin = média dos dividendos por ação ÷ yield_alvo (decimal)."""
    m, y = _safe(media_dpa), _safe(yield_alvo)
    if m is None or y is None or y <= 0:
        return None
    return m / y


def bazin_flags(
    *,
    payout: float | None,
    lucro: float | None,
    fcl: float | None,
    dividendos_pagos: float | None,
    dpa_media: float | None,
    dpa_5a: list[float | None],
) -> list[dict[str, Any]]:
    flags: list[dict[str, Any]] = []

    def add(code: str, label: str, active: bool, detail: str) -> None:
        flags.append({"code": code, "label": label, "active": bool(active), "detail": detail})

    if payout is not None and payout > 1.0:
        add("payout_gt_100", "Payout > 100%", True, f"Payout de {payout * 100:.1f}%: dividendos superam o lucro do período.")
    else:
        add("payout_gt_100", "Payout > 100%", False,
            "Payout indisponível ou ≤ 100%." if payout is not None else "Payout indisponível (lucro ≤ 0 ou dados ausentes).")
    add("lucro_negativo", "Lucro negativo", bool(lucro is not None and lucro <= 0),
        "Lucro líquido do período ≤ 0." if (lucro is not None and lucro <= 0) else "Lucro líquido positivo ou indisponível.")
    if fcl is None or dividendos_pagos is None:
        add("fcl_menor_dividendos", "FCL < dividendos + JCP pagos", False, "FCL ou dividendos pagos indisponíveis — não avaliado.")
    else:
        active = fcl < dividendos_pagos
        add("fcl_menor_dividendos", "FCL < dividendos + JCP pagos", active,
            f"FCL de R$ {fcl:,.2f} {'<' if active else '≥'} dividendos+JCP de R$ {dividendos_pagos:,.2f}.")
    vals = [v for v in (_safe(x) for x in dpa_5a) if v is not None]
    if dpa_media is not None and len(vals) >= 4:
        # compara o dividendo mais recente com a média e o σ dos anos anteriores
        hist = vals[:-1]
        ultimo = vals[-1]
        mean = sum(hist) / len(hist)
        var = sum((v - mean) ** 2 for v in hist) / len(hist)
        sigma = math.sqrt(var)
        atipico = sigma > 0 and ultimo > mean + 2 * sigma
        add("dividendo_atipico", "Dividendo atípico (> média + 2σ)", atipico,
            f"Último DPA {ultimo:.4f}; histórico anterior: média {mean:.4f}, σ {sigma:.4f}, limiar {mean + 2 * sigma:.4f}." if sigma > 0
            else f"Último DPA {ultimo:.4f}; anos anteriores sem dispersão (σ = 0) — teste não avaliado.")
    else:
        add("dividendo_atipico", "Dividendo atípico (> média + 2σ)", False, "Menos de 4 observações — teste não avaliado.")
    add("menos_5_anos", "Média com menos de 5 anos de dado", len(vals) < 5,
        f"{len(vals)} exercício(s) com dividendo/JCP por ação disponível(is) de 5 possíveis.")
    return flags


# ---------------------------------------------------------------------------
# CAPM e RIM
# ---------------------------------------------------------------------------

def capm(rf: float, beta: float = BETA_PADRAO, erp: float = ERP_BR) -> float:
    """Ke = Rf + β × ERP_BR. Taxas em decimal."""
    return rf + beta * erp


def rim_value(b0: float | None, roe0: float | None, ke: float | None, payout_ref: float | None,
              *, anos: int = 10) -> tuple[float | None, dict[str, Any]]:
    """Residual Income Model: V0 = B0 + Σ (ROE_t − Ke)·B_{t−1}/(1+Ke)^t, t=1..10.

    ROE_t decai linearmente de ROE0 até Ke; B_t = B_{t−1}·(1 + ROE_t·(1−payout_ref)).
    Após t=10, ROE=Ke ⇒ valor residual adicional nulo.
    """
    det: dict[str, Any] = {"b0": b0, "roe0": roe0, "ke": ke, "payout_ref": payout_ref, "anos": anos}
    if b0 is None or b0 <= 0:
        det["motivo"] = "VPA (B0) ≤ 0 ou indisponível"
        return None, det
    if roe0 is None or roe0 <= 0:
        det["motivo"] = "ROE médio ≤ 0 ou indisponível"
        return None, det
    if ke is None or ke <= 0:
        det["motivo"] = "Ke inválido"
        return None, det
    if payout_ref is None:
        det["motivo"] = "payout de referência indisponível"
        return None, det
    roe0_cap = min(max(roe0, 0.05), 0.50)
    payout_cap = min(max(payout_ref, 0.0), 1.0)
    det.update({"roe0_cap": roe0_cap, "payout_ref_cap": payout_cap, "cap_roe": "5%–50%", "cap_payout": "0%–100%"})
    b = b0
    pv = 0.0
    proj = []
    for t in range(1, anos + 1):
        roe_t = roe0_cap + (ke - roe0_cap) * (t - 1) / (anos - 1) if anos > 1 else ke
        residual = (roe_t - ke) * b
        pv += residual / ((1 + ke) ** t)
        b_next = b * (1 + roe_t * (1 - payout_cap))
        proj.append({"ano": t, "roe": roe_t, "b_inicio": b, "residual": residual, "b_fim": b_next})
        b = b_next
    det["projecao"] = proj
    det["vp_residual"] = pv
    det["nota"] = "Após o ano 10, ROE = Ke; não há valor terminal adicional."
    return b0 + pv, det


# ---------------------------------------------------------------------------
# DCF FCFF e Reverse DCF
# ---------------------------------------------------------------------------

def _taxa_efetiva(c: dict[str, Any]) -> tuple[float, str]:
    ebt, ir = _safe(c.get("ebt")), _safe(c.get("ir_csll"))
    if ebt is not None and ebt > 0 and ir is not None:
        t = abs(ir) / ebt
        if 0 <= t <= 0.5:
            return t, "IR/CSLL ÷ EBT (limitada a 0–50%)"
    return 0.34, "premissa 34% (EBT ≤ 0 ou alíquota fora de 0–50%)"


def wacc_capm(*, market_cap: float, divida_bruta: float, rf: float, beta: float, kd: float,
              tax: float, erp: float = ERP_BR) -> tuple[float | None, dict[str, Any]]:
    """WACC = E/(D+E)·Ke + D/(D+E)·Kd·(1−t). Kd em decimal; D = dívida bruta."""
    e, d = _safe(market_cap), _safe(divida_bruta)
    if e is None or e <= 0 or d is None or d < 0:
        return None, {"motivo": "market cap ou dívida bruta inválidos"}
    v = e + d
    if v <= 0:
        return None, {"motivo": "E+D ≤ 0"}
    ke = capm(rf, beta, erp)
    kd_eff = min(max(kd, 0.06), 0.20) if d > 0 else 0.0
    w = (e / v) * ke + (d / v) * kd_eff * (1 - tax)
    return w, {"ke": ke, "kd": kd_eff, "kd_original": kd, "rf": rf, "beta": beta, "erp": erp,
               "peso_equity": e / v, "peso_divida": d / v, "tax": tax}


def _dcf_project(
    *,
    receita0: float,
    margem_ebit0: float,
    da_pct: float,
    capex_pct: float,
    wc_pct: float,
    tax: float,
    g_receita: float,
    delta_margem_pp: float,
    wacc: float,
    g_perp: float,
    divida_liquida: float,
    acoes: float,
    anos: int = 5,
) -> tuple[float | None, dict[str, Any]]:
    """Projeta FCFF explícito de 5 anos e valor terminal; retorna valor por ação."""
    if wacc <= g_perp:
        return None, {"motivo": "WACC ≤ g perpétuo"}
    rev = receita0
    fcffs = []
    pv = 0.0
    margem = margem_ebit0 + delta_margem_pp
    for t in range(1, anos + 1):
        prev = rev
        rev = rev * (1 + g_receita)
        ebit_t = rev * margem
        nopat = ebit_t * (1 - tax)
        da_t = rev * da_pct
        capex_t = rev * capex_pct
        dwc = (rev - prev) * wc_pct
        fcff = nopat + da_t - dwc - capex_t
        pv += fcff / ((1 + wacc) ** t)
        fcffs.append({"ano": t, "receita": rev, "ebit": ebit_t, "fcff": fcff})
    fcff5 = fcffs[-1]["fcff"]
    tv = fcff5 * (1 + g_perp) / (wacc - g_perp)
    pv_tv = tv / ((1 + wacc) ** anos)
    ev = pv + pv_tv
    equity = ev - divida_liquida
    if acoes <= 0:
        return None, {"motivo": "ações inválidas"}
    return equity / acoes, {"fcffs": fcffs, "ev": ev, "pv_explicito": pv, "pv_terminal": pv_tv, "equity": equity}


def dcf_cenarios(
    c: dict[str, Any],
    *,
    market_cap: float,
    acoes: float | None,
    rf: float,
    g_base: float,
    kd: float | None = None,
    g_perp: float = 0.035,
    beta: float = BETA_PADRAO,
    anos: int = 5,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """DCF FCFF em três cenários (conservador/base/otimista) para não financeiras.

    Retorna (cenarios {bear, base, bull}, premissas). Inputs críticos ausentes ⇒ None com motivo.
    """
    pre: dict[str, Any] = {"anos_projecao": anos, "g_perp": g_perp, "g_perp_label": "IPCA de longo prazo 3,5% a.a. (nominal; premissa)"}
    if c.get("tipo_plano") == "financeira":
        pre["motivo"] = "não se aplica a financeiras (modelo primário: RIM)"
        return {"bear": None, "base": None, "bull": None}, pre

    receita = _safe(c.get("receita"))
    ebit = _safe(c.get("ebit"))
    da = _safe(c.get("da"))
    capex = _safe(c.get("capex"))
    dl = _safe(c.get("divida_liquida"))
    db = _safe(c.get("divida_bruta"))
    ativo_circ, passivo_circ = _safe(c.get("ativo_circ")), _safe(c.get("passivo_circ"))
    despesa_fin = _safe(c.get("despesa_financeira"))
    missing = []
    for name, v in (("receita", receita), ("EBIT", ebit), ("D&A", da), ("capex", capex),
                    ("dívida líquida", dl), ("dívida bruta", db), ("ações", acoes),
                    ("ativo circulante", ativo_circ), ("passivo circulante", passivo_circ)):
        if v is None:
            missing.append(name)
    if missing:
        pre["motivo"] = "inputs críticos ausentes: " + ", ".join(missing)
        return {"bear": None, "base": None, "bull": None}, pre
    if receita <= 0 or ebit <= 0 or da <= 0 or db < 0 or acoes <= 0:
        pre["motivo"] = "receita, EBIT, D&A ou ações não positivos (DCF não aplicável)"
        return {"bear": None, "base": None, "bull": None}, pre

    tax, tax_label = _taxa_efetiva(c)
    margem0 = ebit / receita
    da_pct = da / receita
    capex_pct = abs(capex) / receita
    # ΔCG histórico: (CG_t − CG_{t−1}) / receita_t; se não fornecido, usa 0 com rótulo
    wc_pct = 0.0
    wc_label = "ΔCG = 0 (sem capital de giro anterior)"
    wc_delta = c.get("_wc_delta")
    if wc_delta is not None:
        wc_pct = max(min(float(wc_delta) / receita, 0.5), -0.5)
        wc_label = "Δ(CG) do último exercício ÷ receita (limitado a ±50%)"
    kd_raw = kd if kd is not None else ((despesa_fin or 0.0) / db if db > 0 else 0.0)
    wacc, wdet = wacc_capm(market_cap=market_cap, divida_bruta=db, rf=rf, beta=beta, kd=kd_raw, tax=tax)
    if wacc is None:
        pre.update(wdet)
        pre["motivo"] = wdet.get("motivo", "WACC inválido")
        return {"bear": None, "base": None, "bull": None}, pre
    pre.update({
        "receita0": receita, "margem_ebit0": margem0, "da_pct": da_pct, "capex_pct": capex_pct,
        "wc_pct": wc_pct, "wc_label": wc_label, "tax": tax, "tax_label": tax_label,
        "g_base": g_base, "wacc_base": wacc, "wacc_detalhe": wdet, "kd_usado": wdet["kd"],
        "kd_label": "despesa financeira ÷ dívida bruta (limitado a 6–20%)" if kd is None else "Kd informado",
        "g_perp": g_perp, "divida_liquida": dl, "acoes": acoes,
    })
    cenarios = {
        "bear": ("Conservador", -0.02, -0.02, +0.01),
        "base": ("Base", 0.0, 0.0, 0.0),
        "bull": ("Otimista", +0.02, +0.02, -0.01),
    }
    out: dict[str, Any] = {}
    detalhes: dict[str, Any] = {}
    for key, (label, dg, dm, dw) in cenarios.items():
        g = g_base + dg
        w = wacc + dw
        val, det = _dcf_project(
            receita0=receita, margem_ebit0=margem0, da_pct=da_pct, capex_pct=capex_pct, wc_pct=wc_pct,
            tax=tax, g_receita=g, delta_margem_pp=dm, wacc=w, g_perp=g_perp, divida_liquida=dl, acoes=acoes, anos=anos,
        )
        out[key] = val
        detalhes[key] = {"label": label, "g_receita": g, "delta_margem_pp": dm, "wacc": w, **(det or {})}
    pre["detalhes"] = detalhes
    pre["cenarios_regra"] = "Conservador: crescimento −2 p.p., margem EBIT −2 p.p., WACC +1 p.p.; Otimista: +2/+2/−1."
    return out, pre


def reverse_dcf(
    c: dict[str, Any],
    *,
    market_cap: float,
    preco: float,
    acoes: float | None,
    rf: float,
    g_base: float,
    kd: float | None = None,
    g_perp: float = 0.035,
    beta: float = BETA_PADRAO,
    anos: int = 5,
) -> dict[str, Any]:
    """Reverse DCF: resolve por bisseção o g perpétuo (ou Δmargem EBIT) que iguala o valor ao preço.

    Faixa de g: [−10%, min(30%, WACC−1 p.p.)]. Se não houver sinal no intervalo: status='fora_de_faixa'.
    Δmargem: [−20 p.p., +30 p.p.] mantendo g_perp base.
    """
    det: dict[str, Any] = {"g_bounds": [-0.10, 0.30], "g_perp_base": g_perp, "anos": anos}
    out: dict[str, Any] = {"status": "na", "g_implicito": None, "margem_pp_necessaria": None, "detalhe": det}
    if c.get("tipo_plano") == "financeira":
        det["motivo"] = "não se aplica a financeiras (modelo primário: RIM)"
        return out
    receita = _safe(c.get("receita"))
    ebit = _safe(c.get("ebit"))
    da = _safe(c.get("da"))
    capex = _safe(c.get("capex"))
    dl = _safe(c.get("divida_liquida"))
    db = _safe(c.get("divida_bruta"))
    ac, pc = _safe(c.get("ativo_circ")), _safe(c.get("passivo_circ"))
    if any(v is None for v in (receita, ebit, da, capex, dl, db, ac, pc, acoes, preco)) or receita <= 0 or ebit <= 0 or da <= 0 or db < 0 or acoes <= 0 or preco <= 0:
        det["motivo"] = "inputs críticos ausentes ou não positivos"
        return out
    tax, _ = _taxa_efetiva(c)
    margem0 = ebit / receita
    da_pct, capex_pct = da / receita, abs(capex) / receita
    wc_delta = c.get("_wc_delta")
    wc_pct = max(min(float(wc_delta) / receita, 0.5), -0.5) if wc_delta is not None else 0.0
    kd_raw = kd if kd is not None else ((_safe(c.get("despesa_financeira")) or 0.0) / db if db > 0 else 0.0)
    wacc, wdet = wacc_capm(market_cap=market_cap, divida_bruta=db, rf=rf, beta=beta, kd=kd_raw, tax=tax)
    if wacc is None:
        det["motivo"] = wdet.get("motivo", "WACC inválido")
        return out
    det.update({"wacc": wacc, "wacc_detalhe": wdet, "tax": tax, "margem_ebit0": margem0,
                "da_pct": da_pct, "capex_pct": capex_pct, "wc_pct": wc_pct, "preco": preco})

    def value_g(g: float) -> float | None:
        v, _ = _dcf_project(receita0=receita, margem_ebit0=margem0, da_pct=da_pct, capex_pct=capex_pct, wc_pct=wc_pct,
                            tax=tax, g_receita=g_base, delta_margem_pp=0.0, wacc=wacc, g_perp=g,
                            divida_liquida=dl, acoes=acoes, anos=anos)
        return v

    g_low = -0.10
    g_high = min(0.30, wacc - 0.01)
    v_low, v_high = value_g(g_low), value_g(g_high)
    det["g_bounds_efetivos"] = [g_low, g_high]
    det["valor_g_low"] = v_low
    det["valor_g_high"] = v_high
    if v_low is None or v_high is None or (v_low - preco) * (v_high - preco) > 0:
        out["status"] = "fora_de_faixa"
        return out
    lo, hi = g_low, g_high
    for _ in range(80):
        mid = (lo + hi) / 2
        vm = value_g(mid)
        if vm is None:
            break
        if (vm - preco) * (value_g(lo) - preco) <= 0:
            hi = mid
        else:
            lo = mid
    g_imp = (lo + hi) / 2
    det["convergiu"] = True
    out["g_implicito"] = g_imp
    out["status"] = "ok"

    # Δmargem EBIT necessária (p.p.) mantendo g_perp base
    def value_m(delta: float) -> float | None:
        v, _ = _dcf_project(receita0=receita, margem_ebit0=margem0, da_pct=da_pct, capex_pct=capex_pct, wc_pct=wc_pct,
                            tax=tax, g_receita=g_base, delta_margem_pp=delta, wacc=wacc, g_perp=g_perp,
                            divida_liquida=dl, acoes=acoes, anos=anos)
        return v

    m_lo, m_hi = -0.20, 0.30
    v_lo, v_hi = value_m(m_lo), value_m(m_hi)
    if v_lo is not None and v_hi is not None and (v_lo - preco) * (v_hi - preco) <= 0:
        lo, hi = m_lo, m_hi
        for _ in range(80):
            mid = (lo + hi) / 2
            vm = value_m(mid)
            if vm is None:
                break
            if (vm - preco) * (value_m(lo) - preco) <= 0:
                hi = mid
            else:
                lo = mid
        out["margem_pp_necessaria"] = (lo + hi) / 2
    return out
