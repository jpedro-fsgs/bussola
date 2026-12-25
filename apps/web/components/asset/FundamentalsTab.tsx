"use client";

import { useState } from "react";
import type { AssetData } from "@/lib/queries";
import SparkGrid from "../SparkGrid";
import { fmtBRL, fmtCompactBRL, fmtCompactNumber, fmtDate, fmtNum, fmtPct, toNumber } from "@/lib/format";

const FS_LABELS: Record<string, string> = {
  roa_positivo: "ROA > 0",
  fco_positivo: "FCO > 0",
  delta_roa_positivo: "Δ ROA > 0",
  accrual_qualidade: "FCO/Ativo > ROA (accruals)",
  delta_alavancagem_negativo: "Δ (dívida LP/Ativo) < 0",
  delta_liquidez_positivo: "Δ liquidez corrente > 0",
  sem_emissao_acoes: "Sem emissão de ações (ações_t ≤ 1,01 × ações_t−1)",
  delta_margem_bruta_positivo: "Δ margem bruta > 0",
  delta_giro_ativo_positivo: "Δ giro do ativo > 0",
};

const M_LABELS: Record<string, string> = {
  DSRI: "DSRI — índice de recebíveis sobre vendas",
  GMI: "GMI — índice de margem bruta",
  AQI: "AQI — índice de qualidade do ativo",
  SGI: "SGI — índice de crescimento de vendas",
  DEPI: "DEPI — índice de depreciação",
  SGAI: "SGAI — índice de despesas VGA",
  TATA: "TATA — accruals totais sobre ativo",
  LVGI: "LVGI — índice de alavancagem",
};

const M_PESOS: Record<string, number> = { DSRI: 0.92, GMI: 0.528, AQI: 0.404, SGI: 0.892, DEPI: 0.115, SGAI: -0.172, TATA: 4.679, LVGI: -0.327 };

function yoy(cur: unknown, prev: unknown): number | null {
  const a = toNumber(cur), b = toNumber(prev);
  if (a === null || b === null || b === 0) return null;
  return (a - b) / Math.abs(b);
}

function SignedPct({ v }: { v: number | null }) {
  if (v === null) return <span className="na">N/A</span>;
  return <span className={v > 0 ? "pos" : v < 0 ? "neg" : "neutral"}>{v > 0 ? "▲ +" : v < 0 ? "▼ " : ""}{fmtPct(v)}</span>;
}

