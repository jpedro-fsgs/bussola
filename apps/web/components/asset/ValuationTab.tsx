"use client";

import { useMemo, useState } from "react";
import type { AssetData } from "@/lib/queries";
import RangeRuler from "../RangeRuler";
import { buildRangeItems, modelDiscountLabel } from "@/lib/analysis";
import { fmtBRL, fmtCompactBRL, fmtDate, fmtNum, fmtPct, fmtPctPoints, fmtRatio, toNumber } from "@/lib/format";

function fmtDefValue(tid: string, value: unknown): string {
  if (value === null || value === undefined) return "N/A";
  if (typeof value === "number") {
    if (["liquidez", "pl"].includes(tid)) return fmtRatio(value);
    if (tid === "pvp") return fmtRatio(value);
    if (tid === "porte") return fmtCompactBRL(value);
    return fmtNum(value, 2);
  }
  if (typeof value === "object") {
    const o = value as Record<string, number | null>;
    if (tid === "divida_lp" && o.divida_lp !== undefined) return `DLP ${fmtCompactBRL(o.divida_lp)} vs CGL ${fmtCompactBRL(o.capital_giro_liquido)}`;
    if (tid === "lucros_10a" && o.anos_com_lucro !== undefined) return `${o.anos_com_lucro} de ${o.anos} anos com lucro`;
    if (tid === "crescimento_lpa") {
      if (o.lpa_atual !== undefined && o.lpa_3a !== undefined) return `LPA atual ${fmtBRL(o.lpa_atual)} vs 3a ${fmtBRL(o.lpa_3a)}`;
      if (o.crescimento_10a !== undefined) return `crescimento 10a ${fmtPct(o.crescimento_10a)}`;
    }
    if (tid === "pvp" && o.pvp !== undefined) return `P/VP ${fmtRatio(o.pvp)} · P/L×P/VP ${fmtRatio(o.pl_x_pvp)}`;
  }
  return String(value);
}

const STATUS_ICON: Record<string, { icon: string; cls: string; label: string }> = {
  pass: { icon: "✓", cls: "pos", label: "atende" },
  fail: { icon: "✗", cls: "neg", label: "não atende" },
  na: { icon: "N/A", cls: "muted", label: "não avaliado" },
};

