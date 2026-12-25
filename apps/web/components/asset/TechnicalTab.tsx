"use client";

import { useMemo } from "react";
import type { AssetData } from "@/lib/queries";
import PriceChart from "../PriceChart";
import { adx as adxSeries, macd as macdSeriesFn, rsi as rsiSeries, sma, stochastic as stochSeries, type Maybe } from "@/lib/ta";
import { fmtCompactNumber, fmtDate, fmtNum, fmtPct, fmtRatio, toNumber } from "@/lib/format";

function MiniPanel({
  title, value, series, guides = [], bars, caption, digits = 2,
}: {
  title: string;
  value: string;
  series: { values: Maybe[]; color: string; dashed?: boolean }[];
  guides?: number[];
  bars?: { values: number[]; colors: string[] } | null;
  caption?: string;
  digits?: number;
}) {
  const n = Math.min(180, Math.max(...series.map((s) => s.values.length), bars?.values.length ?? 0));
  if (n < 2) return <div className="panel-mini"><div className="pm-head"><span className="pm-title">{title}</span><span className="pm-val">N/A</span></div><div className="tiny muted" style={{ padding: "0 12px 10px" }}>barras insuficientes</div></div>;
  const sliced = series.map((s) => ({ ...s, vals: s.values.slice(-n) }));
  const barsVals = bars ? bars.values.slice(-n) : null;
  const barsColors = bars ? bars.colors.slice(-n) : null;
  const all: number[] = [...guides];
  for (const s of sliced) for (const v of s.vals) if (v !== null && Number.isFinite(v)) all.push(v);
  if (barsVals) for (const v of barsVals) if (Number.isFinite(v)) all.push(v);
  const min0 = all.length ? Math.min(...all) : 0;
  const max0 = all.length ? Math.max(...all) : 1;
  const pad = (max0 - min0) * 0.08 || Math.max(1e-6, Math.abs(max0) * 0.08) || 1;
  const min = min0 - pad, max = max0 + pad;
  const W = 300, H = 100, P = 7;
  const y = (v: number) => P + ((max - v) / (max - min)) * (H - 2 * P);
  const x = (i: number) => (n <= 1 ? 0 : (i / (n - 1)) * W);
  return (
    <div className="panel-mini">
      <div className="pm-head">
        <span className="pm-title">{title}</span>
        <span className="pm-val">{value}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`${title}: ${value}`}>
        {guides.map((g) => (
          <line key={g} x1={0} x2={W} y1={y(g)} y2={y(g)} stroke="var(--border-strong)" strokeDasharray="3 4" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        ))}
        {barsVals?.map((v, i) => {
          if (!Number.isFinite(v) || max <= min) return null;
          const yy = y(v);
          const bw = Math.max(1, (W / n) * 0.62);
          return <rect key={i} x={x(i) - bw / 2} y={yy} width={bw} height={Math.max(0, H - P - yy)} fill={barsColors?.[i] ?? "var(--border-strong)"} opacity={0.55} />;
        })}
        {sliced.map((s, k) => {
          const pts = s.vals.map((v, i) => (v === null || !Number.isFinite(v) ? null : { x: x(i), y: y(v), i })).filter(Boolean) as { x: number; y: number; i: number }[];
          if (pts.length < 2) return null;
          const d = pts.map((p, j) => `${j === 0 ? "M" : "L"}${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(" ");
          return <path key={k} d={d} fill="none" stroke={s.color} strokeWidth={1.6} strokeDasharray={s.dashed ? "4 4" : undefined} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />;
        })}
      </svg>
      {caption && <div className="tiny muted" style={{ padding: "0 12px 8px" }}>{caption}</div>}
    </div>
  );
}

export default function TechnicalTab({ data }: { data: AssetData }) {
  const { quotes, tech, actions, levels, volumeProfile } = data;
  const meta = (tech?.tech_meta ?? {}) as Record<string, any>;
  const series = useMemo(() => {
    if (quotes.length < 2) return null;
    const closes: number[] = [];
    const highs: number[] = [];
    const lows: number[] = [];
    const vols: number[] = [];
    for (const q of quotes) {
      const f = q.close > 0 ? q.close_adj / q.close : 1;
      closes.push(q.close_adj);
      highs.push(q.high * f);
      lows.push(q.low * f);
      vols.push(q.volume);
    }
    const m = macdSeriesFn(closes);
    const st = stochSeries(highs, lows, closes);
    const a = adxSeries(highs, lows, closes);
    return {
      rsi: rsiSeries(closes, 14),
      macd: m.macd, macdSignal: m.signal, macdHist: m.hist,
      k: st.k, d: st.d,
      adx: a.adx,
      volAvg: sma(vols, 20),
      vols,
      dates: quotes.map((q) => q.date),
    };
  }, [quotes]);

  if (!tech || tech.barras === undefined) {
    return (
      <div className="stack">
        <PriceChart quotes={quotes} actions={actions} mode="technical" title="Candles, volume e overlays" />
        <div className="empty-state">
          <h3>Indicadores técnicos indisponíveis para este ativo</h3>
          <p>{meta.motivo ?? "O snapshot técnico exige ao menos 60 barras de fechamento; este ativo não tem histórico suficiente na base."} Nenhum indicador é estimado.</p>
        </div>
      </div>
    );
  }

  const regime = (meta.regime ?? {}) as Record<string, any>;
  const leituras = (meta.leituras ?? []) as { indicador: string; valor: number; leitura: string }[];
  const cruzamentos = (meta.cruzamentos ?? {}) as Record<string, { tipo: string | null; data: string | null }>;
  const resumoVp = (meta.volume_profile_resumo ?? {}) as Record<string, any>;
  const close = toNumber(quotes.length ? quotes[quotes.length - 1].close_adj : null);
  const vpMax = Math.max(1, ...volumeProfile.map((b) => toNumber(b.volume) ?? 0));
  const supports = levels.filter((l) => l.kind === "suporte");
  const resistances = levels.filter((l) => l.kind === "resistencia");
  const lastDate = quotes.length ? quotes[quotes.length - 1].date : null;

  return (
    <div className="stack">
      <PriceChart quotes={quotes} actions={actions} mode="technical" title="Candles, volume, overlays e marcadores" initialPeriod="1a" heightClass="chart-box tall" />

      <div className="grid grid-2" style={{ alignItems: "stretch" }}>
        <section className="panel" style={{ gridColumn: "span 2" }}>
          <div className="panel-head">
            <div>
              <div className="eyebrow">Regime descritivo</div>
              <h3 className="panel-title">Tendência, força e volatilidade no fechamento de {fmtDate(lastDate)}</h3>
            </div>
            <span className="badge badge-muted">regras fixas · não é previsão</span>
          </div>
          <div className="panel-body">
            <div className="regime-grid">
              <div className="regime-card">
                <div className="rl">Tendência</div>
                <div className="rv">{regime.tendencia ?? "indefinido"}</div>
                <div className="tiny muted mt-1">{regime.tendencia === "alta" ? "preço acima da SMA200 e SMA50 inclinada para cima (20d)" : regime.tendencia === "baixa" ? "preço abaixo da SMA200 e SMA50 inclinada para baixo (20d)" : regime.tendencia === "lateral" ? "sem alinhamento entre preço/SMA200 e inclinação da SMA50" : "requer 200 barras para SMA200 e 20 dias de SMA50"}</div>
              </div>
              <div className="regime-card">
                <div className="rl">Força da tendência</div>
                <div className="rv">{regime.forca ?? "indefinida"}</div>
                <div className="gauge" aria-hidden><span style={{ width: `${Math.min(100, ((toNumber(regime.forca_adx) ?? 0) / 50) * 100)}%`, background: "var(--info)" }} /></div>
                <div className="tiny muted mt-1">ADX 14 = {fmtNum(regime.forca_adx, 1)} · &lt;20 fraca · 20–40 moderada · &gt;40 forte</div>
              </div>
              <div className="regime-card">
                <div className="rl">Volatilidade (ATR%)</div>
                <div className="rv">{regime.volatilidade ?? "indefinida"}</div>
                <div className="gauge" aria-hidden><span style={{ width: `${Math.min(100, ((toNumber(regime.volatilidade_atr_pct) ?? 0) / 0.06) * 100)}%`, background: "var(--accent)" }} /></div>
                <div className="tiny muted mt-1">ATR 14 ÷ fechamento = {fmtPct(regime.volatilidade_atr_pct)} · &lt;2% baixa · 2–4% média · &gt;4% alta (referência para ações)</div>
              </div>
              <div className="regime-card">
                <div className="rl">Preço vs SMA200</div>
                <div className={`rv ${(toNumber(regime.preco_vs_sma200) ?? 0) >= 0 ? "pos" : "neg"}`}>{regime.preco_vs_sma200 !== null && regime.preco_vs_sma200 !== undefined ? `${toNumber(regime.preco_vs_sma200)! >= 0 ? "▲ +" : "▼ "}${fmtPct(regime.preco_vs_sma200)}` : "N/A"}</div>
                <div className="tiny muted mt-1">distância percentual do último fechamento ajustado</div>
              </div>
              <div className="regime-card">
                <div className="rl">Inclinação SMA50 (20d)</div>
                <div className={`rv ${(toNumber(regime.sma50_slope_20d_pct) ?? 0) >= 0 ? "pos" : "neg"}`}>{regime.sma50_slope_20d_pct !== null && regime.sma50_slope_20d_pct !== undefined ? `${fmtPct(regime.sma50_slope_20d_pct)}` : "N/A"}</div>
                <div className="tiny muted mt-1">regressão linear simples dos últimos 20 valores da SMA50, em % da SMA50</div>
              </div>
            </div>
            <div className="row mt-3" style={{ gap: 7 }}>
              {Object.entries(cruzamentos).map(([k, v]) => (
                <span key={k} className={`badge ${v?.tipo === "golden_cross" ? "badge-pos" : v?.tipo === "death_cross" ? "badge-neg" : "badge-muted"}`}>
                  {k.replace(/_/g, " × ")}: {v?.tipo === "golden_cross" ? "cruzamento de alta" : v?.tipo === "death_cross" ? "cruzamento de baixa" : "sem cruzamento no período"} {v?.data ? `em ${fmtDate(v.data)}` : ""}
                </span>
              ))}
            </div>
          </div>
        </section>
      </div>

      <section aria-labelledby="paineis-title">
        <div className="section-head" style={{ marginTop: 4 }}>
          <div><div className="eyebrow">Painéis</div><h2 id="paineis-title" style={{ fontSize: "1.15rem" }}>Indicadores técnicos — valor do snapshot e série para visualização</h2><p>Séries calculadas no navegador a partir das cotações ajustadas para desenhar os painéis; os valores à direita vêm do snapshot oficial do ETL. Últimas 180 sessões.</p></div>
        </div>
        {!series ? <div className="empty-state">Sem cotações suficientes para os painéis.</div> : (
          <div className="grid grid-2" style={{ gap: 12 }}>
            <MiniPanel
              title="RSI 14 (Wilder)" value={tech.rsi14 !== null && tech.rsi14 !== undefined ? fmtNum(tech.rsi14, 2) : "N/A"}
              series={[{ values: series.rsi, color: "var(--accent)" }]} guides={[30, 50, 70]}
              caption="linhas tracejadas: 30 e 70 (zonas convencionais de sobrevenda/sobrecompra); 50 = equilíbrio. Mede velocidade, não reversão."
            />
            <MiniPanel
              title="MACD (12,26,9)" value={tech.macd !== null && tech.macd !== undefined ? `MACD ${fmtNum(tech.macd, 4)} · sinal ${fmtNum(tech.macd_signal, 4)} · hist. ${fmtNum(tech.macd_hist, 4)}` : "N/A"}
              series={[{ values: series.macd, color: "var(--accent)" }, { values: series.macdSignal, color: "var(--info)", dashed: true }]}
              bars={{ values: series.macdHist.map((v) => v ?? 0), colors: series.macdHist.map((v) => ((v ?? 0) >= 0 ? "var(--pos)" : "var(--neg)")) }}
              caption="linha cheia: MACD; tracejada: sinal; barras: histograma (MACD − sinal)."
            />
            <MiniPanel
              title="Estocástico (14,3,3)" value={tech.stoch_k !== null && tech.stoch_k !== undefined ? `%K ${fmtNum(tech.stoch_k, 1)} · %D ${fmtNum(tech.stoch_d, 1)}` : "N/A"}
              series={[{ values: series.k, color: "var(--accent)" }, { values: series.d, color: "var(--info)", dashed: true }]} guides={[20, 50, 80]}
              caption="linhas tracejadas: 20 e 80. %K compara o fechamento à faixa recente de 14 sessões; %D é sua média de 3."
            />
            <MiniPanel
              title="ADX 14 e DI±" value={tech.adx14 !== null && tech.adx14 !== undefined ? `ADX ${fmtNum(tech.adx14, 1)} · DI+ ${fmtNum(tech.di_plus, 1)} · DI− ${fmtNum(tech.di_minus, 1)}` : "N/A"}
              series={[{ values: series.adx, color: "var(--text)" }]} guides={[20, 40]}
              caption="ADX mede a força da tendência (não a direção). &lt;20 fraca · 20–40 moderada · &gt;40 forte. DI+ acima de DI− indica predominância de altas no período."
            />
            <div style={{ gridColumn: "span 2" }}>
              <MiniPanel
                title="Volume diário e média de 20 sessões" value={tech.volume_rel !== null && tech.volume_rel !== undefined ? `média 20 = ${fmtCompactNumber(tech.vol_avg20)} · relativo = ${fmtNum(tech.volume_rel, 2)}×` : "N/A"}
                series={[{ values: series.volAvg, color: "var(--accent)" }]}
                bars={{ values: series.vols, colors: series.vols.map((_, i) => (i > 0 && quotes[i].close >= quotes[i - 1].close ? "var(--pos)" : "var(--neg)")) }}
                caption="barras: volume bruto do pregão; linha: média móvel simples de 20 sessões. Volume relativo = volume ÷ média 20."
              />
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <section className="panel">
          <div className="panel-head">
            <div><div className="eyebrow">Leituras descritivas</div><h3 className="panel-title">O que os indicadores mostram no fechamento</h3></div>
            <span className="badge badge-muted">estatística, não previsão</span>
          </div>
          <div className="panel-body">
            {leituras.length === 0 ? <p className="small muted">Sem leituras para este ativo.</p> : (
              <div className="reading-list">
                {leituras.map((l) => (
                  <div className="reading" key={l.indicador}>
                    <div className="rh">{l.indicador}<span>{fmtNum(l.valor, 2)}</span></div>
                    <p>{l.leitura}</p>
                  </div>
                ))}
              </div>
            )}
            <p className="tiny muted mt-2">{meta.nota_metodologica ?? "Indicadores calculados sobre preços ajustados e volume bruto; leituras são estatísticas descritivas, não previsões nem recomendações."} Barras no snapshot: {tech.barras}. Data do snapshot: {fmtDate(tech.date)}.</p>
          </div>
        </section>

        <div className="stack">
          <section className="panel">
            <div className="panel-head">
              <div><div className="eyebrow">Suportes e resistências</div><h3 className="panel-title">Pivôs de 5 barras agrupados em ±0,75%</h3></div>
              <span className="badge badge-muted">{levels.length} nível(is)</span>
            </div>
            <div className="panel-body">
              {levels.length === 0 ? (
                <p className="small muted">Nenhum pivô de 5 barras identificado no histórico disponível. Sem nível inventado.</p>
              ) : (
                <div className="levels-list">
                  <div>
                    <div className="label mb-2" style={{ color: "var(--neg)" }}>Resistências (acima do fechamento)</div>
                    {resistances.length === 0 ? <p className="tiny muted">Sem resistência mapeada acima do preço.</p> : resistances.map((l) => (
                      <div className="level-item resistencia" key={`r-${l.price}`}><span>R$ {fmtNum(l.price)}</span><span className="muted">{l.strength} toque(s)</span></div>
                    ))}
                  </div>
                  <div>
                    <div className="label mb-2" style={{ color: "var(--pos)" }}>Suportes (abaixo do fechamento)</div>
                    {supports.length === 0 ? <p className="tiny muted">Sem suporte mapeado abaixo do preço.</p> : supports.map((l) => (
                      <div className="level-item suporte" key={`s-${l.price}`}><span>R$ {fmtNum(l.price)}</span><span className="muted">{l.strength} toque(s)</span></div>
                    ))}
                  </div>
                </div>
              )}
              <p className="tiny muted mt-2">Pivô de topo: máxima maior que as duas barras vizinhas de cada lado; fundo: mínima menor que as duas vizinhas. Níveis agrupados quando distam até 0,75%; força = número de toques. Fechamento ajustado de referência: R$ {fmtNum(close)}.</p>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div><div className="eyebrow">Volume profile</div><h3 className="panel-title">Volume por faixa de preço — 50 bins no último ano</h3></div>
              <span className="badge badge-muted">{volumeProfile.length} bins</span>
            </div>
            <div className="panel-body">
              {volumeProfile.length === 0 ? (
                <p className="small muted">Perfil de volume indisponível para este ativo.</p>
              ) : (
                <>
                  <div className="row mb-2" style={{ gap: 7 }}>
                    <span className="badge badge-accent">POC R$ {fmtNum(resumoVp.poc)}</span>
                    <span className="badge badge-info">VAH R$ {fmtNum(resumoVp.vah)}</span>
                    <span className="badge badge-muted">VAL R$ {fmtNum(resumoVp.val)}</span>
                    <span className="badge badge-muted">{resumoVp.lookback_barras ?? 252} barras · área de valor {fmtPct(resumoVp.value_area_pct)}</span>
                  </div>
                  <div className="vp-bars" role="img" aria-label={`Perfil de volume com POC em R$ ${fmtNum(resumoVp.poc)}, VAH em R$ ${fmtNum(resumoVp.vah)} e VAL em R$ ${fmtNum(resumoVp.val)}.`}>
                    {volumeProfile.map((b) => {
                      const vol = toNumber(b.volume) ?? 0;
                      const cls = b.is_poc ? "poc" : b.is_hvn ? "hvn" : b.is_lvn ? "lvn" : "";
                      return (
                        <div className={`vp-row ${cls}`} key={b.bin_low} title={`R$ ${fmtNum(b.bin_low)}–${fmtNum(b.bin_high)} · volume ${fmtCompactNumber(vol)}${b.is_poc ? " · POC" : ""}${b.is_hvn ? " · HVN" : ""}${b.is_lvn ? " · LVN" : ""}`}>
                          <span>{fmtNum(b.bin_low)}</span>
                          <div className="vp-bar-track"><div className="vp-bar" style={{ width: `${(vol / vpMax) * 100}%` }} /></div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="tiny muted mt-2">Preço típico = (máxima + mínima + fechamento) ÷ 3; cada barra soma o volume bruto no bin. POC = bin de maior volume; VAH/VAL = limites da área que concentra 70% do volume ao redor do POC; HVN/LVN = máximos/mínimos locais de volume. Perfil descritivo, não suporte garantido.</p>
                </>
              )}
            </div>
          </section>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div><div className="eyebrow">Resumo do snapshot técnico</div><h3 className="panel-title">Valores oficiais do ETL em {fmtDate(tech.date)}</h3></div>
          <span className="badge badge-muted">25 indicadores · método v1.0.0</span>
        </div>
        <div className="panel-body">
          <div className="grid grid-5" style={{ gap: 10 }}>
            {[
              ["SMA 20 / 50 / 200", `${fmtNum(tech.sma20)} / ${fmtNum(tech.sma50)} / ${fmtNum(tech.sma200)}`],
              ["EMA 9 / 21", `${fmtNum(tech.ema9)} / ${fmtNum(tech.ema21)}`],
              ["MACD / sinal / hist.", `${fmtNum(tech.macd, 4)} / ${fmtNum(tech.macd_signal, 4)} / ${fmtNum(tech.macd_hist, 4)}`],
              ["RSI 14", fmtNum(tech.rsi14)],
              ["Estocástico %K / %D", `${fmtNum(tech.stoch_k)} / ${fmtNum(tech.stoch_d)}`],
              ["ADX 14 / DI+ / DI−", `${fmtNum(tech.adx14)} / ${fmtNum(tech.di_plus)} / ${fmtNum(tech.di_minus)}`],
              ["ATR 14", fmtNum(tech.atr14)],
              ["Bollinger sup. / inf. / largura", `${fmtNum(tech.bb_upper)} / ${fmtNum(tech.bb_lower)} / ${fmtPct(tech.bb_width)}`],
              ["Keltner sup. / inf. / largura", `${fmtNum(tech.keltner_upper)} / ${fmtNum(tech.keltner_lower)} / ${fmtPct(tech.keltner_width)}`],
              ["CCI 20 / Williams %R 14 / ROC 12", `${fmtNum(tech.cci20)} / ${fmtNum(tech.willr14)} / ${tech.roc12 !== null && tech.roc12 !== undefined ? fmtPct((toNumber(tech.roc12) ?? 0) / 100) : "N/A"}`],
              ["Donchian sup. / inf.", `${fmtNum(tech.donchian_upper)} / ${fmtNum(tech.donchian_lower)}`],
              ["Drawdown (máx. histórico)", fmtPct(tech.drawdown)],
              ["Volume relativo (20) / z-score", `${fmtRatio(tech.volume_rel)} / ${fmtNum(tech.volume_z)}`],
              ["MFI 14", fmtNum(tech.mfi14)],
              ["Roll spread (21d)", tech.roll_spread !== null && tech.roll_spread !== undefined ? `R$ ${fmtNum(tech.roll_spread, 4)}` : "N/A"],
            ].map(([label, value]) => (
              <div className="card-soft" key={label as string}>
                <div className="tiny muted">{label}</div>
                <div className="bold small mt-1 tabular">{value}</div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}

function fmtCompatedVolume(avg: unknown, rel: unknown): string {
  const a = toNumber(avg); const r = toNumber(rel);
  if (a === null && r === null) return "N/A";
  return `média 20 = ${fmtCompactNumber(a)} · relativo = ${r !== null ? `${fmtNum(r, 2)}×` : "N/A"}`;
}
