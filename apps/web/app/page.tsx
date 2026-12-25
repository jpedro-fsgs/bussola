import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, BarChart3, Briefcase, GitCompareArrows, HeartPulse, ListFilter, ShieldCheck, Star } from "lucide-react";
import SearchBox from "@/components/SearchBox";
import { getHomeData } from "@/lib/queries";
import { fmtDate, fmtDateTime, fmtPctPoints, fmtSignedPct, toNumber } from "@/lib/format";

export const dynamic = "force-dynamic";

const MACRO_CARDS: { key: string; label: string; format: "pct" | "usd" }[] = [
  { key: "selic_aa", label: "Selic a.a.", format: "pct" },
  { key: "cdi_aa", label: "CDI a.a.", format: "pct" },
  { key: "ipca_12m", label: "IPCA 12 meses", format: "pct" },
  { key: "ptax_usd", label: "PTAX venda (USD/BRL)", format: "usd" },
  { key: "ibov_proxy", label: "IBOV — proxy da carteira", format: "pct" },
  { key: "ifix_proxy", label: "IFIX — proxy da carteira", format: "pct" },
];

function MacroValue({ value, format }: { value: number | null; format: "pct" | "usd" }) {
  if (value === null) return <span className="na">N/A</span>;
  if (format === "usd") return <>R$ {value.toLocaleString("pt-BR", { minimumFractionDigits: 4, maximumFractionDigits: 4 })}</>;
  return <>{fmtPctPoints(value, 2)}</>;
}

