import type { Metadata } from "next";
import fs from "node:fs";
import path from "node:path";
import Link from "next/link";
import { Activity, CheckCircle2, Clock3, Database, HardDriveDownload, XCircle } from "lucide-react";
import { getStatusData } from "@/lib/queries";
import { fmtDate, fmtDateTime, fmtNum, toNumber } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Status e frescor dos dados" };

function StatusBadge({ status }: { status: string | null | undefined }) {
  if (status === "success") return <span className="badge badge-pos"><CheckCircle2 size={12} aria-hidden /> sucesso</span>;
  if (status === "error") return <span className="badge badge-neg"><XCircle size={12} aria-hidden /> erro</span>;
  if (status === "running") return <span className="badge badge-info"><Clock3 size={12} aria-hidden /> executando</span>;
  return <span className="badge badge-muted">{status ?? "sem execução"}</span>;
}

function metaResumo(meta: unknown): string {
  if (!meta || typeof meta !== "object") return "";
  const m = meta as Record<string, any>;
  const parts: string[] = [];
  if (m.ignorado) parts.push(String(m.ignorado));
  if (m.aviso) parts.push(String(m.aviso));
  if (m.motivo) parts.push(String(m.motivo));
  if (Array.isArray(m.avisos) && m.avisos.length) parts.push(m.avisos.slice(0, 2).join(" · "));
  if (m.modo) parts.push(`modo: ${m.modo}`);
  if (m.indicadores !== undefined) parts.push(`${m.indicadores} indicadores`);
  if (m.valuation !== undefined) parts.push(`${m.valuation} valuations`);
  if (m.tecnicos !== undefined) parts.push(`${m.tecnicos} técnicos`);
  if (m.fs_raw_linhas !== undefined) parts.push(`${m.fs_raw_linhas} lançamentos fs_raw`);
  if (m.alertas_disparados !== undefined) parts.push(`${m.alertas_disparados} alertas disparados`);
  return parts.join(" · ");
}

function readBackups(): { name: string; size: number; mtime: Date }[] {
  try {
    const dir = path.resolve(process.cwd(), "../../data/backups");
    return fs.readdirSync(dir)
      .filter((f) => /\.(dump|sql|gz)$/.test(f))
      .map((f) => { const st = fs.statSync(path.join(dir, f)); return { name: f, size: st.size, mtime: st.mtime }; })
      .sort((a, b) => b.mtime.getTime() - a.mtime.getTime())
      .slice(0, 5);
  } catch {
    return [];
  }
}

