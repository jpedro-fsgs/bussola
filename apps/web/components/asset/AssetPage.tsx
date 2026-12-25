"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import {
  Bell, CandlestickChart, Coins, FileText, GitCompareArrows, Landmark, LayoutDashboard, Loader2, Star, Table2, Waves,
} from "lucide-react";
import type { AssetData } from "@/lib/queries";
import MetricCard from "../MetricCard";
import OverviewTab from "./OverviewTab";
import ValuationTab from "./ValuationTab";
import FundamentalsTab from "./FundamentalsTab";
import DividendsTab from "./DividendsTab";
import TechnicalTab from "./TechnicalTab";
import FlowTab from "./FlowTab";
import DocumentsTab from "./DocumentsTab";
import { fmtBRL, fmtCompactBRL, fmtCompactNumber, fmtDate, fmtPct, fmtPctPoints, fmtRatio, fmtSignedPct, signClass, toNumber } from "@/lib/format";

type TabKey = "visao" | "valuation" | "fundamentos" | "proventos" | "tecnica" | "fluxo" | "documentos";

const TABS: { key: TabKey; label: string; icon: any }[] = [
  { key: "visao", label: "Visão geral", icon: LayoutDashboard },
  { key: "valuation", label: "Valuation", icon: Landmark },
  { key: "fundamentos", label: "Fundamentos", icon: Table2 },
  { key: "proventos", label: "Proventos", icon: Coins },
  { key: "tecnica", label: "Técnica", icon: CandlestickChart },
  { key: "fluxo", label: "Fluxo", icon: Waves },
  { key: "documentos", label: "Documentos", icon: FileText },
];

function ChangePill({ label, value }: { label: string; value: number | null | undefined }) {
  const v = toNumber(value);
  const cls = signClass(v);
  return (
    <span className={`chg-pill ${cls}`}>
      <span className="tiny muted" style={{ fontWeight: 600 }}>{label}</span>
      {v === null ? <span className="na">N/A</span> : <>{v > 0 ? "▲" : v < 0 ? "▼" : "•"} {fmtSignedPct(v * 100)}</>}
    </span>
  );
}

