"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, BellOff, Plus, Star, Trash2 } from "lucide-react";
import { fmtBRL, fmtCompactBRL, fmtDate, fmtDateTime, fmtPct, fmtRatio, fmtSignedPct, normalizeTicker } from "@/lib/format";

type Item = Record<string, any>;
type Alert = Record<string, any>;

const KINDS: { value: string; label: string; help: string; param: string; placeholder: string }[] = [
  { value: "preco_acima", label: "Preço acima de", help: "Dispara quando o fechamento for maior ou igual ao limite.", param: "limite", placeholder: "ex.: 45,00" },
  { value: "preco_abaixo", label: "Preço abaixo de", help: "Dispara quando o fechamento for menor ou igual ao limite.", param: "limite", placeholder: "ex.: 35,00" },
  { value: "preco_teto", label: "Preço ≤ teto de Bazin", help: "Usa o preço-teto de Bazin 6% do snapshot; opcionalmente informe um teto próprio.", param: "teto (opcional)", placeholder: "vazio = Bazin do snapshot" },
  { value: "dy_acima", label: "DY 12m acima de (%)", help: "Dispara quando o DY 12m do snapshot for maior ou igual ao valor informado (em %).", param: "valor", placeholder: "ex.: 8" },
  { value: "provento_anunciado", label: "Provento anunciado", help: "Dispara quando houver evento com data-ex entre 7 dias antes e 60 dias depois da avaliação (exige eventos brapi).", param: "dias (opcional)", placeholder: "vazio = 7" },
];

const KIND_LABEL: Record<string, string> = {
  preco_acima: "Preço acima de", preco_abaixo: "Preço abaixo de", preco_teto: "Preço ≤ teto de Bazin", dy_acima: "DY 12m acima de", provento_anunciado: "Provento anunciado",
};

function alertParamText(a: Alert): string {
  const p = a.params ?? {};
  if (a.kind === "preco_acima" || a.kind === "preco_abaixo") return fmtBRL(p.limite);
  if (a.kind === "dy_acima") return fmtPct(Number(p.valor) / 100);
  if (a.kind === "preco_teto") return p.teto ? `teto próprio ${fmtBRL(p.teto)}` : "teto de Bazin 6% do snapshot";
  if (a.kind === "provento_anunciado") return `janela de ${p.dias ?? 7} dias`;
  return JSON.stringify(p);
}

