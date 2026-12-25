import type { ReactNode } from "react";

export type MetricTone = "pos" | "neg" | "neutral" | "na";

export default function MetricCard({
  label, value, definition, formula, source, date, sectorMedian, percentile, nSector, statusText, tone = "neutral", naReason,
}: {
  label: string;
  value: ReactNode;
  definition: string;
  formula?: string;
  source?: string | null;
  date?: string | null;
  sectorMedian?: ReactNode;
  percentile?: number | null;
  nSector?: number | null;
  statusText?: string | null;
  tone?: MetricTone;
  naReason?: string | null;
}) {
  const isNa = tone === "na" || value === "N/A";
  return (
    <div className="metric-card">
      <div className="metric-top">
        <span className="metric-label">{label}</span>
        <span className="metric-info" tabIndex={0} role="note" aria-label={`Definição de ${label}: ${definition}`}>
          i
          <span className="tip-bubble" role="tooltip">
            <strong>{label}</strong>
            {definition}
            {formula ? <span className="formula" style={{ whiteSpace: "normal" }}>{formula}</span> : null}
          </span>
        </span>
      </div>
      <div className={`metric-value ${isNa ? "is-na" : tone}`}>{value}</div>
      {statusText && !isNa ? <div className={`tiny ${tone}`}>{statusText}</div> : null}
      <div className="metric-sector">
        {isNa
          ? (naReason ?? "sem dado público")
          : sectorMedian !== undefined && sectorMedian !== null
            ? <>Mediana do setor: <b>{sectorMedian}</b>{percentile !== null && percentile !== undefined ? ` · percentil ${percentile.toFixed(0)}` : ""}{nSector ? ` (n=${nSector})` : ""}</>
            : "sem mediana setorial (mín. 3 empresas)"}
      </div>
      {!isNa && percentile !== null && percentile !== undefined ? (
        <div className="metric-bar" aria-hidden><span style={{ width: `${Math.max(0, Math.min(100, percentile))}%` }} /></div>
      ) : null}
      <div className="metric-source">{source ?? "fonte indisponível"}{date ? ` · ${date}` : ""}</div>
    </div>
  );
}
