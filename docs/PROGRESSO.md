# Progresso — Bússola

Registro por fase: entregue, comandos, decisões, evidências de aceite e pendências. Datas em 25/12/2026 (America/Sao_Paulo). Projeto executado em `/home/myoui/bussola` (fallback local sem Docker).

## Resumo executivo

| Fase | Situação | Evidência principal |
|---|---|---|
| 0 — Fundação | Entregue (fallback local; Docker bloqueado) | Postgres 16.2 em 127.0.0.1:5433; Next 15.5.31 em 127.0.0.1:3100; `/api/health` → `ok:true, db:up`; `etl ping` rc 0; 2 migrações; commits por fase. |
| 1 — Catálogo, cotações e ficha | Entregue | 401.569 cotações (2025–2026), 560 tickers com ≥250 pregões em 2025; PETR4 20/01/2025 = R$ 37,29 / R$ 518.630.773,00 / 32.827 negócios; `/ativo/PETR4` renderiza. |
| 2 — Fundamentos, proventos e valuation | Entregue | DFP 2016–2025 (`fs_raw` 1.285.745 linhas, `fs_canonical` 4.178); 299 ações com indicadores; Graham/Bazin/RIM/DCF; F-Score/Beneish/Altman; screener com presets e CSV; `/como-calculamos`. |
| 3 — Técnica, fluxo, RIM/DCF, alertas, carteira, comparador | Entregue | 893 ativos com técnica e 44.650 bins; BDI 2.967 pares símbolo-dia; VLMO 41.389 transações; 52 testes Python; alertas 3 disparam / 2 silenciam; CSV da carteira importado; comparador até 5. |
| 4 — Polimento e operação | Entregue parcialmente (FII mensal/ITR/backtest fora do escopo da v1) | `/status`, backup 27 MB + restauração testada com contagens idênticas, cron documentado, `./bussola` e `Makefile`, Playwright+axe sem violações críticas/sérias, 320 px sem overflow, 17 testes web. |

## Fase 0 — Fundação

**Entregue**
- Inventário em `docs/AMBIENTE.md` (antes de instalar): 6 vCPU, 11 GiB RAM (~6,2 GiB disponíveis), 168 GiB livres; Docker 29.10.2/Compose v5.8.1 sem permissão; portas 3000 e 5432 ocupadas por serviços existentes (Langfuse/Postgres alheios, não tocados); `/srv` não gravável; sem `pip`/`ensurepip`; sem servidor Postgres nos binários do sistema.
- Decisão: **sem Supabase**, **sem Docker** → fallback autorizado: PostgreSQL 16.2 via `pgserver` no venv em `data/pg` (127.0.0.1:5433) + Next.js em 127.0.0.1:3100. Usuário único `local` semeado. `docker-compose.yml` entregue (db/web/etl) e validado por `docker compose config`.
- Schema `db/migrations/0001_init.sql` (32 tabelas, chaves naturais, índices) + `0002_compute_extras.sql`.
- Estrutura de repo, `.env` 0600, `.env.example`, `.gitignore`, `docs/`, `services/etl` (pacote instalável), `apps/web`, `Makefile`, CLI `./bussola`, scripts.
- Tema escuro/claro, layout pt-BR responsivo, `/api/health`, `python -m bussola_etl ping`.

**Comandos**
```bash
./scripts/pg.sh start
./bussola etl migrate
./bussola etl ping
./scripts/web.sh start
curl -s http://127.0.0.1:3100/api/health
ss -ltnp | grep -E ':(3100|5433)\b'
```
**Aceite**
- `docker compose up -d` não executável neste usuário (registrado em `BLOQUEIOS.md` B-001); equivalente local `scripts/pg.sh start` + `scripts/web.sh start` saudável. `docker compose config` rc 0.
- `/api/health` → `{"ok":true,"db":"up",...}`; `etl ping` → `{"ok": true, "db": "up", ...}` rc 0; `ss` mostra apenas `127.0.0.1:3100` e `127.0.0.1:5433` do projeto; `git log` ≥ 4 commits (ver commits por fase).

## Fase 1 — Catálogo, cotações e ficha

