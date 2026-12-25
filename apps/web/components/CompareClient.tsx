"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Plus, X } from "lucide-react";
import type { ScreenerRow } from "@/lib/queries";
import { fmtBRL, fmtCompactBRL, fmtNum, fmtPct, fmtRatio, normalizeTicker, toNumber } from "@/lib/format";

type Dir = "higher" | "lower" | null;
type Metric = { label: string; get: (r: ScreenerRow) => number | null; fmt: (v: number | null) => string; dir: Dir; hint: string };

function n(v: unknown): number | null { return toNumber(v); }

const METRICS: Metric[] = [
  { label: "Preço (R$)", get: (r) => n(r.preco), fmt: (v) => fmtBRL(v), dir: null, hint: "Último fechamento (COTAHIST/B3)." },
  { label: "P/L", get: (r) => n(r.pl), fmt: (v) => fmtRatio(v), dir: "lower", hint: "Valor de mercado ÷ lucro atribuível ao controlador. Menor = mais lucro por real de preço (quando o lucro é comparável)." },
  { label: "P/VP", get: (r) => n(r.pvp), fmt: (v) => fmtRatio(v), dir: "lower", hint: "Valor de mercado ÷ patrimônio líquido atribuível ao controlador." },
  { label: "DY 12m", get: (r) => n(r.dy), fmt: (v) => fmtPct(v), dir: "higher", hint: "Proventos por ação em 12m ÷ preço; “≈” quando aproximado pela DFC (CVM)." },
  { label: "Payout", get: (r) => n(r.payout), fmt: (v) => fmtPct(v), dir: null, hint: "Dividendos + JCP pagos ÷ lucro líquido. Sem direção “melhor/pior”: payout alto pode ser sustentável ou não." },
  { label: "ROE", get: (r) => n(r.roe), fmt: (v) => fmtPct(v), dir: "higher", hint: "Lucro líquido ÷ patrimônio líquido médio." },
  { label: "ROIC", get: (r) => n(r.roic), fmt: (v) => fmtPct(v), dir: "higher", hint: "EBIT × (1 − t) ÷ (dívida bruta + PL − caixa). N/A para financeiras." },
  { label: "Margem líquida", get: (r) => n(r.margem_liquida), fmt: (v) => fmtPct(v), dir: "higher", hint: "Lucro líquido ÷ receita líquida. N/A para financeiras." },
  { label: "EV/EBITDA", get: (r) => n(r.ev_ebitda), fmt: (v) => fmtRatio(v), dir: "lower", hint: "(Valor de mercado + dívida líquida) ÷ EBITDA. N/A para financeiras e EBITDA ≤ 0." },
  { label: "Dívida líquida/EBITDA", get: (r) => n(r.div_liquida_ebitda), fmt: (v) => fmtRatio(v), dir: "lower", hint: "Alavancagem financeira. N/A para financeiras." },
  { label: "Liquidez corrente", get: (r) => n(r.liquidez_corrente), fmt: (v) => fmtRatio(v), dir: "higher", hint: "Ativo circulante ÷ passivo circulante. N/A para financeiras." },
  { label: "F-Score (Piotroski)", get: (r) => n(r.f_score), fmt: (v) => (v === null ? "N/A" : `${fmtNum(v, 0)}/9`), dir: "higher", hint: "0–9 critérios contábeis; N/A para financeiras ou dados insuficientes." },
  { label: "M-Score (Beneish)", get: (r) => n(r.m_score), fmt: (v) => fmtNum(v, 2), dir: "lower", hint: "Acima de −1,78 é sinalizado como suspeito. Menor é menos sinalizado; não prova fraude." },
  { label: "Accruals", get: (r) => n(r.accruals), fmt: (v) => fmtPct(v), dir: "lower", hint: "(Lucro líquido − FCO) ÷ ativo médio. Acima de 10% é sinalizado como alerta." },
  { label: "Graham Number", get: (r) => n(r.graham_number), fmt: (v) => fmtBRL(v), dir: null, hint: "√(22,5 × LPA × VPA). Modelo, não preço justo." },
  { label: "Graham revisado (g=10%)", get: (r) => n(r.graham_revisado), fmt: (v) => fmtBRL(v), dir: null, hint: "LPA × (8,5 + 2g) × 4,4 ÷ Y." },
  { label: "Bazin (6%)", get: (r) => n(r.bazin_teto), fmt: (v) => fmtBRL(v), dir: null, hint: "Média DPA 5a ÷ 0,06." },
  { label: "RIM", get: (r) => n(r.rim_valor), fmt: (v) => fmtBRL(v), dir: null, hint: "Residual Income Model; modelo primário para bancos." },
  { label: "DCF FCFF — base", get: (r) => n(r.dcf_base), fmt: (v) => fmtBRL(v), dir: null, hint: "Cenário base; N/A para financeiras." },
  { label: "DCF FCFF — conservador", get: (r) => n(r.dcf_bear), fmt: (v) => fmtBRL(v), dir: null, hint: "Cenário conservador." },
  { label: "DCF FCFF — otimista", get: (r) => n(r.dcf_bull), fmt: (v) => fmtBRL(v), dir: null, hint: "Cenário otimista." },
  { label: "Defensivos de Graham", get: (r) => n(r.defensivos_aprovados), fmt: (v) => (v === null ? "N/A" : `${fmtNum(v, 0)}/7`), dir: "higher", hint: "Critérios defensivos de Graham aprovados de 7." },
  { label: "Market cap", get: (r) => n(r.market_cap), fmt: (v) => fmtCompactBRL(v), dir: null, hint: "Preço × ações totais líquidas de tesouraria." },
];

