-- Extensões da Fase 3: detalhes de qualidade contábil e rastreabilidade de alertas
ALTER TABLE indicators_fundamentais
  ADD COLUMN IF NOT EXISTS qualidade_detalhe jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_corporate_actions_symbol_type ON corporate_actions (symbol, type, ex_date DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_symbol ON alerts (symbol, active);
