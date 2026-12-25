import pytest

from bussola_etl.calc.alerts import evaluate_alert


def test_preco_acima_dispara_e_silencia():
    r = evaluate_alert("preco_acima", {"limite": 40}, {"close": 41.04})
    assert r["triggered"] is True and r["value"] == 41.04
    r = evaluate_alert("preco_acima", {"limite": 40}, {"close": 39.99})
    assert r["triggered"] is False


def test_preco_abaixo():
    assert evaluate_alert("preco_abaixo", {"limite": 40}, {"close": 39.99})["triggered"] is True
    assert evaluate_alert("preco_abaixo", {"limite": 40}, {"close": 40.0})["triggered"] is True
    assert evaluate_alert("preco_abaixo", {"limite": 40}, {"close": 41.0})["triggered"] is False


def test_preco_teto_usa_bazin_do_snapshot():
    assert evaluate_alert("preco_teto", {}, {"close": 30.0, "bazin_teto": 56.8})["triggered"] is True
    assert evaluate_alert("preco_teto", {}, {"close": 60.0, "bazin_teto": 56.8})["triggered"] is False
    assert evaluate_alert("preco_teto", {}, {"close": 60.0, "bazin_teto": None})["triggered"] is False
    assert evaluate_alert("preco_teto", {"teto": 65}, {"close": 60.0, "bazin_teto": 56.8})["triggered"] is True


def test_dy_acima():
    assert evaluate_alert("dy_acima", {"valor": 6.0}, {"dy": 0.0859})["triggered"] is True
    assert evaluate_alert("dy_acima", {"valor": 9.0}, {"dy": 0.0859})["triggered"] is False
    assert evaluate_alert("dy_acima", {"valor": 6.0}, {"dy": None})["triggered"] is False


def test_provento_anunciado():
    assert evaluate_alert("provento_anunciado", {}, {"provento_recente": True})["triggered"] is True
    assert evaluate_alert("provento_anunciado", {}, {"provento_recente": False})["triggered"] is False


def test_parametros_invalidos_nao_disparam():
    r = evaluate_alert("preco_acima", {}, {"close": 10})
    assert r["triggered"] is False and "inválidos" in r["message"]
    r = evaluate_alert("desconhecido", {}, {"close": 10})
    assert r["triggered"] is False
