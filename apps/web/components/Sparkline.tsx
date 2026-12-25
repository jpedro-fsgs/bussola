export default function Sparkline({
  values, label, color = "var(--accent)", height = 38, area = true,
}: {
  values: (number | null | undefined)[];
  label: string;
  color?: string;
  height?: number;
  area?: boolean;
}) {
  const pts = values
    .map((v, i) => ({ i, v: v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v) }))
    .filter((p): p is { i: number; v: number } => p.v !== null);
  if (pts.length < 2) return <div className="tiny muted" style={{ height }}>sem série suficiente</div>;
  const W = 240;
  const H = height;
  const min = Math.min(...pts.map((p) => p.v));
  const max = Math.max(...pts.map((p) => p.v));
  const span = max - min || 1;
  const first = pts[0].v;
  const last = pts[pts.length - 1].v;
  const stroke = color === "auto" ? (last >= first ? "var(--pos)" : "var(--neg)") : color;
  const coords = pts.map((p) => {
    const x = (p.i / Math.max(1, values.length - 1)) * W;
    const y = H - 4 - ((p.v - min) / span) * (H - 8);
    return [x, y] as const;
  });
  const line = coords.map(([x, y], k) => `${k === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const areaPath = `${line} L${coords[coords.length - 1][0].toFixed(1)},${H} L${coords[0][0].toFixed(1)},${H} Z`;
  const [lx, ly] = coords[coords.length - 1];
  return (
    <svg className="sparkline" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={label} style={{ height }}>
      {area && <path d={areaPath} fill={stroke} opacity={0.09} />}
      <line x1={0} y1={H - 1} x2={W} y2={H - 1} stroke="var(--border)" strokeDasharray="2 4" vectorEffect="non-scaling-stroke" />
      <path d={line} fill="none" stroke={stroke} strokeWidth={1.8} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <circle cx={lx} cy={ly} r={2.6} fill={stroke} stroke="var(--surface)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
