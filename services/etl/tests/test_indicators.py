from datetime import date

import pytest

from bussola_etl.calc.canonical import build_canonical
from bussola_etl.calc.indicators import compute_indicators, mediana_percentil


def _raw(demo, cd, ds, vl):
    return {"demonstracao": demo, "cd_conta": cd, "ds_conta": ds, "vl": vl}


def test_canonical_geral_mapeia_contas_e_dividendos():
    raw = [
        _raw("DRE", "3.01", "Receita de Venda de Bens e/ou Serviços", 1000.0),
        _raw("DRE", "3.02", "Custo dos Bens e/ou Serviços Vendidos", -600.0),
        _raw("DRE", "3.03", "Resultado Bruto", 400.0),
        _raw("DRE", "3.04.01", "Despesas com Vendas", -50.0),
        _raw("DRE", "3.04.02", "Despesas Gerais e Administrativas", -70.0),
        _raw("DRE", "3.05", "Resultado Antes do Resultado Financeiro e dos Tributos", 280.0),
        _raw("DRE", "3.06", "Resultado Financeiro", -80.0),
        _raw("DRE", "3.06.02", "Despesas Financeiras", -100.0),
        _raw("DRE", "3.07", "Resultado Antes dos Tributos sobre o Lucro", 200.0),
        _raw("DRE", "3.08", "Imposto de Renda e Contribuição Social sobre o Lucro", -50.0),
        _raw("DRE", "3.11", "Lucro/Prejuízo Consolidado do Período", 150.0),
        _raw("DRE", "3.11.01", "Atribuído a Sócios da Empresa Controladora", 140.0),
        _raw("DRE", "3.11.02", "Atribuído a Sócios Não Controladores", 10.0),
        _raw("BPA", "1", "Ativo Total", 2000.0),
        _raw("BPA", "1.01", "Ativo Circulante", 800.0),
        _raw("BPA", "1.01.01", "Caixa e Equivalentes de Caixa", 200.0),
        _raw("BPA", "1.01.03", "Contas a Receber", 150.0),
        _raw("BPA", "1.01.04", "Estoques", 100.0),
        _raw("BPA", "1.02.03", "Imobilizado", 700.0),
        _raw("BPA", "1.02.04", "Intangível", 100.0),
        _raw("BPP", "2", "Passivo Total", 2000.0),
        _raw("BPP", "2.01", "Passivo Circulante", 500.0),
        _raw("BPP", "2.01.04", "Empréstimos e Financiamentos", 150.0),
        _raw("BPP", "2.02.01", "Empréstimos e Financiamentos", 450.0),
        _raw("BPP", "2.03", "Patrimônio Líquido Consolidado", 1050.0),
        _raw("BPP", "2.03.04", "Reservas de Lucros", 300.0),
        _raw("BPP", "2.03.05", "Lucros/Prejuízos Acumulados", 50.0),
        _raw("BPP", "2.03.09", "Participação dos Acionistas Não Controladores", 50.0),
        _raw("DFC_MI", "6.01", "Caixa Líquido Atividades Operacionais", 220.0),
        _raw("DFC_MI", "6.01.01.04", "Depreciação, depleção e amortização", 80.0),
        _raw("DFC_MI", "6.02.01", "Aquisições de ativos imobilizados e intangíveis", -90.0),
        _raw("DFC_MI", "6.03.04", "Dividendos pagos a acionistas da controladora", -60.0),
        _raw("DFC_MI", "6.03.05", "Juros sobre capital próprio pagos", -10.0),
    ]
    shares = {"total_qty": 1000, "tesouraria_qty": 100}
    c = build_canonical(raw, shares, dt_receb=date(2026, 3, 27))
    assert c["tipo_plano"] == "geral"
    assert c["lucro_liquido"] == 150.0
    assert c["lucro_controlador"] == 140.0
    assert c["ebit"] == 280.0 and c["da"] == 80.0 and c["ebitda"] == 360.0
    assert c["caixa"] == 200.0
    assert c["divida_bruta"] == 600.0 and c["divida_liquida"] == 400.0
    assert c["pl"] == 1050.0 and c["pl_controlador"] == 1000.0
    assert c["fco"] == 220.0 and c["capex"] == 90.0 and c["fcl"] == 130.0
    assert c["dividendos_jcp_pago"] == 70.0
    assert c["acoes_total"] == 900
    assert c["dt_receb"] == date(2026, 3, 27)


