# Bússola — metodologia v1.0.0

Espelho técnico da página `/como-calculamos`. Aplica-se a todos os snapshots gerados por `python -m bussola_etl compute`.

## 1. Fontes e rastreabilidade

- **B3 COTAHIST anual** (arquivo de 245 bytes, latin-1): preços e volumes; `close_adj` retroajustado por eventos quando existem (brapi).
- **CVM DFP** (dados abertos, consolidado, `ORDEM_EXERC = ÚLTIMO`): DRE, BPA, BPP, DFC_MI e DVA, além de `composicao_capital`. `DT_RECEB` e `VERSAO` são guardados em `fs_canonical` e exibidos na UI.
- **CVM FCA**: setor (`Setor_Atividade`) e tickers por CNPJ (`Codigo_Negociacao`).
- **BCB SGS**: 11 (Selic diária), 12 (CDI diário), 433 (IPCA mensal), 1 (PTAX venda). `ultimos` é limitado a 20 valores pela API; para CDI/Selic histórico usamos o endpoint por intervalo de datas (~3 anos).
- **Tesouro Transparente** (CKAN, CSV `precotaxatesourodireto.csv`, licença ODbL): NTN-B Principal (Tesouro IPCA+). `ntnb_longa` = maior vencimento; `ntnb_10a` = vencimento mais próximo de +10 anos; taxa = coluna de venda.
- **B3 BDI** `BTBLendingOpenPosition`: posições em aberto de aluguel (janela pública de 21 dias).
- **CVM VLMO** `vlmo_cia_aberta_con_AAAA.csv`: negociações de administradores/controladores; usada a maior versão por (CNPJ, data de referência).
- **B3 indexProxy/indexCall/GetPortfolioDay**: carteiras de IBOV, IBXX, SMLL, IDIV, IFIX e IFIL; usadas apenas para proxy de variação.
- **brapi.dev** (opcional, `BRAPI_TOKEN`): eventos `cashDividends` por data-ex/pagamento. Sem token o job não consulta e a UI marca “detalhe por evento indisponível”.

Cada job registra `etl_runs` (job, início, fim, status, linhas, erro, meta) e cada arquivo é salvo em `data/raw/<fonte>/<AAAA-MM-DD>/` com SHA-256 em `source_files`. Escritas são upserts por chave natural; jobs não truncam tabelas de origem.

## 2. Fundamentos canônicos

- Só consolidado (`GRUPO_DFP = DF Consolidado`, arquivos `*_con_*`), `ORDEM_EXERC = ÚLTIMO`.
- `VL_CONTA` em milhares (`ESCALA_MOEDA = MIL`) é multiplicado por 1.000; valores com `|VL_CONTA| > 1e15` vão para `data/quarentena/cvm_dfp/` e são ignorados.
- **Planos**: `geral` (receita `3.01`, custo `3.02`, lucro bruto `3.03`, EBIT `3.05`, resultado financeiro `3.06`, despesa financeira linhas `3.06.02` “Despesas Financeiras”, EBT `3.07`, IR/CSLL `3.08`, lucro `3.11`, controlador `3.11.01`) e `financeira` (receitas/despesas de intermediação em `3.01`/`3.02`; EBT `3.05`, IR `3.06`, lucro `3.11`; PL localizado por descrição “Patrimônio Líquido Consolidado” — ITUB4 usa `2.08`, e `2.03` pode ser provisão).
- `LPA = lucro_controlador ÷ ações totais (total − tesouraria)`; `VPA = (PL − participação de não controladores) ÷ ações totais`.
- **Normalização de ações**: se `VPA` ou `|LPA|` calculados com a quantidade reportada excederem R$ 5.000 ou R$ 500 por ação, assume-se que a composição veio em milhares e multiplica-se por 1.000 (ex.: VALE3, ITUB4). O flag fica em `_acoes_escala` no construtor canônico.
- `EBITDA = EBIT + D&A` (apenas `geral`). D&A = soma de linhas com `DS_CONTA` contendo “Depreciação” na DFC_MI; fallback DVA.
- `Dívida bruta = 2.01.04 + 2.02.01 + debêntures fora desses grupos`; caixa = linhas “Caixa e Equivalentes” no BPA; `dívida líquida = dívida bruta − caixa`.
- `FCO = DFC_MI 6.01`; `Capex = |linhas (Aquisição|Adições|Compra).*Imobilizado/Intangível, ou “Imobilizado”/“Intangível” isolados, na DFC_MI (6.02)|`; `FCL = FCO − |Capex|`.
- `Dividendos + JCP pagos` = linhas de pagamento (seção 6.03 da DFC_MI) contendo dividendos/JCP, excluindo recebimentos, aquisições, recompra e tesouraria; soma em módulo.
- **TTM/ITR**: não implementado na v1. Usa-se o último exercício anual; a aba trimestral fica vazia com explicação.

## 3. Indicadores fundamentalistas

