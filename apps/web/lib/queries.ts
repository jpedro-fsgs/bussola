import { one, q } from "./db";
import { toNumber } from "./format";

// ---------------------------------------------------------------------------
// Tipos (compartilhados com componentes client)
// ---------------------------------------------------------------------------
export type MacroItem = {
  code: string;
  label: string;
  value: number | null;
  unit: string | null;
  date: string | null;
  source: string | null;
  meta: Record<string, any>;
};

export type Mover = {
  symbol: string;
  name: string | null;
  setor: string | null;
  close: number;
  prev_close: number;
  change_pct: number;
  volume_fin: number | null;
};

export type ScreenerRow = {
  symbol: string;
  name: string | null;
  short_name: string | null;
  setor: string;
  tipo: string | null;
  especificacao: string | null;
  dt_refer: string | null;
  versao: number | null;
  preco: number | null;
  data_preco: string | null;
  lpa: number | null;
  vpa: number | null;
  pl: number | null;
  pvp: number | null;
  dy: number | null;
  dy_aproximado: boolean | null;
  payout: number | null;
  payout_status: string | null;
  roe: number | null;
  roic: number | null;
  roa: number | null;
  margem_bruta: number | null;
  margem_ebit: number | null;
  margem_liquida: number | null;
  ev_ebitda: number | null;
  ev_ebit: number | null;
  div_liquida_ebitda: number | null;
  cobertura_juros: number | null;
  liquidez_corrente: number | null;
  f_score: number | null;
  m_score: number | null;
  z_score: number | null;
  accruals: number | null;
  market_cap: number | null;
  receita: number | null;
  lucro_liquido: number | null;
  fcl: number | null;
  divida_liquida: number | null;
  graham_number: number | null;
  graham_revisado: number | null;
  bazin_teto: number | null;
  rim_valor: number | null;
  dcf_base: number | null;
  dcf_bear: number | null;
  dcf_bull: number | null;
  modelo_primario: string | null;
  is_financeira: boolean | null;
  setor_stats: Record<string, { valor: number | null; mediana: number | null; percentil: number | null; n: number; motivo: string | null }> | null;
  defensivos_aprovados: number | null;
  defensivos_total: number | null;
  preco_teto_bazin: number | null;
};

export type QuoteBar = {
  date: string;
  open: number;
  high: number;
  low: number;
  avg: number | null;
  close: number;
  close_adj: number;
  volume: number;
  volume_fin: number;
  trades: number | null;
};

export type AssetData = {
  ticker: {
    symbol: string;
    ticker_name: string | null;
    tipo: string | null;
    especificacao: string | null;
    isin: string | null;
    ativo: boolean;
    first_date: string | null;
    last_date: string | null;
    company_cnpj: string | null;
    company_name: string | null;
    cd_cvm: string | null;
    setor_cvm: string | null;
    company_tipo: string | null;
    situacao: string | null;
    setor: string;
    is_fii: boolean;
    is_etf: boolean;
  };
  header: {
    preco: number | null;
    data_preco: string | null;
    var_dia: number | null;
    var_12m: number | null;
    var_ytd: number | null;
    volume: number | null;
    volume_fin: number | null;
    high_52s: number | null;
    low_52s: number | null;
  };
  ind: Record<string, any> | null;
  val: Record<string, any> | null;
  quotes: QuoteBar[];
  actions: { id: number; type: string; ex_date: string | null; payment_date: string | null; value_per_share: number | null; factor: number | null; source: string }[];
  history: Record<string, any>[];
  tech: Record<string, any> | null;
  levels: { kind: string; price: number; strength: number }[];
  volumeProfile: { bin_low: number; bin_high: number; volume: number | null; is_poc: boolean; is_hvn: boolean; is_lvn: boolean }[];
  flowDaily: Record<string, any>[];
  flowMonthly: Record<string, any>[];
  insiders: Record<string, any>[];
  watchlisted: boolean;
  alerts: Record<string, any>[];
};

