"""Indicadores técnicos e de fluxo de preço/volume — cálculo vetorizado (pandas/numpy).

Convenções:
  - preços: série AJUSTADA a proventos (close_adj; OHLC ajustados na mesma proporção);
  - volume: bruto (quantidade e financeiro);
  - RSI/ATR/ADX: suavização de Wilder (média exponencial com seed = média simples);
  - todos os indicadores são descritivos; nenhuma saída é recomendação.
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

MIN_BARRAS_PADRAO = 60
MIN_BARRAS_SMA200 = 200


# ---------------------------------------------------------------------------
# Utilitários
# ---------------------------------------------------------------------------

def sma(s: pd.Series, n: int) -> pd.Series:
    return s.rolling(n, min_periods=n).mean()


def ema(s: pd.Series, n: int) -> pd.Series:
    """EMA com seed = SMA das n primeiras observações (convenção clássica/TA-Lib)."""
    arr = s.to_numpy(dtype=float, copy=True)
    out = np.full(len(arr), np.nan)
    valid = np.where(~np.isnan(arr))[0]
    if len(valid) < n:
        return pd.Series(out, index=s.index)
    start = int(valid[0])
    seed = float(np.nanmean(arr[start:start + n]))
    out[start + n - 1] = seed
    alpha = 2.0 / (n + 1.0)
    prev = seed
    for i in range(start + n, len(arr)):
        if np.isnan(arr[i]):
            out[i] = prev
        else:
            prev = alpha * arr[i] + (1 - alpha) * prev
            out[i] = prev
    return pd.Series(out, index=s.index)


def wilder_rma(s: pd.Series, n: int) -> pd.Series:
    """Média móvel de Wilder: seed = média simples das n primeiras observações válidas."""
    arr = s.to_numpy(dtype=float, copy=True)
    out = np.full(len(arr), np.nan)
    valid = np.where(~np.isnan(arr))[0]
    if len(valid) < n:
        return pd.Series(out, index=s.index)
    start = int(valid[0])
    seed = float(np.nanmean(arr[start:start + n]))
    out[start + n - 1] = seed
    prev = seed
    for i in range(start + n, len(arr)):
        if np.isnan(arr[i]):
            out[i] = prev
        else:
            prev = (prev * (n - 1) + arr[i]) / n
            out[i] = prev
    return pd.Series(out, index=s.index)


def _last(s: pd.Series) -> float | None:
    if s is None or len(s) == 0:
        return None
    v = s.iloc[-1]
    if v is None or (isinstance(v, float) and (math.isnan(v) or math.isinf(v))):
        return None
    return float(v)


def rsi_wilder(close: pd.Series, n: int = 14) -> pd.Series:
    delta = close.diff()
    gain = delta.clip(lower=0.0)
    loss = (-delta).clip(lower=0.0)
    avg_gain = wilder_rma(gain.iloc[1:], n).reindex(close.index)
    avg_loss = wilder_rma(loss.iloc[1:], n).reindex(close.index)
    rs = avg_gain / avg_loss.replace(0.0, np.nan)
    rsi = 100.0 - (100.0 / (1.0 + rs))
    rsi = rsi.where(avg_loss != 0.0, np.where(avg_gain > 0, 100.0, 50.0))
    rsi[avg_gain.isna() | avg_loss.isna()] = np.nan
    return rsi


def true_range(high: pd.Series, low: pd.Series, close: pd.Series) -> pd.Series:
    prev_close = close.shift(1)
    tr = pd.concat([(high - low), (high - prev_close).abs(), (low - prev_close).abs()], axis=1).max(axis=1)
    return tr


def atr_wilder(high: pd.Series, low: pd.Series, close: pd.Series, n: int = 14) -> pd.Series:
    return wilder_rma(true_range(high, low, close), n)


def adx_wilder(high: pd.Series, low: pd.Series, close: pd.Series, n: int = 14) -> tuple[pd.Series, pd.Series, pd.Series]:
    up_move = high.diff()
    down_move = -low.diff()
    plus_dm = pd.Series(np.where((up_move > down_move) & (up_move > 0), up_move, 0.0), index=high.index)
    minus_dm = pd.Series(np.where((down_move > up_move) & (down_move > 0), down_move, 0.0), index=high.index)
    plus_dm.iloc[0] = np.nan
    minus_dm.iloc[0] = np.nan
    tr = true_range(high, low, close).iloc[1:]
    sm_tr = wilder_rma(tr, n).reindex(high.index)
    sm_plus = wilder_rma(plus_dm.iloc[1:], n).reindex(high.index)
    sm_minus = wilder_rma(minus_dm.iloc[1:], n).reindex(high.index)
    di_plus = 100.0 * sm_plus / sm_tr.replace(0.0, np.nan)
    di_minus = 100.0 * sm_minus / sm_tr.replace(0.0, np.nan)
    dx = 100.0 * (di_plus - di_minus).abs() / (di_plus + di_minus).replace(0.0, np.nan)
    valid = dx.dropna()
    adx = wilder_rma(valid, n).reindex(high.index)
    return adx, di_plus, di_minus


def obv_series(close: pd.Series, volume: pd.Series) -> pd.Series:
    direction = np.sign(close.diff()).fillna(0.0)
    return (direction * volume.fillna(0.0)).cumsum()


def ad_line_series(high: pd.Series, low: pd.Series, close: pd.Series, volume: pd.Series) -> pd.Series:
    hl = (high - low).replace(0.0, np.nan)
    clv = ((close - low) - (high - close)) / hl
    clv = clv.fillna(0.0)
    return (clv * volume.fillna(0.0)).cumsum()


def mfi_series(high: pd.Series, low: pd.Series, close: pd.Series, volume: pd.Series, n: int = 14) -> pd.Series:
    tp = (high + low + close) / 3.0
    mf = tp * volume.fillna(0.0)
    diff = tp.diff()
    pos = mf.where(diff > 0, 0.0)
    neg = mf.where(diff < 0, 0.0)
    pos_sum = pos.rolling(n, min_periods=n).sum()
    neg_sum = neg.rolling(n, min_periods=n).sum()
    ratio = pos_sum / neg_sum.replace(0.0, np.nan)
    mfi = 100.0 - (100.0 / (1.0 + ratio))
    mfi = mfi.where(neg_sum != 0.0, np.where(pos_sum > 0, 100.0, 50.0))
    mfi[pos_sum.isna() | neg_sum.isna()] = np.nan
    return mfi


# ---------------------------------------------------------------------------
# Volume profile, pivôs e regime
# ---------------------------------------------------------------------------

def volume_profile(df: pd.DataFrame, bins: int = 50, lookback: int = 252, value_area: float = 0.70) -> dict[str, Any]:
    """Perfil de volume por preço (bins iguais) usando preço típico (H+L+C)/3."""
    d = df.tail(lookback)
    if len(d) < 20:
        return {"bins": [], "poc": None, "vah": None, "val": None, "motivo": "menos de 20 barras"}
    lo, hi = float(d["low"].min()), float(d["high"].max())
    if not (hi > lo) or hi <= 0:
        return {"bins": [], "poc": None, "vah": None, "val": None, "motivo": "faixa de preço degenerada"}
    edges = np.linspace(lo, hi, bins + 1)
    tp = ((d["high"] + d["low"] + d["close"]) / 3.0).to_numpy(dtype=float)
    vol = d["volume"].fillna(0.0).to_numpy(dtype=float)
    idx = np.clip(np.searchsorted(edges, tp, side="right") - 1, 0, bins - 1)
    vol_bins = np.zeros(bins)
    np.add.at(vol_bins, idx, vol)
    total = float(vol_bins.sum())
    if total <= 0:
        return {"bins": [], "poc": None, "vah": None, "val": None, "motivo": "sem volume no período"}
    poc_i = int(np.argmax(vol_bins))
    # Value area: expande a partir do POC para o vizinho de maior volume até 70%
    left = right = poc_i
    acc = float(vol_bins[poc_i])
    while acc < value_area * total and (left > 0 or right < bins - 1):
        vl = vol_bins[left - 1] if left > 0 else -1.0
        vr = vol_bins[right + 1] if right < bins - 1 else -1.0
        if vr >= vl:
            right += 1
            acc += float(vol_bins[right])
        else:
            left -= 1
            acc += float(vol_bins[left])
    out_bins = []
    mean_v = float(vol_bins.mean())
    for i in range(bins):
        v = float(vol_bins[i])
        prev_v = float(vol_bins[i - 1]) if i > 0 else -1.0
        next_v = float(vol_bins[i + 1]) if i < bins - 1 else -1.0
        is_poc = i == poc_i
        is_hvn = bool(v > mean_v and v >= prev_v and v >= next_v and not is_poc)
        is_lvn = bool(v < mean_v and v <= prev_v and v <= next_v)
        out_bins.append({
            "bin_low": float(edges[i]), "bin_high": float(edges[i + 1]), "volume": v,
            "is_poc": is_poc, "is_hvn": is_hvn, "is_lvn": is_lvn,
        })
    return {
        "bins": out_bins, "poc": float((edges[poc_i] + edges[poc_i + 1]) / 2),
        "vah": float(edges[right + 1]), "val": float(edges[left]),
        "poc_bin_idx": poc_i, "value_area_pct": acc / total, "lookback_barras": int(len(d)),
        "motivo": None,
    }


def pivots(df: pd.DataFrame, window: int = 5, tolerance: float = 0.0075, max_levels: int = 5) -> list[dict[str, Any]]:
    """Pivôs de 5 barras (topo/fundo) agrupados em ±0,75%; retorna até 5 suportes e 5 resistências."""
    n = len(df)
    half = window // 2
    if n < window + 1:
        return []
    highs = df["high"].to_numpy(dtype=float)
    lows = df["low"].to_numpy(dtype=float)
    close_last = float(df["close"].iloc[-1])
    raw: list[tuple[str, float]] = []
    for i in range(half, n - half):
        h = highs[i]
        if all(h > highs[i - j] for j in range(1, half + 1)) and all(h > highs[i + j] for j in range(1, half + 1)):
            raw.append(("resistencia", float(h)))
        l = lows[i]
        if all(l < lows[i - j] for j in range(1, half + 1)) and all(l < lows[i + j] for j in range(1, half + 1)):
            raw.append(("suporte", float(l)))
    clusters: list[dict[str, Any]] = []
    for kind, price in sorted(raw, key=lambda x: x[1]):
        placed = False
        for c in clusters:
            if c["kind"] == kind and abs(price - c["price_media"]) / max(c["price_media"], 1e-9) <= tolerance:
                c["precos"].append(price)
                c["price_media"] = float(np.mean(c["precos"]))
                c["strength"] = len(c["precos"])
                placed = True
                break
        if not placed:
            clusters.append({"kind": kind, "price_media": price, "precos": [price], "strength": 1})
    # Reclassifica pelo preço atual: acima = resistência, abaixo = suporte
    sup = sorted([c for c in clusters if c["price_media"] < close_last], key=lambda c: -c["price_media"])
    res = sorted([c for c in clusters if c["price_media"] > close_last], key=lambda c: c["price_media"])
    out = []
    for c in sup[:max_levels]:
        out.append({"kind": "suporte", "price": round(c["price_media"], 4), "strength": int(c["strength"])})
    for c in res[:max_levels]:
        out.append({"kind": "resistencia", "price": round(c["price_media"], 4), "strength": int(c["strength"])})
    return out


def _slope(y: np.ndarray) -> float:
    """Inclinação absoluta (unidades de preço por barra) via regressão linear simples."""
    x = np.arange(len(y), dtype=float)
    xm, ym = x.mean(), y.mean()
    den = ((x - xm) ** 2).sum()
    if den == 0:
        return 0.0
    return float(((x - xm) * (y - ym)).sum() / den)


def regime(df: pd.DataFrame, tech: dict[str, Any]) -> dict[str, Any]:
    close = df["close"]
    last = float(close.iloc[-1])
    sma50_s = sma(close, 50).dropna()
    s200 = _last(sma(close, 200))
    s50 = _last(sma50_s)
    adx_v = tech.get("adx14")
    atr_v = tech.get("atr14")
    trend = "indefinido"
    slope = None
    slope_pct = None
    if s200 is not None and s50 is not None and len(sma50_s) >= 20:
        y = sma50_s.tail(20).to_numpy(dtype=float)
        slope = _slope(y)
        slope_pct = slope / s50 * 100.0 if s50 else None
        if last > s200 and slope > 0:
            trend = "alta"
        elif last < s200 and slope < 0:
            trend = "baixa"
        else:
            trend = "lateral"
    if adx_v is None:
        forca = "indefinida"
    elif adx_v < 20:
        forca = "fraca"
    elif adx_v <= 40:
        forca = "moderada"
    else:
        forca = "forte"
    vol_pct = (atr_v / last) if (atr_v is not None and last > 0) else None
    if vol_pct is None:
        volatilidade = "indefinida"
    elif vol_pct < 0.02:
        volatilidade = "baixa"
    elif vol_pct <= 0.04:
        volatilidade = "média"
    else:
        volatilidade = "alta"
    return {
        "tendencia": trend, "forca": forca, "volatilidade": volatilidade,
        "forca_adx": adx_v, "volatilidade_atr_pct": vol_pct,
        "sma50_slope_20d": slope, "sma50_slope_20d_pct": slope_pct,
        "preco_vs_sma200": (last / s200 - 1.0) if s200 else None,
        "preco_vs_sma50": (last / s50 - 1.0) if s50 else None,
        "nota": "Classificação descritiva por regras fixas (SMA200, inclinação da SMA50 em 20 dias, ADX e ATR/close); não é previsão.",
    }


def _cross_info(fast: pd.Series, slow: pd.Series) -> dict[str, Any]:
    diff = (fast - slow).dropna()
    if len(diff) < 2:
        return {"tipo": None, "data": None}
    signs = np.sign(diff.to_numpy(dtype=float))
    changes = np.where(signs[1:] != signs[:-1])[0]
    if len(changes) == 0:
        return {"tipo": None, "data": None}
    idx = changes[-1] + 1
    tipo = "golden_cross" if signs[idx] > 0 else "death_cross"
    return {"tipo": tipo, "data": diff.index[idx].isoformat() if hasattr(diff.index[idx], "isoformat") else str(diff.index[idx])}


# ---------------------------------------------------------------------------
# Cálculo principal
# ---------------------------------------------------------------------------

def compute_technical(df: pd.DataFrame, *, min_bars: int = MIN_BARRAS_PADRAO) -> dict[str, Any]:
    """Calcula o snapshot técnico mais recente.

    df precisa ter colunas: date, open, high, low, close, volume, volume_fin
    (preços já ajustados; close é o fechamento ajustado). Ordenado por data.
    Retorna dict com escalares (para indicators_tech), 'tech_levels',
    'volume_profile' e 'tech_meta'.
    """
    df = df.copy()
    df["date"] = pd.to_datetime(df["date"])
    df = df.sort_values("date").reset_index(drop=True)
    n = len(df)
    meta: dict[str, Any] = {"barras": int(n), "data_ultima": df["date"].iloc[-1].date().isoformat() if n else None,
                            "min_barras": min_bars}
    if n < min_bars:
        meta["motivo"] = f"menos de {min_bars} barras (há {n})"
        return {"tech": {"barras": int(n), "tech_meta": meta}, "levels": [], "profile": {"bins": [], "poc": None, "vah": None, "val": None, "motivo": meta["motivo"]}}

    h, l, c = df["high"], df["low"], df["close"]
    v = df["volume"].fillna(0.0).astype(float)
    vf = df["volume_fin"].fillna(0.0).astype(float)

    s20, s50, s200 = sma(c, 20), sma(c, 50), sma(c, 200)
    e9, e21 = ema(c, 9), ema(c, 21)
    ema12, ema26 = ema(c, 12), ema(c, 26)
    macd = ema12 - ema26
    macd_signal = ema(macd, 9)
    macd_hist = macd - macd_signal
    rsi = rsi_wilder(c, 14)
    adx, di_plus, di_minus = adx_wilder(h, l, c, 14)
    atr = atr_wilder(h, l, c, 14)
    bb_mid = sma(c, 20)
    bb_std = c.rolling(20, min_periods=20).std(ddof=0)
    bb_upper, bb_lower = bb_mid + 2 * bb_std, bb_mid - 2 * bb_std
    bb_width = (bb_upper - bb_lower) / bb_mid.replace(0.0, np.nan)
    kel_mid = ema(c, 20)
    kel_upper, kel_lower = kel_mid + 1.5 * atr, kel_mid - 1.5 * atr
    kel_width = (kel_upper - kel_lower) / kel_mid.replace(0.0, np.nan)

    ll14, hh14 = l.rolling(14, min_periods=14).min(), h.rolling(14, min_periods=14).max()
    k_raw = 100.0 * (c - ll14) / (hh14 - ll14).replace(0.0, np.nan)
    k_raw = k_raw.fillna(50.0).where(ll14.notna(), np.nan)
    stoch_k = sma(k_raw, 3)
    stoch_d = sma(stoch_k, 3)
    tp = (h + l + c) / 3.0
    cci = pd.Series(np.nan, index=df.index)
    if n >= 20:
        tp_sma = tp.rolling(20, min_periods=20).mean()
        mad = tp.rolling(20, min_periods=20).apply(lambda x: np.mean(np.abs(x - x.mean())), raw=True)
        cci = (tp - tp_sma) / (0.015 * mad.replace(0.0, np.nan))
    willr = -100.0 * (hh14 - c) / (hh14 - ll14).replace(0.0, np.nan)
    roc12 = (c / c.shift(12) - 1.0) * 100.0
    don_up = h.rolling(20, min_periods=20).max()
    don_lo = l.rolling(20, min_periods=20).min()

    obv = obv_series(c, v)
    adl = ad_line_series(h, l, c, v)
    chaikin = ema(adl, 3) - ema(adl, 10)
    mfi = mfi_series(h, l, c, v, 14)
    vol_avg20 = v.rolling(20, min_periods=20).mean()
    vol_rel = v / vol_avg20.replace(0.0, np.nan)
    vol_std = v.rolling(20, min_periods=20).std(ddof=0)
    vol_z = (v - vol_avg20) / vol_std.replace(0.0, np.nan)

    ret = c.pct_change()
    amihud = (ret.abs() / vf.replace(0.0, np.nan) * 1e6).rolling(21, min_periods=21).mean()
    drawdown = c / c.cummax() - 1.0
    obv_slope = obv.rolling(20, min_periods=20).apply(lambda x: _slope(np.asarray(x, dtype=float)), raw=True)

    # Roll spread (21 dias): 2*sqrt(-cov(Δp_t, Δp_{t-1})) se cov < 0
    dprice = c.diff()
    roll = pd.Series(np.nan, index=df.index)
    if n >= 22:
        cov = dprice.rolling(21, min_periods=21).cov(dprice.shift(1))
        roll = 2.0 * np.sqrt((-cov).clip(lower=0.0))
        roll = roll.where(cov < 0, np.nan)

    tech: dict[str, Any] = {
        "sma20": _last(s20), "sma50": _last(s50), "sma200": _last(s200),
        "ema9": _last(e9), "ema21": _last(e21),
        "macd": _last(macd), "macd_signal": _last(macd_signal), "macd_hist": _last(macd_hist),
        "rsi14": _last(rsi), "stoch_k": _last(stoch_k), "stoch_d": _last(stoch_d),
        "adx14": _last(adx), "di_plus": _last(di_plus), "di_minus": _last(di_minus),
        "atr14": _last(atr), "bb_upper": _last(bb_upper), "bb_lower": _last(bb_lower), "bb_width": _last(bb_width),
        "keltner_upper": _last(kel_upper), "keltner_lower": _last(kel_lower), "keltner_width": _last(kel_width),
        "obv": _last(obv), "obv_slope": _last(obv_slope), "ad_line": _last(adl), "chaikin": _last(chaikin),
        "mfi14": _last(mfi), "volume_rel": _last(vol_rel), "volume_z": _last(vol_z),
        "vol_avg20": _last(vol_avg20), "amihud21": _last(amihud), "drawdown": _last(drawdown),
        "cci20": _last(cci), "willr14": _last(willr), "roc12": _last(roc12),
        "donchian_upper": _last(don_up), "donchian_lower": _last(don_lo),
        "roll_spread": _last(roll), "barras": int(n),
    }

    meta["cruzamentos"] = {
        "sma50_sma200": _cross_info(s50, s200),
        "ema9_ema21": _cross_info(e9, e21),
        "macd_sinal": _cross_info(macd, macd_signal),
    }
    meta["regime"] = regime(df, tech)

    # Leituras neutras e condicionadas (sem recomendação)
    leituras: list[dict[str, str]] = []

    def ler(nome: str, valor: float | None, texto: str) -> None:
        if valor is not None:
            leituras.append({"indicador": nome, "valor": round(valor, 4), "leitura": texto})

    r = tech["rsi14"]
    if r is not None:
        if r >= 70:
            txt = f"RSI 14 em {r:.1f}: acima de 70 é zona convencionalmente chamada de sobrecompra. O indicador mede a velocidade da alta; não indica reversão."
        elif r <= 30:
            txt = f"RSI 14 em {r:.1f}: abaixo de 30 é zona convencionalmente chamada de sobrevenda. O indicador mede a velocidade da queda; não indica reversão."
        else:
            txt = f"RSI 14 em {r:.1f}: zona intermediária (entre 30 e 70), sem extremo estatístico pelo critério convencional."
        ler("RSI 14", r, txt)
    m = tech["macd_hist"]
    if m is not None:
        ler("MACD (12,26,9)", m, f"Histograma do MACD em {m:.4f}; positivo indica que a linha MACD está acima da sinal no fechamento, negativo o contrário. É um indicador de momento, não uma previsão.")
    a = tech["adx14"]
    if a is not None:
        ler("ADX 14", a, f"ADX 14 em {a:.1f}: abaixo de 20 sugere tendência fraca; entre 20 e 40, moderada; acima de 40, forte. O ADX mede intensidade da tendência, não direção.")
    k = tech["stoch_k"]
    if k is not None:
        if k >= 80:
            txt = f"Estocástico %K em {k:.1f}: acima de 80 é a faixa convencional de sobrecompra; mede onde o fechamento está dentro da faixa recente."
        elif k <= 20:
            txt = f"Estocástico %K em {k:.1f}: abaixo de 20 é a faixa convencional de sobrevenda."
        else:
            txt = f"Estocástico %K em {k:.1f}: faixa intermediária."
        ler("Estocástico (14,3,3)", k, txt)
    b = tech["bb_width"]
    if b is not None:
        ler("Bollinger (20,2σ)", b, f"Largura das bandas em {b * 100:.2f}% do preço médio; compressão indica menor dispersão recente e expansão, maior. Não antecipa direção.")
    am = tech["mfi14"]
    if am is not None:
        txt = f"MFI 14 em {am:.1f}: " + ("acima de 80 é faixa convencional de sobrecompra de fluxo." if am >= 80 else ("abaixo de 20 é faixa convencional de sobrevenda de fluxo." if am <= 20 else "faixa intermediária (20–80)."))
        ler("MFI 14", am, txt)
    vr = tech["volume_rel"]
    if vr is not None:
        ler("Volume relativo (20)", vr, f"Volume do último pregão em {vr:.2f}× a média de 20 sessões. Leitura descritiva da participação relativa; não implica continuação do movimento.")
    meta["leituras"] = leituras
    meta["nota_metodologica"] = "Indicadores calculados sobre preços ajustados e volume bruto; leituras são estatísticas descritivas, não previsões nem recomendações."

    prof = volume_profile(df)
    levels = pivots(df)
    meta["volume_profile_resumo"] = {k: v for k, v in prof.items() if k != "bins"}
    return {"tech": {**tech, "tech_meta": meta}, "levels": levels, "profile": prof}


def dias_sem_negocio(datas_ativo: set, datas_mercado: list, ultima_data, janela: int = 63) -> int | None:
    """Conta dias de negociação do mercado (últimas `janela` sessões) sem negócio para o ativo."""
    ds = [d for d in datas_mercado if d <= ultima_data]
    if not ds:
        return None
    ds = ds[-janela:]
    return sum(1 for d in ds if d not in datas_ativo)
