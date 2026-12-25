import type { ScreenerRow } from "./queries";
import { csvNumber, toNumber } from "./format";

export type ScreenerFilters = {
  plMin: string; plMax: string; pvpMin: string; pvpMax: string;
  dyMin: string; payoutMax: string; roeMin: string; roicMin: string;
  evEbitdaMax: string; dlEbitdaMax: string; margemMin: string; fScoreMin: string;
  marketCapMinBi: string; liquidezMin: string; grahamMin: string; setor: string;
};

export const EMPTY_FILTERS: ScreenerFilters = {
  plMin: "", plMax: "", pvpMin: "", pvpMax: "", dyMin: "", payoutMax: "", roeMin: "", roicMin: "",
  evEbitdaMax: "", dlEbitdaMax: "", margemMin: "", fScoreMin: "", marketCapMinBi: "", liquidezMin: "",
  grahamMin: "", setor: "todos",
};

export const FILTER_LABELS: Record<keyof ScreenerFilters, string> = {
  plMin: "P/L mín", plMax: "P/L máx", pvpMin: "P/VP mín", pvpMax: "P/VP máx",
  dyMin: "DY mín (%)", payoutMax: "Payout máx (%)", roeMin: "ROE mín (%)", roicMin: "ROIC mín (%)",
  evEbitdaMax: "EV/EBITDA máx", dlEbitdaMax: "Dív. líq./EBITDA máx", margemMin: "Margem líq. mín (%)",
  fScoreMin: "F-Score mín", marketCapMinBi: "Market cap mín (R$ bi)", liquidezMin: "Liquidez corrente mín",
  grahamMin: "Defensivos Graham mín (de 7)", setor: "Setor",
};

export const PRESETS: { key: string; label: string; description: string; filters: Partial<ScreenerFilters> }[] = [
  { key: "value", label: "Value com dividendos", description: "P/L ≤ 10, P/VP ≤ 1,5, DY ≥ 6%, payout ≤ 100%", filters: { plMax: "10", pvpMax: "1.5", dyMin: "6", payoutMax: "100" } },
  { key: "qualidade", label: "Qualidade", description: "ROE ≥ 15%, ROIC ≥ 12%, F-Score ≥ 7", filters: { roeMin: "15", roicMin: "12", fScoreMin: "7" } },
  { key: "divida", label: "Baixa dívida", description: "Dívida líquida/EBITDA ≤ 1,5 e liquidez corrente ≥ 1,5", filters: { dlEbitdaMax: "1.5", liquidezMin: "1.5" } },
  { key: "graham", label: "Graham defensivo", description: "Pelo menos 5 dos 7 critérios defensivos aprovados", filters: { grahamMin: "5" } },
];

export function activeFilterCount(f: ScreenerFilters): number {
  return (Object.keys(EMPTY_FILTERS) as (keyof ScreenerFilters)[]).filter((k) => k !== "setor" && f[k].trim() !== "").length + (f.setor !== "todos" && f.setor !== "" ? 1 : 0);
}

function bound(raw: string): number | null {
  const t = raw.trim();
  if (t === "") return null;
  return toNumber(t.replace(",", "."));
}