// ---------------------------------------------------------------------------
// Macro e homepage
// ---------------------------------------------------------------------------
export async function getMacro(): Promise<Record<string, MacroItem>> {
  const rows = await q<MacroItem>(
    "SELECT code, label, value::float8 AS value, unit, date::text AS date, source, meta FROM macro_snapshot",
  );
  return Object.fromEntries(rows.map((r) => [r.code, r]));
}

export async function getHomeData() {
  const [macro, moves, stats, runs] = await Promise.all([
    getMacro(),
    q<Mover>(
      `WITH ultima AS (SELECT max(date) AS d FROM quotes),
            anterior AS (SELECT max(date) AS d FROM quotes WHERE date < (SELECT d FROM ultima))
       SELECT q.symbol, c.name, COALESCE(sm.sector, 'Não classificado') AS setor,
              q.close::float8 AS close, qp.close::float8 AS prev_close,
              ((q.close / NULLIF(qp.close, 0)) - 1) * 100 AS change_pct, q.volume_fin::float8 AS volume_fin
       FROM quotes q
       JOIN quotes qp ON qp.symbol = q.symbol AND qp.date = (SELECT d FROM anterior)
       JOIN tickers t ON t.symbol = q.symbol
       JOIN companies c ON c.cnpj = t.company_cnpj
       LEFT JOIN LATERAL (
         SELECT sector FROM sector_members s WHERE s.symbol = t.symbol
         ORDER BY (s.sector IN ('FIIs','ETFs')) ASC, s.sector LIMIT 1
       ) sm ON true
       WHERE q.date = (SELECT d FROM ultima) AND t.ativo AND t.company_cnpj IS NOT NULL
         AND q.volume_fin > 1000000
       ORDER BY change_pct DESC`,
    ),
    one<{ ultima_cotacao: string | null; ativos: number; com_indicadores: number; ultima_dfp: string | null }>(
      `SELECT (SELECT max(date)::text FROM quotes) AS ultima_cotacao,
              (SELECT count(*)::int FROM tickers WHERE ativo AND company_cnpj IS NOT NULL) AS ativos,
              (SELECT count(DISTINCT symbol)::int FROM indicators_fundamentais) AS com_indicadores,
              (SELECT max(dt_refer)::text FROM fs_canonical) AS ultima_dfp`,
    ),
    q<{ job: string; status: string; finished_at: string | null; started_at: string }>(
      `SELECT DISTINCT ON (job) job, status, finished_at::text, started_at::text FROM etl_runs ORDER BY job, started_at DESC`,
    ),
  ]);
  const altas = moves.slice(0, 6);
  const baixas = [...moves].reverse().slice(0, 6);
  return { macro, altas, baixas, stats, runs };
}

