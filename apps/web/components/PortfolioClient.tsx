"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Briefcase, Download, FileUp, Plus, Trash2, Upload } from "lucide-react";
import type { PortfolioPosition } from "@/lib/queries";
import { fmtBRL, fmtCompactBRL, fmtDate, fmtPct, fmtSignedPct, toNumber } from "@/lib/format";

type PortfolioData = {
  positions: PortfolioPosition[];
  trades: Record<string, any>[];
  totals: { invested: number; current: number; pnl: number | null; pnl_pct: number | null };
  hasEvents: boolean;
  latestDate: string | null;
  cdiRange: { first: string; last: string } | null;
};

const SAMPLE_CSV = `ticker;quantidade;preco_medio;data_entrada;notas
PETR4;100;35.50;2026-06-15;exemplo didatico
VALE3;50;62.00;2026-08-01;exemplo didatico
ITUB4;40;34.20;2026-09-10;exemplo didatico
BOVA11;10;132.00;2026-10-01;exemplo didatico`;

function Signed({ v, digits = 2 }: { v: number | null; digits?: number }) {
  if (v === null || v === undefined) return <span className="na">N/A</span>;
  return <span className={v > 0 ? "pos" : v < 0 ? "neg" : "neutral"}>{v > 0 ? "▲ +" : v < 0 ? "▼ " : ""}{fmtPct(v, digits)}</span>;
}

