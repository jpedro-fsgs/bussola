import { describe, expect, it } from "vitest";
import {
  csvNumber, fmtBRL, fmtCompactBRL, fmtDate, fmtNum, fmtPct, fmtRatio, fmtSignedPct, normalizeTicker, toNumber,
} from "@/lib/format";
import { adx, atr, bollinger, ema, lastValue, macd, rsi, sma, stochastic } from "@/lib/ta";

describe("formatação pt-BR", () => {
  it("formata moeda, compacto e percentuais", () => {
    expect(fmtBRL(1234.56).replace(/\u00a0/g, " ")).toBe("R$ 1.234,56");
    expect(fmtCompactBRL(529_000_000_000)).toBe("R$ 529,00 bi");
    expect(fmtNum(1234.5)).toBe("1.234,50");
    expect(fmtPct(0.0859)).toBe("8,59%");
    expect(fmtSignedPct(0.6053)).toBe("+0,61%");
    expect(fmtSignedPct(-1.2)).toBe("-1,20%");
    expect(fmtRatio(4.803)).toBe("4,80×");
  });

  it("N/A nunca vira zero", () => {
    expect(toNumber(null)).toBeNull();
    expect(toNumber(undefined)).toBeNull();
    expect(toNumber("")).toBeNull();
    expect(fmtNum(null)).toBe("N/A");
    expect(fmtBRL(null)).toBe("N/A");
    expect(fmtPct(undefined)).toBe("N/A");
    expect(fmtPct(0)).toBe("0,00%");
    expect(toNumber("abc")).toBeNull();
  });

  it("datas ISO não sofrem deslocamento de fuso", () => {
    expect(fmtDate("2026-12-23")).toBe("23/12/2026");
    expect(fmtDate("2025-01-20T00:00:00Z")).toBe("20/01/2025");
    expect(fmtDate(null)).toBe("N/A");
  });

  it("ticker e CSV", () => {
    expect(normalizeTicker(" petr4 ")).toBe("PETR4");
    expect(csvNumber(12.345, 2)).toBe("12,35");
    expect(csvNumber(null)).toBe("");
  });
});

describe("indicadores técnicos (espelho do ETL)", () => {
  it("SMA e EMA com seed SMA", () => {
    const v = Array.from({ length: 10 }, (_, i) => i + 1);
    const s = sma(v, 3);
    expect(s[2]).toBe(2);
    expect(s[9]).toBe(9);
    expect(s[1]).toBeNull();
    const e = ema(v, 3);
    expect(e[2]).toBe(2);
    expect(e[3]).toBe(3);
    expect(e[9]).toBe(9);
  });

  it("RSI Wilder em tendência e estabilidade", () => {
    expect(lastValue(rsi(Array.from({ length: 40 }, (_, i) => i + 1), 14))).toBe(100);
    expect(lastValue(rsi(Array.from({ length: 40 }, (_, i) => 40 - i), 14))).toBe(0);
    expect(lastValue(rsi(new Array(40).fill(5), 14))).toBe(50);
  });

  it("ATR, MACD, Bollinger, ADX e estocástico", () => {
    const n = 260;
    const closes = Array.from({ length: n }, (_, i) => 10 + i * 0.08);
    const highs = closes.map((c) => c + 0.2);
    const lows = closes.map((c) => c - 0.2);
    expect(lastValue(atr(highs, lows, closes, 14))).toBeCloseTo(0.4, 5);
    const m = macd(closes);
    expect(m.macd[n - 1]).toBeGreaterThan(0);
    expect(m.signal[n - 1]).not.toBeNull();
    const b = bollinger(closes);
    expect((b.upper[n - 1] as number) > closes[n - 1]).toBe(true);
    expect((b.lower[n - 1] as number) < closes[n - 1]).toBe(true);
    const a = adx(highs, lows, closes);
    expect(lastValue(a.adx)).toBeGreaterThan(40);
    expect((lastValue(a.plus) as number) > (lastValue(a.minus) as number)).toBe(true);
    const st = stochastic(highs, lows, closes);
    expect(lastValue(st.k)).toBeGreaterThan(80);
    expect(lastValue(st.d)).not.toBeNull();
  });
});
