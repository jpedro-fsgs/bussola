import Sparkline from "./Sparkline";
import { fmtCompactBRL, fmtPct } from "@/lib/format";

type Row = Record<string, any>;

function num(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
}

export default function SparkGrid({ history }: { history: Row[] }) {
  const rows = history.slice(-10);
  const series = [
    { key: "receita", label: "Receita líquida", values: rows.map((r) => num(r.receita)), fmt: (v: number | null) => fmtCompactBRL(v), color: "var(--info)" },
    { key: "lucro", label: "Lucro líquido", values: rows.map((r) => num(r.lucro_liquido)), fmt: (v: number | null) => fmtCompactBRL(v), color: "var(--pos)" },
    { key: "fcl", label: "Fluxo de caixa livre (FCL)", values: rows.map((r) => num(r.fcl)), fmt: (v: number | null) => fmtCompactBRL(v), color: "var(--accent)" },
    { key: "divida", label: "Dívida líquida", values: rows.map((r) => num(r.divida_liquida)), fmt: (v: number | null) => fmtCompactBRL(v), color: "var(--neg)" },
    { key: "margem", label: "Margem líquida", values: rows.map((r) => { const l = num(r.lucro_liquido), rec = num(r.receita); return l !== null && rec !== null && rec > 0 ? l / rec : null; }), fmt: (v: number | null) => fmtPct(v), color: "var(--violet)" },
    { key: "roe", label: "ROE (lucro ÷ PL)", values: rows.map((r) => { const l = num(r.lucro_liquido), pl = num(r.pl); return l !== null && pl !== null && pl > 0 ? l / pl : null; }), fmt: (v: number | null) => fmtPct(v), color: "var(--info)" },
  ];
  if (!rows.length) return <div className="empty-state">Sem histórico fundamentalista para este ativo (FIIs e ETFs não têm DFP de companhia aberta).</div>;

  return (
    <div className="spark-grid">
      {series.map((s) => {
        const vals = s.values;
        const valid = vals.map((v, i) => ({ v, i })).filter((x) => x.v !== null) as { v: number; i: number }[];
        const last = valid.length ? valid[valid.length - 1].v : null;
        const first = valid.length ? valid[0].v : null;
        const ano1 = valid.length ? String(rows[valid[0].i].dt_refer).slice(0, 4) : null;
        const ano2 = valid.length ? String(rows[valid[valid.length - 1].i].dt_refer).slice(0, 4) : null;
        const delta = first !== null && last !== null && first !== 0 ? (last - first) / Math.abs(first) : null;
        const resumo = valid.length >= 2
          ? `${s.label}: ${s.fmt(first)} em ${ano1} → ${s.fmt(last)} em ${ano2}${delta !== null ? ` (${delta >= 0 ? "+" : ""}${(delta * 100).toFixed(1)}%)` : ""}.`
          : `${s.label}: série insuficiente.`;
        return (
          <div className="spark-card" key={s.key}>
            <div className="sp-top">
              <span className="sp-label">{s.label}</span>
              <span className="sp-val">{s.fmt(last)}</span>
            </div>
            <Sparkline values={vals} label={resumo} color={s.color === "var(--neg)" ? "var(--neg)" : s.color} height={42} />
            <div className="tiny muted" style={{ marginTop: 2 }}>{resumo}</div>
          </div>
        );
      })}
    </div>
  );
}
