"""Job compute: indicadores fundamentalistas, valuation, técnica, volume profile, fluxo e alertas.

Lê apenas dados já persistidos (nunca acessa a internet). É idempotente: recalcula
snapshots e faz upsert por chave natural.
"""
from __future__ import annotations

import logging
import math
import os
import statistics
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any

import pandas as pd

from ..calc import valuation as V
from ..calc.alerts import evaluate_alert
from ..calc.corporate import recompute_adjusted
from ..calc.indicators import compute_indicators, mediana_percentil
from ..calc.quality import accruals, altman_z, beneish, is_financeira, piotroski
from ..calc.technical import compute_technical, dias_sem_negocio
from ..config import TZ
from ..db import connect, copy_upsert, etl_run, jdumps

log = logging.getLogger("bussola.compute")

IND_COLS = [
    "symbol", "dt_refer", "versao", "tipo_plano", "setor", "lpa", "vpa", "pl", "pvp", "dy", "payout", "roe",
    "roic", "roa", "margem_bruta", "margem_ebit", "margem_liquida", "ev_ebitda", "ev_ebit", "div_liquida_ebitda",
    "cobertura_juros", "liquidez_corrente", "f_score", "m_score", "z_score", "accruals", "market_cap", "receita",
    "lucro_liquido", "lucro_controlador", "ebit", "ebitda", "da", "fco", "capex", "fcl", "divida_bruta",
    "divida_liquida", "caixa", "patrimonio_liquido", "ativo_total", "acoes_total", "preco", "data_preco",
    "fonte_preco", "dividendos_jcp_pago", "dy_aproximado", "payout_status", "motivos", "qualidade_detalhe",
]
VAL_COLS = [
    "symbol", "date", "graham_number", "graham_revisado", "graham_premissas", "bazin_teto", "bazin_premissas",
    "rim_valor", "rim_premissas", "dcf_base", "dcf_bear", "dcf_bull", "dcf_premissas", "reverse_dcf", "multiplos_setor",
    "preco_ref", "graham_defensivos", "bazin_flags", "modelo_primario", "is_financeira",
]
TECH_COLS = [
    "symbol", "date", "sma20", "sma50", "sma200", "ema9", "ema21", "macd", "macd_signal", "macd_hist", "rsi14",
    "stoch_k", "stoch_d", "adx14", "di_plus", "di_minus", "atr14", "bb_upper", "bb_lower", "bb_width", "obv",
    "ad_line", "chaikin", "mfi14", "volume_rel", "volume_z", "amihud21", "drawdown", "cci20", "willr14", "roc12",
    "keltner_upper", "keltner_lower", "keltner_width", "donchian_upper", "donchian_lower", "obv_slope", "vol_avg20",
    "roll_spread", "dias_sem_negocio_63", "barras", "tech_meta",
]
INT_COLS = {"versao", "f_score", "acoes_total", "barras", "dias_sem_negocio_63"}
JSON_COLS = {"motivos", "qualidade_detalhe", "graham_premissas", "bazin_premissas", "rim_premissas", "dcf_premissas",
             "reverse_dcf", "multiplos_setor", "graham_defensivos", "bazin_flags", "tech_meta"}


def _clean(v: Any) -> Any:
    if isinstance(v, float):
        if not math.isfinite(v):
            return None
        return round(v, 10)
    return v


def _row_tuple(d: dict[str, Any], cols: list[str]) -> tuple:
    out = []
    for c in cols:
        v = d.get(c)
        if c in JSON_COLS:
            v = jdumps(v if v is not None else {})
        elif c in INT_COLS:
            v = None if v is None else int(v)
        elif isinstance(v, float):
            v = _clean(v)
        out.append(v)
    return tuple(out)


