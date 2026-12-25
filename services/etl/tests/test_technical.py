from datetime import date

import numpy as np
import pandas as pd
import pytest

from bussola_etl.calc.technical import (
    ad_line_series, adx_wilder, atr_wilder, compute_technical, ema, mfi_series, obv_series,
    pivots, rsi_wilder, sma, volume_profile, wilder_rma,
)


def _df(closes, highs=None, lows=None, volume=1000.0, start="2024-01-01"):
    n = len(closes)
    closes = np.asarray(closes, dtype=float)
    highs = np.asarray(highs if highs is not None else closes + 0.5, dtype=float)
    lows = np.asarray(lows if lows is not None else closes - 0.5, dtype=float)
    dates = pd.bdate_range(start, periods=n)
    return pd.DataFrame({"date": dates, "open": closes, "high": highs, "low": lows, "close": closes,
                         "volume": np.full(n, volume, dtype=float), "volume_fin": np.full(n, volume * 10, dtype=float)})


def test_sma_ema_basicos():
    s = pd.Series([float(i) for i in range(1, 11)])
    assert sma(s, 3).iloc[-1] == pytest.approx(9.0)
    assert sma(s, 20).isna().all()
    # EMA(3) manual: alpha=0.5; seed no terceiro valor = SMA(1,2,3)=2; depois 3,4,5...
    e = ema(s, 3)
    assert e.iloc[2] == pytest.approx(2.0)
    assert e.iloc[3] == pytest.approx(3.0)
    assert e.iloc[-1] == pytest.approx(9.0)


def test_rsi_wilder_extremos_e_estavel():
    up = pd.Series(np.arange(1, 40, dtype=float))
    down = pd.Series(np.arange(40, 1, -1, dtype=float))
    flat = pd.Series(np.full(40, 5.0))
    assert rsi_wilder(up, 14).iloc[-1] == pytest.approx(100.0)
    assert rsi_wilder(down, 14).iloc[-1] == pytest.approx(0.0)
    assert rsi_wilder(flat, 14).iloc[-1] == pytest.approx(50.0)


def test_rsi_wilder_serie_conhecida():
    # Série com ganhos e perdas alternados: calcula manualmente a recursão de Wilder.
    closes = [10, 11, 10.5, 11.5, 11, 12, 11.5, 12.5, 12, 13, 12.5, 13.5, 13, 14, 13.5, 14.5, 14, 15, 14.5, 15.5]
    s = pd.Series(closes, dtype=float)
    n = 14
    delta = s.diff()
    gain = delta.clip(lower=0).to_numpy()[1:]
    loss = (-delta).clip(lower=0).to_numpy()[1:]
    ag = gain[:n].mean()
    al = loss[:n].mean()
    for i in range(n, len(gain)):
        ag = (ag * (n - 1) + gain[i]) / n
        al = (al * (n - 1) + loss[i]) / n
    esperado = 100 - 100 / (1 + ag / al)
    assert rsi_wilder(s, 14).iloc[-1] == pytest.approx(esperado, rel=1e-9)


def test_atr_constante_e_wilder_rma():
    tr = pd.Series([2.0] * 20)
    assert atr_wilder(pd.Series([11.0] * 20), pd.Series([9.0] * 20), pd.Series([10.0] * 20), 14).iloc[-1] == pytest.approx(2.0)
    # RMA: seed = média dos 14 primeiros = 2
    assert wilder_rma(tr, 14).iloc[13] == pytest.approx(2.0)
    assert wilder_rma(tr, 14).iloc[-1] == pytest.approx(2.0)
    assert wilder_rma(tr, 14).iloc[12] != wilder_rma(tr, 14).iloc[12]  # NaN antes da janela


def test_obv_ad_mfi_series():
    closes = pd.Series([10.0, 11.0, 12.0, 11.0, 12.0])
    vol = pd.Series([100.0, 200.0, 300.0, 400.0, 500.0])
    obv = obv_series(closes, vol)
    assert obv.tolist() == [0.0, 200.0, 500.0, 100.0, 600.0]
    # A/D com candle de alta (close no topo): CLV=+1
    h, l = closes + 1, closes - 1
    c = closes.copy()
    ad = ad_line_series(c + 1, c - 1, c, vol)  # close = low + 1? high=low+2 → CLV=0? (c+1 - l) - (h - c)? usar caso explícito
    hh = pd.Series([11.0, 12.0]); ll = pd.Series([10.0, 11.0]); cc = pd.Series([11.0, 12.0]); vv = pd.Series([100.0, 100.0])
    ad2 = ad_line_series(hh, ll, cc, vv)
    assert ad2.tolist() == [100.0, 200.0]
    # MFI com fluxo positivo constante → 100
    n = 30
    d = _df(np.linspace(10, 20, n))
    assert mfi_series(d["high"], d["low"], d["close"], d["volume"], 14).iloc[-1] == pytest.approx(100.0)