export default async function StatusPage() {
  const { latestJobs, recentRuns, freshness, sources, tables } = await getStatusData();
  const backups = readBackups();
  const f = freshness ?? {};
  const cards: { label: string; value: string; sub: string }[] = [
    { label: "Última cotação (COTAHIST)", value: fmtDate(f.ultima_cotacao), sub: "fechamento mais recente na base" },
    { label: "Última DFP (data-base)", value: fmtDate(f.ultima_dfp), sub: `recebimento mais recente em ${fmtDate(f.ultimo_recebimento_dfp)}` },
    { label: "Último fluxo (BDI/VLMO)", value: fmtDate(f.ultimo_fluxo), sub: "posições de aluguel e negócios de insiders" },
    { label: "Última técnica", value: fmtDate(f.ultima_tecnica), sub: "indicadores e volume profile" },
    { label: "Último valuation", value: fmtDate(f.ultimo_valuation), sub: "snapshot por ativo" },
    { label: "Última macro", value: fmtDateTime(f.ultima_macro), sub: "execução do job macro" },
  ];
  return (
    <div className="container">
      <div className="page-head">
        <div>
          <div className="eyebrow">Observabilidade</div>
          <h1 className="section-title" style={{ fontSize: "clamp(1.8rem, 3.2vw, 2.5rem)" }}>Status dos ETLs e frescor dos dados</h1>
          <p>Última execução de cada job, datas-base de cada camada, arquivos-fonte registrados e tamanho das tabelas. O endpoint <a className="accent" href="/api/health"><code>/api/health</code></a> expõe <code>ok</code>, <code>db</code> e o status resumido dos jobs.</p>
        </div>
        <a className="btn btn-sm" href="/api/health" target="_blank" rel="noreferrer"><Activity size={14} aria-hidden /> Abrir /api/health</a>
      </div>

      <div className="grid grid-3" style={{ gap: 12 }}>
        {cards.map((c) => (
          <div className="card card-pad" key={c.label}>
            <div className="metric-label">{c.label}</div>
            <div className="metric-value" style={{ fontSize: "1.25rem" }}>{c.value}</div>
            <div className="tiny muted mt-1">{c.sub}</div>
          </div>
        ))}
      </div>

      <section className="panel mt-3">
        <div className="panel-head">
          <div><div className="eyebrow">Pipeline</div><h2 className="panel-title">Última execução por job</h2></div>
          <span className="badge badge-muted">{latestJobs.length} job(s) com registro</span>
        </div>
        <div className="table-wrap" tabIndex={0}>
          <table className="data compact">
            <thead><tr><th scope="col">Job</th><th scope="col">Status</th><th scope="col">Início</th><th scope="col">Fim</th><th scope="col" className="num">Linhas</th><th scope="col">Observação / erro</th></tr></thead>
            <tbody>
              {latestJobs.map((j) => (
                <tr key={j.job}>
                  <td><span className="tick">{j.job}</span></td>
                  <td><StatusBadge status={j.status} /></td>
                  <td className="small nowrap">{fmtDateTime(j.started_at)}</td>
                  <td className="small nowrap">{fmtDateTime(j.finished_at)}</td>
                  <td className="num">{(toNumber(j.rows) ?? 0).toLocaleString("pt-BR")}</td>
                  <td className="small" style={{ maxWidth: 420 }}>
                    {j.error ? <span className="neg">{j.error}</span> : <span className="muted">{metaResumo(j.meta) || "—"}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="panel-body" style={{ paddingTop: 12 }}>
          <p className="tiny muted">Jobs: <code>catalog</code> (FCA/DFP índice), <code>quotes</code> (COTAHIST), <code>fundamentals</code> (DFP → fs_raw/fs_canonical), <code>macro</code> (BCB/Tesouro), <code>bdi</code> (aluguel), <code>vlmo</code> (insiders), <code>indices</code> (carteiras/proxy), <code>brapi</code> (eventos, opcional), <code>compute</code> (indicadores, valuation, técnica, fluxo, alertas). Falha em um job é registrada com status <code>error</code> e não derruba os demais.</p>
        </div>
      </section>

      <div className="grid grid-2 mt-3" style={{ alignItems: "start" }}>
        <section className="panel">
          <div className="panel-head"><div><div className="eyebrow">Auditoria</div><h2 className="panel-title">Arquivos-fonte registrados (source_files)</h2></div><HardDriveDownload size={17} className="accent" aria-hidden /></div>
          <div className="table-wrap" tabIndex={0}>
            <table className="data compact">
              <thead><tr><th scope="col">Fonte</th><th scope="col" className="num">Arquivos</th><th scope="col" className="num">Tamanho</th><th scope="col">Última coleta</th></tr></thead>
              <tbody>
                {sources.map((s) => (
                  <tr key={s.source}>
                    <td><b>{s.source}</b></td>
                    <td className="num">{s.arquivos}</td>
                    <td className="num">{(Number(s.bytes ?? 0) / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB</td>
                    <td className="small nowrap">{fmtDateTime(s.ultima_coleta)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="panel-body" style={{ paddingTop: 12 }}>
            <p className="tiny muted">Cada arquivo baixado é salvo em <code>data/raw/&lt;fonte&gt;/&lt;AAAA-MM-DD&gt;/</code> antes de ser transformado; o SHA-256 fica em <code>source_files</code> e evita reimportação desnecessária. Respostas com valores absurdos vão para <code>data/quarentena/</code>.</p>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head"><div><div className="eyebrow">Banco</div><h2 className="panel-title">Volumes e backups</h2></div><Database size={17} className="accent" aria-hidden /></div>
          <div className="panel-body stack-sm">
            <div className="grid grid-2" style={{ gap: 8 }}>
              <div className="card-soft"><div className="tiny muted">Cotações (quotes)</div><div className="bold">{(f.total_cotacoes ?? 0).toLocaleString("pt-BR")}</div></div>
              <div className="card-soft"><div className="tiny muted">Indicadores fundamentalistas</div><div className="bold">{(f.total_indicadores ?? 0).toLocaleString("pt-BR")}</div></div>
              <div className="card-soft"><div className="tiny muted">Valuations</div><div className="bold">{(f.total_valuation ?? 0).toLocaleString("pt-BR")}</div></div>
              <div className="card-soft"><div className="tiny muted">Snapshots técnicos / bins de volume</div><div className="bold">{(f.total_tecnicos ?? 0).toLocaleString("pt-BR")} / {(f.total_volume_profile ?? 0).toLocaleString("pt-BR")}</div></div>
            </div>
            <table className="data compact plain">
              <thead><tr><th scope="col">Tabela (estimativa pg_stat)</th><th scope="col" className="num">Linhas</th></tr></thead>
              <tbody>{tables.map((t) => <tr key={t.tabela}><td className="mono small">{t.tabela}</td><td className="num">{Number(t.linhas ?? 0).toLocaleString("pt-BR")}</td></tr>)}</tbody>
            </table>
            <div>
              <div className="label mb-2">Backups recentes em data/backups (pg_dump -Fc, retenção 14 dias)</div>
              {backups.length === 0 ? <p className="small muted">Nenhum backup encontrado ainda. Rode <code>make backup</code>.</p> : (
                <div className="table-wrap" tabIndex={0}><table className="data compact plain"><thead><tr><th scope="col">Arquivo</th><th scope="col" className="num">Tamanho</th><th scope="col">Gerado em</th></tr></thead><tbody>{backups.map((b) => <tr key={b.name}><td className="mono small">{b.name}</td><td className="num">{(b.size / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} MB</td><td className="small">{fmtDateTime(b.mtime)}</td></tr>)}</tbody></table></div>
              )}
            </div>
            <p className="tiny muted">Para restaurar: <code>pg_restore --clean --if-exists -d "$DATABASE_URL" data/backups/&lt;arquivo&gt;.dump</code> (detalhes e teste de restauração no README e em docs/PROGRESSO.md).</p>
          </div>
        </section>
      </div>

      <section className="panel mt-3">
        <div className="panel-head"><div><div className="eyebrow">Histórico</div><h2 className="panel-title">Execuções recentes (etl_runs)</h2></div><span className="badge badge-muted">últimas {recentRuns.length}</span></div>
        <div className="table-wrap" tabIndex={0}>
          <table className="data compact">
            <thead><tr><th scope="col">#</th><th scope="col">Job</th><th scope="col">Status</th><th scope="col">Início</th><th scope="col">Fim</th><th scope="col" className="num">Linhas</th><th scope="col">Erro</th></tr></thead>
            <tbody>
              {recentRuns.map((r) => (
                <tr key={r.id}>
                  <td className="muted">{r.id}</td><td className="tick">{r.job}</td><td><StatusBadge status={r.status} /></td>
                  <td className="small nowrap">{fmtDateTime(r.started_at)}</td><td className="small nowrap">{fmtDateTime(r.finished_at)}</td>
                  <td className="num">{(toNumber(r.rows) ?? 0).toLocaleString("pt-BR")}</td>
                  <td className="small neg" style={{ maxWidth: 300 }}>{r.error ? String(r.error).slice(0, 120) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="panel-body" style={{ paddingTop: 12 }}>
          <p className="tiny muted">Agenda de referência (horário de Brasília) no Makefile/README: cotações em dias úteis 18:40; macro 07:30; BDI 19:30; VLMO 07:00; CVM (catalog/fundamentals) domingo 03:00; compute 20:00; backup 02:00; brapi mensal/manual. Neste ambiente o cron do sistema não foi instalado sem permissão — os comandos são executáveis por <code>make daily</code> ou pelos alvos individuais. Veja <Link href="/como-calculamos#limitacoes" className="accent">limitações</Link>.</p>
        </div>
      </section>
    </div>
  );
}
