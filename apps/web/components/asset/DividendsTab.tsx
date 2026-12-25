"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AssetData } from "@/lib/queries";
import { fmtBRL, fmtCompactBRL, fmtDate, fmtNum, fmtPct, fmtPctPoints, toNumber } from "@/lib/format";

export default function DividendsTab({ data }: { data: AssetData }) {
  const { history, actions, ind, ticker } = data;
  const annualData = history.slice(-10).map((h) => {
    const div = toNumber(h.dividendos_jcp_pago);
    const acoes = toNumber(h.acoes_total);
    const lucro = toNumber(h.lucro_liquido);
    return {
      ano: String(h.dt_refer).slice(0, 4),
      div,
      dpa: div !== null && acoes && acoes > 0 ? div / acoes : null,
      payout: div !== null && lucro && lucro > 0 ? div / lucro : null,
      fco: toNumber(h.fco),
      acoes,
      dt_receb: h.dt_receb ?? null,
      versao: h.versao,
    };
  });
  const latest = annualData[annualData.length - 1];
  const latestRaw = history[history.length - 1];
  const events = actions.filter((a) => a.value_per_share !== null && a.ex_date);
  const last12 = events.filter((a) => {
    if (!a.ex_date || !latestRaw?.data_preco) return false;
    const ref = new Date(`${data.header.data_preco}T00:00:00Z`).getTime();
    const ex = new Date(`${a.ex_date}T00:00:00Z`).getTime();
    return ex > ref - 365 * 86400000 && ex <= ref;
  });
  const dy = toNumber(ind?.dy);
  const payout = toNumber(ind?.payout);
  const coverage = latest?.fco !== null && latest?.fco !== undefined && latest.div !== null && latest.div !== undefined && latest.div > 0
    ? latest.fco / latest.div : null;
  let consecutive: number | null = null;
  if (history.length) {
    if (toNumber(latestRaw?.dividendos_jcp_pago) === null) consecutive = null;
    else {
      consecutive = 0;
      for (let i = history.length - 1; i >= 0; i--) {
        const d = toNumber(history[i].dividendos_jcp_pago);
        if (d !== null && d > 0) consecutive += 1;
        else break;
      }
    }
  }

  // eventos mensais (brapi)
  const monthlyMap = new Map<string, number>();
  for (const a of events) {
    const m = String(a.ex_date).slice(0, 7);
    monthlyMap.set(m, (monthlyMap.get(m) ?? 0) + (toNumber(a.value_per_share) ?? 0));
  }
  const monthlyData = [...monthlyMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([mes, dpa]) => ({ mes, dpa }));

  // conciliação CVM × brapi (por ano da data-ex; total brapi ≈ Σ valor/ação × ações do ano)
  const byYearEvents = new Map<string, number>();
  for (const a of events) {
    const y = String(a.ex_date).slice(0, 4);
    byYearEvents.set(y, (byYearEvents.get(y) ?? 0) + (toNumber(a.value_per_share) ?? 0));
  }
  const conciliacao = annualData.map((r) => {
    const somaDpa = byYearEvents.get(r.ano);
    const shares = r.acoes ?? latest?.acoes ?? null;
    const brapiTotal = somaDpa !== undefined && shares ? somaDpa * shares : null;
    const divPct = brapiTotal !== null && r.div !== null && r.div > 0 ? brapiTotal / r.div - 1 : null;
    return { ...r, brapiTotal, divPct, alerta: divPct !== null && Math.abs(divPct) > 0.10 };
  }).filter((r) => r.brapiTotal !== null);
  const temBrapi = events.length > 0;

  return (
    <div className="stack">
      <div className="grid grid-4" style={{ gap: 12 }}>
        <div className="card card-pad">
          <div className="metric-label">DY 12 meses {ind?.dy_aproximado && <span className="badge badge-muted" title="Sem eventos por ação (brapi): usa dividendos/JCP pagos no exercício ÷ ações ÷ preço.">aproximado</span>}</div>
          <div className="metric-value">{dy !== null ? fmtPct(dy) : <span className="na" style={{ fontSize: "1rem" }}>N/A</span>}</div>
          <div className="tiny muted mt-1">{ind?.dy_aproximado ? "CVM DFC: dividendos+JCP pagos ÷ ações ÷ preço. Não é soma de eventos por data-ex." : "Soma de eventos por ação nos 12 meses até o preço de referência."}</div>
          <div className="metric-source">CVM DFP {latest?.ano ?? "N/A"} · preço {fmtDate(data.header.data_preco)}</div>
        </div>
        <div className="card card-pad">
          <div className="metric-label">Payout do exercício</div>
          <div className="metric-value">{payout !== null ? fmtPct(payout) : <span className="na" style={{ fontSize: "1rem" }}>N/A</span>}</div>
          <div className="tiny muted mt-1">{ind?.payout_status === "prejuizo" ? "Não calculado: prejuízo no período." : "(dividendos + JCP pagos) ÷ lucro líquido do exercício."}</div>
          <div className="metric-source">CVM DFP {latest?.ano ?? "N/A"} · v{latest?.versao ?? "N/A"}</div>
        </div>
        <div className="card card-pad">
          <div className="metric-label">Cobertura por FCO</div>
          <div className="metric-value">{coverage !== null ? `${fmtNum(coverage, 2)}×` : <span className="na" style={{ fontSize: "1rem" }}>N/A</span>}</div>
          <div className="tiny muted mt-1">{coverage === null ? "FCO ou dividendos pagos indisponíveis/não positivos no exercício." : "Fluxo de caixa operacional ÷ (dividendos + JCP pagos)."}</div>
          <div className="metric-source">CVM DFP {latest?.ano ?? "N/A"} · DFC_MI</div>
        </div>
        <div className="card card-pad">
          <div className="metric-label">Anos consecutivos de distribuição</div>
          <div className="metric-value">{consecutive !== null ? `${consecutive} ano(s)` : <span className="na" style={{ fontSize: "1rem" }}>N/A</span>}</div>
          <div className="tiny muted mt-1">Sequência a partir do exercício mais recente com dividendos/JCP pagos &gt; 0 na DFC, dentro dos {history.length} exercícios carregados.</div>
          <div className="metric-source">CVM DFP {history[0] ? String(history[0].dt_refer).slice(0, 4) : "N/A"}–{latest?.ano ?? "N/A"}</div>
        </div>
      </div>

      {!latest ? (
        <div className="empty-state">
          <h3>Sem histórico de proventos CVM para {ticker.symbol}</h3>
          <p>FIIs e ETFs não têm DFC de companhia aberta na base; eventos por ação via brapi só aparecem se houver token configurado. Sem fonte, os blocos ficam N/A.</p>
        </div>
      ) : (
        <>
          <div className="chart-card">
            <div className="chart-head">
              <div>
                <div className="chart-title">Dividendos + JCP pagos por exercício (CVM)</div>
                <div className="tiny muted">valores nominais pagos no ano, conforme DFC_MI consolidada · eixo em R$</div>
              </div>
              <span className="badge badge-muted">últimos {annualData.length} exercícios</span>
            </div>
            <div style={{ width: "100%", height: 280, padding: "12px 8px 4px" }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={annualData} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="ano" tick={{ fill: "var(--muted)", fontSize: 11 }} axisLine={{ stroke: "var(--border)" }} tickLine={false} />
                  <YAxis tick={{ fill: "var(--muted)", fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v: number) => fmtCompactBRL(v)} width={78} />
                  <Tooltip
                    cursor={{ fill: "var(--surface-2)" }}
                    contentStyle={{ background: "var(--bg-elev)", border: "1px solid var(--border-strong)", borderRadius: 10, fontSize: 12, color: "var(--text)" }}
                    labelStyle={{ color: "var(--text)" }}
                    formatter={(value: any) => [fmtBRL(value), "Dividendos + JCP pagos"]}
                  />
                  <Bar dataKey="div" fill="var(--accent)" radius={[5, 5, 0, 0]} maxBarSize={46} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="chart-foot">
              <span>Conclusão da série: {(() => {
                const valid = annualData.filter((a) => a.div !== null);
                if (valid.length < 2) return "série curta para tendência.";
                const first = valid[0], last = valid[valid.length - 1];
                const diff = (last.div as number) - (first.div as number);
                return `pagamentos de ${fmtCompactBRL(first.div)} em ${first.ano} para ${fmtCompactBRL(last.div)} em ${last.ano} (${diff >= 0 ? "aumento" : "redução"} de ${fmtCompactBRL(Math.abs(diff))}).`;
              })()}</span>
              <span>Fonte: CVM DFP · DFC_MI consolidada.</span>
            </div>
          </div>

          {monthlyData.length > 0 && (
            <div className="chart-card">
              <div className="chart-head">
                <div><div className="chart-title">Linha do tempo mensal por data-ex (brapi)</div><div className="tiny muted">soma dos valores por ação com data-ex no mês</div></div>
                <span className="badge badge-info">eventos por ação disponíveis</span>
              </div>
              <div style={{ width: "100%", height: 200, padding: "12px 8px 4px" }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyData} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="mes" tick={{ fill: "var(--muted)", fontSize: 10 }} axisLine={{ stroke: "var(--border)" }} tickLine={false} />
                    <YAxis tick={{ fill: "var(--muted)", fontSize: 11 }} tickFormatter={(v: number) => fmtBRL(v)} width={64} axisLine={false} tickLine={false} />
                    <Tooltip cursor={{ fill: "var(--surface-2)" }} contentStyle={{ background: "var(--bg-elev)", border: "1px solid var(--border-strong)", borderRadius: 10, fontSize: 12 }} formatter={(value: any) => [fmtBRL(value), "Valor por ação no mês"]} />
                    <Bar dataKey="dpa" fill="var(--info)" radius={[4, 4, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </>
      )}

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <section className="panel">
          <div className="panel-head">
            <div><div className="eyebrow">Eventos por ação</div><h3 className="panel-title">Tabela de proventos (data-ex, pagamento, tipo, valor)</h3></div>
            <span className={`badge ${temBrapi ? "badge-info" : "badge-muted"}`}>{temBrapi ? `brapi · ${events.length} evento(s)` : "fonte indisponível"}</span>
          </div>
          <div className="panel-body">
            {temBrapi ? (
              <div className="table-wrap" tabIndex={0}>
                <table className="data compact">
                  <thead><tr><th scope="col">Data-ex</th><th scope="col">Pagamento</th><th scope="col">Tipo</th><th scope="col" className="num">Valor por ação</th><th scope="col">Fonte</th></tr></thead>
                  <tbody>
                    {events.map((a) => (
                      <tr key={a.id}>
                        <td>{fmtDate(a.ex_date)}</td>
                        <td>{fmtDate(a.payment_date)}</td>
                        <td><span className={`badge ${a.type === "JCP" ? "badge-violet" : "badge-accent"}`}>{a.type === "JCP" ? "JCP" : a.type === "DIV" ? "Dividendo" : a.type}</span></td>
                        <td className="num">{fmtBRL(a.value_per_share, 4)}</td>
                        <td className="tiny muted">{a.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state" style={{ padding: "26px 16px" }}>
                <h3>Detalhe por evento indisponível</h3>
                <p>
                  Sem <code>BRAPI_TOKEN</code> configurado, não há eventos por data-ex/pagamento. A Bússola não estima datas nem valores por ação:
                  usa apenas os totais pagos da DFC (CVM) e marca o DY como <b>aproximado</b>. Para habilitar, defina um token gratuito em <code>.env</code> e rode <code>etl brapi</code>.
                </p>
              </div>
            )}
            {events.length > 0 && (
              <p className="tiny muted mt-2">Eventos dos últimos 12 meses até {fmtDate(data.header.data_preco)}: {last12.length} · soma por ação {fmtBRL(last12.reduce((s, a) => s + (toNumber(a.value_per_share) ?? 0), 0), 4)}. DY calculado com eventos = {fmtPct(dy)}.</p>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div><div className="eyebrow">Conciliação</div><h3 className="panel-title">Total pago CVM × soma dos eventos brapi</h3></div>
          </div>
          <div className="panel-body">
            {temBrapi && conciliacao.length > 0 ? (
              <>
                <div className="table-wrap" tabIndex={0}>
                  <table className="data compact">
                    <thead><tr><th scope="col">Ano</th><th scope="col" className="num">CVM (DFC)</th><th scope="col" className="num">brapi (Σ eventos × ações)</th><th scope="col" className="num">Divergência</th><th scope="col">Qualidade</th></tr></thead>
                    <tbody>
                      {conciliacao.map((r) => (
                        <tr key={r.ano}>
                          <td className="bold">{r.ano}</td>
                          <td className="num">{fmtCompactBRL(r.div)}</td>
                          <td className="num">{fmtCompactBRL(r.brapiTotal)}</td>
                          <td className={`num ${r.alerta ? "neg bold" : ""}`}>{r.divPct !== null ? `${r.divPct >= 0 ? "+" : ""}${fmtPctPoints(r.divPct * 100, 1)}` : "N/A"}</td>
                          <td>{r.alerta ? <span className="badge badge-neg">▲ divergência &gt; 10%</span> : <span className="badge badge-pos">✓ dentro de ±10%</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="tiny muted mt-2">A soma brapi usa a quantidade de ações do exercício (ou a mais recente) e agrupa por ano da data-ex; a DFC agrupa por ano de pagamento. Divergências entre 10% e diferenças de competência podem ocorrer; acima de 10% acionamos o aviso de qualidade.</p>
              </>
            ) : (
              <div className="callout">
                <b>Conciliação indisponível.</b> Não há eventos por ação (brapi) para comparar com os totais pagos da CVM. O bloco permanece sem números inventados; o DY exibido é o aproximado da DFC, claramente rotulado.
              </div>
            )}
          </div>
        </section>
      </div>

      {latest && (
        <section className="panel">
          <div className="panel-head">
            <div><div className="eyebrow">Histórico anual</div><h3 className="panel-title">Proventos pagos, DPA, payout e cobertura por exercício</h3></div>
            <span className="badge badge-muted">CVM DFP · DFC_MI</span>
          </div>
          <div className="table-wrap" tabIndex={0}>
            <table className="data compact">
              <thead>
                <tr><th scope="col">Exercício</th><th scope="col" className="num">Dividendos + JCP pagos</th><th scope="col" className="num">DPA (R$/ação)</th><th scope="col" className="num">Payout</th><th scope="col" className="num">FCO</th><th scope="col" className="num">FCO ÷ dividendos</th><th scope="col">Versão · recebida</th></tr>
              </thead>
              <tbody>
                {[...annualData].reverse().map((r) => {
                  const cob = r.fco !== null && r.div !== null && r.div > 0 ? r.fco / r.div : null;
                  return (
                    <tr key={r.ano}>
                      <td className="bold">{r.ano}</td>
                      <td className="num">{fmtCompactBRL(r.div)}</td>
                      <td className="num">{r.dpa !== null ? fmtBRL(r.dpa, 4) : <span className="na">N/A</span>}</td>
                      <td className="num">{r.payout !== null ? fmtPct(r.payout) : <span className="na" title="prejuízo ou dado ausente">N/A</span>}</td>
                      <td className="num">{fmtCompactBRL(r.fco)}</td>
                      <td className="num">{cob !== null ? `${fmtNum(cob, 2)}×` : <span className="na">N/A</span>}</td>
                      <td className="tiny muted">v{r.versao} · {fmtDate(r.dt_receb)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="panel-body" style={{ paddingTop: 12 }}>
            <p className="tiny muted">
              DPA = (dividendos + JCP pagos no ano) ÷ ações totais (líquidas de tesouraria). Anos sem linha de pagamento na DFC aparecem como N/A — não presumimos distribuição pela variação do PL. Fontes: CVM DFP {latest.ano} v{latest.versao}, recebida em {fmtDate(latest.dt_receb)}; COTAHIST/B3 para o preço; brapi para eventos por ação quando há token.
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