// ---------------------------------------------------------------------------
// Screener / comparador
// ---------------------------------------------------------------------------
const SCREENER_SQL = `
WITH ind AS (
  SELECT DISTINCT ON (symbol) * FROM indicators_fundamentais ORDER BY symbol, dt_refer DESC, versao DESC
), val AS (
  SELECT DISTINCT ON (symbol) * FROM valuation ORDER BY symbol, date DESC
)
SELECT i.symbol, c.name, t.name AS short_name,
       COALESCE(sm.sector, i.setor, 'Não classificado') AS setor,
       t.tipo, t.especificacao,
       i.dt_refer::text, i.versao, i.preco::float8, i.data_preco::text,
       i.lpa::float8, i.vpa::float8, i.pl::float8, i.pvp::float8, i.dy::float8, i.dy_aproximado,
       i.payout::float8, i.payout_status, i.roe::float8, i.roic::float8, i.roa::float8,
       i.margem_bruta::float8, i.margem_ebit::float8, i.margem_liquida::float8,
       i.ev_ebitda::float8, i.ev_ebit::float8, i.div_liquida_ebitda::float8, i.cobertura_juros::float8,
       i.liquidez_corrente::float8, i.f_score, i.m_score::float8, i.z_score::float8, i.accruals::float8,
       i.market_cap::float8, i.receita::float8, i.lucro_liquido::float8, i.fcl::float8, i.divida_liquida::float8,
       v.graham_number::float8, v.graham_revisado::float8, v.bazin_teto::float8, v.rim_valor::float8,
       v.dcf_base::float8, v.dcf_bear::float8, v.dcf_bull::float8, v.modelo_primario, v.is_financeira,
       v.multiplos_setor AS setor_stats,
       (v.graham_defensivos->>'aprovados')::int AS defensivos_aprovados,
       (v.graham_defensivos->>'total')::int AS defensivos_total,
       v.bazin_teto::float8 AS preco_teto_bazin
FROM ind i
JOIN tickers t ON t.symbol = i.symbol
JOIN companies c ON c.cnpj = t.company_cnpj
LEFT JOIN val v ON v.symbol = i.symbol
LEFT JOIN LATERAL (
  SELECT sector FROM sector_members s WHERE s.symbol = t.symbol
  ORDER BY (s.sector IN ('FIIs','ETFs')) ASC, s.sector LIMIT 1
) sm ON true
WHERE t.ativo
ORDER BY i.market_cap DESC NULLS LAST, i.symbol
`;

export async function getScreenerRows(): Promise<ScreenerRow[]> {
  return q<ScreenerRow>(SCREENER_SQL);
}