export function applyScreener(rows: ScreenerRow[], f: ScreenerFilters): ScreenerRow[] {
  const plMin = bound(f.plMin), plMax = bound(f.plMax), pvpMin = bound(f.pvpMin), pvpMax = bound(f.pvpMax);
  const dyMin = bound(f.dyMin), payoutMax = bound(f.payoutMax), roeMin = bound(f.roeMin), roicMin = bound(f.roicMin);
  const evMax = bound(f.evEbitdaMax), dlMax = bound(f.dlEbitdaMax), margemMin = bound(f.margemMin), fMin = bound(f.fScoreMin);
  const capMin = bound(f.marketCapMinBi), liqMin = bound(f.liquidezMin), grahamMin = bound(f.grahamMin);
  const setor = f.setor && f.setor !== "todos" ? f.setor : null;

  return rows.filter((r) => {
    if (setor && r.setor !== setor) return false;
    const check = (value: number | null | undefined, lo: number | null, hi: number | null) => {
      if (lo === null && hi === null) return true;
      if (value === null || value === undefined || !Number.isFinite(value)) return false;
      if (lo !== null && value < lo) return false;
      if (hi !== null && value > hi) return false;
      return true;
    };
    if (!check(r.pl, plMin, plMax)) return false;
    if (!check(r.pvp, pvpMin, pvpMax)) return false;
    if (dyMin !== null && (r.dy === null || r.dy === undefined || r.dy * 100 < dyMin)) return false;
    if (payoutMax !== null && (r.payout === null || r.payout === undefined || r.payout * 100 > payoutMax)) return false;
    if (roeMin !== null && (r.roe === null || r.roe === undefined || r.roe * 100 < roeMin)) return false;
    if (roicMin !== null && (r.roic === null || r.roic === undefined || r.roic * 100 < roicMin)) return false;
    if (evMax !== null && (r.ev_ebitda === null || r.ev_ebitda === undefined || r.ev_ebitda > evMax)) return false;
    if (dlMax !== null && (r.div_liquida_ebitda === null || r.div_liquida_ebitda === undefined || r.div_liquida_ebitda > dlMax)) return false;
    if (margemMin !== null && (r.margem_liquida === null || r.margem_liquida === undefined || r.margem_liquida * 100 < margemMin)) return false;
    if (fMin !== null && (r.f_score === null || r.f_score === undefined || r.f_score < fMin)) return false;
    if (capMin !== null && (r.market_cap === null || r.market_cap === undefined || r.market_cap < capMin * 1e9)) return false;
    if (liqMin !== null && (r.liquidez_corrente === null || r.liquidez_corrente === undefined || r.liquidez_corrente < liqMin)) return false;
    if (grahamMin !== null && (r.defensivos_aprovados === null || r.defensivos_aprovados === undefined || r.defensivos_aprovados < grahamMin)) return false;
    return true;
  });
}

function esc(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvScreener(rows: ScreenerRow[]): string {
  const header = [
    "ticker", "nome", "setor", "tipo", "preco", "data_preco", "pl", "pvp", "dy_12m_pct", "dy_aproximado", "payout_pct",
    "roe_pct", "roic_pct", "margem_liquida_pct", "ev_ebitda", "div_liquida_ebitda", "f_score", "m_score", "market_cap",
    "graham_number", "graham_revisado", "bazin_teto", "rim_valor", "dcf_base", "defensivos_aprovados", "modelo_primario",
  ];
  const lines = [header.join(";")];
  for (const r of rows) {
    lines.push([
      r.symbol, esc(r.name), esc(r.setor), r.tipo ?? "",
      csvNumber(r.preco), r.data_preco ?? "",
      csvNumber(r.pl), csvNumber(r.pvp), csvNumber(r.dy === null ? null : r.dy * 100), r.dy_aproximado ? "sim" : "nao", csvNumber(r.payout === null ? null : r.payout * 100),
      csvNumber(r.roe === null ? null : r.roe * 100), csvNumber(r.roic === null ? null : r.roic * 100), csvNumber(r.margem_liquida === null ? null : r.margem_liquida * 100),
      csvNumber(r.ev_ebitda), csvNumber(r.div_liquida_ebitda), r.f_score ?? "", csvNumber(r.m_score, 4), csvNumber(r.market_cap),
      csvNumber(r.graham_number), csvNumber(r.graham_revisado), csvNumber(r.bazin_teto), csvNumber(r.rim_valor), csvNumber(r.dcf_base),
      r.defensivos_aprovados ?? "", r.modelo_primario ?? "",
    ].join(";"));
  }
  return "\ufeff" + lines.join("\r\n") + "\r\n";
}