def test_canonical_banco_plano_2_08_e_sem_ebitda():
    raw = [
        _raw("DRE", "3.01", "Receitas da Intermediação Financeira", 500.0),
        _raw("DRE", "3.02", "Despesas da Intermediação Financeira", -300.0),
        _raw("DRE", "3.03", "Resultado Bruto da Intermediação Financeira", 200.0),
        _raw("DRE", "3.05", "Resultado antes dos Tributos sobre o Lucro", 100.0),
        _raw("DRE", "3.06", "Imposto de Renda e Contribuição Social", -30.0),
        _raw("DRE", "3.11", "Lucro ou Prejuízo Líquido Consolidado do Período", 70.0),
        _raw("DRE", "3.11.01", "Atribuído aos Sócios da Empresa Controladora", 60.0),
        _raw("BPA", "1", "Ativo Total", 5000.0),
        _raw("BPA", "1.01", "Caixa e Equivalentes de Caixa", 300.0),
        _raw("BPP", "2", "Passivo Total", 5000.0),
        _raw("BPP", "2.03", "Provisões", 100.0),  # não é PL em plano bancário
        _raw("BPP", "2.08", "Patrimônio Líquido Consolidado", 400.0),
        _raw("BPP", "2.08.04", "Reservas de Lucros", 150.0),
        _raw("BPP", "2.08.05", "Lucros/Prejuízos Acumulados", 10.0),
        _raw("BPP", "2.08.09", "Participação dos Acionistas Não Controladores", 40.0),
        _raw("DFC_MI", "6.01", "Caixa Líquido das Atividades Operacionais", 90.0),
        _raw("DFC_MI", "6.03.04", "Dividendos ou juros sobre o capital próprio pagos", -20.0),
    ]
    c = build_canonical(raw, {"total_qty": 100, "tesouraria_qty": 0})
    assert c["tipo_plano"] == "financeira"
    assert c["ebit"] is None and c["ebitda"] is None and c["margem_bruta"] is None if "margem_bruta" in c else True
    assert c["pl"] == 400.0 and c["pl_controlador"] == 360.0
    assert c["ativo_circ"] is None and c["passivo_circ"] is None
    assert c["divida_bruta"] is None
    assert c["dividendos_jcp_pago"] == 20.0


def test_canonical_acoes_em_milhares_normaliza():
    raw = [
        _raw("DRE", "3.01", "Receita", 1e9), _raw("DRE", "3.11", "Lucro", 1e8),
        _raw("BPA", "1", "Ativo Total", 6e10), _raw("BPP", "2.03", "Patrimônio Líquido Consolidado", 5e10),
    ]
    c = build_canonical(raw, {"total_qty": 4_500_000, "tesouraria_qty": 0})
    # lucro/ações = R$ 22,22 → plausível; sem×1000 seria R$ 22.222 → normaliza
    assert c["acoes_total"] == 4_500_000_000
    assert c.get("_acoes_escala") == "milhares normalizados ×1000"


