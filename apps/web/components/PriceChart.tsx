"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ColorType, CrosshairMode, LineStyle, createChart,
  type IChartApi, type SeriesMarker, type Time,
} from "lightweight-charts";
import type { QuoteBar } from "@/lib/queries";
import { fmtCompactNumber, fmtDate, fmtNum, fmtSignedPct } from "@/lib/format";
import { bollinger, ema, sma } from "@/lib/ta";

type Period = "3m" | "1a" | "5a" | "max";
type ChartType = "candles" | "line";
type OverlayKey = "sma20" | "sma50" | "sma200" | "ema9" | "ema21" | "bollinger";

const PERIOD_LABELS: { key: Period; label: string }[] = [
  { key: "3m", label: "3m" },
  { key: "1a", label: "1a" },
  { key: "5a", label: "5a" },
  { key: "max", label: "máx" },
];

const OVERLAY_DEFS: { key: OverlayKey; label: string; colorKey: string }[] = [
  { key: "sma20", label: "SMA 20", colorKey: "accent" },
  { key: "sma50", label: "SMA 50", colorKey: "info" },
  { key: "sma200", label: "SMA 200", colorKey: "violet" },
  { key: "ema9", label: "EMA 9", colorKey: "pos" },
  { key: "ema21", label: "EMA 21", colorKey: "warn" },
  { key: "bollinger", label: "Bollinger (20, 2σ)", colorKey: "muted" },
];

function alpha(hex: string, a: number): string {
  const m = hex.trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) return `rgba(233,181,74,${a})`;
  const int = parseInt(m[1], 16);
  return `rgba(${(int >> 16) & 255},${(int >> 8) & 255},${int & 255},${a})`;
}

function parseDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function cutoffFor(period: Period, lastDate: string): string {
  if (period === "max") return "0000-01-01";
  const d = parseDate(lastDate);
  const months = period === "3m" ? 3 : period === "1a" ? 12 : 60;
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}