export default function AssetPage({ data }: { data: AssetData }) {
  const { ticker, header, ind, val, history } = data;
  const [tab, setTab] = useState<TabKey>("visao");
  const [watchlisted, setWatchlisted] = useState(data.watchlisted);
  const [busy, setBusy] = useState(false);
  const [watchMsg, setWatchMsg] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const latestHist = history.length ? history[history.length - 1] : null;
  const dfpLabel = latestHist ? `CVM DFP ${String(latestHist.dt_refer).slice(0, 4)} v${latestHist.versao} (recebida em ${fmtDate(latestHist.dt_receb)})` : "sem DFP";
  const price = header.preco ?? toNumber(ind?.preco);
  const isNaFund = !ind;
  const naFundReason = ticker.is_fii ? "FII não tem DFP de companhia aberta; fundamentos N/A" : ticker.is_etf ? "ETF não tem DFP de companhia aberta; fundamentos N/A" : "fundamentos ainda não calculados para este ativo";
  const motivos = (ind?.motivos ?? {}) as Record<string, string>;
  const stats = (val?.multiplos_setor ?? {}) as Record<string, any>;
  const src = dfpLabel;
  const dt = header.data_preco ? `preço COTAHIST ${fmtDate(header.data_preco)}` : "sem preço";

  function sectorMedian(key: string, fmt: (v: any) => string): string | null {
    const s = stats[key];
    if (!s || s.mediana === null || s.mediana === undefined) return null;
    return `${fmt(s.mediana)} · n=${s.n}`;
  }
  function pctOf(key: string): number | null {
    const s = stats[key];
    return s && s.percentil !== null && s.percentil !== undefined ? Number(s.percentil) : null;
  }
  function nOf(key: string): number | null {
    const s = stats[key];
    return s && s.n ? Number(s.n) : null;
  }

  async function toggleWatchlist() {
    setBusy(true);
    setWatchMsg(null);
    try {
      const res = await fetch(watchlisted ? `/api/watchlist?symbol=${encodeURIComponent(ticker.symbol)}` : "/api/watchlist", {
        method: watchlisted ? "DELETE" : "POST",
        headers: { "Content-Type": "application/json" },
        body: watchlisted ? undefined : JSON.stringify({ symbol: ticker.symbol }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "falha ao atualizar watchlist");
      setWatchlisted(!watchlisted);
      setWatchMsg(watchlisted ? "Removido da watchlist." : "Adicionado à watchlist.");
    } catch (e) {
      setWatchMsg(e instanceof Error ? e.message : "falha ao atualizar watchlist");
    } finally {
      setBusy(false);
    }
  }

  function goTab(key: string) {
    setTab(key as TabKey);
    setTimeout(() => {
      if (panelRef.current) {
        const top = panelRef.current.getBoundingClientRect().top + window.scrollY - 80;
        window.scrollTo({ top, behavior: "smooth" });
      }
    }, 20);
  }

  function onTabKey(e: React.KeyboardEvent) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const idx = TABS.findIndex((t) => t.key === tab);
    let next = idx;
    if (e.key === "ArrowRight") next = (idx + 1) % TABS.length;
    if (e.key === "ArrowLeft") next = (idx - 1 + TABS.length) % TABS.length;
    if (e.key === "Home") next = 0;
    if (e.key === "End") next = TABS.length - 1;
    setTab(TABS[next].key);
    tabRefs.current[TABS[next].key]?.focus();
  }

  return (
    <div className="container">
      <div className="asset-top">
        <div>
          <div className="asset-id">
            <span className="asset-logo" aria-hidden>{ticker.tipo === "FII" ? "FII" : ticker.tipo === "ETF" ? "ETF" : (ticker.tipo ?? "AT")}</span>
            <div>
              <h1 className="asset-title"> {ticker.symbol} <span className="soft" style={{ fontWeight: 600 }}>· {ticker.ticker_name ?? ticker.company_name ?? "Ativo"}</span></h1>
              <div className="asset-sub">
                <span className="badge badge-accent">{ticker.setor}</span>
                <span className="badge">{ticker.tipo ?? "N/A"}{ticker.especificacao && ticker.tipo !== "FII" && ticker.tipo !== "ETF" ? ` · ${ticker.especificacao}` : ""}</span>
                {ticker.company_name && ticker.ticker_name && ticker.company_name !== ticker.ticker_name && <span className="tiny">{ticker.company_name}</span>}
                {!ticker.ativo && <span className="badge badge-neg">sem negociação recente</span>}
              </div>
            </div>
          </div>
        </div>

        <div className="asset-price-box">
          <div className="asset-price">{price !== null ? fmtBRL(price) : <span className="na">N/A</span>}</div>
          <div className="asset-price-date">Último fechamento em {fmtDate(header.data_preco)} · COTAHIST/B3</div>
          <div className="asset-changes">
            <ChangePill label="Dia" value={header.var_dia} />
            <ChangePill label="12m" value={header.var_12m} />
            <ChangePill label="YTD" value={header.var_ytd} />
          </div>
          <div className="row mt-2" style={{ justifyContent: "flex-end", gap: 6 }}>
            <button type="button" className={`btn btn-sm ${watchlisted ? "btn-primary" : ""}`} onClick={toggleWatchlist} disabled={busy} aria-pressed={watchlisted}>
              {busy ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Star size={14} aria-hidden fill={watchlisted ? "currentColor" : "none"} />}
              {watchlisted ? "Na watchlist" : "Watchlist"}
            </button>
            <Link href={`/watchlist?ticker=${ticker.symbol}&novo=1`} className="btn btn-sm"><Bell size={14} aria-hidden /> Criar alerta</Link>
            <Link href={`/comparar?t=${ticker.symbol}`} className="btn btn-sm btn-ghost"><GitCompareArrows size={14} aria-hidden /> Comparar</Link>
          </div>
          {watchMsg && <div className="tiny muted mt-1" role="status">{watchMsg}</div>}
        </div>
      </div>

      <div className="row mt-2" style={{ gap: 8 }}>
        <span className="tiny muted">Volume do dia: <b className="soft">{fmtCompactNumber(header.volume)}</b> ações · <b className="soft">{fmtCompactBRL(header.volume_fin)}</b></span>
        <span className="tiny muted">· Faixa 52s: {fmtBRL(header.low_52s)} – {fmtBRL(header.high_52s)}</span>
      </div>

      <section className="kpi-strip" aria-label="Indicadores fundamentalistas principais">
        <MetricCard
          label="P/L" value={isNaFund || toNumber(ind?.pl) === null ? "N/A" : fmtRatio(ind?.pl)}
          definition="Preço ÷ lucro por ação (LPA) = valor de mercado ÷ lucro atribuível ao controlador. Mostra quantos reais de preço para cada real de lucro; útil apenas com lucro positivo e qualidade verificada."
          formula="P/L = market cap ÷ lucro atribuível ao controlador (último exercício)"
          source={src} date={dt}
          tone={isNaFund || toNumber(ind?.pl) === null ? "na" : "neutral"} naReason={isNaFund ? naFundReason : motivos.pl ?? "lucro ≤ 0 ou dado indisponível"}
          sectorMedian={sectorMedian("P/L", fmtRatio)} percentile={pctOf("P/L")} nSector={nOf("P/L")}
        />
        <MetricCard
          label="P/VP" value={isNaFund || toNumber(ind?.pvp) === null ? "N/A" : fmtRatio(ind?.pvp)}
          definition="Valor de mercado ÷ patrimônio líquido atribuível ao controlador. Abaixo de 1× o preço fica abaixo do valor contábil; sozinho não indica barganha nem risco."
          formula="P/VP = market cap ÷ (PL consolidado − participação de não controladores)"
          source={src} date={dt}
          tone={isNaFund || toNumber(ind?.pvp) === null ? "na" : "neutral"} naReason={isNaFund ? naFundReason : motivos.pvp ?? "patrimônio líquido ≤ 0 ou dado indisponível"}
          sectorMedian={sectorMedian("P/VP", fmtRatio)} percentile={pctOf("P/VP")} nSector={nOf("P/VP")}
        />
        <MetricCard
          label="DY 12m" value={isNaFund || toNumber(ind?.dy) === null ? "N/A" : fmtPct(ind?.dy)}
          definition="Dividendos + JCP por ação dos últimos 12 meses ÷ preço. Quando marcado aproximado, usa dividendos/JCP pagos no exercício (DFC CVM) ÷ ações ÷ preço, por ausência de eventos por ação (brapi)."
          formula="DY = Σ proventos por ação 12m ÷ preço; aproximado = (dividendos+JCP pagos ÷ ações) ÷ preço"
          source={src} date={dt}
          tone={isNaFund || toNumber(ind?.dy) === null ? "na" : (toNumber(ind?.dy) ?? 0) >= 0 ? "neutral" : "neg"} naReason={isNaFund ? naFundReason : motivos.dy ?? "sem proventos ou preço"}
          statusText={ind?.dy_aproximado && toNumber(ind?.dy) !== null ? "aproximado (CVM, sem eventos por ação)" : null}
          sectorMedian={sectorMedian("DY", fmtPct)} percentile={pctOf("DY")} nSector={nOf("DY")}
        />
        <MetricCard
          label="ROE" value={isNaFund || toNumber(ind?.roe) === null ? "N/A" : fmtPct(ind?.roe)}
          definition="Retorno sobre o patrimônio líquido: lucro líquido ÷ patrimônio líquido médio do período. Mede a rentabilidade contábil do capital dos acionistas."
          formula="ROE = lucro líquido ÷ ((PL_t + PL_t−1) ÷ 2)"
          source={src} date={dt}
          tone={isNaFund || toNumber(ind?.roe) === null ? "na" : signClass(toNumber(ind?.roe))} naReason={isNaFund ? naFundReason : motivos.roe ?? "PL médio ≤ 0 ou dado indisponível"}
          sectorMedian={sectorMedian("ROE", fmtPct)} percentile={pctOf("ROE")} nSector={nOf("ROE")}
        />
        <MetricCard
          label="EV/EBITDA" value={isNaFund || toNumber(ind?.ev_ebitda) === null ? "N/A" : fmtRatio(ind?.ev_ebitda)}
          definition="Enterprise value (valor de mercado + dívida líquida) ÷ EBITDA. Compara o valor total da firma com seu lucro operacional antes de juros, impostos, depreciação e amortização. Não se aplica a bancos e seguros."
          formula="EV = market cap + dívida líquida; EV/EBITDA = EV ÷ EBITDA"
          source={src} date={dt}
          tone={isNaFund || toNumber(ind?.ev_ebitda) === null ? "na" : "neutral"} naReason={isNaFund ? naFundReason : motivos.ev_ebitda ?? "não se aplica a financeiras ou EBITDA ≤ 0"}
          sectorMedian={sectorMedian("EV/EBITDA", fmtRatio)} percentile={pctOf("EV/EBITDA")} nSector={nOf("EV/EBITDA")}
        />
        <MetricCard
          label="Margem líquida" value={isNaFund || toNumber(ind?.margem_liquida) === null ? "N/A" : fmtPct(ind?.margem_liquida)}
          definition="Lucro líquido ÷ receita líquida. Mede quanto de cada real vendido vira lucro contábil. Não se aplica a bancos e seguros, cujo plano de contas não tem receita líquida comparável."
          formula="Margem líquida = lucro líquido ÷ receita líquida"
          source={src} date={dt}
          tone={isNaFund || toNumber(ind?.margem_liquida) === null ? "na" : signClass(toNumber(ind?.margem_liquida))} naReason={isNaFund ? naFundReason : motivos.margem_liquida ?? "não se aplica a financeiras ou receita indisponível"}
          statusText={ind?.margem_liquida !== null && ind?.margem_liquida !== undefined ? `${fmtPctPoints((toNumber(ind.margem_liquida) ?? 0) * 100, 2)} de lucro por real de receita` : null}
          sectorMedian={sectorMedian("Margem líquida", fmtPct)} percentile={pctOf("Margem líquida")} nSector={nOf("Margem líquida")}
        />
      </section>

      <div className="tabs" role="tablist" aria-label="Seções da ficha do ativo" onKeyDown={onTabKey}>
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button key={t.key} ref={(el) => { tabRefs.current[t.key] = el; }} type="button" role="tab" id={`tab-${t.key}`} aria-selected={active} aria-controls={`panel-${t.key}`} tabIndex={active ? 0 : -1} className={`tab ${active ? "active" : ""}`} onClick={() => setTab(t.key)}>
              <Icon size={15} aria-hidden /> {t.label}
            </button>
          );
        })}
      </div>

      <div className="tab-content" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} ref={panelRef} tabIndex={-1}>
        {tab === "visao" && <OverviewTab data={data} onGoTab={goTab} />}
        {tab === "valuation" && <ValuationTab data={data} />}
        {tab === "fundamentos" && <FundamentalsTab data={data} />}
        {tab === "proventos" && <DividendsTab data={data} />}
        {tab === "tecnica" && <TechnicalTab data={data} />}
        {tab === "fluxo" && <FlowTab data={data} />}
        {tab === "documentos" && <DocumentsTab data={data} />}
      </div>

      <p className="tiny muted mt-4" style={{ textAlign: "center" }}>
        {ticker.symbol} · {dfpLabel} · Preço: COTAHIST/B3 {fmtDate(header.data_preco)} · método v1.0.0 ·{" "}
        <Link href="/como-calculamos" className="accent">como calculamos</Link> · Ferramenta de estudo; não é recomendação de investimento.
      </p>
    </div>
  );
}