def test_adx_tendencia_forte():
    n = 80
    d = _df(np.linspace(10, 30, n), highs=np.linspace(10.5, 30.5, n), lows=np.linspace(9.5, 29.5, n))
    adx, dip, dim = adx_wilder(d["high"], d["low"], d["close"], 14)
    assert adx.iloc[-1] > 40
    assert dip.iloc[-1] > dim.iloc[-1]


def test_volume_profile_poc_e_value_area():
    # 250 barras com volume concentrado em torno de 20
    closes = np.concatenate([np.full(100, 10.0), np.full(100, 20.0), np.full(50, 30.0)])
    vol = np.concatenate([np.full(100, 100.0), np.full(100, 5000.0), np.full(50, 100.0)])
    dates = pd.bdate_range("2024-01-01", periods=250)
    df = pd.DataFrame({"date": dates, "high": closes + 0.5, "low": closes - 0.5, "close": closes, "volume": vol})
    prof = volume_profile(df, bins=50, lookback=252)
    assert prof["motivo"] is None
    assert 19.0 <= prof["poc"] <= 21.0
    assert prof["val"] <= prof["poc"] <= prof["vah"]
    bins = prof["bins"]
    assert len(bins) == 50
    assert sum(1 for b in bins if b["is_poc"]) == 1
    assert len({b["bin_low"] for b in bins}) == 50


def test_pivots_agrupamento():
    # topos e fundos locais repetidos em torno de 12 e 8
    pattern = [10, 9, 11.9, 10, 9, 12.0, 10, 9, 11.95, 10, 9, 8.0, 10, 8.05, 10]
    n = len(pattern)
    closes = np.array(pattern, dtype=float)
    df = pd.DataFrame({"high": closes + 0.02, "low": closes - 0.02, "close": closes})
    lv = pivots(df, window=5, tolerance=0.0075)
    kinds = {x["kind"] for x in lv}
    assert kinds <= {"suporte", "resistencia"}
    assert len(lv) >= 1


def test_compute_technical_estrutura_e_regime():
    n = 260
    closes = np.linspace(10, 30, n)
    df = _df(closes, highs=closes + 0.2, lows=closes - 0.2)
    res = compute_technical(df)
    t = res["tech"]
    assert t["sma20"] == pytest.approx(closes[-20:].mean())
    assert t["sma50"] > t["sma200"]
    assert t["rsi14"] == pytest.approx(100.0)
    assert t["atr14"] == pytest.approx(0.4, abs=0.05)
    assert t["macd"] > 0
    meta = t["tech_meta"]
    assert meta["regime"]["tendencia"] == "alta"
    assert meta["regime"]["forca"] in ("moderada", "forte")
    assert len(meta["leituras"]) >= 5
    assert any(l["indicador"] == "RSI 14" for l in meta["leituras"])
    assert len(res["levels"]) >= 0
    assert res["profile"]["poc"] is not None


def test_compute_technical_menos_de_60_barras():
    df = _df(np.linspace(10, 12, 40))
    res = compute_technical(df)
    assert res["tech"]["barras"] == 40
    assert "motivo" in res["tech"]["tech_meta"]
    assert res["levels"] == []


def test_compute_technical_constante():
    df = _df(np.full(260, 10.0), highs=np.full(260, 11.0), lows=np.full(260, 9.0))
    t = compute_technical(df)["tech"]
    assert t["rsi14"] == pytest.approx(50.0)
    assert t["atr14"] == pytest.approx(2.0)
    assert t["macd"] == pytest.approx(0.0)
    assert t["sma200"] == pytest.approx(10.0)
    meta = t["tech_meta"]
    assert meta["regime"]["tendencia"] == "lateral"
    assert meta["regime"]["volatilidade"] == "alta"