function timeKey(t: Time): string {
  if (typeof t === "string") return t;
  if (typeof t === "number") return new Date(t * 1000).toISOString().slice(0, 10);
  return `${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;
}

export default function PriceChart({
  quotes, actions = [], mode = "overview", title, initialPeriod = "1a", heightClass = "chart-box",
}: {
  quotes: QuoteBar[];
  actions?: { type: string; ex_date: string | null; value_per_share: number | null; source: string }[];
  mode?: "overview" | "technical";
  title?: string;
  initialPeriod?: Period;
  heightClass?: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [period, setPeriod] = useState<Period>(initialPeriod);
  const [chartType, setChartType] = useState<ChartType>(mode === "technical" ? "candles" : "line");
  const [adjusted, setAdjusted] = useState(true);
  const [overlays, setOverlays] = useState<OverlayKey[]>(mode === "technical" ? ["sma20", "sma50"] : []);
  const [themeTick, setThemeTick] = useState(0);
  const [hover, setHover] = useState<QuoteBar | null>(null);
  const overlaysKey = overlays.slice().sort().join(",");

  useEffect(() => {
    const obs = new MutationObserver(() => setThemeTick((t) => t + 1));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);

  const lastDate = quotes.length ? quotes[quotes.length - 1].date : null;
  const visible = useMemo(() => {
    if (!lastDate) return [];
    const cut = cutoffFor(period, lastDate);
    return quotes.filter((q) => q.date >= cut);
  }, [quotes, period, lastDate]);

  const drawdown = useMemo(() => {
    if (visible.length < 2) return null;
    let peak = -Infinity;
    let mdd = 0;
    for (const q of visible) {
      const p = adjusted ? q.close_adj : q.close;
      if (p > peak) peak = p;
      if (peak > 0) mdd = Math.min(mdd, p / peak - 1);
    }
    return mdd;
  }, [visible, adjusted]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || !lastDate || visible.length === 0) return;
    const css = getComputedStyle(document.documentElement);
    const v = (name: string, fb: string) => css.getPropertyValue(name).trim() || fb;
    const colors = {
      surface: v("--surface", "#0e1d19"),
      text: v("--text", "#eef6f2"),
      muted: v("--muted", "#8aa39b"),
      border: v("--border", "#1d3a32"),
      grid: v("--grid-line", "rgba(255,255,255,0.06)"),
      accent: v("--accent", "#e9b54a"),
      accentInk: v("--accent-ink", "#1d1403"),
      pos: v("--pos", "#3ddc97"),
      neg: v("--neg", "#ff6b6b"),
      info: v("--info", "#62b6ff"),
      violet: v("--violet", "#b39bfb"),
      warn: "#ff9f6b",
    };

    const chart: IChartApi = createChart(el, {
      width: el.clientWidth || 600,
      height: el.clientHeight || 370,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: colors.muted,
        fontFamily: "Inter, system-ui, sans-serif",
        fontSize: 11,
      },
      grid: { vertLines: { color: colors.grid }, horzLines: { color: colors.grid } },
      rightPriceScale: { borderColor: colors.border, scaleMargins: { top: 0.07, bottom: 0.25 } },
      timeScale: { borderColor: colors.border, rightOffset: 4, minBarSpacing: 4 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: alpha(colors.accent, 0.55), width: 1, style: LineStyle.Dashed, labelBackgroundColor: colors.surface },
        horzLine: { color: alpha(colors.accent, 0.55), width: 1, style: LineStyle.Dashed, labelBackgroundColor: colors.surface },
      },
      localization: {
        locale: "pt-BR",
        priceFormatter: (p: number) => p.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true },
    });

    const priceOf = (q: QuoteBar) => {
      if (!adjusted) return { open: q.open, high: q.high, low: q.low, close: q.close };
      const f = q.close > 0 ? q.close_adj / q.close : 1;
      return { open: q.open * f, high: q.high * f, low: q.low * f, close: q.close_adj };
    };
    const visibleKeys = new Set(visible.map((q) => q.date));
    const byTime = new Map<string, QuoteBar>(visible.map((q) => [q.date, q]));

    const mainSeries: any = chartType === "candles"
      ? chart.addCandlestickSeries({
          upColor: colors.pos, downColor: colors.neg, borderVisible: false, wickUpColor: colors.pos, wickDownColor: colors.neg,
          priceFormat: { type: "price", precision: 2, minMove: 0.01 },
        })
      : chart.addAreaSeries({
          lineColor: colors.accent, lineWidth: 2, topColor: alpha(colors.accent, 0.22), bottomColor: alpha(colors.accent, 0.01),
          priceFormat: { type: "price", precision: 2, minMove: 0.01 },
        });
    if (chartType === "candles") {
      mainSeries.setData(visible.map((q) => ({ time: q.date as Time, ...priceOf(q) })));
    } else {
      mainSeries.setData(visible.map((q) => ({ time: q.date as Time, value: priceOf(q).close })));
    }

    // volume no rodapé do gráfico
    const volumeSeries = chart.addHistogramSeries({
      priceFormat: { type: "volume" }, priceScaleId: "vol", lastValueVisible: false, priceLineVisible: false,
    });
    volumeSeries.setData(visible.map((q, i) => ({
      time: q.date as Time, value: q.volume,
      color: alpha(q.close >= (i > 0 ? visible[i - 1].close : q.open) ? colors.pos : colors.neg, 0.32),
    })));
    chart.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });

    // marcadores de proventos (eventos por ação; brapi quando disponível)
    const markers: SeriesMarker<Time>[] = [];
    for (const a of actions) {
      if (!a.ex_date || a.value_per_share === null || a.value_per_share === undefined) continue;
      const match = visible.find((q) => q.date >= (a.ex_date as string));
      if (!match || !visibleKeys.has(match.date)) continue;
      const tipo = a.type === "JCP" ? "JCP" : a.type === "DIV" ? "DIV" : a.type;
      markers.push({
        time: match.date as Time, position: "belowBar", color: colors.accent, shape: "arrowUp",
        text: `${tipo} R$ ${Number(a.value_per_share).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      });
    }
    markers.sort((a, b) => String(a.time).localeCompare(String(b.time)));
    if (typeof mainSeries.setMarkers === "function") mainSeries.setMarkers(markers);

    // overlays técnicos (calculados no navegador para visualização; snapshot oficial fica em indicators_tech)
    if (mode === "technical" && overlays.length > 0) {
      const factorAll = quotes.map((q) => (adjusted && q.close > 0 ? q.close_adj / q.close : 1));
      const closes = quotes.map((q, i) => (adjusted ? q.close_adj : q.close));
      const startIdx = Math.max(0, quotes.findIndex((q) => q.date === visible[0].date));
      const firstVis = visible[0].date;
      const addLine = (values: (number | null)[], color: string, lineStyle: LineStyle, width: 1 | 2) => {
        const data = values.slice(startIdx).map((val, k) => (val === null || Number.isNaN(val) ? null : { time: visible[k].date as Time, value: val })).filter(Boolean) as { time: Time; value: number }[];
        if (!data.length) return;
        const s = chart.addLineSeries({ color, lineWidth: width, lineStyle, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
        s.setData(data);
      };
      void factorAll; void firstVis;
      for (const key of overlays) {
        if (key === "sma20") addLine(sma(closes, 20), colors.accent, LineStyle.Solid, 2);
        else if (key === "sma50") addLine(sma(closes, 50), colors.info, LineStyle.Solid, 2);
        else if (key === "sma200") addLine(sma(closes, 200), colors.violet, LineStyle.Solid, 2);
        else if (key === "ema9") addLine(ema(closes, 9), colors.pos, LineStyle.Solid, 1);
        else if (key === "ema21") addLine(ema(closes, 21), colors.warn, LineStyle.Solid, 1);
        else if (key === "bollinger") {
          const b = bollinger(closes, 20, 2);
          addLine(b.upper, colors.muted, LineStyle.Dashed, 1);
          addLine(b.lower, colors.muted, LineStyle.Dashed, 1);
        }
      }
    }

    chart.timeScale().fitContent();

    const onMove = (param: any) => {
      if (!param || !param.time) return;
      const key = timeKey(param.time as Time);
      const q = byTime.get(key);
      setHover(q ?? null);
    };
    chart.subscribeCrosshairMove(onMove);

    const ro = new ResizeObserver(() => {
      if (!boxRef.current) return;
      const w = boxRef.current.clientWidth;
      const h = boxRef.current.clientHeight;
      if (w > 0 && h > 0) chart.applyOptions({ width: w, height: h });
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
    };
  }, [quotes, actions, visible, period, chartType, adjusted, overlays, mode, themeTick, lastDate, overlaysKey]);

  if (!lastDate) {
    return (
      <div className="chart-card">
        <div className="chart-head"><span className="chart-title">{title ?? "Preço e volume"}</span></div>
        <div className="empty-state" style={{ border: 0, borderRadius: 0 }}>Sem cotações públicas para este ativo.</div>
      </div>
    );
  }

  const fallbackLast = visible.length ? visible[visible.length - 1] : null;
  const shown = hover ?? fallbackLast;
  const shownPrice = shown ? (adjusted ? { open: shown.open * (shown.close > 0 ? shown.close_adj / shown.close : 1), high: shown.high * (shown.close > 0 ? shown.close_adj / shown.close : 1), low: shown.low * (shown.close > 0 ? shown.close_adj / shown.close : 1), close: shown.close_adj } : shown) : null;
  const hasEvents = actions.some((a) => a.ex_date && a.value_per_share !== null);

  return (
    <div className="chart-card">
      <div className="chart-head">
        <div>
          <div className="chart-title">{title ?? (mode === "technical" ? "Candles, volume e overlays" : "Preço e volume")}</div>
          <div className="tiny muted">Fechamento diário · preços {adjusted ? "ajustados a proventos" : "brutos"} · COTAHIST/B3</div>
        </div>
        <div className="row" style={{ gap: 7 }}>
          <div className="segmented" role="group" aria-label="Período do gráfico">
            {PERIOD_LABELS.map((p) => (
              <button key={p.key} type="button" className={`seg-btn ${period === p.key ? "active" : ""}`} aria-pressed={period === p.key} onClick={() => setPeriod(p.key)}>{p.label}</button>
            ))}
          </div>
          <div className="segmented" role="group" aria-label="Tipo de gráfico">
            <button type="button" className={`seg-btn ${chartType === "candles" ? "active" : ""}`} aria-pressed={chartType === "candles"} onClick={() => setChartType("candles")}>Candles</button>
            <button type="button" className={`seg-btn ${chartType === "line" ? "active" : ""}`} aria-pressed={chartType === "line"} onClick={() => setChartType("line")}>Linha</button>
          </div>
          <div className="segmented" role="group" aria-label="Ajuste de proventos">
            <button type="button" className={`seg-btn ${adjusted ? "active" : ""}`} aria-pressed={adjusted} onClick={() => setAdjusted(true)}>Ajustado</button>
            <button type="button" className={`seg-btn ${!adjusted ? "active" : ""}`} aria-pressed={!adjusted} onClick={() => setAdjusted(false)}>Bruto</button>
          </div>
        </div>
      </div>
      {mode === "technical" && (
        <div className="chart-head" style={{ paddingTop: 9, paddingBottom: 9 }}>
          <span className="tiny muted">Overlays:</span>
          <div className="chip-row">
            {OVERLAY_DEFS.map((o) => {
              const on = overlays.includes(o.key);
              return (
                <button key={o.key} type="button" className={`chip ${on ? "active" : ""}`} aria-pressed={on}
                  onClick={() => setOverlays((cur) => on ? cur.filter((k) => k !== o.key) : [...cur, o.key])}>
                  {o.label}
                </button>
              );
            })}
            <span className="chip" aria-disabled="true" title="Sem dados intradiários no contrato de fontes; VWAP acumulado não é exibido." style={{ opacity: 0.55, cursor: "not-allowed" }}>VWAP — sem intraday</span>
          </div>
        </div>
      )}
      <div className="chart-legend" aria-live="off">
        {shown && shownPrice ? (
          <>
            <span><b>{fmtDate(shown.date)}</b></span>
            <span>A <b>{fmtNum(shownPrice.open)}</b></span>
            <span>M <b>{fmtNum(shownPrice.high)}</b></span>
            <span>m <b>{fmtNum(shownPrice.low)}</b></span>
            <span>F <b>{fmtNum(shownPrice.close)}</b></span>
            <span>Vol <b>{fmtCompactNumber(shown.volume)}</b></span>
          </>
        ) : <span>Sem dados no período.</span>}
      </div>
      <div style={{ position: "relative" }}>
        <p className="sr-only">
          Gráfico de preço de fechamento com volume, período {period}, tipo {chartType === "candles" ? "candles" : "linha"}, série {adjusted ? "ajustada" : "bruta"}.
          O último fechamento e o volume estão no rodapé do gráfico; os valores de todos os indicadores técnicos estão na seção “Resumo do snapshot técnico”.
        </p>
        <div ref={boxRef} className={heightClass} />
      </div>
      <div className="chart-foot">
        <span>
          Drawdown máximo no período: <b className={drawdown !== null && drawdown < 0 ? "neg" : ""}>{drawdown === null ? "N/A" : fmtSignedPct(drawdown * 100)}</b> · barras exibidas: {visible.length}
        </span>
        <span>
          {hasEvents
            ? "Marcadores: proventos por ação (brapi). "
            : "Sem eventos de proventos por ação (brapi) — marcadores indisponíveis; DY usa CVM (aproximado). "}
          {adjusted ? "Série ajustada: retorno total retroajustado; sem eventos = bruta." : "Série bruta (sem ajuste)."}
        </span>
      </div>
    </div>
  );
}