export default async function HomePage() {
  const { macro, altas, baixas, stats, runs } = await getHomeData();
  const ultima = stats?.ultima_cotacao ?? null;
  const cobertura = stats && stats.ativos > 0 ? stats.com_indicadores / stats.ativos : null;
  const falhas = runs.filter((r) => r.status === "error");

  return (
    <div className="container">
      <section className="hero">
        <div>
          <div className="eyebrow">Dados públicos oficiais · CVM · B3 · BCB · Tesouro</div>
          <h1 className="mt-1">
            Entenda o preço.
            <br />
            <em>Confira a fonte.</em>
          </h1>
          <p className="hero-lead">
            Ficha completa de ações, FIIs e ETFs da B3: fundamentos em 10 anos, valuation em faixa, análise técnica e fluxo.
            Sem sinal de compra, sem preço justo único e sem número sem origem — cada métrica carrega fonte, data-base e versão.
          </p>
          <div className="hero-search">
            <SearchBox variant="hero" placeholder="Digite um ticker ou empresa: PETR4, VALE3, WEGE3…" />
          </div>
          <div className="hero-quick">
            <span>Atalhos:</span>
            {["PETR4", "VALE3", "ITUB4", "BBAS3", "WEGE3", "MGLU3", "BOVA11"].map((t) => (
              <Link key={t} href={`/ativo/${t}`}>{t}</Link>
            ))}
          </div>
        </div>
        <div className="hero-aside" aria-label="Resumo da base">
          <div className="hero-stat">
            <div className="l">Ativos com indicadores</div>
            <div className="v">{stats?.com_indicadores ?? "N/A"}</div>
            <div className="tiny muted">de {stats?.ativos ?? "N/A"} ações ativas mapeadas</div>
          </div>
          <div className="hero-stat">
            <div className="l">Último fechamento</div>
            <div className="v">{ultima ? fmtDate(ultima) : "N/A"}</div>
            <div className="tiny muted">COTAHIST / B3</div>
          </div>
          <div className="hero-stat">
            <div className="l">Cobertura fundamentalista</div>
            <div className="v">{cobertura === null ? "N/A" : fmtPctPoints(cobertura * 100, 1)}</div>
            <div className="tiny muted">ativos com DFP processada</div>
          </div>
          <div className="hero-stat">
            <div className="l">Último exercício (DFP)</div>
            <div className="v">{stats?.ultima_dfp ? fmtDate(stats.ultima_dfp).slice(3) : "N/A"}</div>
            <div className="tiny muted">demonstrações consolidadas</div>
          </div>
        </div>
      </section>

      <section aria-label="Indicadores macroeconômicos" className="macro-strip">
        {MACRO_CARDS.map((c) => {
          const m = macro[c.key];
          const isProxy = c.key.includes("proxy");
          const pdate = m?.meta?.data_cotacao ?? m?.date;
          return (
            <div className="macro-card" key={c.key}>
              <div className="k">
                <span>{c.label}</span>
                {isProxy && <span className="badge badge-accent" title="Variação calculada com a carteira vigente e cotações COTAHIST; não é o nível oficial do índice.">proxy</span>}
              </div>
              <div className="v"><MacroValue value={toNumber(m?.value)} format={c.format} /></div>
              <div className="d">
                {m?.value === null || m?.value === undefined
                  ? (m?.meta?.motivo ?? "sem dado público")
                  : `data-base ${fmtDate(pdate)}`}
              </div>
              <div className="src">{m?.source ?? "fonte indisponível"}</div>
            </div>
          );
        })}
      </section>

      {falhas.length > 0 && (
        <div className="callout callout-warn mt-3" role="status">
          <strong>Atenção à atualização:</strong> {falhas.length} job(s) com última execução em erro ({falhas.map((f) => f.job).join(", ")}). Veja o detalhe em <Link href="/status" className="accent bold">Status</Link>.
        </div>
      )}

      <section aria-labelledby="movers-title">
        <div className="section-head">
          <div>
            <div className="eyebrow">Mercado à vista</div>
            <h2 id="movers-title">Maiores altas e baixas do dia</h2>
            <p>
              Ações e units com empresa mapeada na CVM, liquidez financeira acima de R$ 1 milhão e pregão de {ultima ? fmtDate(ultima) : "N/A"}.
              Variação calculada sobre o fechamento anterior.
            </p>
          </div>
          <Link href="/screener" className="btn btn-sm">Abrir screener <ListFilter size={14} aria-hidden /></Link>
        </div>
        <div className="movers">
          <div className="panel">
            <div className="panel-head">
              <span className="panel-title"><ArrowUpRight size={15} className="pos" aria-hidden /> Maiores altas</span>
              <span className="tiny muted">variação % no dia</span>
            </div>
            <div>
              {altas.map((m, i) => (
                <Link key={m.symbol} href={`/ativo/${m.symbol}`} className="mover-row">
                  <span className="rank">{String(i + 1).padStart(2, "0")}</span>
                  <span style={{ minWidth: 0 }}>
                    <span className="sym">{m.symbol}</span>
                    <span className="nm" style={{ display: "block" }}>{m.name}{m.setor ? ` · ${m.setor}` : ""}</span>
                  </span>
                  <span>
                    <span className="chg pos">▲ {fmtSignedPct(m.change_pct)}</span>
                    <span className="px" style={{ display: "block" }}>R$ {toNumber(m.close)?.toFixed(2).replace(".", ",")}</span>
                  </span>
                </Link>
              ))}
              {altas.length === 0 && <div className="panel-body muted">Sem cotações para calcular variações.</div>}
            </div>
          </div>
          <div className="panel">
            <div className="panel-head">
              <span className="panel-title"><ArrowDownRight size={15} className="neg" aria-hidden /> Maiores baixas</span>
              <span className="tiny muted">variação % no dia</span>
            </div>
            <div>
              {baixas.map((m, i) => (
                <Link key={m.symbol} href={`/ativo/${m.symbol}`} className="mover-row">
                  <span className="rank">{String(i + 1).padStart(2, "0")}</span>
                  <span style={{ minWidth: 0 }}>
                    <span className="sym">{m.symbol}</span>
                    <span className="nm" style={{ display: "block" }}>{m.name}{m.setor ? ` · ${m.setor}` : ""}</span>
                  </span>
                  <span>
                    <span className={`chg ${m.change_pct < 0 ? "neg" : "neutral"}`}>{m.change_pct < 0 ? "▼" : "▲"} {fmtSignedPct(m.change_pct)}</span>
                    <span className="px" style={{ display: "block" }}>R$ {toNumber(m.close)?.toFixed(2).replace(".", ",")}</span>
                  </span>
                </Link>
              ))}
              {baixas.length === 0 && <div className="panel-body muted">Sem cotações para calcular variações.</div>}
            </div>
          </div>
        </div>
      </section>

      <section aria-labelledby="atalhos-title">
        <div className="section-head">
          <div>
            <div className="eyebrow">Ferramentas</div>
            <h2 id="atalhos-title">Do dado bruto à decisão de estudo</h2>
          </div>
        </div>
        <div className="shortcut-grid">
          <Link href="/screener" className="shortcut">
            <span className="ico"><ListFilter size={18} aria-hidden /></span>
            <span>
              <h3>Screener</h3>
              <p>Filtre por P/L, DY, ROE, dívida, F-Score e setor. Presets e export CSV.</p>
            </span>
          </Link>
          <Link href="/comparar" className="shortcut">
            <span className="ico"><GitCompareArrows size={18} aria-hidden /></span>
            <span>
              <h3>Comparador</h3>
              <p>Até 5 ativos lado a lado, métrica a métrica, com melhor e pior destacados.</p>
            </span>
          </Link>
          <Link href="/carteira" className="shortcut">
            <span className="ico"><Briefcase size={18} aria-hidden /></span>
            <span>
              <h3>Carteira</h3>
              <p>Posições manuais, importação CSV e comparação com CDI e IBOV (via BOVA11).</p>
            </span>
          </Link>
          <Link href="/watchlist" className="shortcut">
            <span className="ico"><Star size={18} aria-hidden /></span>
            <span>
              <h3>Watchlist e alertas</h3>
              <p>Acompanhe KPIs e crie alertas de preço, preço-teto de Bazin e DY.</p>
            </span>
          </Link>
        </div>
      </section>

      <section className="mt-4" aria-label="Princípios">
        <div className="grid grid-3">
          <div className="card card-pad">
            <div className="row"><ShieldCheck size={18} className="accent" aria-hidden /><h3 style={{ fontSize: "0.98rem" }}>Nada de dado inventado</h3></div>
            <p className="small muted mt-1">Se a fonte pública não existe, a métrica aparece como <span className="na">N/A</span> com o motivo. Sem zero, sem placeholder, sem estimativa silenciosa.</p>
          </div>
          <div className="card card-pad">
            <div className="row"><BarChart3 size={18} className="accent" aria-hidden /><h3 style={{ fontSize: "0.98rem" }}>Faixa, não veredito</h3></div>
            <p className="small muted mt-1">Graham, Bazin, RIM e DCF aparecem em cenários e faixas, com premissas visíveis. O preço de mercado é comparado, nunca tratado como “preço justo”.</p>
          </div>
          <div className="card card-pad">
            <div className="row"><HeartPulse size={18} className="accent" aria-hidden /><h3 style={{ fontSize: "0.98rem" }}>Rastreável até a origem</h3></div>
            <p className="small muted mt-1">Cada bloco mostra fonte e data: COTAHIST/B3, DFP/CVM com versão e recebimento, BCB SGS, Tesouro Transparente e B3 BDI.</p>
          </div>
        </div>
      </section>

      <p className="tiny muted mt-4">
        Última atualização dos jobs: {runs.length ? fmtDateTime(runs.map((r) => r.finished_at ?? r.started_at).sort().reverse()[0]) : "N/A"} ·{" "}
        <Link href="/status" className="accent">ver status e frescor</Link>
      </p>
    </div>
  );
}