def _load_canonical(conn) -> dict[str, dict[int, dict[str, Any]]]:
    rows = conn.execute(
        "SELECT cnpj, dt_refer, versao, tipo_plano, dt_receb, receita, custo, lucro_bruto, ebit, da, ebitda, "
        "resultado_financeiro, despesa_financeira, ebt, ir_csll, lucro_liquido, lucro_controlador, ativo_total, "
        "ativo_circ, caixa, contas_receber, estoque, imobilizado, intangivel, divida_cp, divida_lp, divida_bruta, "
        "divida_liquida, passivo_circ, passivo_total, pl, pl_controlador, reservas_lucro, lucros_prejuizos, vga, "
        "acoes_total, fco, capex, fcl, dividendos_jcp_pago FROM fs_canonical ORDER BY cnpj, dt_refer, versao"
    ).fetchall()
    out: dict[str, dict[int, dict[str, Any]]] = defaultdict(dict)
    for r in rows:
        d = dict(r)
        for k, v in list(d.items()):
            if k not in ("cnpj", "dt_refer", "versao", "tipo_plano", "dt_receb") and v is not None:
                d[k] = float(v)
        out[d["cnpj"]][d["dt_refer"].year] = d  # ordenado por dt_refer/versao: maior versão prevalece
    return out


def _lpa_of(row: dict[str, Any] | None) -> float | None:
    if not row or row.get("lucro_controlador") is None or not row.get("acoes_total"):
        return None
    return float(row["lucro_controlador"]) / float(row["acoes_total"])


def _macro(conn) -> dict[str, Any]:
    rows = {r["code"]: r for r in conn.execute("SELECT code, value, date, source, meta FROM macro_snapshot")}
    rf_row = rows.get("ntnb_10a") or {}
    y_row = rows.get("ntnb_longa") or {}
    rf_val = rf_row.get("value")
    y_val = y_row.get("value")
    rf_fallback = rf_val is None
    y_fallback = y_val is None
    return {
        "rf_real_10a": float(rf_val) / 100.0 if rf_val is not None else V.Y_FALLBACK / 100.0,
        "rf_fonte": "NTN-B ~10 anos (Tesouro Transparente)" if not rf_fallback else "fallback 6,5% a.a. (Tesouro indisponível)",
        "rf_data": rf_row.get("date"),
        "rf_fallback": rf_fallback,
        "y_graham": float(y_val) / 100.0 if y_val is not None else V.Y_FALLBACK / 100.0,
        "y_fonte": "NTN-B longa (Tesouro Transparente)" if not y_fallback else "fallback 6,5% a.a. (Tesouro indisponível)",
        "y_data": y_row.get("date"),
        "y_fallback": y_fallback,
        "ntnb_10a_pct": float(rf_val) if rf_val is not None else None,
        "ntnb_longa_pct": float(y_val) if y_val is not None else None,
    }