| Indicador | Fórmula | N/A quando |
|---|---|---|
| P/L | market cap ÷ lucro atribuível ao controlador | lucro ≤ 0 ou dados ausentes |
| P/VP | market cap ÷ PL atribuível ao controlador | PL ≤ 0 ou ausente |
| DY 12m | Σ eventos por ação com data-ex em 12m ÷ preço **ou** (dividendos+JCP pagos ÷ ações) ÷ preço (aproximado) | sem eventos confiáveis e sem DFC/preço |
| Payout | (dividendos + JCP pagos) ÷ lucro líquido | lucro ≤ 0 (`payout_status = prejuizo`) ou sem linha de pagamento |
| ROE | lucro líquido ÷ PL médio ((PL_t + PL_t−1) ÷ 2; se faltar t−1, PL_t) | PL médio ≤ 0/ausente |
| ROA | lucro líquido ÷ ativo médio | ativo ausente/≤ 0 |
| ROIC | EBIT × (1 − t_ef) ÷ (dívida bruta + PL − caixa); `t_ef = |IR+CSLL| ÷ EBT` limitada a 0–50%; EBT ≤ 0 ⇒ 34% | financeiras; capital investido ≤ 0 |
| Margens bruta/EBIT/líquida | lucro bruto / EBIT / lucro líquido ÷ receita | financeiras; receita ≤ 0 |
| EV/EBITDA, EV/EBIT | (market cap + dívida líquida) ÷ EBITDA ou EBIT | financeiras; múltiplo ≤ 0 |
| Dívida líquida/EBITDA | dívida líquida ÷ EBITDA | financeiras; EBITDA ≤ 0 |
| Cobertura de juros | EBIT ÷ despesa financeira | financeiras; despesa ≤ 0 |
| Liquidez corrente | ativo circulante ÷ passivo circulante | financeiras; passivo ≤ 0 |

- **Market cap** = último fechamento COTAHIST × ações totais líquidas de tesouraria.
- **Setor**: `Setor_Atividade` do FCA. Mediana e percentil exigem **≥ 3 empresas** com valor válido no setor; percentil = `(n_menores + 0,5·n_iguais) ÷ n × 100`. Sem setor classificado, não exibe estatística.
- **DY aproximado**: `true` sempre que não há eventos por ação confiáveis (brapi). A UI marca “aproximado (CVM, sem eventos por ação)” e o rodapé explica.

## 4. Qualidade

- **Piotroski F-Score** (não financeiras, exige t e t−1 e todos os insumos; senão N/A): ROA > 0; FCO > 0; ΔROA > 0; FCO/Ativo > ROA; Δ(dívida LP/Ativo) < 0; Δ liquidez corrente > 0; ações_t ≤ 1,01 × ações_t−1; Δ margem bruta > 0; Δ giro do ativo > 0.
- **Beneish M-Score** (não financeiras, 2 anos): `M = −4,84 + 0,920·DSRI + 0,528·GMI + 0,404·AQI + 0,892·SGI + 0,115·DEPI − 0,172·SGAI + 4,679·TATA − 0,327·LVGI`. DSRI = (contas a receber/receita)_t ÷ _t−1; GMI = MB_t−1 ÷ MB_t; AQI = [1 − (AC+Imobilizado)/Ativo]_t−1 ÷ _t; SGI = receita_t ÷ receita_t−1; DEPI = (D&A/Ativo)_t−1 ÷ _t; SGAI = (VGA/receita)_t ÷ _t−1; TATA = (lucro líquido − FCO) ÷ ativo_t; LVGI = [(passivo total − PL)/Ativo]_t ÷ _t−1. Flag suspeito se M > −1,78; referência conservadora −2,22.
- **Accruals** = (lucro líquido − FCO) ÷ ativo total médio; alerta se > 10%.
- **Altman Z** (não financeiras): `Z = 1,2·X1 + 1,4·X2 + 3,3·X3 + 0,6·X4 + 1,0·X5`; X1 = CG/Ativo; X2 = (reservas de lucro + lucros/prejuízos acumulados)/Ativo; X3 = EBIT/Ativo; X4 = market cap/Passivo total; X5 = Receita/Ativo. Zonas: > 2,99 segura; 1,81–2,99 cinza; < 1,81 alerta.

## 5. Valuation

