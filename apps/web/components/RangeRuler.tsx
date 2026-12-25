import { fmtBRL } from "@/lib/format";
import type { RangeItem } from "@/lib/analysis";

export default function RangeRuler({ items, formulaNote }: { items: RangeItem[]; formulaNote?: string }) {
  if (items.length === 0) {
    return <div className="callout">Nenhum modelo numérico disponível para este ativo. <span className="na">N/A</span> — veja os motivos em cada bloco.</div>;
  }
  const values = items.map((i) => i.value);
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || Math.max(1, max * 0.1);
  const pad = span * 0.07;
  const lo = min - pad, hi = max + pad;
  const pos = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const models = items.filter((i) => i.group === "modelo");
  const modelMin = models.length ? Math.min(...models.map((m) => m.value)) : null;
  const modelMax = models.length ? Math.max(...models.map((m) => m.value)) : null;
  return (
    <div className="range-ruler">
      <div className="range-track" role="img" aria-label={`Régua de valuation: modelos entre ${modelMin !== null ? fmtBRL(modelMin) : "N/A"} e ${modelMax !== null ? fmtBRL(modelMax) : "N/A"}; preço atual ${fmtBRL(items.find((i) => i.group === "preco")?.value)}.`}>
        <div className="range-line" />
        {modelMin !== null && modelMax !== null && modelMax > modelMin ? (
          <div className="range-fill" style={{ left: `${pos(modelMin)}%`, width: `${pos(modelMax) - pos(modelMin)}%`, opacity: 0.55 }} />
        ) : null}
        {items.map((it, i) => (
          <div key={`${it.label}-${i}`} className={`range-mark ${it.group === "preco" ? "price" : "model"}`} style={{ left: `${pos(it.value)}%` }} title={`${it.label}: ${fmtBRL(it.value)}`}>
            <span className="rm-dot" aria-hidden />
            <span className="sr-only">{it.label}: {fmtBRL(it.value)}</span>
          </div>
        ))}
      </div>
      <div className="range-scale" aria-hidden>
        <span>{fmtBRL(lo)}</span>
        <span>faixa dos modelos: {modelMin !== null ? fmtBRL(modelMin) : "N/A"} – {modelMax !== null ? fmtBRL(modelMax) : "N/A"}</span>
        <span>{fmtBRL(hi)}</span>
      </div>
      <div className="range-legend">
        {[...items].sort((a, b) => a.value - b.value).map((it, i) => (
          <span key={i} className={`badge ${it.group === "preco" ? "badge-accent" : "badge-muted"}`} title={it.group === "preco" ? "Preço de mercado no fechamento de referência" : it.label}>
            <span className="dot" aria-hidden />{it.label}: <b>{fmtBRL(it.value)}</b>
          </span>
        ))}
      </div>
      {formulaNote && <p className="tiny muted mt-2">{formulaNote}</p>}
    </div>
  );
}
