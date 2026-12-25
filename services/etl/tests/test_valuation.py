import math

import pytest

from bussola_etl.calc import valuation as V


def test_graham_number_formula():
    lpa, vpa = 8.54, 32.26
    val, motivo = V.graham_number(lpa, vpa)
    assert motivo is None
    assert val == pytest.approx(math.sqrt(22.5 * lpa * vpa))
    # não é sqrt(22.5) * LPA * VPA nem média
    assert val == pytest.approx(78.73, abs=0.05)


def test_graham_number_negativos_viram_na_com_motivo():
    assert V.graham_number(-1, 10) == (None, "LPA ≤ 0 (prejuízo)")
    assert V.graham_number(2, 0) == (None, "VPA ≤ 0 (patrimônio líquido negativo)")
    assert V.graham_number(None, 10)[0] is None


def test_graham_revisado_formula():
    val, motivo = V.graham_revisado(8.54, g_pct=10.0, y_pct=7.28)
    assert motivo is None
    assert val == pytest.approx(8.54 * (8.5 + 2 * 10.0) * 4.4 / 7.28)
    # g fora da faixa
    assert V.graham_revisado(8.54, 16.0, 7.28)[0] is None


def test_bazin_teto_e_divisao_por_yield():
    media = 7.88376697098588
    assert V.bazin_teto(media, 0.06) == pytest.approx(media / 0.06)
    assert V.bazin_teto(media, 0.06) != pytest.approx(media * 0.06)
    med = V.bazin_media([(2020, 1.0), (2021, 2.0), (2022, 3.0), (2023, 4.0), (2024, 5.0), (2025, 99.0)])
    # últimos 5 exercícios: 2021..2025
    assert med["media"] == pytest.approx((2 + 3 + 4 + 5 + 99) / 5)
    assert med["anos"] == 5


def test_bazin_flags():
    flags = V.bazin_flags(payout=1.2, lucro=100, fcl=50, dividendos_pagos=80, dpa_media=20, dpa_5a=[1, 2, 1, 2, 20])
    codes = {f["code"]: f["active"] for f in flags}
    assert codes["payout_gt_100"] is True
    assert codes["lucro_negativo"] is False
    assert codes["fcl_menor_dividendos"] is True
    assert codes["dividendo_atipico"] is True
    assert codes["menos_5_anos"] is False
    flags2 = V.bazin_flags(payout=0.5, lucro=-10, fcl=None, dividendos_pagos=None, dpa_media=1, dpa_5a=[1, 1])
    codes2 = {f["code"]: f["active"] for f in flags2}
    assert codes2["lucro_negativo"] is True
    assert codes2["menos_5_anos"] is True


def test_rim_quando_roe_igual_ke_valor_e_b0():
    val, det = V.rim_value(100.0, 0.10, 0.10, 0.5)
    assert val == pytest.approx(100.0)
    assert det["vp_residual"] == pytest.approx(0.0, abs=1e-9)


def test_rim_formula_manual_primeiro_ano():
    # B0=100, ROE0=20%, Ke=10%, payout=0 => ROE constante? fade linear até Ke em 10 anos.
    val, det = V.rim_value(100.0, 0.20, 0.10, 0.0, anos=10)
    assert val is not None
    # primeiro ano: ROE_1 = 20% (t=1), B0=100, residual = (0.2-0.1)*100 = 10, descontado a 10% = 9.0909
    assert det["projecao"][0]["roe"] == pytest.approx(0.20)
    assert det["projecao"][0]["residual"] == pytest.approx(10.0)
    assert det["vp_residual"] == pytest.approx(sum(p["residual"] / (1.1 ** p["ano"]) for p in det["projecao"]))
    assert val == pytest.approx(100.0 + det["vp_residual"])
    assert det["projecao"][-1]["roe"] == pytest.approx(0.10)


def test_rim_inputs_invalidos():
    val, det = V.rim_value(0, 0.2, 0.1, 0.3)
    assert val is None and "motivo" in det
    val, det = V.rim_value(100, 0.2, 0.1, None)
    assert val is None


def test_dcf_perpetuidade_sem_crescimento():
    # D&A = capex, ΔCG=0 => FCFF = EBIT*(1-t) = 1000*0.10*0.7 = 70; EV = 70/0.10 = 700
    val, det = V._dcf_project(receita0=1000, margem_ebit0=0.10, da_pct=0.02, capex_pct=0.02, wc_pct=0.0,
                              tax=0.30, g_receita=0.0, delta_margem_pp=0.0, wacc=0.10, g_perp=0.0,
                              divida_liquida=0.0, acoes=100, anos=5)
    assert val == pytest.approx(7.0)
    assert det["ev"] == pytest.approx(700.0)
    assert det["pv_explicito"] == pytest.approx(70 * (1 - 1.1 ** -5) / 0.10)


def test_dcf_cenarios_e_reverse_roundtrip():
    c = {
        "tipo_plano": "geral", "receita": 1000.0, "ebit": 150.0, "da": 50.0, "capex": 60.0,
        "divida_liquida": 200.0, "divida_bruta": 500.0, "ativo_circ": 300.0, "passivo_circ": 200.0,
        "despesa_financeira": 40.0, "ebt": 100.0, "ir_csll": -34.0, "_wc_delta": 0.0,
    }
    cen, pre = V.dcf_cenarios(c, market_cap=1000.0, acoes=100.0, rf=0.06, g_base=0.03, g_perp=0.02, anos=5)
    assert cen["bear"] is not None and cen["base"] is not None and cen["bull"] is not None
    assert cen["bear"] < cen["base"] < cen["bull"]
    rev = V.reverse_dcf(c, market_cap=1000.0, preco=cen["base"], acoes=100.0, rf=0.06, g_base=0.03,
                        g_perp=0.02, anos=5)
    assert rev["status"] == "ok"
    assert rev["g_implicito"] == pytest.approx(0.02, abs=1e-5)
    assert rev["margem_pp_necessaria"] == pytest.approx(0.0, abs=1e-4)


def test_dcf_nao_se_aplica_a_financeira():
    c = {"tipo_plano": "financeira"}
    cen, pre = V.dcf_cenarios(c, market_cap=1000, acoes=100, rf=0.06, g_base=0.03)
    assert cen == {"bear": None, "base": None, "bull": None}
    assert "financeiras" in pre["motivo"]
    rev = V.reverse_dcf(c, market_cap=1000, preco=10, acoes=100, rf=0.06, g_base=0.03)
    assert rev["status"] == "na"


def test_graham_defensivos_estrutura_e_contagem():
    d = V.graham_defensivos(
        market_cap=1e10, receita=2e9, ativo_circ=600, passivo_circ=200, divida_lp=100,
        lucros_10a=[1.0] * 10, lpa_atual=5, lpa_3a=3, lpa_10a=2, pl=10, pvp=1.2,
    )
    assert len(d["testes"]) == 7
    por_id = {t["id"]: t for t in d["testes"]}
    assert por_id["liquidez"]["status"] == "pass"
    assert por_id["divida_lp"]["status"] == "pass"
    assert por_id["lucros_10a"]["status"] == "pass"
    assert por_id["crescimento_lpa"]["status"] == "pass"
    assert por_id["pl"]["status"] == "pass"
    assert por_id["pvp"]["status"] == "pass"
    assert d["aprovados"] == 7