- **Graham Number** = `√(22,5 × LPA × VPA)` se LPA > 0 e VPA > 0; senão N/A.
- **Graham revisado** = `LPA × (8,5 + 2g) × 4,4 ÷ Y`; g padrão 10% a.a. (0–15%), Y = NTN-B longa real (% a.a.; fallback 6,5% rotulado). Cenários g = 5/10/15% em `graham_premissas.cenarios_g`; simulador local na UI.
- **Bazin** = `média(DPA dos últimos 5 exercícios) ÷ yield_alvo`; DPA = (dividendos + JCP pagos) ÷ ações. Yield padrão 6% (0,06); opções 8/10/12% e NTN-B ~10a + 2 p.p. Flags: payout > 100%; lucro negativo; FCL < dividendos+JCP pagos; dividendo atípico (último DPA > média dos anos anteriores + 2σ); menos de 5 anos de dados.
- **RIM** = `B0 + Σ_{t=1..10} (ROE_t − Ke)·B_{t−1}/(1+Ke)^t`; B0 = VPA; ROE0 = média ROE 5a (cap 5–50%); fade linear até Ke; `B_t = B_{t−1}·(1 + ROE_t·(1 − payout_ref))`; payout_ref = média dos payouts dos últimos 3 anos (cap 0–100%; fallback payout corrente). Após t=10, ROE=Ke ⇒ sem valor terminal. `Ke = Rf + β·ERP_BR`; Rf real = NTN-B ~10a (Tesouro; fallback 6,5%), β = 1,0, ERP_BR = 7,3% a.a. (constante documentada).
- **DCF FCFF** (não financeiras): `FCFF = EBIT·(1−t) + D&A − ΔCG − Capex`; 5 anos explícitos; g base = CAGR receita 5a limitado a −10%..+15% (0% sem histórico); margem EBIT, D&A/receita, capex/receita e ΔCG/receita do último exercício; g perpétuo = 3,5% a.a. nominal; `WACC = E/(D+E)·Ke + D/(D+E)·Kd·(1−t)`; E = market cap, D = dívida bruta; Kd = despesa financeira ÷ dívida bruta (cap 6–20%); Ke = Rf + β·ERP_BR. Cenários: conservador (−2 p.p. crescimento, −2 p.p. margem, +1 p.p. WACC), base, otimista (+2/+2/−1 p.p.). Valor por ação = (EV − dívida líquida) ÷ ações. Inputs críticos ausentes ⇒ N/A.
- **Reverse DCF**: bisseção (80 iterações) sobre g perpétuo em [−10%, min(30%, WACC−1 p.p.)] para igualar o valor ao preço; se não houver raiz, `fora_de_faixa`. Também resolve a variação de margem EBIT necessária em [−20, +30] p.p. mantendo g = 3,5%. Reporta g nominal e aproximação real `(1+g)/(1+3,5%)−1`.
- **Múltiplos vs setor**: P/L, EV/EBITDA, P/VP, P/FCL com mediana/percentil (mín. 3 empresas) em `valuation.multiplos_setor`.
- **Defensivos de Graham (7 testes)**: porte (receita ≥ R$ 1 bi, limiar metodológico); liquidez corrente ≥ 2; dívida LP < capital de giro líquido; lucro > 0 em 10 anos (série completa); LPA atual > LPA 3 anos atrás ou crescimento ≥ 33% em 10 anos; P/L ≤ 15 (proxy corrente); P/VP ≤ 1,5 ou P/L × P/VP ≤ 22,5.

## 6. Técnica e fluxo

Resumo das convenções (detalhamento completo em `/como-calculamos` e no docstring de `bussola_etl/calc/technical.py`):

- Preços ajustados (`close_adj`; OHLC ajustado na proporção) e volume bruto; mínimo de 60 barras; SMA200 exige 200.
- RSI/ATR/ADX com RMA de Wilder (seed = média simples); EMA com seed = SMA; MACD(12,26,9); Estocástico(14,3,3); CCI 20; Williams %R 14; ROC 12; Bollinger(20,2σ) e Keltner(20,1,5×ATR); Donchian 20; OBV; A/D; Chaikin(3,10); MFI 14; volume relativo e z-score (20); Amihud 21; drawdown; Roll spread 21d; dias sem negócio em 63 sessões.
- Volume profile: 50 bins no último ano, preço típico (H+L+C)/3; POC, VAH/VAL (70%), HVN/LVN.
- Pivôs de 5 barras agrupados em ±0,75%; até 5 suportes e 5 resistências; força = toques.
- Regime: tendência por preço vs SMA200 e inclinação da SMA50 (regressão de 20 dias); força por ADX; volatilidade por ATR/close. VWAP omitido (sem intraday).
- Fluxo: short interest = posição em aluguel ÷ ações emitidas líquidas de tesouraria (free float indisponível, rotulado); VLMO agrega compras/vendas à vista/termo por CNPJ/dia/mês; taxa de aluguel (BTBLoanBalance) não coletada; sem book/tape/fluxo estrangeiro por ativo.

## 7. Carteira, alertas e limites

- Carteira: posições manuais; rentabilidade simples = (valor atual − custo) ÷ custo; CDI = SGS 12 acumulado entre a entrada e o último fechamento (N/A se a entrada for anterior à série); IBOV = variação do BOVA11 no mesmo intervalo (proxy); proventos por posição somente com eventos por ação (senão N/A).
- Alertas: `preco_acima`, `preco_abaixo`, `preco_teto`, `dy_acima`, `provento_anunciado`; avaliados no `compute`; pausados não são avaliados.
- Limitações: sem ITR/TTM, sem free float, sem intraday/VWAP, sem taxa de aluguel, sem Focus, sem nível oficial de índice, sem informes mensais de FII na v1, DY aproximado sem token brapi.
