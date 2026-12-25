-- Bússola — schema inicial (Fase 0/1/2/3)
-- Convenções: dinheiro/quantidades em numeric; datas em date; horários em timestamptz.
-- Chaves naturais para upsert idempotente do ETL.

CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  email text,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO users (id, email) VALUES ('local', 'local@bussola.tailnet')
  ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS companies (
  cnpj text PRIMARY KEY,
  cd_cvm text,
  name text,
  nome_comercial text,
  setor_cvm text,
  tipo text,
  situacao text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_companies_setor ON companies (setor_cvm);

CREATE TABLE IF NOT EXISTS tickers (
  symbol text PRIMARY KEY,
  company_cnpj text REFERENCES companies (cnpj) ON UPDATE CASCADE ON DELETE SET NULL,
  name text,
  tipo text,
  especificacao text,
  isin text,
  ativo boolean NOT NULL DEFAULT true,
  first_date date,
  last_date date,
  fonte text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tickers_cnpj ON tickers (company_cnpj);
CREATE INDEX IF NOT EXISTS idx_tickers_name ON tickers (lower(name));

CREATE TABLE IF NOT EXISTS source_files (
  id bigserial PRIMARY KEY,
  source text NOT NULL,
  url text,
  sha256 text NOT NULL UNIQUE,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  bytes bigint,
  path text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS etl_runs (
  id bigserial PRIMARY KEY,
  job text NOT NULL,
  started_at timestamptz NOT NULL,
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running',
  rows integer NOT NULL DEFAULT 0,
  error text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_etl_runs_job_started ON etl_runs (job, started_at DESC);

CREATE TABLE IF NOT EXISTS quotes (
  symbol text NOT NULL,
  date date NOT NULL,
  open numeric(18,4),
  high numeric(18,4),
  low numeric(18,4),
  avg numeric(18,4),
  close numeric(18,4),
  close_adj numeric(18,4),
  volume bigint,
  volume_fin numeric(20,2),
  trades integer,
  bdi text,
  fonte text NOT NULL DEFAULT 'COTAHIST/B3',
  PRIMARY KEY (symbol, date)
);
CREATE INDEX IF NOT EXISTS idx_quotes_symbol_date_desc ON quotes (symbol, date DESC);
CREATE INDEX IF NOT EXISTS idx_quotes_date ON quotes (date);

CREATE TABLE IF NOT EXISTS corporate_actions (
  id bigserial PRIMARY KEY,
  symbol text NOT NULL,
  type text NOT NULL,
  ex_date date,
  payment_date date,
  value_per_share numeric(18,6),
  factor numeric(18,8),
  source text NOT NULL,
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_corporate_actions_symbol_ex ON corporate_actions (symbol, ex_date);

CREATE TABLE IF NOT EXISTS fs_raw (
  cnpj text NOT NULL,
  dt_refer date NOT NULL,
  versao integer NOT NULL,
  dt_receb date,
  grupo text,
  demonstracao text NOT NULL,
  cd_conta text NOT NULL,
  ds_conta text,
  vl numeric(24,4),
  escala text,
  ordem text,
  fonte text NOT NULL DEFAULT 'CVM DFP',
  PRIMARY KEY (cnpj, dt_refer, versao, demonstracao, cd_conta, ordem)
);
CREATE INDEX IF NOT EXISTS idx_fs_raw_cnpj_dtref ON fs_raw (cnpj, dt_refer);
CREATE INDEX IF NOT EXISTS idx_fs_raw_conta ON fs_raw (cnpj, dt_refer, versao, demonstracao, cd_conta);

CREATE TABLE IF NOT EXISTS shares (
  cnpj text NOT NULL,
  dt_refer date NOT NULL,
  versao integer NOT NULL,
  on_qty bigint,
  pn_qty bigint,
  total_qty bigint,
  tesouraria_qty bigint,
  fonte text,
  PRIMARY KEY (cnpj, dt_refer, versao)
);

CREATE TABLE IF NOT EXISTS fs_canonical (
  cnpj text NOT NULL,
  dt_refer date NOT NULL,
  versao integer NOT NULL,
  tipo_plano text NOT NULL DEFAULT 'geral',
  dt_receb date,
  receita numeric(24,2),
  custo numeric(24,2),
  lucro_bruto numeric(24,2),
  ebit numeric(24,2),
  da numeric(24,2),
  ebitda numeric(24,2),
  resultado_financeiro numeric(24,2),
  despesa_financeira numeric(24,2),
  ebt numeric(24,2),
  ir_csll numeric(24,2),
  lucro_liquido numeric(24,2),
  lucro_controlador numeric(24,2),
  ativo_total numeric(24,2),
  ativo_circ numeric(24,2),
  caixa numeric(24,2),
  contas_receber numeric(24,2),
  estoque numeric(24,2),
  imobilizado numeric(24,2),
  intangivel numeric(24,2),
  divida_cp numeric(24,2),
  divida_lp numeric(24,2),
  divida_bruta numeric(24,2),
  divida_liquida numeric(24,2),
  passivo_circ numeric(24,2),
  passivo_total numeric(24,2),
  pl numeric(24,2),
  pl_controlador numeric(24,2),
  reservas_lucro numeric(24,2),
  lucros_prejuizos numeric(24,2),
  vga numeric(24,2),
  acoes_total bigint,
  fco numeric(24,2),
  capex numeric(24,2),
  fcl numeric(24,2),
  dividendos_jcp_pago numeric(24,2),
  fonte text NOT NULL DEFAULT 'CVM DFP',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cnpj, dt_refer, versao)
);
CREATE INDEX IF NOT EXISTS idx_fs_canonical_dtref ON fs_canonical (dt_refer DESC);

CREATE TABLE IF NOT EXISTS indicators_fundamentais (
  symbol text NOT NULL,
  dt_refer date NOT NULL,
  versao integer NOT NULL,
  tipo_plano text,
  setor text,
  lpa numeric(18,6),
  vpa numeric(18,6),
  pl numeric(18,4),
  pvp numeric(18,4),
  dy numeric(18,6),
  payout numeric(18,6),
  roe numeric(18,6),
  roic numeric(18,6),
  roa numeric(18,6),
  margem_bruta numeric(18,6),
  margem_ebit numeric(18,6),
  margem_liquida numeric(18,6),
  ev_ebitda numeric(18,4),
  ev_ebit numeric(18,4),
  div_liquida_ebitda numeric(18,4),
  cobertura_juros numeric(18,4),
  liquidez_corrente numeric(18,4),
  f_score integer,
  m_score numeric(12,4),
  z_score numeric(12,4),
  accruals numeric(18,6),
  market_cap numeric(24,2),
  -- extensões de rastreabilidade / suporte a modelos
  receita numeric(24,2),
  lucro_liquido numeric(24,2),
  lucro_controlador numeric(24,2),
  ebit numeric(24,2),
  ebitda numeric(24,2),
  da numeric(24,2),
  fco numeric(24,2),
  capex numeric(24,2),
  fcl numeric(24,2),
  divida_bruta numeric(24,2),
  divida_liquida numeric(24,2),
  caixa numeric(24,2),
  patrimonio_liquido numeric(24,2),
  ativo_total numeric(24,2),
  acoes_total bigint,
  preco numeric(18,4),
  data_preco date,
  fonte_preco text,
  dividendos_jcp_pago numeric(24,2),
  dy_aproximado boolean NOT NULL DEFAULT false,
  payout_status text,
  motivos jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (symbol, dt_refer, versao)
);
CREATE INDEX IF NOT EXISTS idx_ind_fund_symbol ON indicators_fundamentais (symbol, dt_refer DESC);
CREATE INDEX IF NOT EXISTS idx_ind_fund_setor ON indicators_fundamentais (setor, dt_refer);

CREATE TABLE IF NOT EXISTS valuation (
  symbol text NOT NULL,
  date date NOT NULL,
  graham_number numeric(18,4),
  graham_revisado numeric(18,4),
  graham_premissas jsonb,
  bazin_teto numeric(18,4),
  bazin_premissas jsonb,
  rim_valor numeric(18,4),
  rim_premissas jsonb,
  dcf_base numeric(18,4),
  dcf_bear numeric(18,4),
  dcf_bull numeric(18,4),
  dcf_premissas jsonb,
  reverse_dcf jsonb,
  multiplos_setor jsonb,
  preco_ref numeric(18,4),
  graham_defensivos jsonb,
  bazin_flags jsonb,
  modelo_primario text,
  is_financeira boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (symbol, date)
);

CREATE TABLE IF NOT EXISTS indicators_tech (
  symbol text NOT NULL,
  date date NOT NULL,
  sma20 numeric(18,4),
  sma50 numeric(18,4),
  sma200 numeric(18,4),
  ema9 numeric(18,4),
  ema21 numeric(18,4),
  macd numeric(18,6),
  macd_signal numeric(18,6),
  macd_hist numeric(18,6),
  rsi14 numeric(12,4),
  stoch_k numeric(12,4),
  stoch_d numeric(12,4),
  adx14 numeric(12,4),
  di_plus numeric(12,4),
  di_minus numeric(12,4),
  atr14 numeric(18,4),
  bb_upper numeric(18,4),
  bb_lower numeric(18,4),
  bb_width numeric(18,6),
  obv numeric(24,2),
  ad_line numeric(24,2),
  chaikin numeric(24,2),
  mfi14 numeric(12,4),
  volume_rel numeric(18,4),
  volume_z numeric(12,4),
  amihud21 numeric(24,8),
  drawdown numeric(12,6),
  -- extensões §6.5
  cci20 numeric(12,4),
  willr14 numeric(12,4),
  roc12 numeric(12,4),
  keltner_upper numeric(18,4),
  keltner_lower numeric(18,4),
  keltner_width numeric(18,6),
  donchian_upper numeric(18,4),
  donchian_lower numeric(18,4),
  obv_slope numeric(24,4),
  vol_avg20 numeric(24,2),
  roll_spread numeric(18,6),
  dias_sem_negocio_63 integer,
  barras integer,
  tech_meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (symbol, date)
);
CREATE INDEX IF NOT EXISTS idx_ind_tech_symbol ON indicators_tech (symbol, date DESC);

CREATE TABLE IF NOT EXISTS tech_levels (
  symbol text NOT NULL,
  date date NOT NULL,
  kind text NOT NULL,
  price numeric(18,4) NOT NULL,
  strength integer NOT NULL DEFAULT 1,
  PRIMARY KEY (symbol, date, kind, price)
);

CREATE TABLE IF NOT EXISTS tech_volume_profile (
  symbol text NOT NULL,
  date date NOT NULL,
  bin_low numeric(18,4) NOT NULL,
  bin_high numeric(18,4) NOT NULL,
  volume numeric(24,2),
  is_poc boolean NOT NULL DEFAULT false,
  is_hvn boolean NOT NULL DEFAULT false,
  is_lvn boolean NOT NULL DEFAULT false,
  PRIMARY KEY (symbol, date, bin_low)
);

CREATE TABLE IF NOT EXISTS flow_daily (
  symbol text NOT NULL,
  date date NOT NULL,
  short_qty numeric(24,2),
  short_pct numeric(18,6),
  short_pct_basis text,
  loan_rate numeric(18,6),
  insider_buy numeric(24,2),
  insider_sell numeric(24,2),
  insider_net numeric(24,2),
  fonte text,
  PRIMARY KEY (symbol, date)
);
CREATE INDEX IF NOT EXISTS idx_flow_daily_symbol ON flow_daily (symbol, date DESC);

CREATE TABLE IF NOT EXISTS flow_monthly (
  symbol text NOT NULL,
  month date NOT NULL,
  insider_buy_qty numeric(24,2),
  insider_sell_qty numeric(24,2),
  insider_net_qty numeric(24,2),
  insider_buy_fin numeric(24,2),
  insider_sell_fin numeric(24,2),
  insider_net_fin numeric(24,2),
  short_qty numeric(24,2),
  short_pct numeric(18,6),
  short_pct_basis text,
  loan_rate numeric(18,6),
  PRIMARY KEY (symbol, month)
);

CREATE TABLE IF NOT EXISTS insider_tx (
  id bigserial PRIMARY KEY,
  company_cnpj text NOT NULL,
  dt_refer date,
  versao integer,
  tipo_empresa text,
  tipo_cargo text,
  tipo_movimentacao text,
  descricao_movimentacao text,
  tipo_operacao text,
  tipo_ativo text,
  caracteristica text,
  data_movimentacao date,
  quantidade numeric(24,2),
  preco_unitario numeric(24,6),
  volume numeric(24,2),
  fonte text NOT NULL DEFAULT 'CVM VLMO',
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_insider_tx_cnpj_data ON insider_tx (company_cnpj, data_movimentacao DESC);

CREATE TABLE IF NOT EXISTS macro_series (
  code text PRIMARY KEY,
  name text NOT NULL,
  unit text,
  source text
);

CREATE TABLE IF NOT EXISTS macro_values (
  code text NOT NULL REFERENCES macro_series (code) ON DELETE CASCADE,
  date date NOT NULL,
  value numeric(20,8),
  PRIMARY KEY (code, date)
);

CREATE TABLE IF NOT EXISTS macro_snapshot (
  code text PRIMARY KEY,
  label text,
  value numeric(20,8),
  unit text,
  date date,
  source text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tesouro_rates (
  date date NOT NULL,
  bond text NOT NULL,
  vencimento date,
  taxa_compra numeric(12,6),
  taxa_venda numeric(12,6),
  PRIMARY KEY (date, bond, vencimento)
);

CREATE TABLE IF NOT EXISTS sectors (
  name text PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS sector_members (
  symbol text NOT NULL,
  sector text NOT NULL,
  subsector text,
  segment text,
  PRIMARY KEY (symbol, sector)
);
CREATE INDEX IF NOT EXISTS idx_sector_members_sector ON sector_members (sector);

CREATE TABLE IF NOT EXISTS indices (
  symbol text PRIMARY KEY,
  name text
);

CREATE TABLE IF NOT EXISTS index_members (
  index_symbol text NOT NULL REFERENCES indices (symbol) ON DELETE CASCADE,
  symbol text NOT NULL,
  part numeric(12,6),
  theorical_qty numeric(24,2),
  date date NOT NULL,
  PRIMARY KEY (index_symbol, symbol, date)
);

CREATE TABLE IF NOT EXISTS watchlist (
  user_id text NOT NULL DEFAULT 'local' REFERENCES users (id) ON DELETE CASCADE,
  symbol text NOT NULL,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, symbol)
);

CREATE TABLE IF NOT EXISTS alerts (
  id bigserial PRIMARY KEY,
  user_id text NOT NULL DEFAULT 'local' REFERENCES users (id) ON DELETE CASCADE,
  symbol text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('preco_acima','preco_abaixo','preco_teto','dy_acima','provento_anunciado')),
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_triggered_at timestamptz,
  last_value numeric(20,6),
  last_message text,
  triggered boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS idx_alerts_user ON alerts (user_id, active);

CREATE TABLE IF NOT EXISTS portfolio_positions (
  id bigserial PRIMARY KEY,
  user_id text NOT NULL DEFAULT 'local' REFERENCES users (id) ON DELETE CASCADE,
  symbol text NOT NULL,
  quantity numeric(24,6) NOT NULL CHECK (quantity > 0),
  avg_price numeric(24,6) NOT NULL CHECK (avg_price >= 0),
  opened_at date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS portfolio_trades (
  id bigserial PRIMARY KEY,
  user_id text NOT NULL DEFAULT 'local' REFERENCES users (id) ON DELETE CASCADE,
  symbol text NOT NULL,
  date date NOT NULL,
  side text NOT NULL CHECK (side IN ('compra','venda')),
  quantity numeric(24,6) NOT NULL CHECK (quantity > 0),
  price numeric(24,6) NOT NULL CHECK (price >= 0),
  fees numeric(24,6) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_portfolio_trades_user ON portfolio_trades (user_id, date);

CREATE TABLE IF NOT EXISTS fii_monthly (
  symbol text NOT NULL,
  reference_month date NOT NULL,
  net_worth numeric(24,2),
  shareholders integer,
  quota_count numeric(24,2),
  rental_income numeric(24,2),
  vacancy numeric(12,6),
  dy_month numeric(12,6),
  portfolio_desc text,
  source text,
  raw jsonb,
  PRIMARY KEY (symbol, reference_month)
);
