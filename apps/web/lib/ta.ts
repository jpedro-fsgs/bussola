/**
 * Indicadores técnicos para VISUALIZAÇÃO no navegador (overlays e painéis).
 * Espelham as convenções do ETL Python (RSI/ATR/ADX Wilder; EMA com seed SMA).
 * Os números "oficiais" da ficha vêm da tabela indicators_tech (snapshot do ETL).
 */

export type Maybe = number | null;

export function sma(values: number[], period: number): Maybe[] {
  const out: Maybe[] = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function ema(values: number[], period: number): Maybe[] {
  const out: Maybe[] = new Array(values.length).fill(null);
  if (values.length < period) return out;
  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i];
  seed /= period;
  out[period - 1] = seed;
  const alpha = 2 / (period + 1);
  let prev = seed;
  for (let i = period; i < values.length; i++) {
    prev = alpha * values[i] + (1 - alpha) * prev;
    out[i] = prev;
  }
  return out;
}

function rmaFrom(values: number[], period: number): Maybe[] {
  const out: Maybe[] = new Array(values.length).fill(null);
  if (values.length < period) return out;
  let seed = 0;
  for (let i = 0; i < period; i++) seed += values[i];
  seed /= period;
  out[period - 1] = seed;
  let prev = seed;
  for (let i = period; i < values.length; i++) {
    prev = (prev * (period - 1) + values[i]) / period;
    out[i] = prev;
  }
  return out;
}

export function rsi(closes: number[], period = 14): Maybe[] {
  const out: Maybe[] = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  const changes: number[] = [];
  for (let i = 1; i < closes.length; i++) changes.push(closes[i] - closes[i - 1]);
  const gains = changes.map((c) => Math.max(c, 0));
  const losses = changes.map((c) => Math.max(-c, 0));
  const ag = rmaFrom(gains, period);
  const al = rmaFrom(losses, period);
  for (let i = 0; i < changes.length; i++) {
    if (ag[i] === null || al[i] === null) continue;
    const g = ag[i] as number;
    const l = al[i] as number;
    out[i + 1] = l === 0 ? (g > 0 ? 100 : 50) : 100 - 100 / (1 + g / l);
  }
  return out;
}

export interface MacdSeries {
  macd: Maybe[];
  signal: Maybe[];
  hist: Maybe[];
}

export function macd(closes: number[], fast = 12, slow = 26, signalPeriod = 9): MacdSeries {
  const ef = ema(closes, fast);
  const es = ema(closes, slow);
  const line: Maybe[] = closes.map((_, i) => (ef[i] !== null && es[i] !== null ? (ef[i] as number) - (es[i] as number) : null));
  // signal = EMA da linha MACD a partir do primeiro valor não nulo
  const first = line.findIndex((v) => v !== null);
  const sig: Maybe[] = new Array(closes.length).fill(null);
  if (first >= 0) {
    const seg = line.slice(first).map((v) => v as number);
    const esig = ema(seg, signalPeriod);
    for (let i = 0; i < esig.length; i++) sig[first + i] = esig[i];
  }
  const hist: Maybe[] = line.map((v, i) => (v !== null && sig[i] !== null ? v - (sig[i] as number) : null));
  return { macd: line, signal: sig, hist };
}

export function trueRange(highs: number[], lows: number[], closes: number[]): number[] {
  const tr: number[] = new Array(closes.length).fill(0);
  for (let i = 0; i < closes.length; i++) {
    if (i === 0) {
      tr[i] = highs[i] - lows[i];
    } else {
      tr[i] = Math.max(highs[i] - lows[i], Math.abs(highs[i] - closes[i - 1]), Math.abs(lows[i] - closes[i - 1]));
    }
  }
  return tr;
}

export function atr(highs: number[], lows: number[], closes: number[], period = 14): Maybe[] {
  return rmaFrom(trueRange(highs, lows, closes), period);
}

