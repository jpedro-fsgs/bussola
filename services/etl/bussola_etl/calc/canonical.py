"""Mapeamento canônico das demonstrações consolidadas da CVM (DFP/ITR).

Entrada: lançamentos de fs_raw (já em reais, apenas consolidado/ÚLTIMO) e a
quantidade de ações. Saída: um registro fs_canonical. Planos suportados:
  - 'geral'      : companhias não financeiras (plano usual CVM)
  - 'financeira' : bancos/seguros (plano próprio; sem EBIT/EBITDA/margens)
"""
from __future__ import annotations

import re
from typing import Any

RE_DEPREC = re.compile(r"deprecia", re.I)
RE_CAPEX = re.compile(
    r"^(?:(?:aquisi[çc][ãa]o|aquisi[çc][õo]es|adi[çc][ãa]o|adi[çc][õo]es|compra)\b.*(?:imobilizado|intang[íi]vel)|(?:imobilizado|intang[íi]vel)$)",
    re.I,
)
# pagamentos de dividendos/JCP: "Dividendos pagos...", "Pagamento de Dividendos", "Pgto de Dividendos/JCP", "Dividendos/JCP Pagos..."
RE_DIV_PAGO = re.compile(
    r"^(?:pagamento|pgto).*(?:dividendo|juros\s+sobre\s+capital|\bjcp\b)|(?:dividendo|juros\s+sobre\s+capital|\bjcp\b).*(?:pagos?|pagas?|pgto|pagamento)",
    re.I,
)
RE_DESP_FIN = re.compile(r"^despesas?\s+financeiras?", re.I)
RE_VGA = re.compile(r"^(despesas?\s+(com\s+vendas|gerais\s+e\s+administrativas|administrativas|comerciais)|vendas,\s*gerais\s+e\s+administrativas)", re.I)
RE_CAIXA = re.compile(r"^caixa\s+e\s+equivalentes", re.I)
RE_DEB = re.compile(r"deb[êe]ntures", re.I)
RE_RESERVAS = re.compile(r"^reservas?\s+de\s+lucros?", re.I)
RE_LUCROS_ACUM = re.compile(r"^lucros?\s*(/|ou|e)?\s*preju[íi]zos?\s+acumulados?", re.I)
RE_IMOB = re.compile(r"imobilizado", re.I)
RE_INTANG = re.compile(r"intang[íi]vel", re.I)


def _key(demo: str, cd: str) -> tuple[str, str]:
    return (demo, (cd or "").strip())


def val(rows: dict[tuple[str, str], float], demo: str, cd: str) -> float | None:
    v = rows.get(_key(demo, cd))
    return None if v is None else float(v)


def _ds(rows: dict[tuple[str, str], float], ds: dict[tuple[str, str], str], demo: str, cd: str) -> str:
    return ds.get(_key(demo, cd), "") or ""


def _sum_matching(
    rows: dict[tuple[str, str], float],
    ds: dict[tuple[str, str], str],
    demo: str,
    pattern: re.Pattern[str],
    *,
    abs_value: bool = True,
    exclude: re.Pattern[str] | None = None,
    min_depth: int | None = None,
    max_depth: int | None = None,
    prefixes: tuple[str, ...] = (),
) -> float | None:
    """Soma linhas de uma demonstração cujo DS_CONTA casa com o padrão.

    Se `prefixes` for informado, considera apenas contas que começam por um deles.
    """
    found = False
    total = 0.0
    for (d, cd), v in rows.items():
        if d != demo or v is None:
            continue
        if prefixes and not cd.startswith(prefixes):
            continue
        text = _ds(rows, ds, demo, cd)
        if not pattern.search(text):
            continue
        if exclude and exclude.search(text):
            continue
        depth = cd.count(".")
        if min_depth is not None and depth < min_depth:
            continue
        if max_depth is not None and depth > max_depth:
            continue
        found = True
        total += abs(v) if abs_value else v
    return total if found else None


