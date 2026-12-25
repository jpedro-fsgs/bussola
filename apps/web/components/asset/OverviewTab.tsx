import type { AssetData } from "@/lib/queries";
import PriceChart from "../PriceChart";
import { buildRangeItems, buildRedFlags, modelDiscountLabel, priceVsModel } from "@/lib/analysis";
import { fmtBRL, fmtCompactBRL, fmtCompactNumber, fmtDate, fmtNum, fmtPct, fmtPctPoints, fmtRatio, toNumber } from "@/lib/format";

export default function OverviewTab({ data, onGoTab }: { data: AssetData; onGoTab: (tab: string) => void }) {
  const { val, ind, ticker, header, history } = data;
  const price = header.preco ?? toNumber(ind?.preco);
  const flags = buildRedFlags(data);
  const activeFlags = flags.filter((f) => f.active);
  const hasModels = buildRangeItems(val, price).some((i) => i.group === "modelo");
  const models = val
    ? [
        { label: "Graham Number", value: toNumber(val.graham_number), note: "√(22,5 × LPA × VPA)" },
        { label: "Graham revisado (g=10%)", value: toNumber(val.graham_revisado), note: "LPA × (8,5 + 2g) × 4,4 ÷ Y" },
        { label: "Bazin (yield 6%)", value: toNumber(val.bazin_teto), note: "média DPA 5a ÷ 0,06" },
        { label: `RIM${val.is_financeira ? " (modelo primário)" : ""}`, value: toNumber(val.rim_valor), note: "ROE médio 5a com fade até Ke em 10 anos" },
        { label: "DCF FCFF — conservador", value: toNumber(val.dcf_bear), note: "cenário −2 p.p. crescimento/margem, +1 p.p. WACC" },
        { label: "DCF FCFF — base", value: toNumber(val.dcf_base), note: "CAGR 5a limitado; g perpétuo 3,5% nominal" },
        { label: "DCF FCFF — otimista", value: toNumber(val.dcf_bull), note: "cenário +2 p.p. crescimento/margem, −1 p.p. WACC" },
      ]
    : [];
  const hiloPos = header.high_52s && header.low_52s && price && header.high_52s > header.low_52s
    ? Math.max(0, Math.min(100, ((price - header.low_52s) / (header.high_52s - header.low_52s)) * 100))
    : null;

  return (
    <div className="stack">
      <PriceChart quotes={data.quotes} actions={data.actions} mode="overview" initialPeriod="1a" />

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <section className="panel" aria-labelledby="resumo-modelos">
          <div className="panel-head">
            <div>
              <div className="eyebrow">Valuation em faixa</div>
              <h3 className="panel-title" id="resumo-modelos">Modelos comparados ao preço de {fmtDate(header.data_preco)}</h3>
            </div>
            <button type="button" className="btn btn-sm" onClick={() => onGoTab("valuation")}>Abrir valuation</button>
          </div>
          <div className="panel-body stack-sm">
            {!val || !hasModels ? (
              <div className="callout">
                Sem modelos de valuation para <b>{ticker.symbol}</b> ({ticker.is_fii ? "FII" : ticker.is_etf ? "ETF" : "ativo sem DFP/FCA compatível"}).
                Não há DFP de companhia aberta nem LPA/VPA públicos no contrato para calcular Graham, Bazin, RIM ou DCF. <span className="na">N/A</span>.
              </div>
            ) : (
              <>
                <div className="callout callout-warn">
                  <b>Nenhum destes valores é “preço justo”.</b> São cenários condicionados a premissas visíveis; a faixa completa e a sensibilidade ficam na aba Valuation.
                </div>
                <div className="table-wrap" tabIndex={0}>
                  <table className="data compact plain">
                    <thead><tr><th scope="col">Modelo</th><th scope="col" className="num">Valor por ação</th><th scope="col">Preço vs modelo</th></tr></thead>
                    <tbody>
                      {models.map((m) => (
                        <tr key={m.label}>
                          <td><b>{m.label}</b><span className="cell-sub">{m.note}</span></td>
                          <td className="num">{m.value !== null ? fmtBRL(m.value) : <span className="na">N/A</span>}</td>
                          <td className={m.value !== null ? "small nowrap" : "small muted"} title={m.value !== null ? modelDiscountLabel(price, m.value) : undefined}>{m.value !== null ? (() => { const d = priceVsModel(price, m.value); return d === null ? "N/A" : Math.abs(d) < 0.5 ? "em linha" : `${Math.abs(d).toFixed(1)}% ${d < 0 ? "abaixo" : "acima"}`; })() : "sem dado suficiente"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="tiny muted">Preço de referência: {fmtBRL(price)} em {fmtDate(header.data_preco)}. Modelo primário: <b>{val.modelo_primario ?? "N/A"}</b>.</p>
              </>
            )}
          </div>
        </section>

        <div className="stack">
          <section className="panel" aria-labelledby="sinais-alerta">
            <div className="panel-head">
              <div>
                <div className="eyebrow">Qualidade e risco contábil</div>
                <h3 className="panel-title" id="sinais-alerta">Sinais de alerta objetivos</h3>
              </div>
              <span className={`badge ${activeFlags.length ? "badge-accent" : "badge-pos"}`}>{activeFlags.length ? `${activeFlags.length} ativo(s)` : "nenhum ativo"}</span>
            </div>
            <div className="panel-body stack-sm">
              {activeFlags.length === 0 ? (
                <p className="small muted">Nenhum dos critérios objetivos disparou com os dados disponíveis. Isso não é uma avaliação de compra: critérios ausentes ficam como não avaliados.</p>
              ) : (
                <div className="flag-list">
                  {activeFlags.map((f) => (
                    <div key={f.code} className="flag-item active"><span className="fi" aria-hidden>▲</span><span><b>{f.label}.</b> {f.detail}</span></div>
                  ))}
                </div>
              )}
              <details className="def">
                <summary>Ver todos os {flags.length} critérios e seus valores</summary>
                <div className="def-body stack-sm">
                  {flags.map((f) => (
                    <div key={f.code} className="row" style={{ alignItems: "flex-start", gap: 8 }}>
                      <span className={f.active ? "accent bold" : "muted"} aria-hidden>{f.active ? "▲" : f.avaliado ? "—" : "N/A"}</span>
                      <span className="small"><b>{f.label}:</b> {f.detail}{!f.avaliado ? " (não avaliado)" : ""}</span>
                    </div>
                  ))}
                </div>
              </details>
            </div>
          </section>

          <section className="panel" aria-labelledby="ficha-rapida">
            <div className="panel-head">
              <div>
                <div className="eyebrow">Retrato do ativo</div>
                <h3 className="panel-title" id="ficha-rapida">Fundamentos e mercado</h3>
              </div>
              <button type="button" className="btn btn-sm" onClick={() => onGoTab("fundamentos")}>Ver 10 anos</button>
            </div>
            <div className="panel-body">
              <div className="grid grid-2" style={{ gap: 12 }}>
                <div className="card-soft">
                  <div className="tiny muted">Faixa de 52 semanas</div>
                  <div className="bold mt-1">{fmtBRL(header.low_52s)} – {fmtBRL(header.high_52s)}</div>
                  {hiloPos !== null && (
                    <>
                      <div className="metric-bar" style={{ marginTop: 9 }}><span style={{ width: `${hiloPos}%` }} /></div>
                      <div className="tiny muted" style={{ marginTop: 4 }}>Preço a {hiloPos.toFixed(0)}% da faixa (0% = mínima, 100% = máxima)</div>
                    </>
                  )}
                </div>
                <div className="card-soft">
                  <div className="tiny muted">Volume no último pregão</div>
                  <div className="bold mt-1">{fmtCompactNumber(header.volume)} ações · {fmtCompactBRL(header.volume_fin)}</div>
                  <div className="tiny muted" style={{ marginTop: 4 }}>{fmtDate(header.data_preco)} · COTAHIST/B3</div>
                </div>
                <div className="card-soft">
                  <div className="tiny muted">DY 12m e payout</div>
                  <div className="bold mt-1">{ind ? fmtPct(ind.dy) : <span className="na">N/A</span>} · {ind ? fmtPct(ind.payout) : <span className="na">N/A</span>}</div>
                  <div className="tiny muted" style={{ marginTop: 4 }}>{ind?.dy_aproximado ? "DY aproximado: dividendos/JCP pagos (CVM) ÷ ações ÷ preço." : "Eventos por ação (brapi) ou dado indisponível."}</div>
                </div>
                <div className="card-soft">
                  <div className="tiny muted">Últimos 5 anos de DPA (CVM)</div>
                  <div className="bold mt-1">
                    {history.slice(-5).map((h) => {
                      const dpa = toNumber(h.dividendos_jcp_pago) !== null && toNumber(h.acoes_total) ? (toNumber(h.dividendos_jcp_pago) as number) / (toNumber(h.acoes_total) as number) : null;
                      return `${String(h.dt_refer).slice(0, 2)}/${String(h.dt_refer).slice(5, 7)}: ${dpa === null ? "N/A" : fmtBRL(dpa)}`;
                    }).join(" · ") || "N/A"}
                  </div>
                  <div className="tiny muted" style={{ marginTop: 4 }}>Valores por ação calculados de dividendos/JCP pagos ÷ ações totais.</div>
                </div>
              </div>
              {ind && (
                <div className="row mt-3" style={{ gap: 7 }}>
                  <span className="badge">ROE {fmtPct(ind.roe)}</span>
                  <span className="badge">ROIC {fmtPct(ind.roic)}</span>
                  <span className="badge">Margem líquida {fmtPct(ind.margem_liquida)}</span>
                  <span className="badge">F-Score {ind.f_score !== null && ind.f_score !== undefined ? `${ind.f_score}/9` : "N/A"}</span>
                  <span className="badge">Liquidez corrente {fmtRatio(ind.liquidez_corrente)}</span>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      <div className="callout">
        <b>Como ler esta ficha:</b> os números descrevem dados públicos na data indicada. Indicadores técnicos e de fluxo são estatística descritiva, não previsão. Esta ferramenta é de estudo e não constitui recomendação de investimento.
      </div>
    </div>
  );
}