export default function CompareClient({ rows, initial }: { rows: ScreenerRow[]; initial: string[] }) {
  const bySymbol = useMemo(() => new Map(rows.map((r) => [r.symbol, r])), [rows]);
  const validInitial = initial.filter((s) => bySymbol.has(s)).slice(0, 5);
  const [selected, setSelected] = useState<string[]>(validInitial.length ? validInitial : ["PETR4", "VALE3", "ITUB4", "WEGE3"].filter((s) => bySymbol.has(s)));
  const [query, setQuery] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const t = selected.join(",");
    const url = t ? `/comparar?t=${encodeURIComponent(t)}` : "/comparar";
    window.history.replaceState(null, "", url);
  }, [selected]);

  const chips = ["PETR4", "VALE3", "ITUB4", "BBAS3", "WEGE3", "MGLU3", "SUZB3", "ELET3", "BOVA11"].filter((s) => bySymbol.has(s) && !selected.includes(s));

  function add(symbolRaw: string) {
    const s = normalizeTicker(symbolRaw);
    setMsg(null);
    if (!s) return;
    if (!bySymbol.has(s)) { setMsg(`“${symbolRaw}” não está no universo do comparador (ações com DFP/FCA processada).`); return; }
    if (selected.includes(s)) { setMsg(`${s} já está selecionado.`); return; }
    if (selected.length >= 5) { setMsg("Limite de 5 ativos. Remova um para adicionar outro."); return; }
    setSelected((cur) => [...cur, s]);
    setQuery("");
  }
  const items = selected.map((s) => bySymbol.get(s)).filter(Boolean) as ScreenerRow[];

  return (
    <div className="stack">
      <section className="panel">
        <div className="panel-body stack-sm">
          <div className="row" style={{ alignItems: "flex-end", gap: 10 }}>
            <label className="field grow" style={{ maxWidth: 340 }}>
              <span className="label">Adicionar ativo (até 5)</span>
              <input className="input" list="comparar-tickers" placeholder="Digite ou escolha: ex. PETR4" value={query} onChange={(e) => setQuery(e.target.value.toUpperCase())} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(query); } }} aria-label="Adicionar ativo ao comparador" />
              <datalist id="comparar-tickers">
                {rows.filter((r) => !selected.includes(r.symbol)).map((r) => <option key={r.symbol} value={r.symbol}>{r.name ?? r.symbol}</option>)}
              </datalist>
            </label>
            <button type="button" className="btn btn-primary" onClick={() => add(query)} disabled={selected.length >= 5}><Plus size={15} aria-hidden /> Adicionar</button>
            <span className="tiny muted">Universo: {rows.length} ações/units com fundamentos. FIIs e ETFs ficam fora do comparador fundamentalista.</span>
          </div>
          {chips.length > 0 && (
            <div className="chip-row">
              <span className="tiny muted" style={{ alignSelf: "center" }}>Sugestões:</span>
              {chips.map((c) => <button key={c} type="button" className="chip" onClick={() => add(c)} disabled={selected.length >= 5}><Plus size={12} aria-hidden /> {c}</button>)}
            </div>
          )}
          {msg && <div className="callout callout-warn" role="status">{msg}</div>}
          <div className="row" style={{ gap: 7 }}>
            {selected.map((s) => (
              <span key={s} className="chip active">
                <Link href={`/ativo/${s}`} className="tick">{s}</Link>
                <button type="button" aria-label={`Remover ${s} da comparação`} onClick={() => setSelected((cur) => cur.filter((x) => x !== s))}><X size={12} aria-hidden /></button>
              </span>
            ))}
            {selected.length > 0 && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setSelected([])}>Limpar seleção</button>}
          </div>
        </div>
      </section>

      {items.length === 0 ? (
        <div className="empty-state">
          <h3>Escolha de 2 a 5 ativos para comparar</h3>
          <p>As métricas aparecem lado a lado, com o melhor e o pior valor de cada linha discretamente destacados e rotulados. Sem seleção, não há o que comparar.</p>
        </div>
      ) : (
        <section className="panel" aria-label="Tabela comparativa">
          <div className="table-wrap" tabIndex={0}>
            <table className="data compact">
              <thead>
                <tr>
                  <th scope="col" style={{ position: "sticky", left: 0, zIndex: 2, minWidth: 190 }}>Métrica</th>
                  {items.map((r) => (
                    <th key={r.symbol} scope="col" className="num" style={{ minWidth: 150, verticalAlign: "bottom" }}>
                      <Link href={`/ativo/${r.symbol}`} className="tick" style={{ fontSize: "0.95rem" }}>{r.symbol}</Link>
                      <span className="cell-sub" style={{ textTransform: "none", letterSpacing: 0, fontWeight: 400 }}>{r.name ?? r.short_name ?? "—"}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row" style={{ position: "sticky", left: 0, zIndex: 1, background: "var(--surface)", textAlign: "left", color: "var(--text)", fontSize: "0.82rem", letterSpacing: 0, textTransform: "none" }}>Setor</th>
                  {items.map((r) => <td key={r.symbol} className="small">{r.setor}</td>)}
                </tr>
                {METRICS.map((m) => {
                  const vals = items.map((r) => m.get(r));
                  const valid = vals.filter((v): v is number => v !== null && Number.isFinite(v));
                  const canCompare = m.dir !== null && valid.length >= 2 && Math.max(...valid) !== Math.min(...valid);
                  const best = canCompare ? (m.dir === "higher" ? Math.max(...valid) : Math.min(...valid)) : null;
                  const worst = canCompare ? (m.dir === "higher" ? Math.min(...valid) : Math.max(...valid)) : null;
                  return (
                    <tr key={m.label}>
                      <th scope="row" style={{ position: "sticky", left: 0, zIndex: 1, background: "var(--surface)", textAlign: "left", color: "var(--text-soft)", fontSize: "0.82rem", letterSpacing: 0, textTransform: "none", fontWeight: 600 }} title={m.hint}>
                        {m.label}
                        {m.dir && <span className="tiny muted" style={{ display: "block", fontWeight: 400 }}>{m.dir === "higher" ? "maior é melhor" : "menor é melhor"}</span>}
                      </th>
                      {vals.map((v, i) => {
                        const isBest = canCompare && v !== null && best !== null && Math.abs(v - best) < 1e-12;
                        const isWorst = canCompare && v !== null && worst !== null && Math.abs(v - worst) < 1e-12;
                        const item = items[i];
                        return (
                          <td key={item.symbol} className={`num nowrap ${isBest ? "best" : isWorst ? "worst" : ""}`}>
                            {v === null || v === undefined ? <span className="na">N/A</span> : <span className={m.dir === "lower" && m.label === "Accruals" && v > 0.1 ? "neg" : ""}>{m.fmt(v)}</span>}
                            {isBest && <span className="best-tag">▲ melhor</span>}
                            {isWorst && <span className="worst-tag">▼ pior</span>}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
                <tr>
                  <th scope="row" style={{ position: "sticky", left: 0, zIndex: 1, background: "var(--surface)", textAlign: "left", color: "var(--text-soft)", fontSize: "0.82rem", letterSpacing: 0, textTransform: "none" }}>Modelo primário</th>
                  {items.map((r) => <td key={r.symbol} className="small">{r.modelo_primario ?? "N/A"}</td>)}
                </tr>
              </tbody>
            </table>
          </div>
          <div className="panel-body" style={{ paddingTop: 12 }}>
            <p className="tiny muted">
              <b>Como ler:</b> “melhor” e “pior” são posições relativas apenas entre os ativos selecionados e somente para métricas com direção definida (ex.: menor P/L, maior ROE). Não são recomendação. Modelos de valuation (Graham, Bazin, RIM, DCF) não recebem destaque de melhor/pior porque valores mais altos não significam “mais barato” sem avaliar premissas e risco. <span className="na">N/A</span> = sem dado público ou não se aplica (ex.: EV/EBITDA de banco). Fontes: CVM DFP, COTAHIST/B3, Tesouro Transparente; metodologia v1.0.0.
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