def _top_match(rows, ds, demo, pattern, prefixes=()) -> float | None:
    """Valor da linha de menor profundidade cujo DS_CONTA casa (evita somar pai e filho)."""
    candidates = []
    for (d, cd), v in rows.items():
        if d != demo or v is None:
            continue
        if prefixes and not cd.startswith(prefixes):
            continue
        if pattern.search(_ds(rows, ds, demo, cd)):
            candidates.append((cd.count("."), cd, v))
    if not candidates:
        return None
    min_depth = min(c[0] for c in candidates)
    chosen = [c for c in candidates if c[0] == min_depth]
    # se houver mais de uma linha no mesmo nível, soma (ex.: caixa em duas classes)
    return float(sum(c[2] for c in chosen))


def detect_plano(rows: dict[tuple[str, str], float], ds: dict[tuple[str, str], str]) -> str:
    """Diferencia banco/seguro do plano geral pelas contas do DRE/BPP."""
    ds301 = _ds(rows, ds, "DRE", "3.01").lower()
    ds303 = _ds(rows, ds, "DRE", "3.03").lower()
    ds305 = _ds(rows, ds, "DRE", "3.05").lower()
    if "intermedia" in ds301 or "intermedia" in ds303:
        return "financeira"
    if "antes dos tributos sobre o lucro" in ds305 and "resultado financeiro" in ds305:
        return "financeira"
    if val(rows, "BPP", "2.03") is None and val(rows, "BPP", "2.07") is not None:
        return "financeira"
    return "geral"


def _dividendos_pagos(rows, ds) -> float | None:
    return _sum_matching(rows, ds, "DFC_MI", RE_DIV_PAGO, prefixes=("6.03",),
                         exclude=re.compile(r"receb|aquisi[çc][ãa]o|recompra|tesouraria", re.I))