def test_indicadores_nao_financeira_completos():
    c = dict(tipo_plano="geral", acoes_total=1000, pl=1000.0, pl_controlador=1000.0, ativo_total=2000.0,
             lucro_liquido=100.0, lucro_controlador=90.0, receita=1000.0, custo=-600.0, lucro_bruto=400.0,
             ebit=200.0, da=50.0, ebitda=250.0, fco=180.0, capex=60.0, fcl=120.0, dividendos_jcp_pago=40.0,
             caixa=100.0, divida_bruta=500.0, divida_liquida=400.0, ativo_circ=700.0, passivo_circ=350.0,
             ebt=150.0, ir_csll=-45.0, despesa_financeira=50.0, dt_refer=date(2025, 12, 31), versao=1)
    p = dict(tipo_plano="geral", pl=900.0, pl_controlador=900.0, ativo_total=1800.0)
    out = compute_indicators(c, p, price=10.0, price_date=date(2026, 12, 23), setor="Teste")
    assert out["lpa"] == pytest.approx(0.09)
    assert out["vpa"] == pytest.approx(1.0)
    assert out["market_cap"] == pytest.approx(10000.0)
    assert out["pl"] == pytest.approx(10000.0 / 90.0)
    assert out["pvp"] == pytest.approx(10.0)
    assert out["dy"] == pytest.approx((40.0 / 1000.0) / 10.0)
    assert out["dy_aproximado"] is True
    assert out["payout"] == pytest.approx(0.40)
    assert out["roe"] == pytest.approx(100.0 / 950.0)
    assert out["roa"] == pytest.approx(100.0 / 1900.0)
    # ROIC = 200 × (1 − 0.30) ÷ (500 + 1000 − 100) = 140/1400 = 0.10
    assert out["roic"] == pytest.approx(0.10)
    assert out["margem_liquida"] == pytest.approx(0.10)
    assert out["ev_ebitda"] == pytest.approx((10000.0 + 400.0) / 250.0)
    assert out["div_liquida_ebitda"] == pytest.approx(400.0 / 250.0)
    assert out["cobertura_juros"] == pytest.approx(200.0 / 50.0)
    assert out["liquidez_corrente"] == pytest.approx(2.0)


def test_indicadores_banco_na_com_motivo():
    c = dict(tipo_plano="financeira", acoes_total=100, pl=500.0, pl_controlador=500.0, ativo_total=5000.0,
             lucro_liquido=80.0, lucro_controlador=80.0, receita=None, ebit=None, ebitda=None, fco=100.0, fcl=None,
             dividendos_jcp_pago=30.0, caixa=300.0, divida_bruta=None, divida_liquida=None, ativo_circ=None,
             passivo_circ=None, dt_refer=date(2025, 12, 31), versao=1)
    out = compute_indicators(c, None, price=20.0, price_date=date(2026, 12, 23), setor="Bancos")
    assert out["pl"] == pytest.approx(2000.0 / 80.0)
    assert out["pvp"] == pytest.approx(4.0)
    assert out["roe"] == pytest.approx(0.16)
    assert out["lpa"] == pytest.approx(0.8)
    assert out["vpa"] == pytest.approx(5.0)
    for k in ("ev_ebitda", "ev_ebit", "margem_liquida", "margem_bruta", "margem_ebit", "roic", "liquidez_corrente", "div_liquida_ebitda"):
        assert out[k] is None, k
        assert "financeiras" in out["motivos"][k]


def test_payout_prejuizo_na():
    c = dict(tipo_plano="geral", acoes_total=100, pl=100.0, pl_controlador=100.0, ativo_total=200.0,
             lucro_liquido=-10.0, lucro_controlador=-10.0, receita=100.0, dividendos_jcp_pago=5.0,
             dt_refer=date(2025, 12, 31), versao=1)
    out = compute_indicators(c, None, price=2.0, price_date=date(2026, 1, 1))
    assert out["payout"] is None and out["payout_status"] == "prejuizo"
    assert out["lpa"] == pytest.approx(-0.10)
    assert out["pl"] is None


def test_mediana_percentil_minimo_tres():
    vals = [10, 20, 30]
    r = mediana_percentil(vals, 20)
    assert r["mediana"] == pytest.approx(20)
    assert r["n"] == 3
    assert r["percentil"] == pytest.approx(50.0)
    r2 = mediana_percentil([10, 20], 10)
    assert r2["mediana"] is None and r2["percentil"] is None
    r3 = mediana_percentil(vals, 30)
    assert r3["percentil"] == pytest.approx(83.3, abs=1e-3)
    assert mediana_percentil(vals, None)["mediana"] is None