export default function FundamentalsTab({ data }: { data: AssetData }) {
  const [period, setPeriod] = useState<"anual" | "trimestral">("anual");
  const { history, ind, ticker } = data;
  const rows = history.slice(-10);
  const chronological = rows;
  const desc = [...rows].reverse();
  const latest = rows[rows.length - 1];
  const qd = (ind?.qualidade_detalhe ?? {}) as Record<string, any>;
  const fin = ind?.tipo_plano === "financeira";
  const latestYear = latest ? String(latest.dt_refer).slice(0, 4) : null;

  return (
    <div className="stack">
      <div className="row between">
        <div className="segmented" role="group" aria-label="Periodicidade dos fundamentos">
          <button type="button" className={`seg-btn ${period === "anual" ? "active" : ""}`} aria-pressed={period === "anual"} onClick={() => setPeriod("anual")}>Anual (DFP)</button>
          <button type="button" className={`seg-btn ${period === "trimestral" ? "active" : ""}`} aria-pressed={period === "trimestral"} onClick={() => setPeriod("trimestral")}>Trimestral (ITR)</button>
        </div>
        {latest && (
          <span className="badge badge-muted">
            CVM DFP {latestYear} · v{latest.versao} · recebida em {fmtDate(latest.dt_receb)}
          </span>
        )}
      </div>

      {period === "trimestral" ? (
        <div className="empty-state">
          <h3>ITR trimestral ainda não coletada nesta versão</h3>
          <p>
            A v1 usa demonstrações anuais (DFP) consolidadas. O plano de dados já prevê ITR/TTM (DFP anterior − ITR do ano anterior + ITR atual),
            mas esta base não carrega ITR; por isso não exibimos números trimestrais nem TTM estimado. Fontes oficiais: <a className="accent" href="https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/ITR/DADOS/" target="_blank" rel="noreferrer">dados.cvm.gov.br → ITR</a>.
          </p>
        </div>
      ) : !latest ? (
        <div className="empty-state">
          <h3>Sem demonstrações financeiras para {ticker.symbol}</h3>
          <p>
            {ticker.is_fii || ticker.is_etf
              ? "FIIs e ETFs não enviam DFP de companhia aberta; os fundamentos ficam N/A. A aba Fluxo e a ficha de preço continuam disponíveis."
              : "Não há DFP consolidada vinculada a este CNPJ na base. Nenhum valor é preenchido manualmente."}
          </p>
        </div>
      ) : (
        <>
          <div className="callout">
            <b>Leitura da série:</b> os valores estão em reais correntes (não deflacionados) e vêm da DFP consolidada (CVM), exercício a exercício. {fin && "Este é um plano financeiro: receita de intermediação, custo, EBIT, EBITDA e margens não são comparáveis ao plano geral e ficam N/A."}
          </div>

          <section className="panel">
            <div className="panel-head">
              <div><div className="eyebrow">Séries</div><h3 className="panel-title">Sparklines dos últimos {chronological.length} exercícios</h3></div>
              <span className="tiny muted">eixo temporal: exercício mais antigo → mais recente</span>
            </div>
            <div className="panel-body"><SparkGrid history={chronological} /></div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div><div className="eyebrow">Demonstrações consolidadas</div><h3 className="panel-title">Até 10 exercícios — valores anuais</h3></div>
              <span className="tiny muted">arraste horizontalmente para ver todas as contas</span>
            </div>
            <div className="table-wrap" tabIndex={0}>
              <table className="data compact">
                <thead>
                  <tr>
                    <th scope="col" style={{ position: "sticky", left: 0, zIndex: 2 }}>Exercício</th>
                    <th scope="col" className="num">Δ Receita YoY</th>
                    <th scope="col" className="num">Δ Lucro YoY</th>
                    <th scope="col" className="num">Receita líquida</th>
                    <th scope="col" className="num">Custo</th>
                    <th scope="col" className="num">Lucro bruto</th>
                    <th scope="col" className="num">EBIT</th>
                    <th scope="col" className="num">D&amp;A</th>
                    <th scope="col" className="num">EBITDA</th>
                    <th scope="col" className="num">Resultado financeiro</th>
                    <th scope="col" className="num">Lucro líquido</th>
                    <th scope="col" className="num">Lucro controlador</th>
                    <th scope="col" className="num">FCO</th>
                    <th scope="col" className="num">Capex</th>
                    <th scope="col" className="num">FCL</th>
                    <th scope="col" className="num">Ativo total</th>
                    <th scope="col" className="num">Caixa</th>
                    <th scope="col" className="num">Dívida bruta</th>
                    <th scope="col" className="num">Dívida líquida</th>
                    <th scope="col" className="num">Patrimônio líquido</th>
                    <th scope="col" className="num">Ações totais</th>
                    <th scope="col" className="num">LPA</th>
                    <th scope="col" className="num">VPA</th>
                  </tr>
                </thead>
                <tbody>
                  {desc.map((h, i) => {
                    const older = desc[i + 1];
                    const lpa = toNumber(h.lucro_controlador) !== null && toNumber(h.acoes_total) ? (toNumber(h.lucro_controlador) as number) / (toNumber(h.acoes_total) as number) : null;
                    const vpa = toNumber(h.pl_controlador) !== null && toNumber(h.acoes_total) ? (toNumber(h.pl_controlador) as number) / (toNumber(h.acoes_total) as number) : null;
                    const cell = (v: unknown, kind: "money" | "pct" | "num" = "money") => {
                      if (v === null || v === undefined) return <span className="na">N/A</span>;
                      return kind === "money" ? fmtCompactBRL(v) : kind === "pct" ? fmtPct(v) : fmtCompactNumber(v);
                    };
                    return (
                      <tr key={`${h.dt_refer}-${h.versao}`}>
                        <th scope="row" style={{ position: "sticky", left: 0, zIndex: 1, background: "var(--surface)", textAlign: "left", fontSize: "0.84rem", color: "var(--text)", letterSpacing: 0, textTransform: "none", borderBottom: "1px solid var(--border)" }}>
                          {String(h.dt_refer).slice(0, 4)} <span className="cell-sub">v{h.versao}</span>
                        </th>
                        <td className="num"><SignedPct v={older ? yoy(h.receita, older.receita) : null} /></td>
                        <td className="num"><SignedPct v={older ? yoy(h.lucro_liquido, older.lucro_liquido) : null} /></td>
                        <td className="num">{cell(h.receita)}</td>
                        <td className="num">{cell(h.custo)}</td>
                        <td className="num">{cell(h.lucro_bruto)}</td>
                        <td className="num">{cell(h.ebit)}</td>
                        <td className="num">{cell(h.da)}</td>
                        <td className="num">{cell(h.ebitda)}</td>
                        <td className="num">{cell(h.resultado_financeiro)}</td>
                        <td className="num"><b>{cell(h.lucro_liquido)}</b></td>
                        <td className="num">{cell(h.lucro_controlador)}</td>
                        <td className="num">{cell(h.fco)}</td>
                        <td className="num">{cell(h.capex)}</td>
                        <td className="num">{cell(h.fcl)}</td>
                        <td className="num">{cell(h.ativo_total)}</td>
                        <td className="num">{cell(h.caixa)}</td>
                        <td className="num">{cell(h.divida_bruta)}</td>
                        <td className="num">{cell(h.divida_liquida)}</td>
                        <td className="num">{cell(h.pl)}</td>
                        <td className="num">{cell(h.acoes_total, "num")}</td>
                        <td className="num">{lpa !== null ? fmtBRL(lpa) : <span className="na">N/A</span>}</td>
                        <td className="num">{vpa !== null ? fmtBRL(vpa) : <span className="na">N/A</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="panel-body" style={{ paddingTop: 12 }}>
              <p className="tiny muted">
                <b>LPA</b> = lucro atribuível ao controlador ÷ ações totais (líquidas de tesouraria; composição em milhares normalizada ×1.000 quando aplicável).
                <b> VPA</b> = (PL consolidado − participação de não controladores) ÷ ações totais. <b>D&amp;A</b> e <b>Capex</b> vêm da DFC_MI (método indireto).
                <b> FCL</b> = FCO − |Capex|. Células vazias de contas do plano financeiro aparecem como N/A — não se aplica.
              </p>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div><div className="eyebrow">Qualidade contábil</div><h3 className="panel-title">F-Score, Beneish M-Score, accruals e Altman Z</h3></div>
              <span className="badge badge-muted">modelos para não financeiras</span>
            </div>
            <div className="panel-body stack">
              <div className="grid grid-4" style={{ gap: 12 }}>
                <div className="card-soft">
                  <div className="tiny muted">Piotroski F-Score</div>
                  <div className="metric-value">{ind?.f_score !== null && ind?.f_score !== undefined ? `${ind.f_score}/9` : <span className="na" style={{ fontSize: "1rem" }}>N/A</span>}</div>
                  <div className="tiny muted">{ind?.f_score !== null && ind?.f_score !== undefined ? (ind.f_score >= 7 ? "sinal forte pelos critérios" : ind.f_score <= 3 ? "sinal fraco pelos critérios" : "faixa intermediária") : (fin ? "não se aplica a financeiras" : "requer dois exercícios e todos os insumos")}</div>
                  <details className="def"><summary>Definição</summary><div className="def-body">Nove testes binários com DFP de t e t−1: ROA &gt; 0; FCO &gt; 0; ΔROA &gt; 0; FCO/Ativo &gt; ROA; Δ(dívida LP/Ativo) &lt; 0; Δ liquidez corrente &gt; 0; sem emissão de ações; Δ margem bruta &gt; 0; Δ giro do ativo &gt; 0. Cada teste vale 1 ponto.</div></details>
                </div>
                <div className="card-soft">
                  <div className="tiny muted">Beneish M-Score</div>
                  <div className="metric-value">{ind?.m_score !== null && ind?.m_score !== undefined ? fmtNum(ind.m_score, 2) : <span className="na" style={{ fontSize: "1rem" }}>N/A</span>}</div>
                  <div className={`tiny ${toNumber(ind?.m_score) !== null && (toNumber(ind?.m_score) as number) > -1.78 ? "accent bold" : "muted"}`}>corte de suspeita: −1,78 · conservador: −2,22</div>
                  <details className="def"><summary>Definição</summary><div className="def-body">Oito variáveis contábeis (DSRI, GMI, AQI, SGI, DEPI, SGAI, TATA, LVGI) com dois anos de DFP. Acima de −1,78 é sinalizado como suspeito; entre −2,22 e −1,78, zona de atenção conservadora. É um filtro estatístico, não prova de fraude.</div></details>
                </div>
                <div className="card-soft">
                  <div className="tiny muted">Accruals (Sloan)</div>
                  <div className="metric-value">{ind?.accruals !== null && ind?.accruals !== undefined ? fmtPct(ind.accruals) : <span className="na" style={{ fontSize: "1rem" }}>N/A</span>}</div>
                  <div className="tiny muted">(lucro líquido − FCO) ÷ ativo total médio</div>
                  <details className="def"><summary>Definição</summary><div className="def-body">Mede a parcela do lucro contábil que excede o caixa operacional. Acima de 10% do ativo médio é sinalizado como alerta; accruals persistentemente altos podem indicar qualidade de lucro menor.</div></details>
                </div>
                <div className="card-soft">
                  <div className="tiny muted">Altman Z-Score</div>
                  <div className="metric-value">{ind?.z_score !== null && ind?.z_score !== undefined ? fmtNum(ind.z_score, 2) : <span className="na" style={{ fontSize: "1rem" }}>N/A</span>}</div>
                  <div className="tiny muted">{qd.z_score?.zona ? `zona: ${qd.z_score.zona} (segura > 2,99; cinza 1,81–2,99; alerta < 1,81)` : (fin ? "não se aplica a financeiras" : "sem dados suficientes")}</div>
                  <details className="def"><summary>Definição</summary><div className="def-body">Z = 1,2·X1 + 1,4·X2 + 3,3·X3 + 0,6·X4 + 1,0·X5. X1 = capital de giro/Ativo; X2 = lucros retidos/Ativo (reservas de lucro + lucros/prejuízos acumulados; indisponível → N/A); X3 = EBIT/Ativo; X4 = valor de mercado/Passivo total; X5 = Receita/Ativo. Modelo original para indústrias; leitura aproximada em outros setores.</div></details>
                </div>
              </div>

              <div className="grid grid-2" style={{ alignItems: "start" }}>
                <div className="card-soft">
                  <div className="bold small">Piotroski F-Score — critério a critério</div>
                  {qd.f_score?.criterios ? (
                    <div className="mt-2">
                      {Object.keys(FS_LABELS).map((k) => {
                        const v = Boolean((qd.f_score.criterios as Record<string, boolean>)[k]);
                        return (
                          <div className="row" key={k} style={{ gap: 8, padding: "4px 0", alignItems: "flex-start" }}>
                            <span className={v ? "pos bold" : "neg bold"} aria-hidden>{v ? "✓" : "✗"}</span>
                            <span className="small">{FS_LABELS[k]}: <b className={v ? "pos" : "neg"}>{v ? "atende" : "não atende"}</b></span>
                          </div>
                        );
                      })}
                      {qd.f_score.valores && (
                        <p className="tiny muted mt-1">ROA t = {fmtPct(qd.f_score.valores.roa_t)}; ROA t−1 = {fmtPct(qd.f_score.valores.roa_t1)}; FCO/Ativo = {fmtPct(qd.f_score.valores.fco_ativo_t)}; dívida LP/Ativo = {fmtPct(qd.f_score.valores.div_lp_ativo_t)} vs {fmtPct(qd.f_score.valores.div_lp_ativo_t1)}; liquidez = {fmtNum(qd.f_score.valores.liquidez_t)} vs {fmtNum(qd.f_score.valores.liquidez_t1)}.</p>
                      )}
                    </div>
                  ) : (
                    <p className="small muted mt-2">N/A — {qd.f_score?.motivo ?? (fin ? "não se aplica a financeiras" : "dados insuficientes para os 9 critérios")} {qd.f_score?.faltantes?.length ? `(faltam: ${qd.f_score.faltantes.join(", ")})` : ""}</p>
                  )}
                </div>
                <div className="card-soft">
                  <div className="bold small">Beneish M-Score — variáveis e pesos</div>
                  {qd.m_score?.variaveis ? (
                    <div className="table-wrap mt-2" tabIndex={0}>
                      <table className="data compact plain">
                        <thead><tr><th scope="col">Variável</th><th scope="col" className="num">Índice</th><th scope="col" className="num">Peso</th><th scope="col" className="num">Contribuição</th></tr></thead>
                        <tbody>
                          {Object.entries(qd.m_score.variaveis as Record<string, number>).map(([k, v]) => (
                            <tr key={k}><td title={M_LABELS[k]}>{k}</td><td className="num">{fmtNum(v, 4)}</td><td className="num">{fmtNum(M_PESOS[k], 3)}</td><td className="num">{fmtNum(v * M_PESOS[k], 4)}</td></tr>
                          ))}
                          <tr><td colSpan={3} className="bold">Constante</td><td className="num">−4,8400</td></tr>
                        </tbody>
                      </table>
                      <p className="tiny muted mt-1">{qd.m_score.flag ? "▲ M-Score acima de −1,78: suspeito pelos critérios." : "M-Score abaixo de −1,78: não sinalizado como suspeito."} {qd.m_score?.valores ? "" : ""} Definições: DSRI recebíveis/vendas; GMI margem bruta; AQI qualidade do ativo; SGI crescimento; DEPI depreciação; SGAI VGA/receita; TATA (lucro−FCO)/ativo; LVGI (passivo−PL)/ativo.</p>
                    </div>
                  ) : (
                    <p className="small muted mt-2">N/A — {qd.m_score?.motivo ?? (fin ? "não se aplica a financeiras" : "dados insuficientes")}</p>
                  )}
                </div>
              </div>
              {qd.z_score?.x1 !== undefined && (
                <p className="tiny muted">
                  Altman Z decomposto: X1 {fmtNum(qd.z_score.x1, 3)} · X2 {fmtNum(qd.z_score.x2, 3)} · X3 {fmtNum(qd.z_score.x3, 3)} · X4 {fmtNum(qd.z_score.x4, 3)} · X5 {fmtNum(qd.z_score.x5, 3)} → Z {fmtNum(qd.z_score.z, 3)}. Composição de X2: {qd.z_score.x2_base}.
                </p>
              )}
            </div>
          </section>

          <div className="callout">
            <b>Fonte:</b> CVM Dados Abertos — DFP {latestYear} (consolidado, <code>ORDEM_EXERC = ÚLTIMO</code>), versão {latest.versao}, recebida em {fmtDate(latest.dt_receb)}.{" "}
            <a className="accent" href={`https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/DFP/DADOS/dfp_cia_aberta_${latestYear}.zip`} target="_blank" rel="noreferrer">baixar dfp_cia_aberta_{latestYear}.zip</a> · método v1.0.0 ·{" "}
            <a className="accent" href="/como-calculamos#fundamentos">como calculamos</a>.
          </div>
        </>
      )}
    </div>
  );
}