**Entregue**
- `etl catalog`: FCA 2025/2026 (715/683 empresas, 530/511 tickers) + índice DFP 2016–2025; `companies`, `tickers`, `sectors`, `sector_members`; parser corrigido para “Ações Preferenciais” → `PN` e desativação de tickers sem cotação recente.
- `etl quotes`: COTAHIST A2025 (89.056.788 bytes, 250 pregões) e A2026 (105.151.274 bytes, 244 pregões até 23/12), BDI 02/12/14; 401.569 pares símbolo-dia; 1.406 tickers no catálogo, 1.010 ativos (368 ações/units, 368 FIIs, 274 ETFs; 333 ações/units com empresa no FCA, 299 com indicadores). 560 tickers com ≥250 pregões em 2025.
- Parser COTAHIST posicional (245 bytes) com fixture do enunciado; `FATCOT=1000` normaliza ÷1000; `close_adj` retroajustado por eventos corporativos quando existem (`calc/corporate.py`), sem eventos = bruto.
- Home com busca (debounce/combobox), cartão macro, altas/baixas; `/ativo/[ticker]` com cabeçalho, gráfico lightweight-charts (linha/candles, volume, 3m/1a/5a/máx, ajustado/bruto, marcadores), KPIs e abas.

**Aceite**
- `etl quotes` populou ≥500 tickers com ≥250 pregões em 2025 (560) e PETR4 em 20/01/2025 no banco: close 37,29, volume financeiro 518.630.773,00, 32.827 negócios, quantidade 13.912.800 (`test_cotahist.py` e `test_integration_db.py`).
- `/ativo/PETR4` HTTP 200; `/ativo/NAOEXISTE` 404; Playwright sem erros de console.

## Fase 2 — Fundamentos, proventos e valuation

**Entregue**
- `etl fundamentals`: 10 ZIPs de DFP (2016–2025); parsing consolidado (`_con`, `ORDEM_EXERC=ÚLTIMO`), normalização de escala MIL ×1.000, quarentena para |VL_CONTA| > 1e15; `fs_raw` 1.285.745 linhas; `shares` 2020–2025; `fs_canonical` 4.178 empresas-exercício (3.989 geral, 189 financeiras).
- Mapeamento por plano: geral (DRE `3.01/3.02/3.03/3.05/3.06/3.07/3.08/3.11/3.11.01`, BPA/BPP, DFC_MI, DVA) e financeira (PL por descrição — ITUB4 em `2.08`; `2.03` pode ser provisão; EV/EBITDA, margens, ROIC, dívida e DCF → N/A). Correções validadas: VALE3/ITUB4 com ações reportadas em milhares normalizadas ×1.000; regex de capex (“Imobilizado”/“Intangível” isolados, “Adições no Imobilizado”, “Aquisições de ativos imobilizados e intangíveis”) e de dividendos/JCP pagos (“Pagamento de…”, “Pgto de…”, “Dividendos/JCP Pagos…”).
- `indicators_fundamentais`: LPA, VPA, P/L, P/VP, DY (aproximado CVM marcado), payout, ROE, ROIC, ROA, margens, EV/EBITDA, EV/EBIT, dívida líquida/EBITDA, cobertura de juros, liquidez, F-Score, M-Score, Z-Score, accruals, market cap, `motivos`, `qualidade_detalhe`.
- `valuation`: Graham Number, Graham revisado (g 5/10/15 + Y NTN-B), Bazin (média DPA 5a ÷ 6% e opções 8/10/12/NTN-B+2, flags), RIM (CAPM, fade 10 anos, payout 3a), DCF FCFF 3 cenários, Reverse DCF, múltiplos vs setor (mediana/percentil, mín. 3), 7 critérios defensivos de Graham.
- Abas da ficha: KPIs com definição/fonte/mediana/percentil; Valuation com régua e simulador de g; Fundamentos com 10 anos, YoY, sparklines, qualidade; Proventos com DY/payout/cobertura/anos consecutivos, gráfico anual, conciliação (quando brapi). `/screener` com filtros e CSV; `/como-calculamos`.
- `etl compute --skip-tech` para iterações rápidas.

**Aceite**
- PETR4 2025 (DFP v1 recebida em 05/03/2026): LPA R$ 8,54; VPA R$ 32,26; P/L 4,80×; P/VP 1,27×; ROE 28,18%; DY 8,59% (aproximado CVM); Graham Number R$ 78,75 = √(22,5 × 8,54 × 32,26) — teste de integração recalcula a partir de `fs_canonical` e compara com `valuation` (tolerância 0,01).
- BBAS3 (financeira): `ev_ebitda`, `ev_ebit`, `margem_líquida`, `roic`, `dcf_*`, `f_score`, `z_score` = NULL com motivo “não se aplica a financeiras”; RIM = R$ 34,28; `modelo_primario = RIM`; nenhum erro no cálculo ou na UI.
- Mediana/percentil só com ≥3 empresas: testado em `mediana_percentil` e no banco (Petróleo e Gás: P/L mediana 5,42×, n=5, PETR4 percentil 30).
- `pytest` 45 unitários verdes na fase; `vitest` 17 verdes.