// ---------------------------------------------------------------------------
// Ficha do ativo
// ---------------------------------------------------------------------------
export async function getAssetData(symbolInput: string): Promise<AssetData | null> {
  const symbol = symbolInput.trim().toUpperCase();
  const ticker = await one<AssetData["ticker"]>(
    `SELECT t.symbol, t.name AS ticker_name, t.tipo, t.especificacao, t.isin, t.ativo,
            t.first_date::text, t.last_date::text, t.company_cnpj,
            c.name AS company_name, c.cd_cvm, c.setor_cvm, c.tipo AS company_tipo, c.situacao,
            COALESCE(sm.sector, 'Não classificado') AS setor,
            (t.tipo = 'FII') AS is_fii, (t.tipo = 'ETF') AS is_etf
     FROM tickers t
     LEFT JOIN companies c ON c.cnpj = t.company_cnpj
     LEFT JOIN LATERAL (
       SELECT sector FROM sector_members s WHERE s.symbol = t.symbol
       ORDER BY (s.sector IN ('FIIs','ETFs')) ASC, s.sector LIMIT 1
     ) sm ON true
     WHERE t.symbol = $1`,
    [symbol],
  );
  if (!ticker) return null;

  const [indRow, valRow, quotes, actions, historyRows, techRow, levels, vprofile, flowDaily, flowMonthly,
    insiders, watchRow, alerts] = await Promise.all([
    one<{ j: Record<string, any> }>("SELECT row_to_json(i) AS j FROM indicators_fundamentais i WHERE symbol=$1 ORDER BY dt_refer DESC, versao DESC LIMIT 1", [symbol]),
    one<{ j: Record<string, any> }>("SELECT row_to_json(v) AS j FROM valuation v WHERE symbol=$1 ORDER BY date DESC LIMIT 1", [symbol]),
    q<QuoteBar>(
      `SELECT date::text, open::float8, high::float8, low::float8, avg::float8, close::float8,
              close_adj::float8, volume::float8, volume_fin::float8, trades
       FROM quotes WHERE symbol=$1 ORDER BY date`,
      [symbol],
    ),
    q<AssetData["actions"][number]>(
      `SELECT id, type, ex_date::text, payment_date::text, value_per_share::float8, factor::float8, source
       FROM corporate_actions WHERE symbol=$1 ORDER BY ex_date NULLS LAST, id`,
      [symbol],
    ),
    ticker.company_cnpj
      ? q<{ j: Record<string, any> }>(
          "SELECT row_to_json(f) AS j FROM fs_canonical f WHERE cnpj=$1 ORDER BY dt_refer, versao",
          [ticker.company_cnpj],
        )
      : Promise.resolve([]),
    one<{ j: Record<string, any> }>("SELECT row_to_json(it) AS j FROM indicators_tech it WHERE symbol=$1 ORDER BY date DESC LIMIT 1", [symbol]),
    q<{ kind: string; price: number; strength: number }>(
      `SELECT tl.kind, tl.price::float8, tl.strength FROM tech_levels tl
       JOIN (SELECT max(date) AS d FROM tech_levels WHERE symbol=$1) m ON tl.date = m.d
       WHERE tl.symbol=$1 ORDER BY tl.kind, tl.price DESC`,
      [symbol],
    ),
    q<AssetData["volumeProfile"][number]>(
      `SELECT vp.bin_low::float8, vp.bin_high::float8, vp.volume::float8, vp.is_poc, vp.is_hvn, vp.is_lvn
       FROM tech_volume_profile vp
       JOIN (SELECT max(date) AS d FROM tech_volume_profile WHERE symbol=$1) m ON vp.date = m.d
       WHERE vp.symbol=$1 ORDER BY vp.bin_low`,
      [symbol],
    ),
    q<Record<string, any>>(
      `SELECT * FROM (
         SELECT date::text, short_qty::float8, short_pct::float8, short_pct_basis, loan_rate::float8,
                insider_buy::float8, insider_sell::float8, insider_net::float8, fonte
         FROM flow_daily WHERE symbol=$1 ORDER BY date DESC LIMIT 90
       ) s ORDER BY date`,
      [symbol],
    ),
    q<Record<string, any>>(
      `SELECT * FROM (
         SELECT month::text AS month, insider_buy_qty::float8, insider_sell_qty::float8, insider_net_qty::float8,
                insider_buy_fin::float8, insider_sell_fin::float8, insider_net_fin::float8,
                short_qty::float8, short_pct::float8, short_pct_basis, loan_rate::float8
         FROM flow_monthly WHERE symbol=$1 ORDER BY month DESC LIMIT 12
       ) s ORDER BY month`,
      [symbol],
    ),
    ticker.company_cnpj
      ? q<Record<string, any>>(
          `SELECT data_movimentacao::text AS data_movimentacao, tipo_movimentacao, tipo_cargo, tipo_empresa,
                  tipo_operacao, caracteristica, quantidade::float8, preco_unitario::float8, volume::float8
           FROM insider_tx WHERE company_cnpj=$1 AND data_movimentacao IS NOT NULL
           ORDER BY data_movimentacao DESC, id DESC LIMIT 15`,
          [ticker.company_cnpj],
        )
      : Promise.resolve([]),
    one<{ ok: boolean }>("SELECT true AS ok FROM watchlist WHERE user_id='local' AND symbol=$1", [symbol]),
    q<Record<string, any>>(
      "SELECT id, kind, params, active, triggered, last_value::float8, last_message, last_triggered_at::text FROM alerts WHERE user_id='local' AND symbol=$1 ORDER BY id DESC",
      [symbol],
    ),
  ]);

  // histórico canônico: maior versão por dt_refer
  const byDate = new Map<string, Record<string, any>>();
  for (const r of historyRows) {
    const j = r.j;
    const prev = byDate.get(j.dt_refer);
    if (!prev || Number(j.versao) >= Number(prev.versao)) byDate.set(j.dt_refer, j);
  }
  const history = [...byDate.values()].sort((a, b) => String(a.dt_refer).localeCompare(String(b.dt_refer)));

  // cabeçalho: variações e faixa de 52 semanas
  const latest = quotes.length ? quotes[quotes.length - 1] : null;
  const prev = quotes.length > 1 ? quotes[quotes.length - 2] : null;
  const varDia = latest && prev && prev.close > 0 ? latest.close / prev.close - 1 : null;
  let var12m: number | null = null;
  let varYtd: number | null = null;
  let high52: number | null = null;
  let low52: number | null = null;
  if (latest) {
    const dt = new Date(`${latest.date}T00:00:00Z`);
    const cutoff12 = new Date(dt.getTime() - 365 * 86400000).toISOString().slice(0, 10);
    const base12 = [...quotes].reverse().find((x) => x.date <= cutoff12);
    if (base12 && base12.close_adj > 0) var12m = latest.close_adj / base12.close_adj - 1;
    const jan1 = `${latest.date.slice(0, 4)}-01-01`;
    const baseYtd = [...quotes].reverse().find((x) => x.date < jan1);
    if (baseYtd && baseYtd.close_adj > 0) varYtd = latest.close_adj / baseYtd.close_adj - 1;
    const win = quotes.filter((x) => x.date >= cutoff12);
    if (win.length) {
      high52 = Math.max(...win.map((x) => x.high));
      low52 = Math.min(...win.map((x) => x.low));
    }
  }

  return {
    ticker,
    header: {
      preco: latest?.close ?? null,
      data_preco: latest?.date ?? null,
      var_dia: varDia,
      var_12m: var12m,
      var_ytd: varYtd,
      volume: latest?.volume ?? null,
      volume_fin: latest?.volume_fin ?? null,
      high_52s: high52,
      low_52s: low52,
    },
    ind: indRow?.j ?? null,
    val: valRow?.j ?? null,
    quotes,
    actions,
    history,
    tech: techRow?.j ?? null,
    levels,
    volumeProfile: vprofile,
    flowDaily,
    flowMonthly,
    insiders,
    watchlisted: Boolean(watchRow?.ok),
    alerts,
  };
}