def _security_stats(ind_rows: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    """Mediana e percentil por setor (mín. 3 empresas) para múltiplos e KPIs."""
    by_sector: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in ind_rows:
        s = r.get("setor")
        if s and s != "Não classificado":
            by_sector[s].append(r)
    metrics = ["P/L", "P/VP", "DY", "ROE", "EV/EBITDA", "Margem líquida", "P/FCL"]
    out: dict[str, dict[str, Any]] = {}
    for sector, rows in by_sector.items():
        def mval(r, m):
            if m == "P/FCL":
                fcl, mc = r.get("fcl"), r.get("market_cap")
                return (mc / fcl) if (fcl is not None and fcl > 0 and mc is not None) else None
            return {"P/L": r.get("pl"), "P/VP": r.get("pvp"), "DY": r.get("dy"), "ROE": r.get("roe"),
                    "EV/EBITDA": r.get("ev_ebitda"), "Margem líquida": r.get("margem_liquida")}[m]
        lists = {m: [mval(r, m) for r in rows if mval(r, m) is not None] for m in metrics}
        for r in rows:
            stats = {"setor": sector, "n_empresas_setor": len(rows)}
            for m in metrics:
                st = mediana_percentil(lists[m], mval(r, m), minimo=3)
                stats[m] = st
            out[r["symbol"]] = stats
    return out


def _valuation_for(
    *, ind: dict[str, Any], c: dict[str, Any], ymap: dict[int, dict[str, Any]], hist: list[dict[str, Any]],
    macro: dict[str, Any], stats: dict[str, Any] | None,
) -> dict[str, Any]:
    Y = c["dt_refer"].year
    prev = ymap.get(Y - 1)
    sym = ind["symbol"]
    dt = ind["data_preco"]
    preco = ind["preco"]
    fin = ind.get("tipo_plano") == "financeira"
    rf, y_g = macro["rf_real_10a"], macro["y_graham"]
    lpa, vpa = ind.get("lpa"), ind.get("vpa")

    # ------------------------- Graham -------------------------
    gn, gn_motivo = V.graham_number(lpa, vpa)
    gr, gr_motivo = V.graham_revisado(lpa, V.G_PADRAO, y_g * 100.0)
    cenarios_g = {}
    for g in (5.0, 10.0, 15.0):
        val, _ = V.graham_revisado(lpa, g, y_g * 100.0)
        cenarios_g[str(g)] = val
    graham_pre = {
        "lpa": lpa, "vpa": vpa, "formula_number": "√(22,5 × LPA × VPA)", "motivo_number": gn_motivo,
        "g_padrao_pct": V.G_PADRAO, "y_pct": y_g * 100.0, "y_fonte": macro["y_fonte"], "y_data": macro["y_data"].isoformat() if macro["y_data"] else None,
        "y_fallback": macro["y_fallback"], "formula_revisado": "LPA × (8,5 + 2g) × 4,4 ÷ Y",
        "cenarios_g": cenarios_g, "motivo_revisado": gr_motivo, "g_range": "0–15% a.a.",
    }

    # ------------------------- Histórico: DPA, payout, ROE -------------------------
    dpa_anos = []
    for y in range(Y - 4, Y + 1):
        r = ymap.get(y)
        dpa = None
        if r and r.get("dividendos_jcp_pago") is not None and r.get("acoes_total"):
            dpa = float(r["dividendos_jcp_pago"]) / float(r["acoes_total"])
        dpa_anos.append((y, dpa))
    dpa_vals = [v for _, v in dpa_anos]
    bz = V.bazin_media(dpa_anos)
    media_dpa = bz["media"]
    tetos = {f"{int(t)}": V.bazin_teto(media_dpa, t / 100.0) for t in V.TETO_BAZIN_OPCOES}
    ntnb_plus2 = None
    if macro["ntnb_10a_pct"] is not None:
        ntnb_plus2 = macro["ntnb_10a_pct"] + 2.0
        tetos["ntnb+2"] = V.bazin_teto(media_dpa, ntnb_plus2 / 100.0)
    else:
        tetos["ntnb+2"] = None
    bazin_teto = V.bazin_teto(media_dpa, V.BAZIN_YIELD_PADRAO / 100.0)
    flags = V.bazin_flags(payout=ind.get("payout"), lucro=ind.get("lucro_liquido"), fcl=ind.get("fcl"),
                          dividendos_pagos=ind.get("dividendos_jcp_pago"), dpa_media=media_dpa, dpa_5a=dpa_vals)
    dy_dec = ind.get("dy")
    tir = (media_dpa / preco) if (media_dpa is not None and preco) else None
    premio_ntnb = (dy_dec - macro["ntnb_10a_pct"] / 100.0) if (dy_dec is not None and macro["ntnb_10a_pct"] is not None) else None
    bazin_pre = {
        "formula": "média(DPA dos últimos 5 exercícios) ÷ yield_alvo",
        "media_dpa_5a": media_dpa, "anos_usados": bz["anos"], "dpa_por_ano": [{"ano": a, "dpa": v} for a, v in bz["valores"]],
        "yield_padrao_pct": V.BAZIN_YIELD_PADRAO, "tetos": tetos, "ntnb_10a_pct": macro["ntnb_10a_pct"],
        "ntnb_mais_2_pct": ntnb_plus2, "preco_ref": preco, "data_preco": dt.isoformat() if dt else None,
        "dy_12m": dy_dec, "dy_aproximado": ind.get("dy_aproximado"), "payout": ind.get("payout"),
        "tir_implicita_simples": tir, "premio_dy_vs_ntnb_pp": premio_ntnb, "flags": flags,
        "desconto_vs_teto_pct": ((bazin_teto - preco) / preco * 100.0) if (bazin_teto is not None and preco) else None,
    }
    # flags no formato {code: bool} para acesso rápido + detalhe
    bazin_flags_out = {f["code"]: f for f in flags}
    # compatibilidade: lista simples também é aceita pela UI
    bazin_flags_final = flags

    # ------------------------- RIM -------------------------
    roe_vals = []
    for y in range(Y - 4, Y + 1):
        ry, rp = ymap.get(y), ymap.get(y - 1)
        if ry and ry.get("lucro_liquido") is not None and ry.get("pl") is not None and ry["pl"] > 0:
            avg_pl = (ry["pl"] + rp["pl"]) / 2.0 if (rp and rp.get("pl") is not None) else ry["pl"]
            if avg_pl > 0:
                roe_vals.append(ry["lucro_liquido"] / avg_pl)
    roe_media = statistics.mean(roe_vals) if len(roe_vals) >= 3 else None
    payouts = []
    for y in range(Y - 2, Y + 1):
        ry = ymap.get(y)
        if ry and ry.get("lucro_liquido") is not None and ry["lucro_liquido"] > 0 and ry.get("dividendos_jcp_pago") is not None:
            payouts.append(ry["dividendos_jcp_pago"] / ry["lucro_liquido"])
    payout_ref = statistics.mean(payouts) if payouts else ind.get("payout")
    ke = V.capm(rf, V.BETA_PADRAO)
    rim_val, rim_det = V.rim_value(vpa, roe_media, ke, payout_ref)
    rim_pre = {
        **rim_det, "formula": "V0 = B0 + Σ (ROE_t − Ke)·B_{t−1}/(1+Ke)^t, t=1..10",
        "b0": vpa, "roe_media_5a": roe_media, "anos_roe": len(roe_vals), "payout_ref": payout_ref,
        "payout_anos": len(payouts), "ke": ke, "rf": rf, "rf_fonte": macro["rf_fonte"], "rf_data": macro["rf_data"].isoformat() if macro["rf_data"] else None,
        "beta": V.BETA_PADRAO, "erp_br": V.ERP_BR, "capm": "Ke = Rf + β × ERP_BR",
        "fade": "ROE_t decai linearmente de ROE0 (média 5a, limitada a 5–50%) até Ke em 10 anos",
        "motivo": rim_det.get("motivo") if rim_val is None else None,
        "projecao": [{k: (_clean(v) if isinstance(v, float) else v) for k, v in p.items()} for p in rim_det.get("projecao", [])],
    }
    rim_pre.pop("projecao", None) if rim_val is None else None

    # ------------------------- DCF FCFF / Reverse DCF -------------------------
    g_raw = None
    r_t, r_b = ymap.get(Y), ymap.get(Y - 5)
    if r_t and r_b and r_t.get("receita") and r_b.get("receita") and r_t["receita"] > 0 and r_b["receita"] > 0:
        g_raw = (r_t["receita"] / r_b["receita"]) ** (1 / 5) - 1
    g_base = min(max(g_raw, -0.10), 0.15) if g_raw is not None else 0.0
    wc_delta = None
    if prev and all(c.get(k) is not None for k in ("ativo_circ", "passivo_circ")) and all(prev.get(k) is not None for k in ("ativo_circ", "passivo_circ")):
        wc_delta = (c["ativo_circ"] - c["passivo_circ"]) - (prev["ativo_circ"] - prev["passivo_circ"])
    c_dcf = {**c, "_wc_delta": wc_delta}
    acoes = ind.get("acoes_total")
    cen, dcf_pre = V.dcf_cenarios(c_dcf, market_cap=ind["market_cap"] or 0.0, acoes=acoes, rf=rf, g_base=g_base,
                                  g_perp=0.035, beta=V.BETA_PADRAO, anos=5)
    dcf_pre.update({"g_base": g_base, "g_base_bruto": g_raw, "g_base_regra": "CAGR receita 5a limitado a −10%..+15%; 0% se sem histórico",
                    "wc_delta": wc_delta, "modelo": "FCFF = EBIT×(1−t) + D&A − ΔCG − Capex; projeção explícita de 5 anos"})
    rev = V.reverse_dcf(c_dcf, market_cap=ind["market_cap"] or 0.0, preco=preco or 0.0, acoes=acoes, rf=rf,
                        g_base=g_base, g_perp=0.035, beta=V.BETA_PADRAO, anos=5)

    # ------------------------- Defensivos de Graham -------------------------
    lucros_10a = []
    for y in range(Y - 9, Y + 1):
        ry = ymap.get(y)
        lucros_10a.append(ry.get("lucro_liquido") if ry else None)
    lpa_3 = _lpa_of(ymap.get(Y - 3))
    lpa_10 = _lpa_of(ymap.get(Y - 9))
    gdef = V.graham_defensivos(
        market_cap=ind.get("market_cap"), receita=c.get("receita"), ativo_circ=c.get("ativo_circ"),
        passivo_circ=c.get("passivo_circ"), divida_lp=c.get("divida_lp"), lucros_10a=lucros_10a,
        lpa_atual=lpa, lpa_3a=lpa_3, lpa_10a=lpa_10, pl=ind.get("pl"), pvp=ind.get("pvp"), n_anos_10=10,
    )

    multiplos = None
    if stats:
        multiplos = dict(stats)
    return {
        "symbol": sym, "date": dt, "graham_number": gn, "graham_revisado": gr, "graham_premissas": graham_pre,
        "bazin_teto": bazin_teto, "bazin_premissas": bazin_pre, "rim_valor": rim_val, "rim_premissas": rim_pre,
        "dcf_base": cen.get("base"), "dcf_bear": cen.get("bear"), "dcf_bull": cen.get("bull"),
        "dcf_premissas": dcf_pre, "reverse_dcf": rev, "multiplos_setor": multiplos, "preco_ref": preco,
        "graham_defensivos": gdef, "bazin_flags": bazin_flags_final,
        "modelo_primario": "RIM" if fin else "DCF FCFF", "is_financeira": fin,
    }


def _compute_indicators_and_valuation(conn) -> tuple[list[dict], list[dict], dict[str, Any]]:
    macro = _macro(conn)
    canonical = _load_canonical(conn)
    brapi_by_sym: dict[str, list[tuple[date, float]]] = defaultdict(list)
    for a in conn.execute("SELECT symbol, ex_date, value_per_share FROM corporate_actions WHERE source='brapi' AND value_per_share IS NOT NULL AND ex_date IS NOT NULL"):
        brapi_by_sym[a["symbol"]].append((a["ex_date"], float(a["value_per_share"])))

    tickers = conn.execute(
        """
        SELECT t.symbol, t.company_cnpj, COALESCE(sm.sector, 'Não classificado') AS setor, q.close AS preco, q.date AS data_preco
        FROM tickers t
        JOIN LATERAL (SELECT q.close, q.date FROM quotes q WHERE q.symbol = t.symbol ORDER BY q.date DESC LIMIT 1) q ON true
        LEFT JOIN LATERAL (
          SELECT sector FROM sector_members s WHERE s.symbol = t.symbol
          ORDER BY (s.sector IN ('FIIs','ETFs')) ASC, s.sector LIMIT 1
        ) sm ON true
        WHERE t.company_cnpj IS NOT NULL AND t.ativo
        ORDER BY t.symbol
        """
    ).fetchall()

    ind_rows: list[dict[str, Any]] = []
    # primeiro passo: indicadores + qualidade
    for t in tickers:
        cnpj = t["company_cnpj"]
        ymap = canonical.get(cnpj)
        if not ymap:
            continue
        Y = max(ymap)
        c = ymap[Y]
        prev = ymap.get(Y - 1)
        sym = t["symbol"]
        eventos = brapi_by_sym.get(sym)
        ind = compute_indicators(c, prev, price=float(t["preco"]) if t["preco"] is not None else None,
                                 price_date=t["data_preco"], dividendos_eventos=eventos,
                                 eventos_confiaveis=bool(eventos), setor=t["setor"])
        ind["symbol"] = sym
        ind["dt_refer"] = c["dt_refer"]
        ind["versao"] = c["versao"]
        # qualidade
        fs, fs_det = piotroski(c, prev)
        ms, ms_det = beneish(c, prev)
        zs, zs_det = altman_z(c, ind.get("market_cap"))
        acc, acc_mot = accruals(c, prev)
        ind.update(f_score=fs, m_score=ms, z_score=zs, accruals=acc,
                   qualidade_detalhe={"f_score": fs_det, "m_score": ms_det, "z_score": zs_det,
                                      "accruals": {"valor": acc, "motivo": acc_mot}})
        ind_rows.append(ind)

    stats = _security_stats(ind_rows)
    val_rows: list[dict[str, Any]] = []
    for ind in ind_rows:
        sym = ind["symbol"]
        t = next(x for x in tickers if x["symbol"] == sym)
        ymap = canonical[t["company_cnpj"]]
        Y = max(ymap)
        c = ymap[Y]
        if ind.get("data_preco") is None:
            continue
        try:
            vr = _valuation_for(ind=ind, c=c, ymap=ymap, hist=[], macro=macro, stats=stats.get(sym))
            val_rows.append(vr)
        except Exception as exc:  # noqa: BLE001
            log.exception("valuation falhou para %s: %s", sym, exc)
            val_rows.append({
                "symbol": sym, "date": ind["data_preco"], "graham_number": None, "graham_revisado": None,
                "graham_premissas": {"erro": str(exc)}, "bazin_teto": None, "bazin_premissas": {"erro": str(exc)},
                "rim_valor": None, "rim_premissas": {"erro": str(exc)}, "dcf_base": None, "dcf_bear": None,
                "dcf_bull": None, "dcf_premissas": {"erro": str(exc)}, "reverse_dcf": {"erro": str(exc)},
                "multiplos_setor": stats.get(sym), "preco_ref": ind.get("preco"), "graham_defensivos": {},
                "bazin_flags": [], "modelo_primario": "RIM" if ind.get("tipo_plano") == "financeira" else "DCF FCFF",
                "is_financeira": ind.get("tipo_plano") == "financeira",
            })
    return ind_rows, val_rows, macro


def _compute_technical(conn) -> tuple[int, int]:
    max_date = conn.execute("SELECT max(date) AS d FROM quotes").fetchone()["d"]
    if not max_date:
        return 0, 0
    market_dates = [r["date"] for r in conn.execute("SELECT DISTINCT date FROM quotes ORDER BY date")]
    symbols = conn.execute(
        "SELECT t.symbol, max(q.date) AS ultima FROM tickers t JOIN quotes q ON q.symbol=t.symbol "
        "WHERE t.ativo GROUP BY t.symbol HAVING max(q.date) >= %s ORDER BY t.symbol",
        (max_date - timedelta(days=45),),
    ).fetchall()
    n_ok = 0
    n_bins = 0
    lev_buf: list[tuple] = []
    prof_buf: list[tuple] = []
    tech_buf: list[dict[str, Any]] = []
    # limpa snapshots técnicos antigos dos símbolos que serão recalculados
    syms = [s["symbol"] for s in symbols]
    conn.execute("DELETE FROM indicators_tech WHERE symbol = ANY(%s)", (syms,))
    conn.execute("DELETE FROM tech_levels WHERE symbol = ANY(%s)", (syms,))
    conn.execute("DELETE FROM tech_volume_profile WHERE symbol = ANY(%s)", (syms,))
    conn.commit()
    for s in symbols:
        sym = s["symbol"]
        rows = conn.execute(
            "SELECT date, open, high, low, close, close_adj, volume, volume_fin FROM quotes WHERE symbol=%s ORDER BY date", (sym,)
        ).fetchall()
        if len(rows) < 60:
            continue
        df = pd.DataFrame(rows)
        df["open"] = pd.to_numeric(df["open"], errors="coerce").astype(float)
        df["high"] = pd.to_numeric(df["high"], errors="coerce").astype(float)
        df["low"] = pd.to_numeric(df["low"], errors="coerce").astype(float)
        df["close"] = pd.to_numeric(df["close"], errors="coerce").astype(float)
        df["close_adj"] = pd.to_numeric(df["close_adj"], errors="coerce").astype(float)
        df["volume"] = pd.to_numeric(df["volume"], errors="coerce").fillna(0.0).astype(float)
        df["volume_fin"] = pd.to_numeric(df["volume_fin"], errors="coerce").fillna(0.0).astype(float)
        df = df.dropna(subset=["open", "high", "low", "close", "close_adj"]).reset_index(drop=True)
        if len(df) < 60:
            continue
        factor = (df["close_adj"] / df["close"].replace(0.0, float("nan"))).fillna(1.0)
        df["open"] = df["open"] * factor
        df["high"] = df["high"] * factor
        df["low"] = df["low"] * factor
        df["close"] = df["close_adj"]
        res = compute_technical(df, min_bars=60)
        tech = dict(res["tech"])
        date_last = df["date"].iloc[-1]
        if isinstance(date_last, str):
            date_last = date.fromisoformat(date_last)
        elif hasattr(date_last, "date"):
            date_last = date_last.date()
        # dias sem negócio em 63 sessões de mercado
        ativo_dates = set(df["date"]) if not isinstance(df["date"].iloc[-1], str) else set(pd.to_datetime(df["date"]).dt.date)
        ativo_dates = set(pd.to_datetime(df["date"]).dt.date)
        tech["dias_sem_negocio_63"] = dias_sem_negocio(ativo_dates, market_dates, date_last, 63)
        tech["symbol"] = sym
        tech["date"] = date_last
        tech_buf.append(tech)
        n_ok += 1
        for lv in res["levels"]:
            lev_buf.append((sym, date_last, lv["kind"], lv["price"], lv["strength"]))
        for b in res["profile"].get("bins", []):
            prof_buf.append((sym, date_last, b["bin_low"], b["bin_high"], b["volume"], b["is_poc"], b["is_hvn"], b["is_lvn"]))
            n_bins += 1
        if len(tech_buf) >= 100:
            copy_upsert(conn, "indicators_tech", TECH_COLS, [_row_tuple(r, TECH_COLS) for r in tech_buf], ["symbol", "date"])
            conn.commit()
            tech_buf.clear()
        if len(lev_buf) >= 5000:
            with conn.cursor() as cur:
                cur.executemany("INSERT INTO tech_levels (symbol, date, kind, price, strength) VALUES (%s,%s,%s,%s,%s) ON CONFLICT (symbol,date,kind,price) DO UPDATE SET strength=EXCLUDED.strength", lev_buf)
            conn.commit(); lev_buf.clear()
        if len(prof_buf) >= 20000:
            with conn.cursor() as cur:
                cur.executemany("INSERT INTO tech_volume_profile (symbol, date, bin_low, bin_high, volume, is_poc, is_hvn, is_lvn) VALUES (%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (symbol,date,bin_low) DO UPDATE SET bin_high=EXCLUDED.bin_high, volume=EXCLUDED.volume, is_poc=EXCLUDED.is_poc, is_hvn=EXCLUDED.is_hvn, is_lvn=EXCLUDED.is_lvn", prof_buf)
            conn.commit(); prof_buf.clear()
    if tech_buf:
        copy_upsert(conn, "indicators_tech", TECH_COLS, [_row_tuple(r, TECH_COLS) for r in tech_buf], ["symbol", "date"])
    if lev_buf:
        with conn.cursor() as cur:
            cur.executemany("INSERT INTO tech_levels (symbol, date, kind, price, strength) VALUES (%s,%s,%s,%s,%s) ON CONFLICT (symbol,date,kind,price) DO UPDATE SET strength=EXCLUDED.strength", lev_buf)
    if prof_buf:
        with conn.cursor() as cur:
            cur.executemany("INSERT INTO tech_volume_profile (symbol, date, bin_low, bin_high, volume, is_poc, is_hvn, is_lvn) VALUES (%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (symbol,date,bin_low) DO UPDATE SET bin_high=EXCLUDED.bin_high, volume=EXCLUDED.volume, is_poc=EXCLUDED.is_poc, is_hvn=EXCLUDED.is_hvn, is_lvn=EXCLUDED.is_lvn", prof_buf)
    conn.commit()
    return n_ok, n_bins


def _evaluate_alerts(conn) -> int:
    alerts = conn.execute("SELECT id, symbol, kind, params, active FROM alerts WHERE active").fetchall()
    if not alerts:
        return 0
    today = datetime.now(TZ).date()
    closes = {r["symbol"]: float(r["close"]) for r in conn.execute(
        "SELECT DISTINCT ON (symbol) symbol, close FROM quotes ORDER BY symbol, date DESC")}
    dy = {r["symbol"]: float(r["dy"]) for r in conn.execute(
        "SELECT DISTINCT ON (symbol) symbol, dy FROM indicators_fundamentais WHERE dy IS NOT NULL ORDER BY symbol, dt_refer DESC, versao DESC")}
    tetos = {r["symbol"]: (float(r["bazin_teto"]) if r["bazin_teto"] is not None else None) for r in conn.execute(
        "SELECT DISTINCT ON (symbol) symbol, bazin_teto FROM valuation ORDER BY symbol, date DESC")}
    recentes = {r["symbol"] for r in conn.execute(
        "SELECT DISTINCT symbol FROM corporate_actions WHERE ex_date >= %s AND ex_date <= %s",
        (today - timedelta(days=7), today + timedelta(days=60)))}
    triggered = 0
    for a in alerts:
        res = evaluate_alert(a["kind"], a["params"] or {}, {"close": closes.get(a["symbol"]), "bazin_teto": tetos.get(a["symbol"]),
                                                             "dy": dy.get(a["symbol"]), "provento_recente": a["symbol"] in recentes, "data": today})
        if res["triggered"]:
            triggered += 1
        conn.execute(
            "UPDATE alerts SET triggered=%s, last_value=%s, last_message=%s, last_triggered_at = CASE WHEN %s THEN now() ELSE last_triggered_at END WHERE id=%s",
            (res["triggered"], res["value"], res["message"], res["triggered"], a["id"]),
        )
    conn.commit()
    return triggered


def run() -> int:
    with etl_run("compute") as run:
        with connect() as conn:
            adjusted = recompute_adjusted(conn)
            ind_rows, val_rows, macro = _compute_indicators_and_valuation(conn)
            # persiste indicadores
            ind_tuples = [_row_tuple(r, IND_COLS) for r in ind_rows]
            for i in range(0, len(ind_tuples), 200):
                copy_upsert(conn, "indicators_fundamentais", IND_COLS, ind_tuples[i:i + 200],
                            ["symbol", "dt_refer", "versao"])
            conn.commit()
            log.info("indicadores fundamentalistas: %s linhas", len(ind_rows))
            # persiste valuation
            val_tuples = [_row_tuple(r, VAL_COLS) for r in val_rows]
            for i in range(0, len(val_tuples), 100):
                copy_upsert(conn, "valuation", VAL_COLS, val_tuples[i:i + 100], ["symbol", "date"])
            conn.commit()
            log.info("valuation: %s linhas", len(val_rows))
            run.add(len(ind_rows) + len(val_rows))
            run.meta.update({"indicadores": len(ind_rows), "valuation": len(val_rows), "precos_ajustados": adjusted,
                             "macro_usada": {k: (v.isoformat() if isinstance(v, date) else v) for k, v in macro.items() if k in ("rf_fonte", "y_fonte", "rf_data", "y_data", "ntnb_10a_pct", "ntnb_longa_pct")}})
            if os.environ.get("BUSSOLA_SKIP_TECH") == "1":
                n_tech, n_bins = 0, 0
                run.meta["tecnica"] = "ignorada (BUSSOLA_SKIP_TECH=1)"
            else:
                n_tech, n_bins = _compute_technical(conn)
                log.info("técnica: %s ativos, %s bins de volume", n_tech, n_bins)
                run.add(n_tech)
                run.meta.update({"tecnicos": n_tech, "volume_profile_bins": n_bins})
            n_alerts = _evaluate_alerts(conn)
            run.meta["alertas_disparados"] = n_alerts
            run.add(n_alerts)
            log.info("alertas disparados: %s", n_alerts)
    return 0