def build_canonical(
    raw_rows: list[dict[str, Any]],
    shares_row: dict[str, Any] | None,
    *,
    dt_receb=None,
) -> dict[str, Any]:
    """Monta o registro canônico a partir das linhas de fs_raw de um (cnpj, dt, versão)."""
    rows: dict[tuple[str, str], float] = {}
    ds: dict[tuple[str, str], str] = {}
    for r in raw_rows:
        demo = r["demonstracao"] if isinstance(r, dict) else r[4]
        cd = r["cd_conta"] if isinstance(r, dict) else r[6]
        v = r["vl"] if isinstance(r, dict) else r[8]
        texto = (r.get("ds_conta") if isinstance(r, dict) else r[7]) or ""
        if v is None:
            continue
        rows[_key(demo, cd)] = float(v)
        ds[_key(demo, cd)] = texto

    tipo = detect_plano(rows, ds)
    out: dict[str, Any] = {"tipo_plano": tipo, "dt_receb": dt_receb}

    ativo_total = val(rows, "BPA", "1")
    out["ativo_total"] = ativo_total
    passivo_total = val(rows, "BPP", "2")
    out["passivo_total"] = passivo_total if passivo_total is not None else ativo_total

    # ---------------------------- DRE ----------------------------
    lucro = val(rows, "DRE", "3.11")
    # 3.11 pode não existir em algumas DREs antigas; tenta 3.09 (operações continuadas)
    if lucro is None:
        lucro = val(rows, "DRE", "3.09")
    lucro_ctrl = val(rows, "DRE", "3.11.01")
    if lucro_ctrl is None:
        lucro_ctrl = lucro
    out["lucro_liquido"] = lucro
    out["lucro_controlador"] = lucro_ctrl

    if tipo == "financeira":
        # Plano bancário: 3.01 receitas de intermediação; 3.02 despesas; 3.05 EBT; 3.06 IR/CSLL
        out["receita"] = None
        out["custo"] = None
        out["lucro_bruto"] = None
        out["ebit"] = None
        out["da"] = None
        out["ebitda"] = None
        out["resultado_financeiro"] = None
        out["despesa_financeira"] = None
        out["ebt"] = val(rows, "DRE", "3.05")
        out["ir_csll"] = val(rows, "DRE", "3.06")
        out["vga"] = None
    else:
        receita = val(rows, "DRE", "3.01")
        custo = val(rows, "DRE", "3.02")
        lucro_bruto = val(rows, "DRE", "3.03")
        ebit = val(rows, "DRE", "3.05")
        res_fin = val(rows, "DRE", "3.06")
        ebt = val(rows, "DRE", "3.07")
        ir = val(rows, "DRE", "3.08")
        da = _sum_matching(rows, ds, "DFC_MI", RE_DEPREC, abs_value=True)
        if da is None:
            da = _sum_matching(rows, ds, "DVA", RE_DEPREC, abs_value=True)
        despesa_fin = _sum_matching(rows, ds, "DRE", RE_DESP_FIN, abs_value=True, prefixes=("3.06",))
        vga = _sum_matching(rows, ds, "DRE", RE_VGA, abs_value=True, prefixes=("3.04",))
        out.update(
            receita=receita, custo=custo, lucro_bruto=lucro_bruto, ebit=ebit,
            da=da, ebitda=(ebit + da) if (ebit is not None and da is not None) else None,
            resultado_financeiro=res_fin, despesa_financeira=despesa_fin, ebt=ebt,
            ir_csll=ir, vga=vga,
        )
        # valores de resultado absurdos (> 2× ativo total) são anulados e registrados
        if ativo_total and ativo_total > 0:
            for campo in ("receita", "custo", "lucro_bruto", "ebit", "resultado_financeiro", "ebt", "ir_csll", "lucro_liquido", "lucro_controlador"):
                v = out.get(campo)
                if v is not None and abs(v) > 2 * ativo_total:
                    out[campo] = None
                    out.setdefault("_avisos", []).append(f"{campo} > 2x ativo total (quarentena lógica)")

    # ---------------------------- BPA ----------------------------
    caixa = _top_match(rows, ds, "BPA", RE_CAIXA)
    if caixa is None:
        caixa = val(rows, "BPA", "1.01.01") or val(rows, "BPA", "1.01")
    if tipo == "financeira":
        out.update(
            ativo_circ=None, contas_receber=None, estoque=None,
            imobilizado=_top_match(rows, ds, "BPA", RE_IMOB),
            intangivel=_top_match(rows, ds, "BPA", RE_INTANG),
            caixa=caixa,
        )
    else:
        imob = val(rows, "BPA", "1.02.03")
        if imob is None:
            imob = _top_match(rows, ds, "BPA", RE_IMOB)
        intang = val(rows, "BPA", "1.02.04")
        if intang is None:
            intang = _top_match(rows, ds, "BPA", RE_INTANG)
        out.update(
            ativo_circ=val(rows, "BPA", "1.01"),
            contas_receber=val(rows, "BPA", "1.01.03"),
            estoque=val(rows, "BPA", "1.01.04"),
            imobilizado=imob,
            intangivel=intang,
            caixa=caixa,
        )

    # ---------------------------- BPP ----------------------------
    deb_extra_cp = 0.0
    deb_extra_lp = 0.0
    any_extra = False
    if tipo == "geral":
        for (d, cd), v in rows.items():
            if d != "BPP" or v is None:
                continue
            if not RE_DEB.search(_ds(rows, ds, "BPP", cd)):
                continue
            # Debêntures dentro de 2.01.04/2.02.01 já estão contempladas no saldo do pai.
            if cd.startswith("2.01.04") or cd.startswith("2.02.01"):
                continue
            if cd.count(".") > 2 and not cd.startswith("2.01.") and not cd.startswith("2.02."):
                continue
            if cd.startswith("2.01"):
                deb_extra_cp += v
                any_extra = True
            elif cd.startswith("2.02"):
                deb_extra_lp += v
                any_extra = True
    div_cp = val(rows, "BPP", "2.01.04")
    div_lp = val(rows, "BPP", "2.02.01")
    if tipo == "financeira":
        divida_bruta = None
        divida_cp = None
        divida_lp = None
        divida_liquida = None
    else:
        divida_cp = (div_cp or 0.0) + deb_extra_cp if (div_cp is not None or any_extra) else None
        divida_lp = (div_lp or 0.0) + deb_extra_lp if (div_lp is not None or any_extra) else None
        if divida_cp is None and divida_lp is None:
            divida_bruta = None
            divida_liquida = None
            divida_cp = None
            divida_lp = None
        else:
            divida_cp = divida_cp or 0.0
            divida_lp = divida_lp or 0.0
            divida_bruta = divida_cp + divida_lp
            divida_liquida = divida_bruta - (caixa or 0.0)

    pl = None
    if tipo != "financeira":
        cand = val(rows, "BPP", "2.03")
        txt = _ds(rows, ds, "BPP", "2.03").lower()
        if cand is not None and "patrim" in txt and "l" in txt:
            pl = cand
    if pl is None:
        # planos financeiros variam (ex.: ITUB4 usa 2.08 para o PL consolidado; 2.03 pode ser provisão)
        pl = _top_match(rows, ds, "BPP", re.compile(r"^patrim[ôo]nio\s+l[íi]quido\s+consolidado", re.I))
    if pl is None:
        pl = _top_match(rows, ds, "BPP", re.compile(r"^patrim[ôo]nio\s+l[íi]quido", re.I))
    nci = _top_match(rows, ds, "BPP", re.compile(r"(participa[çc][ãa]o.*n[ãa]o\s+controladores|atribu[íi]do\s+aos\s+n[ãa]o\s+controladores)", re.I))
    if pl is None:
        pl_ctrl = None
    else:
        pl_ctrl = pl - (nci or 0.0)
    if pl is None and tipo == "geral":
        pl_ctrl = val(rows, "BPP", "2.03.09")
    if tipo == "financeira":
        passivo_circ = None
    else:
        passivo_circ = val(rows, "BPP", "2.01")
    reservas = _top_match(rows, ds, "BPP", RE_RESERVAS)
    lucros_acum = _top_match(rows, ds, "BPP", RE_LUCROS_ACUM)

    out.update(
        pl=pl, pl_controlador=pl_ctrl, passivo_circ=passivo_circ,
        divida_cp=divida_cp, divida_lp=divida_lp, divida_bruta=divida_bruta,
        divida_liquida=divida_liquida, reservas_lucro=reservas, lucros_prejuizos=lucros_acum,
    )

    # ---------------------------- DFC ----------------------------
    fco = val(rows, "DFC_MI", "6.01")
    if fco is None:
        fco = val(rows, "DFC_MD", "6.01")
    capex = _sum_matching(rows, ds, "DFC_MI", RE_CAPEX, abs_value=True, prefixes=("6.02",))
    fcl = (fco - (capex or 0.0)) if fco is not None and capex is not None else None
    div_pago = _dividendos_pagos(rows, ds)
    out.update(fco=fco, capex=capex, fcl=fcl, dividendos_jcp_pago=div_pago)

    acoes = None
    if shares_row:
        total = shares_row.get("total_qty") or 0
        tes = shares_row.get("tesouraria_qty") or 0
        if total:
            qty = int(total - tes) if total > tes else int(total)
            # Algumas companhias (ex.: VALE3, ITUB4) informam a composição em milhares de ações.
            # Sinal objetivo: VPA ou |LPA| por ação resultaria absurdo (R$ milhares por ação).
            vpa_naive = (pl_ctrl / qty) if (pl_ctrl is not None and qty > 0) else None
            lpa_naive = (lucro_ctrl / qty) if (lucro_ctrl is not None and qty > 0) else None
            if (vpa_naive is not None and vpa_naive > 5000) or (lpa_naive is not None and abs(lpa_naive) > 500):
                qty *= 1000
                out["_acoes_escala"] = "milhares normalizados ×1000"
            acoes = qty
    out["acoes_total"] = acoes
    return out