// ---------------------------------------------------------------------------
// Watchlist
// ---------------------------------------------------------------------------
export async function getWatchlistData() {
  const [items, alerts] = await Promise.all([
    q<Record<string, any>>(
      `SELECT w.symbol, w.added_at::text, t.name, c.name AS company_name,
              COALESCE(sm.sector, i.setor, 'Não classificado') AS setor,
              q.close::float8 AS close, q.date::text AS date,
              ((q.close / NULLIF(qp.close, 0)) - 1) * 100 AS change_pct,
              i.pl::float8 AS pl, i.pvp::float8 AS pvp, i.dy::float8 AS dy, i.roe::float8 AS roe,
              v.bazin_teto::float8 AS bazin_teto, v.graham_number::float8 AS graham_number
       FROM watchlist w
       JOIN tickers t ON t.symbol = w.symbol
       LEFT JOIN companies c ON c.cnpj = t.company_cnpj
       LEFT JOIN LATERAL (SELECT close, date FROM quotes WHERE symbol=w.symbol ORDER BY date DESC LIMIT 1) q ON true
       LEFT JOIN LATERAL (SELECT close FROM quotes WHERE symbol=w.symbol AND date < q.date ORDER BY date DESC LIMIT 1) qp ON true
       LEFT JOIN LATERAL (SELECT * FROM indicators_fundamentais WHERE symbol=w.symbol ORDER BY dt_refer DESC, versao DESC LIMIT 1) i ON true
       LEFT JOIN LATERAL (SELECT * FROM valuation WHERE symbol=w.symbol ORDER BY date DESC LIMIT 1) v ON true
       LEFT JOIN LATERAL (
         SELECT sector FROM sector_members s WHERE s.symbol = w.symbol
         ORDER BY (s.sector IN ('FIIs','ETFs')) ASC, s.sector LIMIT 1
       ) sm ON true
       WHERE w.user_id='local' ORDER BY w.added_at DESC`,
    ),
    q<Record<string, any>>(
      "SELECT id, symbol, kind, params, active, triggered, last_value::float8, last_message, created_at::text, last_triggered_at::text FROM alerts WHERE user_id='local' ORDER BY created_at DESC, id DESC",
    ),
  ]);
  return { items, alerts };
}