export default function WatchlistClient({ items, alerts, initialTicker, openNew }: { items: Item[]; alerts: Alert[]; initialTicker: string | null; openNew: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [addSymbol, setAddSymbol] = useState("");
  const [symbol, setSymbol] = useState(initialTicker ?? "");
  const [alertKind, setAlertKind] = useState(openNew ? "preco_acima" : "preco_acima");
  const [param, setParam] = useState("");
  const kindDef = KINDS.find((k) => k.value === alertKind)!;

  async function call(url: string, init: RequestInit, okMsg?: string) {
    setBusy(url + (init.method ?? "GET"));
    setMsg(null);
    try {
      const res = await fetch(url, init);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "falha na operação");
      if (okMsg) setMsg({ kind: "ok", text: okMsg });
      router.refresh();
      return true;
    } catch (e) {
      setMsg({ kind: "err", text: e instanceof Error ? e.message : "falha na operação" });
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function addToWatchlist(e: React.FormEvent) {
    e.preventDefault();
    const s = normalizeTicker(addSymbol);
    if (!s) return;
    const ok = await call("/api/watchlist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ symbol: s }) }, `${s} adicionado à watchlist.`);
    if (ok) setAddSymbol("");
  }

  async function removeFromWatchlist(symbolToRemove: string) {
    await call(`/api/watchlist?symbol=${encodeURIComponent(symbolToRemove)}`, { method: "DELETE" }, `${symbolToRemove} removido da watchlist.`);
  }

  async function createAlert(e: React.FormEvent) {
    e.preventDefault();
    const s = normalizeTicker(symbol);
    if (!/^[A-Z0-9]{4,12}$/.test(s)) { setMsg({ kind: "err", text: "Informe um ticker válido (ex.: PETR4)." }); return; }
    const raw = param.trim();
    let params: Record<string, number> = {};
    if (alertKind === "preco_acima" || alertKind === "preco_abaixo") {
      const v = Number(raw.replace(",", "."));
      if (!raw || !Number.isFinite(v) || v <= 0) { setMsg({ kind: "err", text: "Informe o limite de preço (ex.: 45,00)." }); return; }
      params = { limite: v };
    } else if (alertKind === "dy_acima") {
      const v = Number(raw.replace(",", "."));
      if (!raw || !Number.isFinite(v) || v <= 0 || v > 100) { setMsg({ kind: "err", text: "Informe o DY alvo em % (ex.: 8)." }); return; }
      params = { valor: v };
    } else if (alertKind === "preco_teto") {
      if (raw) {
        const v = Number(raw.replace(",", "."));
        if (!Number.isFinite(v) || v <= 0) { setMsg({ kind: "err", text: "Teto próprio inválido. Deixe vazio para usar o Bazin do snapshot." }); return; }
        params = { teto: v };
      }
    } else if (alertKind === "provento_anunciado") {
      if (raw) {
        const v = Number(raw);
        if (!Number.isFinite(v) || v < 1 || v > 60) { setMsg({ kind: "err", text: "Dias deve estar entre 1 e 60." }); return; }
        params = { dias: v };
      }
    }
    const ok = await call("/api/alerts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ symbol: s, kind: alertKind, params }) }, `Alerta criado para ${s}. A avaliação roda no ETL compute; o próximo ciclo atualiza o status.`);
    if (ok) {
      setParam("");
      // conveniência: garante o ativo na watchlist (sem bloquear em caso de erro)
      await fetch("/api/watchlist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ symbol: s }) }).catch(() => undefined);
      router.refresh();
    }
  }

  async function toggleAlert(a: Alert) {
    await call(`/api/alerts/${a.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ active: !a.active }) }, `Alerta ${a.active ? "pausado" : "reativado"}.`);
  }
  async function deleteAlert(a: Alert) {
    await call(`/api/alerts/${a.id}`, { method: "DELETE" }, "Alerta removido.");
  }

  return (
    <div className="stack">
      {msg && <div className={`callout ${msg.kind === "ok" ? "callout-pos" : "callout-danger"}`} role="status">{msg.text}</div>}

      {initialTicker && openNew && !msg && (
        <div className="callout callout-warn">Novo alerta para <b>{initialTicker}</b> pré-preenchido abaixo. Escolha o tipo e o parâmetro; a avaliação é feita no próximo <code>etl compute</code> (ou rode <code>make compute</code>).</div>
      )}

      <div className="grid grid-2" style={{ alignItems: "start", gridTemplateColumns: "minmax(0, 1.35fr) minmax(0, 1fr)" }}>
        <section className="panel" aria-labelledby="watchlist-title">
          <div className="panel-head">
            <div><div className="eyebrow">Lista local</div><h2 className="panel-title" id="watchlist-title">Watchlist de {items.length} ativo(s)</h2></div>
            <form className="row" onSubmit={addToWatchlist} style={{ gap: 6 }}>
              <label className="sr-only" htmlFor="add-watch" style={{ position: "absolute", left: -9999 }}>Adicionar ticker à watchlist</label>
              <input id="add-watch" className="input" style={{ width: 118 }} placeholder="PETR4" value={addSymbol} onChange={(e) => setAddSymbol(e.target.value.toUpperCase())} aria-label="Adicionar ticker à watchlist" />
              <button type="submit" className="btn btn-primary btn-sm" disabled={busy !== null || !addSymbol.trim()}><Plus size={14} aria-hidden /> Adicionar</button>
            </form>
          </div>
          {items.length === 0 ? (
            <div className="empty-state" style={{ border: 0, borderRadius: 0 }}>
              <h3>Sua watchlist está vazia</h3>
              <p>Adicione um ticker acima ou abra a ficha de um ativo e clique em “Watchlist”. FIIs, ETFs e ações podem ser acompanhados; indicadores fundamentalistas aparecem quando existirem.</p>
              <Link href="/screener" className="btn btn-sm">Explorar no screener</Link>
            </div>
          ) : (
            <div className="table-wrap" tabIndex={0}>
              <table className="data compact">
                <thead>
                  <tr>
                    <th scope="col">Ativo</th><th scope="col" className="num">Preço</th><th scope="col" className="num">Dia</th><th scope="col" className="num">P/L</th><th scope="col" className="num">DY</th><th scope="col" className="num">ROE</th><th scope="col"><span style={{ position: "absolute", left: -9999 }}>Ações</span></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => (
                    <tr key={it.symbol}>
                      <td>
                        <Link href={`/ativo/${it.symbol}`}><span className="tick">{it.symbol}</span><span className="cell-sub">{it.company_name ?? it.name ?? "—"}{it.setor ? ` · ${it.setor}` : ""}</span></Link>
                      </td>
                      <td className="num">{it.close !== null && it.close !== undefined ? fmtBRL(it.close) : <span className="na">N/A</span>}<span className="cell-sub">{fmtDate(it.date)}</span></td>
                      <td className={`num ${(it.change_pct ?? 0) > 0 ? "pos" : (it.change_pct ?? 0) < 0 ? "neg" : "muted"}`}>{it.change_pct !== null && it.change_pct !== undefined ? `${it.change_pct > 0 ? "▲ " : it.change_pct < 0 ? "▼ " : ""}${fmtSignedPct(it.change_pct)}` : <span className="na">N/A</span>}</td>
                      <td className="num">{it.pl !== null && it.pl !== undefined ? fmtRatio(it.pl) : <span className="na">N/A</span>}</td>
                      <td className="num">{it.dy !== null && it.dy !== undefined ? fmtPct(it.dy) : <span className="na">N/A</span>}</td>
                      <td className="num">{it.roe !== null && it.roe !== undefined ? fmtPct(it.roe) : <span className="na">N/A</span>}</td>
                      <td className="num">
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => removeFromWatchlist(it.symbol)} disabled={busy !== null} aria-label={`Remover ${it.symbol} da watchlist`} title="Remover da watchlist"><Trash2 size={14} aria-hidden /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="panel-body" style={{ paddingTop: 12 }}>
            <p className="tiny muted">Usuário local único (single-user via tailnet). Dados: COTAHIST/B3, CVM DFP e valuation do último snapshot. “N/A” = sem dado público ou não se aplica.</p>
          </div>
        </section>

        <section className="panel" aria-labelledby="novo-alerta-title">
          <div className="panel-head">
            <div><div className="eyebrow">Alertas locais</div><h2 className="panel-title" id="novo-alerta-title">Criar alerta</h2></div>
            <Bell size={17} className="accent" aria-hidden />
          </div>
          <form className="panel-body stack-sm" onSubmit={createAlert}>
            <label className="field">
              <span className="label">Ticker</span>
              <input className="input" placeholder="PETR4" value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} autoComplete="off" spellCheck={false} required />
            </label>
            <label className="field">
              <span className="label">Tipo de alerta</span>
              <select className="select" value={alertKind} onChange={(e) => { setAlertKind(e.target.value); setParam(""); }}>
                {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
            </label>
            <p className="tiny muted">{kindDef.help}</p>
            <label className="field">
              <span className="label">{kindDef.param}</span>
              <input className="input" inputMode={alertKind === "provento_anunciado" ? "numeric" : "decimal"} placeholder={kindDef.placeholder} value={param} onChange={(e) => setParam(e.target.value)} />
            </label>
            <button type="submit" className="btn btn-primary" disabled={busy !== null}><Plus size={15} aria-hidden /> {busy === "/api/alerts" ? "Salvando…" : "Criar alerta"}</button>
            <p className="tiny muted">Os alertas são avaliados no job <code>etl compute</code> (fechamento diário). Não há envio de e-mail nem execução de ordens; o status aparece na lista abaixo. “Provento anunciado” só dispara com eventos por ação (brapi).</p>
          </form>
        </section>
      </div>

      <section className="panel" aria-labelledby="alertas-title">
        <div className="panel-head">
          <div><div className="eyebrow">Monitoramento</div><h2 className="panel-title" id="alertas-title">Alertas cadastrados ({alerts.length})</h2></div>
          <span className="badge badge-muted">avaliação no ETL compute</span>
        </div>
        {alerts.length === 0 ? (
          <div className="panel-body"><p className="small muted">Nenhum alerta cadastrado. Crie um acima; ele fica pendente até a próxima execução do <code>compute</code>.</p></div>
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="data compact">
              <thead>
                <tr><th scope="col">Ativo</th><th scope="col">Tipo</th><th scope="col">Parâmetro</th><th scope="col">Situação</th><th scope="col">Última avaliação</th><th scope="col">Criado em</th><th scope="col"><span style={{ position: "absolute", left: -9999 }}>Ações</span></th></tr>
              </thead>
              <tbody>
                {alerts.map((a) => (
                  <tr key={a.id}>
                    <td><Link href={`/ativo/${a.symbol}`} className="tick">{a.symbol}</Link></td>
                    <td>{KIND_LABEL[a.kind] ?? a.kind}</td>
                    <td className="small">{alertParamText(a)}</td>
                    <td>
                      <div className="row" style={{ gap: 5 }}>
                        <span className={`badge ${a.active ? "badge-info" : "badge-muted"}`}>{a.active ? "ativo" : "pausado"}</span>
                        {a.active && a.triggered && <span className="badge badge-accent">▲ disparado</span>}
                        {a.active && !a.triggered && a.last_message && <span className="badge badge-muted">silencioso</span>}
                      </div>
                    </td>
                    <td className="small" style={{ minWidth: 210 }}>
                      {a.last_message ?? "ainda não avaliado"}
                      {a.last_triggered_at && <span className="cell-sub">último disparo: {fmtDateTime(a.last_triggered_at)}</span>}
                      {a.last_value !== null && a.last_value !== undefined && <span className="cell-sub">valor observado: {fmtBRL(a.last_value)}</span>}
                    </td>
                    <td className="small nowrap">{fmtDateTime(a.created_at)}</td>
                    <td className="num nowrap">
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => toggleAlert(a)} disabled={busy !== null} title={a.active ? "Pausar alerta" : "Reativar alerta"} aria-label={a.active ? `Pausar alerta de ${a.symbol}` : `Reativar alerta de ${a.symbol}`}>{a.active ? <BellOff size={14} aria-hidden /> : <Bell size={14} aria-hidden />}</button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => deleteAlert(a)} disabled={busy !== null} title="Remover alerta" aria-label={`Remover alerta de ${a.symbol}`}><Trash2 size={14} aria-hidden /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="panel-body" style={{ paddingTop: 12 }}>
          <p className="tiny muted">Regras: <code>preco_acima</code> dispara se fechamento ≥ limite; <code>preco_abaixo</code> se ≤ limite; <code>preco_teto</code> se fechamento ≤ teto de Bazin do snapshot; <code>dy_acima</code> se DY 12m ≥ valor; <code>provento_anunciado</code> se houver evento com data-ex entre 7 dias antes e 60 dias depois da avaliação. Alertas pausados não são avaliados.</p>
        </div>
      </section>
    </div>
  );
}