## Fase 3 — Técnica, fluxo, RIM/DCF, alertas, carteira e comparador

**Entregue**
- `calc/technical.py`: SMA 20/50/200, EMA 9/21 (seed SMA), MACD(12,26,9), RSI 14 Wilder, Estocástico(14,3,3), CCI 20, Williams %R 14, ROC 12, ATR 14 Wilder, Bollinger(20,2σ), Keltner(20,1,5×ATR), ADX 14 + DI±, Donchian 20, OBV (+inclinação 20d), A/D, Chaikin(3,10), MFI 14, volume relativo, z-score de volume, Amihud 21, drawdown, Roll spread 21d, dias sem negócio em 63 sessões; volume profile 50 bins (POC/VAH/VAL/HVN/LVN); pivôs de 5 barras agrupados em ±0,75% (até 5 suportes e 5 resistências); regime (tendência/força/volatilidade) e leituras neutras. `compute` gravou 893 ativos e 44.650 bins.
- Aba Técnica: candles + overlays selecionáveis (SMA 20/50/200, EMA 9/21, Bollinger; VWAP omitido por não haver intraday), 5 painéis (RSI, MACD, estocástico, ADX, volume + média 20), regime, leituras, níveis, volume profile, resumo do snapshot.
- Valuation ganhou RIM (primário para bancos), DCF FCFF em 3 cenários, Reverse DCF por bisseção (g perpétuo e Δmargem), múltiplos setoriais e régua de faixa.
- Fluxo: cliente BDI `BTBLendingOpenPosition` (paginação size 1000; exclui `Type=Total`); 2.967 pares símbolo-dia em 5 pregões (608 ativos). Job VLMO (2025+2026): 41.389 transações com data, 16.253 pares símbolo-dia, `flow_monthly` para 381 símbolos. Aba Fluxo com short interest (% das ações emitidas, free float indisponível), gráfico, insiders (barras + tabela), MFI/OBV/A-D/Chaikin/volume z/Amihud/dias sem negócio/Roll spread, e explicação do que não é público.
- Watchlist/alertas: CRUD de watchlist e alertas (5 tipos); regras puras em `calc/alerts.py`; avaliação no `compute`.
- Carteira: posições manuais, importação CSV tudo-ou-nada (exemplo em `docs/exemplos/carteira.csv` e `/exemplos/carteira.csv`), livro de negócios, marcação a mercado, CDI (SGS 12, ~3 anos), IBOV via BOVA11 (proxy), proventos só com eventos brapi. Comparador de até 5 ativos com melhor/pior rotulados.

**Aceite**
- Testes-ouro técnicos: RSI Wilder contra recursão manual (`test_rsi_wilder_serie_conhecida`), RSI 100/0/50 em tendências/constante; SMA/EMA/MACD/ATR conferidos manualmente em série sintética; `test_compute_technical_estrutura_e_regime` com 260 barras; volume profile e pivôs. TA-Lib não estava disponível e não foi usada; a conferência manual cobre as mesmas convenções (Wilder/seed SMA).
- `etl bdi` populou short interest (ex.: PETR4 22/12/2026: 724.766.624 ações em aluguel = 5,62% das ações emitidas); VLMO populou insiders (ex.: PETR4 fluxo mensal negativo em maio–jul/2026).
- Carteira importou o CSV de exemplo: 4 linhas processadas, 0 novas, 4 atualizadas em reimportação; CDI e IBOV calculados (ex.: BOVA11 01/10/2026→23/12/2026: +24,77% vs CDI +21,83%; referência IBOV via BOVA11 −10,69% no mesmo intervalo). Dados de teste removidos ao final (`TRUNCATE alerts, portfolio_positions, portfolio_trades, watchlist`).
- Alertas: PETR4 com 5 alertas de teste → `preco_acima 40` disparou (41,04 ≥ 40), `preco_abaixo 30` silenciou, `preco_teto` disparou (41,04 ≤ 131,40), `dy_acima 8` disparou (8,59% ≥ 8), `provento_anunciado` silenciou (sem eventos brapi). Testes unitários cobrem disparo/silêncio e parâmetros inválidos.
- `ss` confirma somente 127.0.0.1:3100 e 127.0.0.1:5433 do projeto; `pytest` 52 verdes.

## Fase 4 — Polimento e operação