// ---------------------------------------------------------------------------
// Carteira
// ---------------------------------------------------------------------------
export type PortfolioPosition = {
  id: number;
  symbol: string;
  quantity: number;
  avg_price: number;
  opened_at: string | null;
  notes: string | null;
  preco_atual: number | null;
  data_preco: string | null;
  invested: number;
  current_value: number | null;
  pnl: number | null;
  pnl_pct: number | null;
  cdi_pct: number | null;
  ibov_pct: number | null;
  proventos: number | null;
};

export async function getPortfolioData() {
  const [posRows, trades, cdiRows, bovaRows, actions] = await Promise.all([
    q<Record<string, any>>(
      `SELECT p.id, p.symbol, p.quantity::float8, p.avg_price::float8, p.opened_at::text, p.notes,
              q.close::float8 AS preco_atual, q.date::text AS data_preco
       FROM portfolio_positions p
       LEFT JOIN LATERAL (SELECT close, date FROM quotes WHERE symbol=p.symbol ORDER BY date DESC LIMIT 1) q ON true
       WHERE p.user_id='local' ORDER BY p.symbol`,
    ),
    q<Record<string, any>>(
      `SELECT id, symbol, date::text, side, quantity::float8, price::float8, fees::float8
       FROM portfolio_trades WHERE user_id='local' ORDER BY date DESC, id DESC LIMIT 50`,
    ),
    q<{ date: string; value: number }>("SELECT date::text, value::float8 FROM macro_values WHERE code='cdi_diaria' ORDER BY date"),
    q<{ date: string; close: number }>("SELECT date::text, close::float8 FROM quotes WHERE symbol='BOVA11' ORDER BY date"),
    q<Record<string, any>>(
      `SELECT symbol, ex_date::text, value_per_share::float8 FROM corporate_actions WHERE value_per_share IS NOT NULL ORDER BY ex_date`,
    ),
  ]);

  // CDI acumulado entre datas (fração decimal)
  const cdiBetween = (start: string | null): number | null => {
    if (!start || cdiRows.length === 0) return null;
    // Se a entrada for anterior à série CDI carregada, o acumulado ficaria incompleto: reporta N/A.
    if (start < cdiRows[0].date) return null;
    let acc = 1;
    let used = 0;
    for (const r of cdiRows) {
      if (r.date >= start) {
        acc *= 1 + r.value / 100;
        used += 1;
      }
    }
    return used > 0 ? acc - 1 : null;
  };
  // IBOV via BOVA11 (ETF de Ibovespa): variação de preço entre a data de entrada e o último fechamento
  const bovaBetween = (start: string | null, end: string | null): number | null => {
    if (!start || !end || bovaRows.length === 0) return null;
    const base = [...bovaRows].reverse().find((x) => x.date <= start);
    const last = [...bovaRows].reverse().find((x) => x.date <= end);
    if (!base || !last || base.close <= 0) return null;
    return last.close / base.close - 1;
  };
  const latestDate = posRows.reduce<string | null>((acc, r) => (r.data_preco && (!acc || r.data_preco > acc) ? r.data_preco : acc), null);
  const bySymbolActions = new Map<string, { ex_date: string; value_per_share: number }[]>();
  for (const a of actions) {
    const arr = bySymbolActions.get(a.symbol) ?? [];
    arr.push({ ex_date: a.ex_date, value_per_share: a.value_per_share });
    bySymbolActions.set(a.symbol, arr);
  }

  const positions: PortfolioPosition[] = posRows.map((r) => {
    const qty = Number(r.quantity);
    const avg = Number(r.avg_price);
    const price = r.preco_atual === null ? null : Number(r.preco_atual);
    const invested = qty * avg;
    const current = price === null ? null : qty * price;
    const pnl = current === null ? null : current - invested;
    const pnlPct = pnl === null || invested <= 0 ? null : pnl / invested;
    const acts = bySymbolActions.get(r.symbol) ?? [];
    // proventos aproximados: posição atual × eventos com data-ex a partir da entrada
    const proventos = acts.length && r.opened_at
      ? acts.filter((a) => a.ex_date >= r.opened_at && a.ex_date <= (r.data_preco ?? "9999-12-31")).reduce((s, a) => s + a.value_per_share * qty, 0)
      : null;
    return {
      id: Number(r.id), symbol: r.symbol, quantity: qty, avg_price: avg, opened_at: r.opened_at, notes: r.notes,
      preco_atual: price, data_preco: r.data_preco, invested, current_value: current, pnl, pnl_pct: pnlPct,
      cdi_pct: cdiBetween(r.opened_at), ibov_pct: bovaBetween(r.opened_at, r.data_preco), proventos,
    };
  });
  const totalInvested = positions.reduce((s, p) => s + p.invested, 0);
  const totalCurrent = positions.reduce((s, p) => s + (p.current_value ?? 0), 0);
  const totalPnl = positions.some((p) => p.current_value !== null) ? totalCurrent - totalInvested : null;
  return {
    positions, trades,
    totals: { invested: totalInvested, current: totalCurrent, pnl: totalPnl, pnl_pct: totalPnl !== null && totalInvested > 0 ? totalPnl / totalInvested : null },
    hasEvents: actions.length > 0, latestDate,
    cdiRange: cdiRows.length ? { first: cdiRows[0].date, last: cdiRows[cdiRows.length - 1].date } : null,
  };
}