export default function PortfolioClient({ data }: { data: PortfolioData }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string; errors?: string[] } | null>(null);
  const [posForm, setPosForm] = useState({ symbol: "", quantity: "", avg_price: "", opened_at: "", notes: "" });
  const [tradeForm, setTradeForm] = useState({ symbol: "", date: new Date().toISOString().slice(0, 10), side: "compra", quantity: "", price: "", fees: "" });
  const [csv, setCsv] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  async function post(url: string, body: unknown, okMsg: string, method = "POST"): Promise<boolean> {
    setBusy(url);
    setMsg(null);
    try {
      const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "falha na operação");
      setMsg({ kind: "ok", text: okMsg.replace("{n}", String(json.imported ?? json.inserted ?? "")) });
      router.refresh();
      return true;
    } catch (e) {
      setMsg({ kind: "err", text: e instanceof Error ? e.message : "falha na operação" });
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function addPosition(e: React.FormEvent) {
    e.preventDefault();
    const ok = await post("/api/portfolio/positions", { ...posForm, opened_at: posForm.opened_at || null }, "Posição adicionada.");
    if (ok) setPosForm({ symbol: "", quantity: "", avg_price: "", opened_at: "", notes: "" });
  }
  async function addTrade(e: React.FormEvent) {
    e.preventDefault();
    const ok = await post("/api/portfolio/trades", tradeForm, "Negócio registrado no histórico.");
    if (ok) setTradeForm({ ...tradeForm, symbol: "", quantity: "", price: "", fees: "" });
  }
  async function removePosition(id: number, symbol: string) {
    const ok = await post(`/api/portfolio/positions?id=${id}`, undefined, `Posição ${symbol} removida.`, "DELETE");
    void ok;
  }
  async function importCsv(e: React.FormEvent) {
    e.preventDefault();
    setBusy("/api/portfolio/import");
    setMsg(null);
    try {
      const res = await fetch("/api/portfolio/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ csv }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsg({ kind: "err", text: json.error ?? "falha ao importar CSV", errors: Array.isArray(json.errors) ? json.errors : undefined });
        return;
      }
      setMsg({ kind: "ok", text: `CSV importado: ${json.imported} linha(s) processada(s) — ${json.inserted} nova(s), ${json.updated} atualizada(s).` });
      setCsv("");
      if (fileRef.current) fileRef.current.value = "";
      router.refresh();
    } catch (e) {
      setMsg({ kind: "err", text: e instanceof Error ? "falha de rede ao importar" : "falha ao importar" });
    } finally {
      setBusy(null);
    }
  }
  async function onFile(ev: React.ChangeEvent<HTMLInputElement>) {
    const f = ev.target.files?.[0];
    if (!f) return;
    if (f.size > 512 * 1024) { setMsg({ kind: "err", text: "Arquivo grande demais (máx. 512 KB)." }); return; }
    setCsv(await f.text());
  }

  const hasPositions = data.positions.length > 0;
  const t = data.totals;

  return (
    <div className="stack">
      {msg && (
        <div className={`callout ${msg.kind === "ok" ? "callout-pos" : "callout-danger"}`} role="status">
          <div><b>{msg.text}</b></div>
          {msg.errors && msg.errors.length > 0 && <ul style={{ marginTop: 6 }}>{msg.errors.map((er, i) => <li key={i} className="small">{er}</li>)}</ul>}
        </div>
      )}

      <div className="grid grid-4" style={{ gap: 12 }}>
        <div className="card card-pad"><div className="metric-label">Valor investido</div><div className="metric-value">{fmtBRL(t.invested)}</div><div className="tiny muted mt-1">Σ quantidade × preço médio</div></div>
        <div className="card card-pad"><div className="metric-label">Valor atual</div><div className="metric-value">{hasPositions ? fmtBRL(t.current) : "N/A"}</div><div className="tiny muted mt-1">Σ quantidade × último fechamento ({fmtDate(data.latestDate)})</div></div>
        <div className="card card-pad"><div className="metric-label">Resultado não realizado</div><div className={`metric-value ${t.pnl !== null && t.pnl < 0 ? "neg" : t.pnl !== null && t.pnl > 0 ? "pos" : ""}`}>{t.pnl !== null ? fmtBRL(t.pnl) : "N/A"}</div><div className="tiny muted mt-1">valor atual − custo de aquisição</div></div>
        <div className="card card-pad"><div className="metric-label">Rentabilidade da carteira</div><div className={`metric-value ${(t.pnl_pct ?? 0) < 0 ? "neg" : (t.pnl_pct ?? 0) > 0 ? "pos" : ""}`}>{t.pnl_pct !== null ? `${(t.pnl_pct ?? 0) > 0 ? "▲ +" : (t.pnl_pct ?? 0) < 0 ? "▼ " : ""}${fmtPct(t.pnl_pct)}` : "N/A"}</div><div className="tiny muted mt-1">não é retorno ponderado no tempo; proventos não reinvestidos</div></div>
      </div>

      <section className="panel" aria-labelledby="posicoes-title">
        <div className="panel-head">
          <div><div className="eyebrow">Posições manuais</div><h2 className="panel-title" id="posicoes-title">Carteira atual</h2></div>
          <span className="badge badge-muted">{data.positions.length} posição(ões) · preços de {fmtDate(data.latestDate)}</span>
        </div>
        {!hasPositions ? (
          <div className="empty-state" style={{ border: 0, borderRadius: 0 }}>
            <h3>Sua carteira está vazia</h3>
            <p>Adicione uma posição manualmente, importe o CSV de exemplo (disponível em <a className="accent" href="/exemplos/carteira.csv" download>docs/exemplos/carteira.csv</a>) ou use o formulário abaixo. Nenhum dado de corretora é conectado: você informa quantidade, preço médio e data de entrada.</p>
            <button type="button" className="btn btn-sm" onClick={() => setCsv(SAMPLE_CSV)}>Preencher CSV de exemplo</button>
          </div>
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="data compact">
              <thead>
                <tr>
                  <th scope="col">Ativo</th><th scope="col" className="num">Qtd.</th><th scope="col" className="num">Preço médio</th><th scope="col" className="num">Último fechamento</th>
                  <th scope="col" className="num">Valor investido</th><th scope="col" className="num">Valor atual</th><th scope="col" className="num">Resultado</th><th scope="col" className="num">Rentabilidade</th>
                  <th scope="col" className="num">CDI no período</th><th scope="col" className="num">IBOV via BOVA11</th><th scope="col" className="num">Proventos recebidos</th><th scope="col">Entrada</th><th scope="col"><span style={{ position: "absolute", left: -9999 }}>Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {data.positions.map((p) => (
                  <tr key={p.id}>
                    <td><Link href={`/ativo/${p.symbol}`}><span className="tick">{p.symbol}</span>{p.notes && <span className="cell-sub">{p.notes}</span>}</Link></td>
                    <td className="num">{p.quantity.toLocaleString("pt-BR", { maximumFractionDigits: 4 })}</td>
                    <td className="num">{fmtBRL(p.avg_price)}</td>
                    <td className="num">{p.preco_atual !== null ? fmtBRL(p.preco_atual) : <span className="na">N/A</span>}</td>
                    <td className="num">{fmtBRL(p.invested)}</td>
                    <td className="num">{p.current_value !== null ? fmtBRL(p.current_value) : <span className="na">N/A</span>}</td>
                    <td className={`num ${p.pnl !== null && p.pnl < 0 ? "neg" : p.pnl !== null && p.pnl > 0 ? "pos" : ""}`}>{p.pnl !== null ? `${p.pnl > 0 ? "▲ +" : p.pnl < 0 ? "▼ " : ""}${fmtBRL(p.pnl)}` : <span className="na">N/A</span>}</td>
                    <td className="num"><Signed v={p.pnl_pct} /><span className="cell-sub">vs CDI {p.pnl_pct !== null && p.cdi_pct !== null ? `${(p.pnl_pct - p.cdi_pct >= 0 ? "+" : "")}${fmtPct(p.pnl_pct - p.cdi_pct)}` : "N/A"}</span></td>
                    <td className="num"><Signed v={p.cdi_pct} /></td>
                    <td className="num"><Signed v={p.ibov_pct} /></td>
                    <td className="num">{data.hasEvents ? (p.proventos !== null ? fmtBRL(p.proventos) : <span className="na" title="Sem eventos por ação para este ativo">N/A</span>) : <span className="na" title="BRAPI_TOKEN ausente: CVM só publica totais pagos, não eventos por ação/datas-ex.">N/A*</span>}</td>
                    <td className="nowrap small">{fmtDate(p.opened_at)}</td>
                    <td className="num"><button type="button" className="btn btn-sm btn-ghost" onClick={() => removePosition(p.id, p.symbol)} disabled={busy !== null} aria-label={`Remover posição ${p.symbol}`} title="Remover posição"><Trash2 size={14} aria-hidden /></button></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>Total da carteira</td>
                  <td className="num">{fmtBRL(t.invested)}</td>
                  <td className="num">{fmtBRL(t.current)}</td>
                  <td className={`num ${t.pnl !== null && t.pnl < 0 ? "neg" : t.pnl !== null && t.pnl > 0 ? "pos" : ""}`}>{t.pnl !== null ? fmtBRL(t.pnl) : "N/A"}</td>
                  <td className="num">{t.pnl_pct !== null ? `${t.pnl_pct > 0 ? "▲ +" : ""}${fmtPct(t.pnl_pct)}` : "N/A"}</td>
                  <td colSpan={5} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <div className="panel-body" style={{ paddingTop: 12 }}>
          <p className="tiny muted">
            <b>Rentabilidade:</b> (valor atual − custo de aquisição) ÷ custo, sobre a posição atual; não considera aportes/retiradas nem reinvestimento de proventos. <b>CDI:</b> acumulação da taxa diária do SGS 12 entre a data de entrada e o último fechamento; se a entrada for anterior à série carregada, aparece N/A (sem extrapolação). <b>IBOV via BOVA11:</b> variação de preço do ETF BOVA11 entre a entrada e o último fechamento — é um proxy negociado, não o nível oficial do Ibovespa.
            {!data.hasEvents && <> <b>Proventos recebidos:</b> N/A* porque não há eventos por ação (brapi) e a CVM publica apenas totais pagos; não alocamos proventos por posição sem data-ex.</>}
          </p>
        </div>
      </section>

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <section className="panel">
          <div className="panel-head"><div><div className="eyebrow">Posição manual</div><h3 className="panel-title">Adicionar posição</h3></div><Briefcase size={17} className="accent" aria-hidden /></div>
          <form className="panel-body stack-sm" onSubmit={addPosition}>
            <div className="form-grid form-grid-2">
              <label className="field"><span className="label">Ticker</span><input className="input" placeholder="PETR4" value={posForm.symbol} onChange={(e) => setPosForm({ ...posForm, symbol: e.target.value.toUpperCase() })} required /></label>
              <label className="field"><span className="label">Quantidade</span><input className="input" type="number" min="0" step="any" placeholder="100" value={posForm.quantity} onChange={(e) => setPosForm({ ...posForm, quantity: e.target.value })} required /></label>
              <label className="field"><span className="label">Preço médio (R$)</span><input className="input" type="number" min="0" step="any" placeholder="35,50" value={posForm.avg_price} onChange={(e) => setPosForm({ ...posForm, avg_price: e.target.value })} required /></label>
              <label className="field"><span className="label">Data de entrada</span><input className="input" type="date" value={posForm.opened_at} onChange={(e) => setPosForm({ ...posForm, opened_at: e.target.value })} /></label>
            </div>
            <label className="field"><span className="label">Notas (opcional)</span><input className="input" maxLength={500} placeholder="ex.: tese de estudo, lote, corretora" value={posForm.notes} onChange={(e) => setPosForm({ ...posForm, notes: e.target.value })} /></label>
            <button type="submit" className="btn btn-primary" disabled={busy !== null}><Plus size={15} aria-hidden /> Adicionar posição</button>
            <p className="tiny muted">Adicionar novamente o mesmo ticker cria outra posição; use o import CSV para atualizar por ticker. A data de entrada é opcional, mas sem ela CDI e IBOV ficam N/A.</p>
          </form>
        </section>

        <section className="panel">
          <div className="panel-head"><div><div className="eyebrow">Importação</div><h3 className="panel-title">Importar CSV de negócios/posições</h3></div><FileUp size={17} className="accent" aria-hidden /></div>
          <form className="panel-body stack-sm" onSubmit={importCsv}>
            <div className="row" style={{ gap: 8 }}>
              <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" onChange={onFile} aria-label="Selecionar arquivo CSV" className="small" />
              <a className="btn btn-sm btn-ghost" href="/exemplos/carteira.csv" download><Download size={14} aria-hidden /> Baixar exemplo</a>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setCsv(SAMPLE_CSV)}>Preencher exemplo</button>
            </div>
            <label className="field">
              <span className="label">Conteúdo do CSV (separador ; ou , — cabeçalho obrigatório: ticker;quantidade;preco_medio;data_entrada;notas)</span>
              <textarea className="textarea" rows={6} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={SAMPLE_CSV} spellCheck={false} />
            </label>
            <button type="submit" className="btn btn-primary" disabled={busy !== null || !csv.trim()}><Upload size={15} aria-hidden /> Importar CSV</button>
            <p className="tiny muted">A importação valida todas as linhas antes de gravar: se houver ticker fora do catálogo, quantidade inválida ou data inválida, nada é importado e os erros são listados. Para tickers repetidos no arquivo, a última linha prevalece; para ticker já existente, a posição é atualizada. Aceita preço com vírgula (“35,50”) e data DD/MM/AAAA ou AAAA-MM-DD.</p>
          </form>
        </section>
      </div>

      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <section className="panel">
          <div className="panel-head"><div><div className="eyebrow">Histórico</div><h3 className="panel-title">Negócios registrados (últimos 50)</h3></div><span className="badge badge-muted">{data.trades.length} registro(s)</span></div>
          <form className="panel-body" onSubmit={addTrade}>
            <div className="form-grid form-grid-3">
              <label className="field"><span className="label">Ticker</span><input className="input" placeholder="PETR4" value={tradeForm.symbol} onChange={(e) => setTradeForm({ ...tradeForm, symbol: e.target.value.toUpperCase() })} required /></label>
              <label className="field"><span className="label">Data</span><input className="input" type="date" value={tradeForm.date} onChange={(e) => setTradeForm({ ...tradeForm, date: e.target.value })} required /></label>
              <label className="field"><span className="label">Lado</span><select className="select" value={tradeForm.side} onChange={(e) => setTradeForm({ ...tradeForm, side: e.target.value })}><option value="compra">Compra</option><option value="venda">Venda</option></select></label>
              <label className="field"><span className="label">Qtd.</span><input className="input" type="number" min="0" step="any" value={tradeForm.quantity} onChange={(e) => setTradeForm({ ...tradeForm, quantity: e.target.value })} required /></label>
              <label className="field"><span className="label">Preço</span><input className="input" type="number" min="0" step="any" value={tradeForm.price} onChange={(e) => setTradeForm({ ...tradeForm, price: e.target.value })} required /></label>
              <label className="field"><span className="label">Custos</span><input className="input" type="number" min="0" step="any" value={tradeForm.fees} onChange={(e) => setTradeForm({ ...tradeForm, fees: e.target.value })} /></label>
            </div>
            <button type="submit" className="btn btn-sm mt-2" disabled={busy !== null}><Plus size={14} aria-hidden /> Registrar negócio</button>
            <p className="tiny muted mt-1">O histórico de negócios é um livro-caixa manual: não altera automaticamente as posições nem calcula preço médio. Ajuste a posição separadamente.</p>
          </form>
          {data.trades.length > 0 && (
            <div className="table-wrap" tabIndex={0}>
              <table className="data compact">
                <thead><tr><th scope="col">Data</th><th scope="col">Ativo</th><th scope="col">Lado</th><th scope="col" className="num">Qtd.</th><th scope="col" className="num">Preço</th><th scope="col" className="num">Custos</th><th scope="col" className="num">Valor bruto</th></tr></thead>
                <tbody>
                  {data.trades.map((tr) => (
                    <tr key={tr.id}>
                      <td>{fmtDate(tr.date)}</td><td><Link href={`/ativo/${tr.symbol}`} className="tick">{tr.symbol}</Link></td>
                      <td><span className={`badge ${tr.side === "compra" ? "badge-pos" : "badge-neg"}`}>{tr.side === "compra" ? "▲ compra" : "▼ venda"}</span></td>
                      <td className="num">{(toNumber(tr.quantity) ?? 0).toLocaleString("pt-BR", { maximumFractionDigits: 4 })}</td>
                      <td className="num">{fmtBRL(tr.price)}</td><td className="num">{fmtBRL(tr.fees)}</td>
                      <td className="num">{fmtBRL((toNumber(tr.quantity) ?? 0) * (toNumber(tr.price) ?? 0) + (toNumber(tr.fees) ?? 0))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-head"><div><div className="eyebrow">Conferência</div><h3 className="panel-title">Premissas e limitações da carteira</h3></div></div>
          <div className="panel-body stack-sm">
            <div className="callout"><b>Não é carteira recomendada.</b> É um livro-caixa manual para estudo: você informa o que possui e a Bússola apenas marca a mercado com o último fechamento público.</div>
            <ul className="small soft" style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 5 }}>
              <li>Cotações: COTAHIST/B3 — fechamento de {fmtDate(data.latestDate)}; preços não ajustados por proventos no valor de mercado.</li>
              <li>CDI: série diária SGS 12 do BCB, acumulada por juros compostos a partir da data de entrada {data.cdiRange ? `(série disponível de ${fmtDate(data.cdiRange.first)} a ${fmtDate(data.cdiRange.last)})` : "(série indisponível)"}.</li>
              <li>IBOV: usamos BOVA11 como proxy negociado; o contrato de dados não inclui o nível oficial do índice. Para datas sem BOVA11 anterior, N/A.</li>
              <li>Proventos: {data.hasEvents ? "calculados como Σ valor por ação com data-ex entre a entrada e o último fechamento × quantidade atual (posição atual, aproximação)." : "sem eventos por ação (brapi); a CVM só publica totais pagos, então proventos por posição ficam N/A. Configure BRAPI_TOKEN e rode etl brapi para habilitar."}</li>
              <li>Impostos, corretagem histórica, desdobramentos e vendas parciais não são calculados automaticamente.</li>
            </ul>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setCsv(SAMPLE_CSV); fileRef.current?.focus(); }}>Usar CSV de exemplo</button>
              <Link href="/como-calculamos#carteira" className="btn btn-sm btn-ghost">Metodologia</Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