**Entregue**
- `/status` (frescor por camada, última execução por job, histórico, `source_files`, volumes, backups), `/api/health`.
- Mediana/percentil setoriais completos no valuation/KPIs; `multiplos_setor` em todos os 299 ativos.
- Backup `scripts/backup.sh` (pg_dump -Fc, checksum, retenção 14 dias) e `scripts/restore_test.sh`; testes reais: dump de 27 MB restaurado em `bussola_restore_test` com contagens idênticas (quotes 401.569; indicators_fundamentais 299; valuation 299; indicators_tech 893; fs_canonical 4.178; fs_raw 1.285.745; flow_daily 19.220). O primeiro teste foi rodado com 6 alertas de teste (restaurado=6); após a limpeza dos dados de teste, novo backup + restauração confirmaram alerts 0. Dois backups em `data/backups/` (013243 e 013919).
- `scripts/cron.bussola` documentado (não instalado); `./bussola` CLI e `Makefile`; `docker-compose.yml` + Dockerfiles validados por `docker compose config`.
- `/como-calculamos` completo (fórmulas, premissas, adaptações, limitações, changelog v1.0.0).
- E2E Playwright + axe: 10 rotas sem erros de console; axe sem violações críticas/sérias em home, ficha (visão/documentos), screener, comparar, carteira, watchlist, metodologia e status; tema claro/escuro; mobile 390 px e 320 px sem overflow.
- Interações testadas: busca “PETR” → resultados → navegação; screener 299→122 (P/L≤10)→61 (+DY≥6%)→36 (preset Value), CSV com 36 linhas + BOM; comparador adiciona/remove ticker e exibe 14 tags “melhor”/13 “pior”; watchlist cria alerta via UI e pausa; carteira importa CSV via UI; toast e refresh.
- Tesouro Direto: taxas NTN-B (taxa de venda, 10a e longa) e séries usadas como Rf/Y. FIIs/ETFs: preço, gráfico, técnica e fluxo disponíveis; fundamentos/valuation/proventos CVM = N/A com motivo.
- **Não entregue nesta v1 (registrado como pendência, não como bloqueio)**: informes mensais de FII (`fii_monthly` criada, vazia), ITR/TTM trimestral, Focus/BCB, taxa de aluguel (`BTBLoanBalance`), VWAP intradiário, backtest de screener, TradeInformationConsolidated. Os estados na UI são vazios honestos e documentados.

**Aceite**
- Backup e restauração executados e registrados acima; cron documentado em `scripts/cron.bussola` e README (não instalado).
- `axe` 0 violações críticas/sérias nas rotas principais; 320 px ok; `pytest` 52 verdes; `vitest` 17 verdes; `npm run build` ok; `PROGRESSO` atualizado.

## Decisões e desvios registrados

1. Docker inacessível sem senha → fallback PostgreSQL 16.2 local + Next.js local; compose pronto, não executado. **Sem Supabase**.
2. `/srv` não gravável → projeto em `/home/myoui/bussola`.
3. Portas 3000 e 5432 ocupadas → 3100 e 5433; nenhum serviço existente foi alterado.
4. `make` ausente → CLI `./bussola` equivalente; Makefile entregue.
5. `python3-venv` sem ensurepip → `venv --without-pip` + `get-pip.py`; `pgserver` fornece o Postgres do fallback.
6. Next 15.5.7 marcado como vulnerável pelo npm → fixado **15.5.31** (última 15.5.x).
7. `tailscale serve` não alterado (Langfuse já ocupa 443/3031/9090); acesso por túnel SSH.
8. Sem `BRAPI_TOKEN` → não se usa brapi (nem os 4 tickers gratuitos de 3 meses) para DY/eventos; DY aproximado pela DFC; conciliação/marcadores/eventos ausentes são explicitamente “indisponível”.
9. Sem eventos por ação, `close_adj = close` (série bruta), embora o toggle “Ajustado” exista e a UI explique; com eventos, retroajuste por `1/(1 + provento/close_anterior)` normalizado ao último fechamento.
10. Setor de FIIs/ETFs: “FIIs”/“ETFs” para organização; mediana setorial só para ações com ≥3 empresas.

## Pendências / próximos passos sugeridos

- Coletar ITR e implementar TTM/trimestral (schema e UI já têm o estado vazio).
- `BTBLoanBalance` para taxa de aluguel; `FRE` para free float e short interest sobre free float.
- FIIs: informes mensais CVM (rendimentos, vacância, carteira) na aba própria; hoje FII tem preço/técnica/fluxo e fundamentos N/A.
- Focus/BCB (medianas anuais) na página macro; `TradeInformationConsolidated` para validação diária.
- Backtest de screener com aviso de custos (opcional).
- Instalar cron e `tailscale serve` como administrador, se desejado.
