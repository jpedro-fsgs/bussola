"use client";

import { Bar, CartesianGrid, ComposedChart, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AssetData } from "@/lib/queries";
import { fmtBRL, fmtCompactBRL, fmtCompactNumber, fmtDate, fmtNum, fmtPct, fmtPctPoints, toNumber } from "@/lib/format";

function fmtSci(v: unknown): string {
  const n = toNumber(v);
  if (n === null) return "N/A";
  if (n === 0) return "0";
  return n.toExponential(2).replace(".", ",").replace("e", " × 10^");
}

export default function FlowTab({ data }: { data: AssetData }) {
  const { flowDaily, flowMonthly, insiders, tech, ticker } = data;
  const shortSeries = flowDaily.filter((r) => r.short_pct !== null && r.short_pct !== undefined && r.short_qty !== null && r.short_qty !== undefined);
  const latestShort = shortSeries.length ? shortSeries[shortSeries.length - 1] : null;
  const latestAny = flowDaily.length ? flowDaily[flowDaily.length - 1] : null;
  const loan = [...flowDaily].reverse().find((r) => r.loan_rate !== null && r.loan_rate !== undefined);
  const monthly = flowMonthly.map((m) => ({
    mes: String(m.month).slice(0, 7),
    compras: toNumber(m.insider_buy_fin) ?? 0,
    vendas: toNumber(m.insider_sell_fin) ?? 0,
    liquido: toNumber(m.insider_net_fin) ?? 0,
  }));
  const hasInsiderChart = monthly.some((m) => m.compras > 0 || m.vendas > 0);
  const totalBuy12 = monthly.reduce((s, m) => s + m.compras, 0);
  const totalSell12 = monthly.reduce((s, m) => s + m.vendas, 0);
  const insiders12 = monthly.length ? monthly.reduce((s, m) => s + m.liquido, 0) : null;
  const t = (tech ?? {}) as Record<string, any>;

  const metrics: { label: string; value: string; def: string }[] = [
    { label: "MFI 14", value: t.mfi14 !== null && t.mfi14 !== undefined ? fmtNum(t.mfi14, 1) : "N/A", def: "Money Flow Index (0–100): combina preço típico e volume para medir pressão de fluxo. Acima de 80 é zona convencional de sobrecompra; abaixo de 20, de sobrevenda. Não é previsão." },
    { label: "OBV (On-Balance Volume)", value: t.obv !== null && t.obv !== undefined ? fmtCompactNumber(t.obv) : "N/A", def: "Soma acumulada do volume nos dias de alta menos o volume nos dias de baixa. Variação positiva do OBV indica volume relativamente maior nas altas; é descritivo." },
    { label: "Inclinação OBV (20d)", value: t.obv_slope !== null && t.obv_slope !== undefined ? fmtCompactNumber(t.obv_slope) + " / dia" : "N/A", def: "Regressão linear simples dos últimos 20 valores do OBV; inclinação positiva = OBV subindo no período." },
    { label: "Chaikin A/D (Acumulação/Distribuição)", value: t.ad_line !== null && t.ad_line !== undefined ? fmtCompactNumber(t.ad_line) : "N/A", def: "Soma acumulada de [(fechamento − mínima) − (máxima − fechamento)] ÷ (máxima − mínima) × volume. Mede se o fechamento ocorre perto da máxima (acumulação) ou da mínima (distribuição)." },
    { label: "Chaikin Oscillator (3,10)", value: t.chaikin !== null && t.chaikin !== undefined ? fmtCompactNumber(t.chaikin) : "N/A", def: "EMA 3 da linha A/D menos EMA 10 da linha A/D. Mede o momento da acumulação/distribuição." },
    { label: "Volume z-score (20)", value: t.volume_z !== null && t.volume_z !== undefined ? fmtNum(t.volume_z, 2) : "N/A", def: "(Volume do dia − média de 20) ÷ desvio-padrão de 20. Valores acima de +2 indicam volume atipicamente alto; abaixo de −2, atipicamente baixo." },
    { label: "Amihud (iliquidez, 21d)", value: t.amihud21 !== null && t.amihud21 !== undefined ? `${fmtSci(t.amihud21)}` : "N/A", def: "Média de 21 dias de |retorno diário| ÷ volume financeiro × 10⁶. Quanto maior, mais o preço se move por real negociado (menos líquido). Exibido em ×10⁻⁶ por R$." },
    { label: "Dias sem negócio (63 sessões)", value: t.dias_sem_negocio_63 !== null && t.dias_sem_negocio_63 !== undefined ? `${t.dias_sem_negocio_63}` : "N/A", def: "Número de sessões de mercado, nas últimas 63, em que o ativo não teve cotação na COTAHIST. 0 = negociou em todas as sessões da amostra." },
    { label: "Roll spread (21d)", value: t.roll_spread !== null && t.roll_spread !== undefined ? `R$ ${fmtNum(t.roll_spread, 4)}` : "N/A", def: "2 × √(−cov(Δp_t, Δp_{t−1})) em janela de 21 dias. Se a covariância das variações de preço não for negativa, o estimador não é definido e fica N/A. Proxy de custo de negociação." },
    { label: "Drawdown (máximo histórico)", value: t.drawdown !== null && t.drawdown !== undefined ? fmtPct(t.drawdown) : "N/A", def: "Queda percentual do último fechamento ajustado em relação à máxima histórica da série carregada." },
  ];

  return (
    <div className="stack">
      <div className="callout">
        <b>Regra de ouro do fluxo:</b> o que não é público não existe aqui. Não há book, tape, fluxo estrangeiro diário por ativo nem dados de corretora. A Bússola usa apenas a <b>posição de aluguel</b> publicada pela B3 (BDI) e as <b>negociações de administradores/controladores</b> reportadas à CVM (VLMO). Indicadores de fluxo de preço/volume são calculados sobre a COTAHIST.
      </div>

      <div className="grid grid-4" style={{ gap: 12 }}>
        <div className="card card-pad">
          <div className="metric-label">Short interest (aluguel) {latestShort?.short_pct_basis?.includes("free float") && <span className="badge badge-muted">free float indisponível</span>}</div>
          <div className="metric-value">{latestShort?.short_pct !== null && latestShort?.short_pct !== undefined ? fmtPct(latestShort.short_pct) : <span className="na" style={{ fontSize: "1rem" }}>N/A</span>}</div>
          <div className="tiny muted mt-1">{latestShort ? `Posição em aberto ÷ ${latestShort.short_pct_basis ?? "ações emitidas"}. Base: ações totais menos tesouraria (CVM), não free float.` : "Sem posição de aluguel na BDI para este ativo."}</div>
          <div className="metric-source">{latestShort ? `B3 BDI · ${fmtDate(latestShort.date)}` : "sem dado público / BDI"}</div>
        </div>
        <div className="card card-pad">
          <div className="metric-label">Quantidade em aluguel</div>
          <div className="metric-value">{latestShort?.short_qty !== null && latestShort?.short_qty !== undefined ? fmtCompactNumber(latestShort.short_qty) : <span className="na" style={{ fontSize: "1rem" }}>N/A</span>}</div>
          <div className="tiny muted mt-1">Soma das posições em aberto (exclui linhas “Total” da tabela BDI para evitar dupla contagem).</div>
          <div className="metric-source">{latestShort ? `BTBLendingOpenPosition · ${fmtDate(latestShort.date)}` : "sem dado público"}</div>
        </div>
        <div className="card card-pad">
          <div className="metric-label">Taxa de aluguel</div>
          <div className="metric-value">{loan?.loan_rate !== undefined && loan?.loan_rate !== null ? fmtPctPoints(loan.loan_rate, 2) : <span className="na" style={{ fontSize: "1rem" }}>N/A</span>}</div>
          <div className="tiny muted mt-1">{loan?.loan_rate !== undefined && loan?.loan_rate !== null ? "Taxa média informada pelo BDI." : "Taxa (BTBLoanBalance) não coletada nesta versão; não confundir com ausência de posição em aberto."}</div>
          <div className="metric-source">B3 BDI</div>
        </div>
        <div className="card card-pad">
          <div className="metric-label">Fluxo líquido de insiders (12m)</div>
          <div className={`metric-value ${insiders12 !== null && insiders12 < 0 ? "neg" : insiders12 !== null && insiders12 > 0 ? "pos" : ""}`}>{insiders12 !== null ? fmtCompactBRL(insiders12) : <span className="na" style={{ fontSize: "1rem" }}>N/A</span>}</div>
          <div className="tiny muted mt-1">Compras {fmtCompactBRL(totalBuy12)} − vendas {fmtCompactBRL(totalSell12)} em negociações à vista/termo reportadas à CVM. Agregado da companhia (todos os tickers).</div>
          <div className="metric-source">CVM VLMO · {monthly.length ? `${monthly[0].mes} a ${monthly[monthly.length - 1].mes}` : "sem dados"}</div>
        </div>
      </div>

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <div className="chart-card">
          <div className="chart-head">
            <div><div className="chart-title">Short interest — posições em aberto de aluguel</div><div className="tiny muted">% calculado sobre ações emitidas líquidas de tesouraria; free float indisponível no contrato</div></div>
            <span className="badge badge-muted">{shortSeries.length} dia(s)</span>
          </div>
          {shortSeries.length >= 2 ? (
            <div style={{ width: "100%", height: 250, padding: "12px 8px 4px" }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={shortSeries.map((r) => ({ data: String(r.date).slice(8, 10) + "/" + String(r.date).slice(5, 7), pct: (toNumber(r.short_pct) ?? 0) * 100 }))} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="data" tick={{ fill: "var(--muted)", fontSize: 11 }} axisLine={{ stroke: "var(--border)" }} tickLine={false} />
                  <YAxis tick={{ fill: "var(--muted)", fontSize: 11 }} tickFormatter={(v: number) => `${fmtNum(v, 2)}%`} width={58} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ background: "var(--bg-elev)", border: "1px solid var(--border-strong)", borderRadius: 10, fontSize: 12 }} formatter={(value: any) => [`${fmtNum(value, 2)}%`, "Short interest"]} />
                  <Line type="monotone" dataKey="pct" stroke="var(--violet)" strokeWidth={2} dot={{ r: 2 }} activeDot={{ r: 4 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="empty-state" style={{ border: 0, borderRadius: 0 }}>
              <h3>Sem série de aluguel para {ticker.symbol}</h3>
              <p>{latestAny ? "A BDI pode não publicar posição para este ativo ou a janela de 21 dias não foi coletada." : "Nenhuma execução da BDI retornou posições para este ativo."} <b>Sem dado público</b> — nenhum valor é preenchido.</p>
            </div>
          )}
          <div className="chart-foot"><span>Fonte: B3 BDI — BTBLendingOpenPosition (últimos 5 dias úteis por execução; janela pública de 21 dias).</span><span>Fechamento do ativo: {fmtDate(data.header.data_preco)}</span></div>
        </div>

        <div className="chart-card">
          <div className="chart-head">
            <div><div className="chart-title">Insiders — compras, vendas e fluxo líquido por mês</div><div className="tiny muted">negociações à vista/termo de administradores e controladores (CVM VLMO), agregadas por companhia</div></div>
            <span className="badge badge-muted">{monthly.length} mês(es)</span>
          </div>
          {hasInsiderChart ? (
            <div style={{ width: "100%", height: 250, padding: "12px 8px 4px" }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={monthly} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="mes" tick={{ fill: "var(--muted)", fontSize: 10 }} axisLine={{ stroke: "var(--border)" }} tickLine={false} />
                  <YAxis tick={{ fill: "var(--muted)", fontSize: 10 }} tickFormatter={(v: number) => fmtCompactBRL(v)} width={72} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: "var(--surface-2)" }} contentStyle={{ background: "var(--bg-elev)", border: "1px solid var(--border-strong)", borderRadius: 10, fontSize: 12 }} formatter={(value: any, name: any) => [fmtBRL(Math.abs(Number(value))), name === "compras" ? "Compras" : name === "vendas" ? "Vendas" : name === "liquido" ? "Líquido (compras − vendas)" : String(name)]} />
                  <Bar dataKey="compras" fill="var(--pos)" opacity={0.8} radius={[3, 3, 0, 0]} maxBarSize={18} />
                  <Bar dataKey="vendas" fill="var(--neg)" opacity={0.8} radius={[3, 3, 0, 0]} maxBarSize={18} />
                  <Line type="monotone" dataKey="liquido" stroke="var(--accent)" strokeWidth={2} dot={{ r: 2 }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="empty-state" style={{ border: 0, borderRadius: 0 }}>
              <h3>Sem movimentações de insiders nos últimos 12 meses</h3>
              <p>Nenhuma compra ou venda à vista/termo reportada para a companhia de {ticker.symbol} na base VLMO carregada. <b>Sem dado público</b> para este ativo/período; saldos iniciais e movimentos societários não entram no fluxo.</p>
            </div>
          )}
          <div className="chart-foot"><span>Barras: compras e vendas em R$ (valores absolutos); linha: líquido. Fonte: CVM VLMO (versão mais recente por CNPJ e data de referência).</span></div>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div><div className="eyebrow">Indicadores de fluxo de preço/volume</div><h3 className="panel-title">Dinheiro entrando ou saindo do ativo — leitura descritiva</h3></div>
          <span className="badge badge-muted">snapshot em {t.date ? fmtDate(t.date) : "N/A"}</span>
        </div>
        <div className="panel-body">
          {!t || t.mfi14 === undefined ? (
            <p className="small muted">Indicadores de fluxo indisponíveis: o ativo não tem snapshot técnico (mínimo de 60 barras).</p>
          ) : (
            <div className="grid grid-3" style={{ gap: 12 }}>
              {metrics.map((m) => (
                <div className="card-soft" key={m.label}>
                  <div className="tiny muted">{m.label}</div>
                  <div className="bold tabular" style={{ fontSize: "1.08rem", marginTop: 3 }}>{m.value}</div>
                  <details className="def"><summary>Definição</summary><div className="def-body">{m.def}</div></details>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div><div className="eyebrow">Últimas movimentações</div><h3 className="panel-title">Insiders — transações recentes reportadas à CVM</h3></div>
          <span className="badge badge-muted">{insiders.length} registro(s)</span>
        </div>
        {insiders.length === 0 ? (
          <div className="panel-body"><p className="small muted">Sem transações de insiders com data de movimentação para a companhia de {ticker.symbol}. <b>Sem dado público</b> na base VLMO carregada.</p></div>
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="data compact">
              <thead><tr><th scope="col">Data</th><th scope="col">Movimentação</th><th scope="col">Cargo / vínculo</th><th scope="col">Ativo</th><th scope="col" className="num">Quantidade</th><th scope="col" className="num">Preço unitário</th><th scope="col" className="num">Volume</th></tr></thead>
              <tbody>
                {insiders.map((r, i) => {
                  const tipo = String(r.tipo_movimentacao ?? "");
                  const buy = tipo.toLowerCase().startsWith("compra");
                  const sell = tipo.toLowerCase().startsWith("venda");
                  return (
                    <tr key={i}>
                      <td className="nowrap">{fmtDate(r.data_movimentacao)}</td>
                      <td><span className={`badge ${buy ? "badge-pos" : sell ? "badge-neg" : "badge-muted"}`}>{buy ? "▲ " : sell ? "▼ " : ""}{tipo || "N/A"}</span></td>
                      <td className="small">{r.tipo_cargo ?? "N/A"}<span className="cell-sub">{r.tipo_empresa}{r.tipo_operacao ? ` · ${r.tipo_operacao}` : ""}</span></td>
                      <td className="small">{r.caracteristica ?? r.tipo_ativo ?? "N/A"}</td>
                      <td className="num">{fmtCompactNumber(r.quantidade)}</td>
                      <td className="num">{r.preco_unitario !== null && r.preco_unitario !== undefined ? fmtBRL(r.preco_unitario, 4) : <span className="na">N/A</span>}</td>
                      <td className="num">{r.volume !== null && r.volume !== undefined ? fmtCompactBRL(r.volume) : <span className="na">N/A</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="panel-body" style={{ paddingTop: 12 }}>
          <p className="tiny muted">Fonte: CVM VLMO — `vlmo_cia_aberta_con_YYYY.zip`, versão mais recente de cada (CNPJ, data de referência). “Compra à vista”, “Compra a termo” e similares entram como compras; “Venda à vista”, “Venda a termo” e similares como vendas. Saldos iniciais, posse, empréstimos e movimentos societários são armazenados, mas não entram no fluxo de compras/vendas. O fluxo é da companhia: todos os tickers do mesmo CNPJ recebem o mesmo agregado.</p>
        </div>
      </section>
    </div>
  );
}
