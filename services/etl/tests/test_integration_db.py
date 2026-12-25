"""Testes de integração com o Postgres do projeto (pulam com motivo se o banco/dados não existirem)."""
from __future__ import annotations

import math

import pytest

psycopg = pytest.importorskip("psycopg")
from psycopg.rows import dict_row  # noqa: E402

from bussola_etl.config import settings  # noqa: E402


def _conn():
    try:
        return psycopg.connect(settings.database_url, row_factory=dict_row, connect_timeout=3)
    except Exception as exc:  # noqa: BLE001
        pytest.skip(f"Postgres do projeto indisponível: {type(exc).__name__}")


@pytest.fixture(scope="module")
def db():
    conn = _conn()
    try:
        yield conn
    finally:
        conn.close()


def test_petr4_2025_graham_number_a_partir_do_fs_canonical(db):
    row = db.execute(
        "SELECT * FROM fs_canonical WHERE cnpj='33000167000101' AND dt_refer='2025-12-31' ORDER BY versao DESC LIMIT 1"
    ).fetchone()
    if not row or not row["acoes_total"] or row["lucro_controlador"] is None:
        pytest.skip("fs_canonical da PETR4 2025 ainda não carregado")
    lpa = float(row["lucro_controlador"]) / float(row["acoes_total"])
    vpa = float(row["pl_controlador"]) / float(row["acoes_total"])
    esperado = math.sqrt(22.5 * lpa * vpa)
    val = db.execute("SELECT graham_number FROM valuation WHERE symbol='PETR4' ORDER BY date DESC LIMIT 1").fetchone()
    ind = db.execute("SELECT * FROM indicators_fundamentais WHERE symbol='PETR4' ORDER BY dt_refer DESC, versao DESC LIMIT 1").fetchone()
    if not val or not ind:
        pytest.skip("valuation/indicadores da PETR4 ainda não calculados")
    assert float(ind["lpa"]) == pytest.approx(lpa, rel=1e-6)
    assert float(ind["vpa"]) == pytest.approx(vpa, rel=1e-6)
    assert float(val["graham_number"]) == pytest.approx(esperado, abs=0.01)
    assert float(val["graham_number"]) != pytest.approx(math.sqrt(22.5) * lpa * vpa)
    # PETR4: DY aproximado pela DFC (sem eventos por ação sem BRAPI_TOKEN) e F-Score disponível
    assert ind["dy_aproximado"] is True
    assert ind["f_score"] is not None
    assert float(ind["pl"]) == pytest.approx(float(ind["market_cap"]) / float(row["lucro_controlador"]), rel=1e-4)


def test_bbas3_banco_sem_ev_ebitda_e_com_rim(db):
    ind = db.execute("SELECT * FROM indicators_fundamentais WHERE symbol='BBAS3' ORDER BY dt_refer DESC, versao DESC LIMIT 1").fetchone()
    val = db.execute("SELECT * FROM valuation WHERE symbol='BBAS3' ORDER BY date DESC LIMIT 1").fetchone()
    if not ind or not val:
        pytest.skip("BBAS3 ainda não calculado")
    assert ind["tipo_plano"] == "financeira"
    assert ind["ev_ebitda"] is None
    assert ind["margem_liquida"] is None
    assert ind["roic"] is None
    assert ind["f_score"] is None and ind["z_score"] is None
    assert "financeiras" in (ind["motivos"].get("ev_ebitda") or "")
    assert val["is_financeira"] is True
    assert val["modelo_primario"] == "RIM"
    assert val["rim_valor"] is not None
    assert val["dcf_base"] is None
    assert "financeiras" in ((val["dcf_premissas"] or {}).get("motivo") or "")


def test_petr4_cotacao_20_01_2025_no_banco(db):
    q = db.execute("SELECT * FROM quotes WHERE symbol='PETR4' AND date='2025-01-20'").fetchone()
    if not q:
        pytest.skip("quotes ainda não carregadas")
    assert float(q["close"]) == pytest.approx(37.29)
    assert float(q["volume_fin"]) == pytest.approx(518630773.00)
    assert q["trades"] == 32827
    assert q["volume"] == 13912800


def test_universo_500_tickers_com_250_pregoes_em_2025(db):
    n = db.execute(
        """SELECT count(*)::int AS n FROM (
             SELECT symbol FROM quotes WHERE date BETWEEN '2025-01-01' AND '2025-12-31'
             GROUP BY symbol HAVING count(*) >= 250) x"""
    ).fetchone()["n"]
    if n == 0:
        pytest.skip("quotes ainda não carregadas")
    assert n >= 500


def test_multiplos_setor_mediana_apenas_com_tres_ou_mais(db):
    val = db.execute("SELECT multiplos_setor FROM valuation WHERE symbol='PETR4' ORDER BY date DESC LIMIT 1").fetchone()
    if not val or not val["multiplos_setor"]:
        pytest.skip("valuation da PETR4 ainda não calculado")
    ms = val["multiplos_setor"]
    pl = ms["P/L"]
    assert pl["n"] >= 3 and pl["mediana"] is not None and pl["percentil"] is not None
    # percentil entre 0 e 100
    assert 0 <= pl["percentil"] <= 100


def test_fluxo_aluguel_e_insiders_populados(db):
    short = db.execute("SELECT count(*)::int AS n FROM flow_daily WHERE short_qty IS NOT NULL").fetchone()["n"]
    monthly = db.execute("SELECT count(*)::int AS n FROM flow_monthly WHERE insider_buy_qty IS NOT NULL OR insider_sell_qty IS NOT NULL").fetchone()["n"]
    ins = db.execute("SELECT count(*)::int AS n FROM insider_tx").fetchone()["n"]
    if short == 0 and monthly == 0 and ins == 0:
        pytest.skip("nenhuma fonte de fluxo carregada")
    assert short > 0, "BDI deveria ter populado flow_daily"
    assert monthly > 0, "VLMO deveria ter populado flow_monthly"
    assert ins > 0, "VLMO deveria ter populado insider_tx"
    pct = db.execute("SELECT short_pct, short_pct_basis FROM flow_daily WHERE symbol='PETR4' AND short_pct IS NOT NULL ORDER BY date DESC LIMIT 1").fetchone()
    if pct:
        assert 0 < float(pct["short_pct"]) < 1
        assert "emitidas" in (pct["short_pct_basis"] or "")


def test_tecnica_petr4_snapshot_e_volume_profile(db):
    t = db.execute("SELECT * FROM indicators_tech WHERE symbol='PETR4' ORDER BY date DESC LIMIT 1").fetchone()
    if not t:
        pytest.skip("snapshot técnico da PETR4 ainda não calculado")
    assert t["rsi14"] is not None and 0 <= float(t["rsi14"]) <= 100
    assert t["sma200"] is not None and t["atr14"] is not None
    n_bins = db.execute("SELECT count(*)::int AS n FROM tech_volume_profile WHERE symbol='PETR4' AND date=%s", (t["date"],)).fetchone()["n"]
    assert n_bins == 50
    n_levels = db.execute("SELECT count(*)::int AS n FROM tech_levels WHERE symbol='PETR4' AND date=%s", (t["date"],)).fetchone()["n"]
    assert n_levels > 0
    meta = t["tech_meta"] or {}
    assert meta.get("regime", {}).get("tendencia") in ("alta", "baixa", "lateral")
    assert len(meta.get("leituras", [])) >= 5
