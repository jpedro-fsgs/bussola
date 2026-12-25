import pytest

from bussola_etl.calc.quality import accruals, altman_z, beneish, piotroski


def test_piotroski_nove_acertos():
    c = dict(tipo_plano="geral", lucro_liquido=120, ativo_total=1000, fco=150, divida_lp=100,
             ativo_circ=600, passivo_circ=200, acoes_total=100, lucro_bruto=300, receita=1000)
    p = dict(tipo_plano="geral", lucro_liquido=80, ativo_total=1000, fco=100, divida_lp=150,
             ativo_circ=500, passivo_circ=250, acoes_total=100, lucro_bruto=250, receita=900)
    score, det = piotroski(c, p)
    assert score == 9
    assert all(det["criterios"].values())


def test_piotroski_zero_e_financeira_na():
    c = dict(tipo_plano="geral", lucro_liquido=-30, ativo_total=1000, fco=-30, divida_lp=200,
             ativo_circ=100, passivo_circ=100, acoes_total=110, lucro_bruto=200, receita=900)
    p = dict(tipo_plano="geral", lucro_liquido=-2, ativo_total=1000, fco=-2, divida_lp=100,
             ativo_circ=100, passivo_circ=100, acoes_total=100, lucro_bruto=250, receita=1000)
    score, det = piotroski(c, p)
    assert score == 0
    fin = {**c, "tipo_plano": "financeira"}
    score, det = piotroski(fin, p)
    assert score is None
    assert "financeiras" in det["motivo"]
    score, det = piotroski(c, None)
    assert score is None


def test_beneish_formula_manual():
    base = dict(tipo_plano="geral", receita=1000, lucro_bruto=300, contas_receber=100, ativo_total=1000,
                ativo_circ=400, imobilizado=300, da=50, vga=100, pl=400, passivo_total=1000,
                lucro_liquido=11, fco=1)
    # com t = t-1, todos os índices de tendência = 1 e TATA = (11-1)/1000 = 0,01
    m, det = beneish(base, base)
    esperado = -4.84 + 0.920 + 0.528 + 0.404 + 0.892 + 0.115 - 0.172 - 0.327 + 4.679 * 0.01
    assert m == pytest.approx(esperado, abs=1e-9)
    assert det["flag"] is False
    # TATA alto dispara o flag (> -1,78)
    c2 = {**base, "lucro_liquido": 311, "fco": 11}
    m2, det2 = beneish(c2, base)
    assert m2 > -1.78 and det2["flag"] is True
    # financeira e sem ano anterior → N/A
    assert beneish({**base, "tipo_plano": "financeira"}, base)[0] is None
    assert beneish(base, None)[0] is None


def test_altman_z_manual():
    c = dict(tipo_plano="geral", ativo_total=1000, ativo_circ=400, passivo_circ=200, ebit=100,
             receita=800, passivo_total=700, reservas_lucro=100, lucros_prejuizos=50)
    z, det = altman_z(c, 1000)
    esperado = 1.2 * 0.2 + 1.4 * 0.15 + 3.3 * 0.1 + 0.6 * (1000 / 700) + 1.0 * 0.8
    assert z == pytest.approx(esperado)
    assert det["zona"] == "cinza"
    assert altman_z({**c, "tipo_plano": "financeira"}, 1000)[0] is None
    assert altman_z(c, None)[0] is None


def test_accruals():
    c = dict(tipo_plano="geral", lucro_liquido=100, fco=60, ativo_total=1040)
    p = dict(ativo_total=1000)
    v, motivo = accruals(c, p)
    assert motivo is None
    assert v == pytest.approx(40 / 1020)
    assert accruals({**c, "tipo_plano": "financeira"}, p) == (None, "não se aplica a financeiras")