export function adx(highs: number[], lows: number[], closes: number[], period = 14): { adx: Maybe[]; plus: Maybe[]; minus: Maybe[] } {
  const n = closes.length;
  const plusDM: number[] = new Array(n).fill(0);
  const minusDM: number[] = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const up = highs[i] - highs[i - 1];
    const down = lows[i - 1] - lows[i];
    plusDM[i] = up > down && up > 0 ? up : 0;
    minusDM[i] = down > up && down > 0 ? down : 0;
  }
  const tr = trueRange(highs, lows, closes);
  // descarta a primeira barra como no ETL (série começa em i=1)
  const sTR = rmaFrom(tr.slice(1), period);
  const sPlus = rmaFrom(plusDM.slice(1), period);
  const sMinus = rmaFrom(minusDM.slice(1), period);
  const plus: Maybe[] = new Array(n).fill(null);
  const minus: Maybe[] = new Array(n).fill(null);
  const dx: Maybe[] = new Array(n).fill(null);
  for (let i = 0; i < sTR.length; i++) {
    if (sTR[i] === null || sPlus[i] === null || sMinus[i] === null) continue;
    const t = sTR[i] as number;
    if (t === 0) continue;
    const p = (100 * (sPlus[i] as number)) / t;
    const m = (100 * (sMinus[i] as number)) / t;
    plus[i + 1] = p;
    minus[i + 1] = m;
    dx[i + 1] = p + m === 0 ? null : (100 * Math.abs(p - m)) / (p + m);
  }
  const adxOut: Maybe[] = new Array(n).fill(null);
  const first = dx.findIndex((v) => v !== null);
  if (first >= 0) {
    const seg = dx.slice(first).map((v) => (v === null ? 0 : v)); // não deve haver buracos após o início
    const e = rmaFrom(seg, period);
    for (let i = 0; i < e.length; i++) adxOut[first + i] = e[i];
  }
  return { adx: adxOut, plus, minus };
}

export function bollinger(closes: number[], period = 20, mult = 2): { mid: Maybe[]; upper: Maybe[]; lower: Maybe[] } {
  const mid = sma(closes, period);
  const upper: Maybe[] = new Array(closes.length).fill(null);
  const lower: Maybe[] = new Array(closes.length).fill(null);
  for (let i = period - 1; i < closes.length; i++) {
    const m = mid[i] as number;
    let v = 0;
    for (let j = i - period + 1; j <= i; j++) v += (closes[j] - m) ** 2;
    const sd = Math.sqrt(v / period);
    upper[i] = m + mult * sd;
    lower[i] = m - mult * sd;
  }
  return { mid, upper, lower };
}

export function stochastic(highs: number[], lows: number[], closes: number[], period = 14, kSmooth = 3, dSmooth = 3): { k: Maybe[]; d: Maybe[] } {
  const n = closes.length;
  const raw: Maybe[] = new Array(n).fill(null);
  for (let i = period - 1; i < n; i++) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      hh = Math.max(hh, highs[j]);
      ll = Math.min(ll, lows[j]);
    }
    raw[i] = hh === ll ? 50 : (100 * (closes[i] - ll)) / (hh - ll);
  }
  const smooth = (arr: Maybe[], p: number): Maybe[] => {
    const out: Maybe[] = new Array(arr.length).fill(null);
    for (let i = p - 1; i < arr.length; i++) {
      let s = 0;
      let ok = true;
      for (let j = i - p + 1; j <= i; j++) {
        if (arr[j] === null) { ok = false; break; }
        s += arr[j] as number;
      }
      if (ok) out[i] = s / p;
    }
    return out;
  };
  const k = smooth(raw, kSmooth);
  const d = smooth(k, dSmooth);
  return { k, d };
}

export function lastValue(series: Maybe[]): number | null {
  for (let i = series.length - 1; i >= 0; i--) if (series[i] !== null) return series[i] as number;
  return null;
}