// ---------------------------------------------------------------------------
// Status / observabilidade
// ---------------------------------------------------------------------------
export async function getStatusData() {
  const [latestJobs, recentRuns, freshness, sources, tables] = await Promise.all([
    q<Record<string, any>>(
      `SELECT DISTINCT ON (job) job, started_at::text, finished_at::text, status, rows, error, meta
       FROM etl_runs ORDER BY job, started_at DESC`,
    ),
    q<Record<string, any>>(
      "SELECT id, job, started_at::text, finished_at::text, status, rows, error FROM etl_runs ORDER BY started_at DESC, id DESC LIMIT 25",
    ),
    one<Record<string, any>>(
      `SELECT (SELECT max(date)::text FROM quotes) AS ultima_cotacao,
              (SELECT max(date)::text FROM flow_daily) AS ultimo_fluxo,
              (SELECT max(date)::text FROM indicators_tech) AS ultima_tecnica,
              (SELECT max(date)::text FROM valuation) AS ultimo_valuation,
              (SELECT max(dt_refer)::text FROM fs_canonical) AS ultima_dfp,
              (SELECT max(dt_receb)::text FROM fs_canonical) AS ultimo_recebimento_dfp,
              (SELECT max(updated_at)::text FROM macro_snapshot) AS ultima_macro,
              (SELECT count(*)::int FROM quotes) AS total_cotacoes,
              (SELECT count(*)::int FROM indicators_fundamentais) AS total_indicadores,
              (SELECT count(*)::int FROM valuation) AS total_valuation,
              (SELECT count(*)::int FROM indicators_tech) AS total_tecnicos,
              (SELECT count(*)::int FROM tech_volume_profile) AS total_volume_profile,
              (SELECT count(*)::int FROM alerts) AS total_alertas`,
    ),
    q<Record<string, any>>(
      "SELECT source, count(*)::int AS arquivos, max(fetched_at)::text AS ultima_coleta, sum(bytes)::bigint AS bytes FROM source_files GROUP BY source ORDER BY source",
    ),
    q<Record<string, any>>("SELECT relname AS tabela, n_live_tup::bigint AS linhas FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 12"),
  ]);
  return { latestJobs, recentRuns, freshness, sources, tables };
}