export default function ValuationTab({ data }: { data: AssetData }) {
  const { val, ind, header, ticker } = data;
  const price = header.preco ?? toNumber(ind?.preco) ?? toNumber(val?.preco_ref);
  const gp = (val?.graham_premissas ?? {}) as Record<string, any>;
  const bp = (val?.bazin_premissas ?? {}) as Record<string, any>;
  const rp = (val?.rim_premissas ?? {}) as Record<string, any>;
  const dp = (val?.dcf_premissas ?? {}) as Record<string, any>;
  const rv = (val?.reverse_dcf ?? {}) as Record<string, any>;
  const lpa = toNumber(gp.lpa ?? ind?.lpa);
  const gDefault = toNumber(gp.g_padrao_pct) ?? 10;
  const yDefault = toNumber(gp.y_pct) ?? 6.5;
  const [g, setG] = useState(gDefault);
  const tetos = (bp.tetos ?? {}) as Record<string, number | null>;
  const [yieldKey, setYieldKey] = useState("6");

  const grSim = useMemo(() => {
    if (lpa === null || lpa <= 0 || yDefault <= 0 || g < 0 || g > 15) return null;
    return (lpa * (8.5 + 2 * g) * 4.4) / yDefault;
  }, [lpa, g, yDefault]);

  if (!val) {
    return (
      <div className="empty-state">
        <h3>Sem valuation calculado para {ticker.symbol}</h3>
        <p>
          {ticker.is_fii || ticker.is_etf
            ? "Este ativo é um FII/ETF e não possui DFP de companhia aberta no contrato de dados; Graham, Bazin, RIM e DCF não são calculados."
            : "Não há indicadores fundamentalistas nem preço de fechamento suficientes para os modelos. O valor fica N/A com motivo, sem preenchimento manual."}
        </p>
      </div>
    );
  }

  const rangeItems = buildRangeItems(val, price);
  const flags = Array.isArray(val.bazin_flags) ? (val.bazin_flags as { code: string; label: string; active: boolean; detail: string }[]) : [];
  const bazinVal = tetos[yieldKey] ?? null;
  const bazinYieldPct = yieldKey === "ntnb+2" ? toNumber(bp.ntnb_mais_2_pct) : Number(yieldKey);
  const gdef = (val.graham_defensivos ?? {}) as { testes?: { id: string; label: string; status: string; value: any; como: string }[]; aprovados?: number; reprovados?: number; na?: number; total?: number };
  const multiplosKeys = ["P/L", "EV/EBITDA", "P/VP", "P/FCL"];
  const stats = (val.multiplos_setor ?? {}) as Record<string, any>;
  const fin = Boolean(val.is_financeira);
  const rim = toNumber(val.rim_valor);
  const dcfBase = toNumber(val.dcf_base);
  const revStatus = rv.status as string | undefined;
  const revG = toNumber(rv.g_implicito);
  const revMargem = toNumber(rv.margem_pp_necessaria);
  const gpPerp = toNumber(rv.g_perp_base) ?? 0.035;
  const revGReal = revG !== null ? ((1 + revG) / (1 + gpPerp) - 1) * 100 : null;
  const dcfDet = (dp.detalhes ?? {}) as Record<string, any>;

  return (
    <div className="stack">
      <div className="callout callout-warn">
        <b>Valuation é faixa, não veredito.</b> Os modelos abaixo partem de premissas explícitas e produzem cenários. Nenhum valor é “preço justo” e nenhuma combinação deles constitui recomendação. Preço de referência: <b>{fmtBRL(price)}</b> em {fmtDate(header.data_preco)} · modelo primário: <b>{val.modelo_primario ?? (fin ? "RIM" : "DCF FCFF")}</b>.
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <div className="eyebrow">Régua de valuation</div>
            <h3 className="panel-title">Todos os modelos na mesma escala</h3>
          </div>
          <span className="badge badge-muted">{rangeItems.filter((i) => i.group === "modelo").length} modelos com valor</span>
        </div>
        <div className="panel-body">
          <RangeRuler items={rangeItems} formulaNote="Cada ponto é o resultado de um modelo sob suas premissas; a faixa entre o menor e o maior não é intervalo de confiança. O marcador escuro é o preço de mercado, não um alvo." />
        </div>
      </section>

      {fin && (
        <div className="callout">
          <b>Plano financeiro (banco/seguro):</b> EV/EBITDA, EV/EBIT, margem líquida, ROIC, P/FCL e DCF FCFF não se aplicam e ficam <span className="na">N/A</span>. O modelo primário é o <b>RIM</b> (residual income), complementado por Graham e Bazin.
        </div>
      )}

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <section className="panel">
          <div className="panel-head">
            <div><div className="eyebrow">Graham</div><h3 className="panel-title">Graham Number e Graham revisado</h3></div>
          </div>
          <div className="panel-body stack">
            <div className="grid grid-2" style={{ gap: 12 }}>
              <div className="model-card">
                <h4>Graham Number</h4>
                <div className="mv">{toNumber(val.graham_number) !== null ? fmtBRL(val.graham_number) : <span className="na" style={{ fontSize: "1rem" }}>N/A</span>}</div>
                <span className="formula">√(22,5 × LPA × VPA)</span>
                <p>{toNumber(val.graham_number) !== null ? `LPA ${fmtBRL(lpa)} e VPA ${fmtBRL(ind?.vpa)}. ${modelDiscountLabel(price, toNumber(val.graham_number))}.` : (gp.motivo_number ?? "LPA ou VPA indisponível/não positivo.")}</p>
              </div>
              <div className="model-card">
                <h4>Graham revisado <span className="badge badge-muted">snapshot</span></h4>
                <div className="mv">{toNumber(val.graham_revisado) !== null ? fmtBRL(val.graham_revisado) : <span className="na" style={{ fontSize: "1rem" }}>N/A</span>}</div>
                <span className="formula">LPA × (8,5 + 2g) × 4,4 ÷ Y</span>
                <p>{toNumber(val.graham_revisado) !== null ? `g padrão ${fmtPctPoints(gDefault, 1)} a.a.; Y ${fmtPctPoints(yDefault)} (${gp.y_fonte ?? "NTN-B real"}${gp.y_fallback ? ", fallback" : ""}, data-base ${fmtDate(gp.y_data)}). ${modelDiscountLabel(price, toNumber(val.graham_revisado))}.` : (gp.motivo_revisado ?? "LPA ≤ 0 ou premissa inválida.")}</p>
              </div>
            </div>

            <div className="card-soft">
              <div className="row between">
                <div>
                  <div className="bold small">Simulador de premissa — Graham revisado</div>
                  <div className="tiny muted">Recalcula a fórmula no seu navegador com o LPA do snapshot. Não altera o valor gravado pelo ETL (g = {fmtPctPoints(gDefault, 1)}).</div>
                </div>
                <span className="badge badge-accent">g = {fmtNum(g, 1)}% a.a.</span>
              </div>
              <div className="row mt-2" style={{ gap: 12 }}>
                <label className="field grow" style={{ minWidth: 180 }}>
                  <span className="label">Crescimento esperado g (0–15% a.a.): {fmtNum(g, 1)}%</span>
                  <input type="range" min={0} max={15} step={0.5} value={g} onChange={(e) => setG(Number(e.target.value))} aria-label="Crescimento esperado g em porcento ao ano" />
                </label>
                <label className="field" style={{ width: 110 }}>
                  <span className="label">g numérico (%)</span>
                  <input className="input" type="number" min={0} max={15} step={0.5} value={g} onChange={(e) => setG(Math.max(0, Math.min(15, Number(e.target.value))))} />
                </label>
              </div>
              <div className="mt-2">
                <span className="formula" style={{ whiteSpace: "normal" }}>
                  {lpa !== null && lpa > 0 && grSim !== null
                    ? `R$ ${fmtNum(lpa)} × (8,5 + 2 × ${fmtNum(g, 1)}) × 4,4 ÷ ${fmtNum(yDefault)} = ${fmtBRL(grSim)}`
                    : "N/A — LPA ≤ 0 ou indisponível; a fórmula não é calculada para prejuízo."}
                </span>
                {grSim !== null && (
                  <p className="small muted mt-1"><b className={grSim >= (price ?? 0) ? "pos" : "neg"}>{fmtBRL(grSim)}</b> · {modelDiscountLabel(price, grSim)} · cenários do snapshot: {[5, 10, 15].map((k) => `g ${k}% = ${gp.cenarios_g?.[String(k)] !== null && gp.cenarios_g?.[String(k)] !== undefined ? fmtBRL(gp.cenarios_g[String(k)]) : "N/A"}`).join(" · ")}.</p>
                )}
              </div>
              <details className="def">
                <summary>Premissas e limite do modelo</summary>
                <div className="def-body">Graham revisado foi pensado para empresas estáveis e lucrativas. g é uma expectativa de crescimento anual; para cíclicas, varie g e observe a sensibilidade. Y é o rendimento real de referência (NTN-B longa, Tesouro Transparente); se a coleta do Tesouro falhar, usa-se 6,5% a.a. rotulado como fallback. O modelo não se aplica quando LPA ≤ 0.</div>
              </details>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div><div className="eyebrow">Bazin</div><h3 className="panel-title">Preço-teto por dividendo médio</h3></div>
            <span className="badge badge-muted">média de {bp.anos_usados ?? 0} exercício(s)</span>
          </div>
          <div className="panel-body stack">
            <div>
              <div className="row between">
                <div>
                  <div className="tiny muted">Preço-teto com yield alvo de {bazinYieldPct !== null ? fmtPctPoints(bazinYieldPct, 2) : "N/A"} a.a.</div>
                  <div className="mv" style={{ fontSize: "2rem" }}>{bazinVal !== null ? fmtBRL(bazinVal) : <span className="na" style={{ fontSize: "1.15rem" }}>N/A</span>}</div>
                </div>
                <div className="chip-row" role="group" aria-label="Yield alvo do Bazin">
                  {[
                    ["6", "6%"],
                    ["8", "8%"],
                    ["10", "10%"],
                    ["12", "12%"],
                    ["ntnb+2", "NTN-B + 2 p.p."],
                  ].map(([k, label]) => (
                    <button key={k} type="button" className={`chip ${yieldKey === k ? "active" : ""}`} aria-pressed={yieldKey === k} onClick={() => setYieldKey(k)}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              {bazinVal !== null ? (
                <p className="small mt-2">
                  <b>{modelDiscountLabel(price, bazinVal)}</b> · Média DPA 5a: <b>{fmtBRL(bp.media_dpa_5a, 4)}</b> · fórmula <code>média(DPA) ÷ yield</code> = {fmtNum(bp.media_dpa_5a, 4)} ÷ {fmtNum((bazinYieldPct ?? 0) / 100, 4)} = {fmtBRL(bazinVal)}.
                </p>
              ) : (
                <p className="small muted mt-2">N/A — {yieldKey === "ntnb+2" ? "taxa real da NTN-B indisponível no snapshot (sem fallback silencioso para esta opção)." : "média de dividendos por ação indisponível."}</p>
              )}
              {price !== null && bazinVal !== null && bazinVal < price && (
                <div className="callout callout-warn mt-2">O preço está <b>acima</b> do teto com este yield alvo. Isso descreve a relação entre preço e dividendo médio; não é sinal de venda nem de compra.</div>
              )}
            </div>

            <div className="grid grid-2" style={{ gap: 10 }}>
              <div className="card-soft"><div className="tiny muted">DY 12m</div><div className="bold">{fmtPct(ind?.dy)} {ind?.dy_aproximado && <span className="badge badge-muted" title="Usa dividendos/JCP pagos na DFC ÷ ações ÷ preço porque não há eventos por ação (brapi).">aproximado</span>}</div></div>
              <div className="card-soft"><div className="tiny muted">Payout do exercício</div><div className="bold">{fmtPct(ind?.payout)}</div></div>
              <div className="card-soft"><div className="tiny muted">TIR implícita simples (DPA médio ÷ preço)</div><div className="bold">{fmtPct(bp.tir_implicita_simples)}</div></div>
              <div className="card-soft"><div className="tiny muted">Prêmio do DY 12m vs NTN-B ~10a</div><div className={`bold ${(toNumber(bp.premio_dy_vs_ntnb_pp) ?? 0) >= 0 ? "pos" : "neg"}`}>{bp.premio_dy_vs_ntnb_pp !== null && bp.premio_dy_vs_ntnb_pp !== undefined ? `${fmtNum((toNumber(bp.premio_dy_vs_ntnb_pp) ?? 0) * 100, 2)} p.p.` : "N/A"}</div></div>
            </div>

            <div>
              <div className="label mb-2">Flags de qualidade do dividendo (sempre exibidas)</div>
              <div className="flag-list">
                {flags.map((f) => (
                  <div key={f.code} className={`flag-item ${f.active ? "active" : ""}`}>
                    <span className="fi" aria-hidden>{f.active ? "▲" : "✓"}</span>
                    <span><b>{f.label}:</b> {f.detail}</span>
                  </div>
                ))}
                {flags.length === 0 && <div className="small muted">Sem flags calculadas para este ativo.</div>}
              </div>
            </div>
            <details className="def">
              <summary>DPA por exercício usado na média e premissas</summary>
              <div className="def-body">
                {Array.isArray(bp.dpa_por_ano) && bp.dpa_por_ano.length > 0 ? (
                  <div className="table-wrap" tabIndex={0}>
                    <table className="data compact plain">
                      <thead><tr><th scope="col">Exercício</th><th scope="col" className="num">DPA (R$/ação)</th></tr></thead>
                      <tbody>{bp.dpa_por_ano.map((x: any) => <tr key={x.ano}><td>{x.ano}</td><td className="num">{x.dpa !== null ? fmtBRL(x.dpa, 4) : "N/A"}</td></tr>)}</tbody>
                    </table>
                  </div>
                ) : <p>Sem série de DPA por exercício.</p>}
                <p className="mt-2">Tetos por yield: {Object.entries(tetos).map(([k, v]) => `${k === "ntnb+2" ? "NTN-B + 2 p.p." : k + "%"} = ${v !== null && v !== undefined ? fmtBRL(v) : "N/A"}`).join(" · ")}.</p>
                <p>Média calculada sobre os últimos 5 exercícios disponíveis da DFP (dividendos + JCP pagos ÷ ações totais, normalizadas quando reportadas em milhares). A opção “NTN-B + 2 p.p.” usa a taxa real da NTN-B ~10 anos do Tesouro Transparente.</p>
              </div>
            </details>
          </div>
        </section>
      </div>

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <section className="panel">
          <div className="panel-head">
            <div><div className="eyebrow">RIM / Ohlson</div><h3 className="panel-title">Residual Income Model {fin && <span className="badge badge-accent">primário para financeiras</span>}</h3></div>
            <span className={`badge ${rim !== null ? "badge-info" : "badge-muted"}`}>{rim !== null ? fmtBRL(rim) : "N/A"}</span>
          </div>
          <div className="panel-body stack-sm">
            <span className="formula">V₀ = B₀ + Σₜ₌₁¹⁰ (ROEₜ − Ke) · Bₜ₋₁ ÷ (1 + Ke)ᵗ</span>
            {rim !== null ? (
              <>
                <div className="grid grid-2" style={{ gap: 10 }}>
                  <div className="card-soft"><div className="tiny muted">B₀ (VPA)</div><div className="bold">{fmtBRL(rp.b0)}</div></div>
                  <div className="card-soft"><div className="tiny muted">ROE inicial (média 5a)</div><div className="bold">{fmtPct(rp.roe_media_5a)} <span className="tiny muted">→ usado {fmtPct(rp.roe0_cap)} (cap 5–50%)</span></div></div>
                  <div className="card-soft"><div className="tiny muted">Ke (CAPM)</div><div className="bold">{fmtPct(rp.ke)}</div><div className="tiny muted">Rf {fmtPct(rp.rf)} + β {fmtNum(rp.beta, 2)} × ERP {fmtPct(rp.erp_br)}</div></div>
                  <div className="card-soft"><div className="tiny muted">Spread inicial (ROE − Ke)</div><div className={`bold ${(toNumber(rp.roe0_cap) ?? 0) - (toNumber(rp.ke) ?? 0) >= 0 ? "pos" : "neg"}`}>{fmtPctPoints(((toNumber(rp.roe0_cap) ?? 0) - (toNumber(rp.ke) ?? 0)) * 100, 2)} p.p.</div></div>
                  <div className="card-soft"><div className="tiny muted">Payout de referência (média 3a, cap 0–100%)</div><div className="bold">{fmtPct(rp.payout_ref_cap ?? rp.payout_ref)}</div><div className="tiny muted">{rp.payout_anos ?? 0} ano(s) com payout válido</div></div>
                  <div className="card-soft"><div className="tiny muted">Valor presente residual</div><div className="bold">{fmtBRL(rp.vp_residual)}</div><div className="tiny muted">10 anos explícitos; após t=10, ROE = Ke ⇒ sem valor terminal adicional</div></div>
                </div>
                <p className="small muted"><b>{modelDiscountLabel(price, rim)}</b>. O ROE decai linearmente até o Ke em 10 anos; o patrimônio cresce com ROE × (1 − payout). Rf real: {fmtPct(rp.rf)} ({rp.rf_fonte}, data-base {fmtDate(rp.rf_data)}); β = {fmtNum(rp.beta, 2)}; ERP_BR = {fmtPctPoints((toNumber(rp.erp_br) ?? 0.073) * 100, 1)} (premissa constante).</p>
                {Array.isArray(rp.projecao) && rp.projecao.length > 0 && (
                  <details className="def">
                    <summary>Ver projeção anual do RIM (10 anos)</summary>
                    <div className="def-body table-wrap">
                      <table className="data compact plain">
                        <thead><tr><th scope="col">Ano</th><th scope="col" className="num">ROE</th><th scope="col" className="num">B início</th><th scope="col" className="num">Residual</th></tr></thead>
                        <tbody>{rp.projecao.map((p: any) => <tr key={p.ano}><td>{p.ano}</td><td className="num">{fmtPct(p.roe)}</td><td className="num">{fmtCompactBRL(p.b_inicio)}</td><td className="num">{fmtCompactBRL(p.residual)}</td></tr>)}</tbody>
                      </table>
                    </div>
                  </details>
                )}
              </>
            ) : (
              <div className="callout">RIM <span className="na">N/A</span> — {rp.motivo ?? "premissas insuficientes (B₀ > 0, ROE médio 5a > 0, Ke > 0 e payout de referência são necessários)."}</div>
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div><div className="eyebrow">DCF FCFF</div><h3 className="panel-title">Cenários de fluxo de caixa descontado</h3></div>
            <span className="badge badge-muted">não se aplica a financeiras</span>
          </div>
          <div className="panel-body stack-sm">
            {fin ? (
              <div className="callout">DCF FCFF <span className="na">N/A</span> — {dp.motivo ?? "não se aplica a financeiras; use RIM."}<span className="formula">FCFF = EBIT × (1 − t) + D&A − ΔCG − Capex</span></div>
            ) : dcfBase === null ? (
              <div className="callout">DCF <span className="na">N/A</span> — {dp.motivo ?? "inputs críticos ausentes"}. Não há preenchimento de lacunas: sem todos os inputs o modelo não é calculado.</div>
            ) : (
              <>
                <div className="grid grid-3" style={{ gap: 8 }}>
                  {[
                    { k: "bear", label: "Conservador", v: toNumber(val.dcf_bear) },
                    { k: "base", label: "Base", v: toNumber(val.dcf_base) },
                    { k: "bull", label: "Otimista", v: toNumber(val.dcf_bull) },
                  ].map((c) => (
                    <div key={c.k} className="card-soft">
                      <div className="tiny muted">{c.label}</div>
                      <div className="bold" style={{ fontSize: "1.08rem" }}>{c.v !== null ? fmtBRL(c.v) : "N/A"}</div>
                      <div className="tiny muted">{dcfDet[c.k]?.g_receita !== undefined ? `g ${fmtPct(dcfDet[c.k].g_receita)} · WACC ${fmtPct(dcfDet[c.k].wacc)}` : ""}</div>
                    </div>
                  ))}
                </div>
                <p className="small muted">Base: {modelDiscountLabel(price, dcfBase)}. Cenários: conservador = crescimento −2 p.p., margem EBIT −2 p.p. e WACC +1 p.p.; otimista = +2/+2/−1 p.p. em relação à base.</p>
                <div className="grid grid-2" style={{ gap: 8 }}>
                  <div className="card-soft"><div className="tiny muted">Crescimento base da receita (CAGR 5a, limitado)</div><div className="bold">{fmtPct(dp.g_base)} <span className="tiny muted">bruto {fmtPct(dp.g_base_bruto)}</span></div></div>
                  <div className="card-soft"><div className="tiny muted">Margem EBIT inicial</div><div className="bold">{fmtPct(dp.margem_ebit0)}</div></div>
                  <div className="card-soft"><div className="tiny muted">D&A e Capex (% receita)</div><div className="bold">{fmtPct(dp.da_pct)} · {fmtPct(dp.capex_pct)}</div></div>
                  <div className="card-soft"><div className="tiny muted">ΔCG (% receita)</div><div className="bold">{fmtPct(dp.wc_pct)}</div><div className="tiny muted">{dp.wc_label}</div></div>
                  <div className="card-soft"><div className="tiny muted">Alíquota efetiva</div><div className="bold">{fmtPct(dp.tax)}</div><div className="tiny muted">{dp.tax_label}</div></div>
                  <div className="card-soft"><div className="tiny muted">WACC base e g perpétuo</div><div className="bold">{fmtPct(dp.wacc_base)} · {fmtPct(dp.g_perp)}</div><div className="tiny muted">{dp.g_perp_label}</div></div>
                  <div className="card-soft"><div className="tiny muted">Ke / Kd (cap 6–20%)</div><div className="bold">{fmtPct(dp.wacc_detalhe?.ke)} · {fmtPct(dp.kd_usado)}</div></div>
                  <div className="card-soft"><div className="tiny muted">Dívida líquida / ações</div><div className="bold">{fmtCompactBRL(dp.divida_liquida)}</div></div>
                </div>
                {Array.isArray(dcfDet.base?.fcffs) && (
                  <details className="def">
                    <summary>Ver projeção FCFF do cenário base (5 anos)</summary>
                    <div className="def-body table-wrap">
                      <table className="data compact plain">
                        <thead><tr><th scope="col">Ano</th><th scope="col" className="num">Receita</th><th scope="col" className="num">EBIT</th><th scope="col" className="num">FCFF</th></tr></thead>
                        <tbody>{dcfDet.base.fcffs.map((p: any) => <tr key={p.ano}><td>{p.ano}</td><td className="num">{fmtCompactBRL(p.receita)}</td><td className="num">{fmtCompactBRL(p.ebit)}</td><td className="num">{fmtCompactBRL(p.fcff)}</td></tr>)}</tbody>
                      </table>
                      <p className="mt-1">EV {fmtCompactBRL(dcfDet.base.ev)} = VP explícito {fmtCompactBRL(dcfDet.base.pv_explicito)} + VP terminal {fmtCompactBRL(dcfDet.base.pv_terminal)}; equity = EV − dívida líquida = {fmtCompactBRL(dcfDet.base.equity)}.</p>
                    </div>
                  </details>
                )}
                <details className="def">
                  <summary>Premissas e limitações do DCF</summary>
                  <div className="def-body"><b>É cenário, não preço.</b> O FCFF é projetado por 5 anos com margem EBIT, D&A, capex e capital de giro como proporção da receita; o valor terminal usa perpetuidade com g = {fmtPct(dp.g_perp)} nominal. WACC = E/(D+E)·Ke + D/(D+E)·Kd·(1−t), com Ke = Rf + β×ERP_BR, Kd = despesa financeira ÷ dívida bruta (cap 6–20%) e D = dívida bruta. Mudanças pequenas em g, margem ou WACC alteram muito o resultado.</div>
                </details>
              </>
            )}
          </div>
        </section>
      </div>

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <section className="panel">
          <div className="panel-head">
            <div><div className="eyebrow">Reverse DCF</div><h3 className="panel-title">O que o preço atual implica</h3></div>
            <span className={`badge ${revStatus === "ok" ? "badge-info" : "badge-muted"}`}>{revStatus === "ok" ? "convergiu" : revStatus === "fora_de_faixa" ? "fora de faixa" : "N/A"}</span>
          </div>
          <div className="panel-body stack-sm">
            {revStatus === "ok" && revG !== null ? (
              <>
                <p className="small">
                  O preço atual de <b>{fmtBRL(price)}</b> implica crescimento perpétuo do FCFF de <b>{fmtPct(revG)} a.a.</b> (nominal; ≈ <b>{revGReal !== null ? fmtPctPoints(revGReal, 2) : "N/A"}</b> real, deflacionado por {fmtPct(gpPerp)}) — mantidas as demais premissas do DCF base.
                  {revMargem !== null && <> Equivalentemente, seria preciso uma variação de margem EBIT de <b>{revMargem >= 0 ? "+" : ""}{fmtNum(revMargem * 100, 2)} p.p.</b> ({revMargem >= 0 ? "margem maior" : "margem menor"}) com crescimento perpétuo de {fmtPct(gpPerp)}.</>}
                  {" "}Isso é aritmética reversa do modelo, não uma expectativa de mercado nem recomendação.
                </p>
                <div className="grid grid-2" style={{ gap: 10 }}>
                  <div className="card-soft"><div className="tiny muted">g perpétuo implícito (nominal)</div><div className="bold">{fmtPct(revG)} a.a.</div></div>
                  <div className="card-soft"><div className="tiny muted">Margem EBIT necessária (variação)</div><div className="bold">{revMargem !== null ? `${revMargem >= 0 ? "+" : ""}${fmtNum(revMargem * 100, 2)} p.p.` : "fora da faixa [−20, +30] p.p."}</div></div>
                </div>
              </>
            ) : revStatus === "fora_de_faixa" ? (
              <div className="callout">
                <b>Fora de faixa.</b> O preço de {fmtBRL(price)} não é reproduzido pelo DCF base com g perpétuo entre {fmtPct(rv.g_bounds_efetivos?.[0] ?? -0.10)} e {fmtPct(rv.g_bounds_efetivos?.[1] ?? 0.30)} a.a. (valor implícito nesses extremos: {fmtBRL(rv.detalhe?.valor_g_low)} a {fmtBRL(rv.detalhe?.valor_g_high)}). Não forçamos uma resposta: <span className="na">N/A</span> dentro da faixa.
              </div>
            ) : (
              <div className="callout">Reverse DCF <span className="na">N/A</span> — {rv.motivo ?? rv.detalhe?.motivo ?? "não se aplica a financeiras ou inputs insuficientes."}</div>
            )}
            <p className="tiny muted">Método: bisseção numérica (até 80 iterações) sobre o crescimento perpétuo ou sobre a margem EBIT, mantendo as demais premissas do DCF base. Faixa de g: −10% a min(30%, WACC − 1 p.p.).</p>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div><div className="eyebrow">Múltiplos vs setor</div><h3 className="panel-title">Posição relativa no setor “{stats.setor ?? "Não classificado"}”</h3></div>
            <span className="badge badge-muted">n = {stats.n_empresas_setor ?? 0} empresas</span>
          </div>
          <div className="panel-body">
            {!stats.setor ? (
              <div className="callout">Setor não classificado ou sem estatística: mediana e percentil <span className="na">N/A</span>. A mediana só é exibida com pelo menos 3 empresas válidas no setor.</div>
            ) : (
              <div className="table-wrap" tabIndex={0}>
                <table className="data compact">
                  <thead><tr><th scope="col">Métrica</th><th scope="col" className="num">Ativo</th><th scope="col" className="num">Mediana do setor</th><th scope="col" className="num">Percentil</th><th scope="col" className="num">n</th></tr></thead>
                  <tbody>
                    {multiplosKeys.map((k) => {
                      const s = stats[k];
                      if (!s) return null;
                      const isRatio = k !== "P/FCL" || true;
                      const fmt = (v: any) => (v === null || v === undefined ? <span className="na">N/A</span> : isRatio ? fmtRatio(v) : fmtNum(v));
                      return (
                        <tr key={k}>
                          <td><b>{k}</b>{fin && (k === "EV/EBITDA" || k === "P/FCL") ? <span className="cell-sub">não se aplica a financeiras</span> : null}</td>
                          <td className="num">{fmt(s.valor)}</td>
                          <td className="num">{fmt(s.mediana)}</td>
                          <td className="num">{s.percentil !== null && s.percentil !== undefined ? `${fmtNum(s.percentil, 0)}º` : <span className="na" title={s.motivo ?? undefined}>N/A</span>}</td>
                          <td className="num">{s.n}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="tiny muted mt-2">Mediana = estatística descritiva das empresas do setor com valor válido; percentil = (n_menores + 0,5·n_iguais) ÷ n × 100. Setor derivado do FCA/CVM. P/FCL = valor de mercado ÷ fluxo de caixa livre.</p>
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div><div className="eyebrow">Graham defensivo</div><h3 className="panel-title">Sete critérios clássicos, com adaptações declaradas</h3></div>
          <div className="row" style={{ gap: 6 }}>
            <span className="badge badge-pos">✓ {gdef.aprovados ?? 0} atende(m)</span>
            <span className="badge badge-neg">✗ {gdef.reprovados ?? 0} não atende(m)</span>
            <span className="badge badge-muted">N/A {gdef.na ?? 0}</span>
          </div>
        </div>
        <div className="panel-body">
          {(gdef.testes ?? []).length === 0 ? (
            <p className="small muted">Critérios não calculados para este ativo.</p>
          ) : (
            <div>
              {(gdef.testes ?? []).map((t) => {
                const si = STATUS_ICON[t.status] ?? STATUS_ICON.na;
                return (
                  <div className="test-row" key={t.id}>
                    <span className={`ticon ${si.cls}`} aria-label={si.label} title={si.label}>{si.icon}</span>
                    <span><b>{t.label}</b><span className="tcomo">{t.como}</span></span>
                    <span className="tval">{fmtDefValue(t.id, t.value)}</span>
                  </div>
                );
              })}
            </div>
          )}
          <p className="tiny muted mt-2">
            Adaptações: porte = receita líquida anual ≥ R$ 1 bilhão (limiar metodológico); P/L = P/L corrente como proxy do P/L médio (a v1 não tem série histórica de preços); crescimento do LPA usa 3 anos atrás ou, na falta, ≥ 33% em 10 anos. Para bancos, testes de liquidez, dívida de longo prazo e porte ficam N/A por incompatibilidade de plano contábil. Nenhum critério isolado constitui recomendação.
          </p>
        </div>
      </section>
    </div>
  );
}
