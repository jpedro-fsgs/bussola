# Bússola — análise de investimentos com dados públicos

Web app self-hosted de análise de ações, FIIs e ETFs da B3 no estilo Investidor10, com foco em **rastreabilidade**, **valuation em faixa** e **análise descritiva** (sem sinal de compra/venda e sem “preço justo” único). Todos os números vêm de fontes públicas oficiais — CVM (DFP/FCA/VLMO), B3 (COTAHIST/BDI/carteiras), BCB (SGS) e Tesouro Transparente — e carregam fonte, data-base e versão. Quando o dado não existe, a UI mostra `N/A` com motivo; nunca zero ou placeholder.

> **Ferramenta de estudo; não é recomendação de investimento. Dados podem conter atrasos e erros de terceiros.**

## Acesso rápido (estado atual desta VPS)

- App: **http://127.0.0.1:3100** (loopback). Health: `curl -s http://127.0.0.1:3100/api/health`
- Postgres do projeto: `postgresql://bussola@127.0.0.1:5433/bussola` (cluster local em `data/pg`)
- Acesso remoto sem expor porta: `ssh -L 3100:127.0.0.1:3100 myoui@contabovm` e abra `http://127.0.0.1:3100` na sua máquina.
- Exposição opcional pela tailnet (não aplicada nesta VPS porque já há serviços do Langfuse publicados em 443 e não temos permissão garantida):
  `tailscale serve --bg --https=8443 http://127.0.0.1:3100` (ou outro host/porta livre da tailnet). **Nunca** use `0.0.0.0`/`::`.
- Nesta VPS o Docker exige senha (`sudo` indisponível) e `make` não está instalado; por isso foi usado o fallback autorizado pelo enunciado: PostgreSQL 16.2 local (binários do pacote `pgserver` no venv do ETL) e CLI `./bussola`. O `Makefile` e o `docker-compose.yml` estão prontos para ambientes com Docker/make. Detalhes em [`docs/BLOQUEIOS.md`](docs/BLOQUEIOS.md) e [`docs/AMBIENTE.md`](docs/AMBIENTE.md).

## Comandos do dia a dia

```bash
cd /home/myoui/bussola

./bussola status                 # /api/health + portas 3100/5433
./bussola etl ping               # testa conexão com o Postgres
./bussola etl migrate            # aplica migrações SQL pendentes
./bussola etl catalog            # FCA + índice DFP (empresas, tickers, setores)
./bussola etl quotes             # COTAHIST dos anos recentes → tickers/quotes
./bussola etl macro              # BCB SGS + Tesouro Transparente → macro
./bussola etl fundamentals       # DFP (10 anos) → fs_raw, shares, fs_canonical
./bussola etl bdi                # B3 BDI → flow_daily (aluguel)
./bussola etl vlmo               # CVM VLMO → insider_tx, flow_daily, flow_monthly
./bussola etl indices            # carteiras IBOV/IBrX/SMLL/IDIV/IFIX/IFIL + proxy
./bussola etl brapi              # opcional: eventos de proventos (requer BRAPI_TOKEN)
./bussola etl compute            # indicadores, valuation, técnica, volume profile, alertas
./bussola etl compute --skip-tech   # recalcula só fundamentos/valuation (mais rápido)
./bussola etl fundamentals --canonical-only   # reconstrói fs_canonical sem rebaixar DFP
./bussola etl daily              # sequência diária completa (catalog→quotes→macro→…→compute)

./bussola test                   # pytest (ETL, 52 testes) + vitest (web, 17 testes)
./bussola smoke                  # Playwright + axe contra http://127.0.0.1:3100 (web no ar)
./bussola backup                 # pg_dump -Fc em data/backups (retenção 14 dias)
./bussola restore-test           # restaura o último backup em banco temporário e compara contagens
./bussola logs                   # acompanha data/logs/web.log
./bussola down                   # para web e Postgres locais (não toca em outros serviços)
./bussola up                     # sobe Postgres, migra, builda se preciso e inicia o web
./bussola build && ./bussola restart   # após mudanças no frontend
```

Onde `make` estiver instalado, os alvos equivalentes são `make up`, `make down`, `make logs`, `make etl JOB=compute`, `make etl-compute`, `make daily`, `make test`, `make test-e2e`, `make backup`, `make restore-test`, `make docker-up`.

### Docker Compose (quando Docker estiver acessível)

`docker-compose.yml` sobe `db` (`postgres:16-alpine`), `web` (Next.js de produção) e `etl` (não contínuo; `restart: "no"`), com portas publicadas apenas em loopback:

```bash
cp .env.example .env && chmod 600 .env
docker compose up -d --build
curl -s http://127.0.0.1:3100/api/health
docker compose run --rm etl python -m bussola_etl ping
docker compose run --rm etl python -m bussola_etl migrate
docker compose run --rm etl python -m bussola_etl catalog
# ... demais jobs na ordem acima; ou:
docker compose run --rm etl python -m bussola_etl daily
```

O compose foi validado com `docker compose config` (portas `127.0.0.1`, healthchecks, limites de memória: db 512 MB, web 768 MB, etl 1 GB), mas **não foi executado** nesta VPS por falta de permissão no socket do Docker.

## Subir do zero (fallback local, sem Docker)

Requisitos: Python 3.12, Node 22/npm, `git`, `curl`, `unzip`, `ss`. Nesta VPS o Python do sistema não tem `pip`/`ensurepip` e não há `postgres`/`initdb` instalados; o projeto resolve com `venv --without-pip` + `get-pip.py` e com os binários do pacote `pgserver`.

```bash
cd /home/myoui/bussola
cp .env.example .env && chmod 600 .env
# 1) venv do ETL + dependências (inclui pgserver para o Postgres local)
python3 -m venv --without-pip services/etl/.venv
curl -fsSL https://bootstrap.pypa.io/get-pip.py -o /tmp/get-pip.py
services/etl/.venv/bin/python /tmp/get-pip.py -q
services/etl/.venv/bin/pip install -e services/etl 'pgserver==0.1.4' pytest
# 2) banco local em data/pg (127.0.0.1:5433) e schema
./scripts/pg.sh start
./bussola etl migrate
# 3) dependências e build do web
(cd apps/web && npm install && npm run build)
./scripts/web.sh start
# 4) dados (ordem recomendada; cada job é idempotente)
for job in catalog quotes macro fundamentals bdi vlmo indices brapi compute; do ./bussola etl "$job"; done
curl -s http://127.0.0.1:3100/api/health
```

Tempos observados nesta VPS (6 vCPU, ~6 GB livres): `catalog` ~15 s, `quotes` ~65 s (402 mil cotações; downloads COTAHIST de ~90/105 MB já em cache), `fundamentals` ~3 min (2,0 milhões de lançamentos `fs_raw`, 10 anos), `macro` ~15 s, `bdi` ~10 s, `vlmo` ~5 s, `indices` ~5 s, `compute` ~2 min 20 s (893 ativos com técnica e 44.650 bins de volume profile).

## O que existe no produto

| Rota | Conteúdo |
|---|---|
| `/` | Busca com debounce, cartão macro (Selic, CDI, IPCA 12m, PTAX, proxies IBOV/IFIX com data), maiores altas/baixas do dia, atalhos, resumo de frescor. |
| `/ativo/[ticker]` | Cabeçalho (preço, dia/12m/YTD, volume, faixa 52s, watchlist/alerta), 6 KPIs com definição/fonte/mediana/percentil e abas **Visão geral · Valuation · Fundamentos · Proventos · Técnica · Fluxo · Documentos**. |
| `/screener` | 16 filtros combináveis + presets (Value, Qualidade, Baixa dívida, Graham defensivo), contagem de elegíveis, ordenação por coluna, export CSV (BOM, `;`, decimal vírgula). |
| `/comparar` | Até 5 ativos lado a lado, ~23 métricas, melhor/pior rotulados e destacados apenas onde há direção definida. |
| `/carteira` | Posições manuais, importação CSV tudo-ou-nada, livro de negócios, marcação a mercado, CDI acumulado e IBOV via BOVA11 (proxy), proventos por posição só com eventos brapi. |
| `/watchlist` | Lista local com KPIs, criação/pausa/remoção de alertas (`preco_acima`, `preco_abaixo`, `preco_teto`, `dy_acima`, `provento_anunciado`), última avaliação e disparo. |
| `/como-calculamos` | Metodologia completa, fórmulas, premissas, limitações, changelog e versão. |
| `/status` | Frescor por camada, última execução por job, histórico de `etl_runs`, arquivos-fonte, tamanhos e backups recentes. |
| `/api/health` | `{ok, db, last_runs, versao}`. |
| APIs | `/api/search`, `/api/watchlist`, `/api/alerts`, `/api/alerts/[id]`, `/api/portfolio/positions`, `/api/portfolio/trades`, `/api/portfolio/import`. |

Destaques por aba da ficha:

- **Visão geral**: gráfico de preço (lightweight-charts: linha/candles, volume, período 3m/1a/5a/máx, ajustado × bruto, marcadores de proventos quando existem), modelos resumidos vs preço, sinais de alerta contábeis e retrato do ativo.
- **Valuation**: Graham Number, Graham revisado (simulador local de g), Bazin com yields 6/8/10/12% e NTN-B + 2 p.p., flags de qualidade, RIM (primário para bancos), DCF FCFF em 3 cenários (não financeiras), Reverse DCF por bisseção, múltiplos vs setor, régua horizontal com todos os modelos e 7 critérios defensivos de Graham com ✓/✗/N/A e o cálculo.
- **Fundamentos**: 10 exercícios (2016–2025) em tabela com Δ YoY, 6 sparklines, F-Score critério a critério, Beneish M-Score com variáveis/pesos, accruals e Altman Z.
- **Proventos**: DY 12m (aproximado marcado quando CVM), payout, cobertura por FCO, anos consecutivos, gráfico anual, timeline mensal e tabela por evento + conciliação CVM × brapi (com aviso > 10%) quando há token; sem token, estados “indisponível” honestos.
- **Técnica**: candles + overlays selecionáveis (SMA 20/50/200, EMA 9/21, Bollinger; VWAP omitido por falta de intraday), 5 painéis (RSI, MACD, estocástico, ADX, volume + média 20), regime (tendência/força/volatilidade), leituras neutras, suportes/resistências e volume profile de 50 bins (POC/VAH/VAL/HVN/LVN).
- **Fluxo**: short interest da B3 BDI (% das ações emitidas, pois free float não é coletado), insiders da CVM VLMO (barras mensais e últimas transações), MFI, OBV, A/D, Chaikin, z-score de volume, Amihud, dias sem negócio e Roll spread. Sem book/tape/fluxo estrangeiro por ativo.
- **Documentos**: CNPJ, CD_CVM, setor, ISIN, fontes, tabela de DFP por exercício com versão, `DT_RECEB` e link para o ZIP oficial.

## Dados e estado atual

- Catálogo: 1.406 tickers mapeados; 333 ações/units ativas com empresa no FCA, 299 com indicadores fundamentalistas; 368 FIIs e 274 ETFs ativos com cotações.
- Cotações: 401.569 pares símbolo-dia (COTAHIST 2025–2026, até 23/12/2026); 560 tickers com ≥ 250 pregões em 2025. PETR4 em 20/01/2025 = R$ 37,29, volume financeiro R$ 518.630.773,00, 32.827 negócios.
- Fundamentos: 10 anos de DFP (2016–2025); 1.285.745 lançamentos em `fs_raw`; 4.178 empresas-exercício em `fs_canonical`.
- Técnica: 893 ativos com snapshot; 44.650 bins de volume profile.
- Fluxo: BDI com 5 pregões (16–22/12/2026, 608 ativos); VLMO 2025+2026 com 41.389 transações e 427 empresas.
- Macro: Selic 13,65% a.a. (24/12/2026), CDI 13,65% (23/12), IPCA 12m 4,82% (até nov/2026), PTAX R$ 5,6779 (24/12), NTN-B longa 7,28% e ~10a 7,49% (base 23/12/2026); proxies IBOV +0,61% e IFIX +1,86% em 23/12.
- Fonte e data aparecem em cada bloco; `N/A` aparece com motivo em toda a UI.

## Operational — cron, backup e restauração

**Cron (horário de Brasília).** O crontab do sistema não foi instalado (ambiente sem permissão garantida); as linhas abaixo ficam em `scripts/cron.bussola` para instalação por quem administra a VPS (`crontab scripts/cron.bussola`), ou podem ser executadas manualmente/`./bussola etl daily`:

```cron
CRON_TZ=America/Sao_Paulo
40 18 * * 1-5 cd /home/myoui/bussola && ./bussola etl quotes >> data/logs/cron.log 2>&1
30 7  * * *   cd /home/myoui/bussola && ./bussola etl macro >> data/logs/cron.log 2>&1
30 19 * * 1-5 cd /home/myoui/bussola && ./bussola etl bdi >> data/logs/cron.log 2>&1
0  7  * * *   cd /home/myoui/bussola && ./bussola etl vlmo >> data/logs/cron.log 2>&1
0  3  * * 0   cd /home/myoui/bussola && ./bussola etl catalog >> data/logs/cron.log 2>&1 && ./bussola etl fundamentals >> data/logs/cron.log 2>&1
0  20 * * *   cd /home/myoui/bussola && ./bussola etl compute >> data/logs/cron.log 2>&1
0  2  * * *   cd /home/myoui/bussola && ./bussola backup >> data/logs/cron.log 2>&1
0  6  1 * *   cd /home/myoui/bussola && ./bussola etl brapi >> data/logs/cron.log 2>&1
```

Em Docker, troque `./bussola etl <job>` por `docker compose run --rm etl python -m bussola_etl <job>` e `./bussola backup` por um `pg_dump` contra o serviço `db`.

**Backup e restauração.** `./bussola backup` gera `data/backups/bussola-AAAAMMDD-HHMMSS.dump` (`pg_dump -Fc`, compressão 6, `--no-owner --no-privileges`), checksum `.sha256` e remove arquivos com mais de 14 dias. `./bussola restore-test` restaura o dump mais recente em um banco temporário `bussola_restore_test`, compara contagens com produção e apaga o temporário. Testes realizados em 25/12/2026: dump de 27 MB; todas as contagens bateram (quotes 401.569, indicators_fundamentais 299, valuation 299, indicators_tech 893, fs_canonical 4.178, fs_raw 1.285.745, flow_daily 19.220, alerts 0 após a limpeza dos dados de teste). Para restaurar de verdade:

```bash
pg_restore --clean --if-exists --no-owner --no-privileges -d "$DATABASE_URL" data/backups/bussola-XXXX.dump
```

**Observabilidade.** `/status` mostra frescor, última execução por job, histórico, `source_files`, volumes e backups; `/api/health` é o cheque de máquina. Logs do ETL saem em stdout e em `etl_runs`; o web grava em `data/logs/web.log`.

## Configuração (`.env`)

| Variável | Default | Descrição |
|---|---|---|
| `DATABASE_URL` | `postgresql://bussola@127.0.0.1:5433/bussola` | Conexão do ETL e do web (no compose, aponta para `db:5432`). |
| `BRAPI_TOKEN` | vazio | Token gratuito do brapi.dev. Sem ele: sem eventos por ação; DY aproximado pela CVM, sem marcadores no gráfico, sem tabela por evento/conciliação e proventos da carteira N/A. |
| `BUSSOLA_DAILY_JOBS` | sequência completa | Lista separada por vírgula de jobs para `daily` (ex.: `"macro,bdi,vlmo,compute"`). |
| `BUSSOLA_DFP_YEARS` / `BUSSOLA_FCA_YEARS` / `BUSSOLA_QUOTES_YEARS` / `BUSSOLA_VLMO_YEARS` | últimos 10 / atual-1,atual / atual-1,atual / atual-1,atual | Janelas de coleta por job. |
| `BUSSOLA_BRAPI_TICKERS` | watchlist + top 25 por liquidez | Lista de tickers para o job brapi quando há token. |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` / `WEB_PORT` / `POSTGRES_PORT` | bussola / … / bussola / 3100 / 5433 | Usados pelo Docker Compose (portas sempre em `127.0.0.1`). |

`.env` tem permissão `0600` e está no `.gitignore`. Nunca commite segredos.

## Testes e qualidade

- **Python**: `52 passed` — 45 unitários (COTAHIST com fixture real, Graham/Bazin/RIM/DCF/Reverse DCF, qualidade contábil, indicadores, análise técnica com séries sintéticas e RSI Wilder conferido manualmente, alertas) + 7 de integração com o banco (Graham da PETR4 a partir de `fs_canonical`, banco BBAS3 sem EV/EBITDA e com RIM, cotação PETR4 20/01/2025, ≥ 500 tickers com 250 pregões, mediana setorial ≥ 3 empresas, fluxo BDI/VLMO, técnica/volume profile).
- **Web (vitest)**: 17 testes — formatação pt-BR/N/A/datas, TA espelhado, análise (red flags, faixa, desconto), screener/CSV.
- **E2E/Playwright + axe** (`apps/web/scripts/smoke.mjs` e `interactions.mjs`): 10 rotas sem erros de console; abas da ficha renderizam (7 canvases e 5 painéis SVG na Técnica); busca navega; 0 violações críticas/sérias no axe em home, ficha (visão/documentos), screener, comparar, carteira, watchlist, metodologia e status; sem overflow horizontal em 390 px e 320 px; screener filtra 299→122→61→36, exporta CSV com 36 linhas + BOM; comparador adiciona/remove ticker e marca melhor/pior; watchlist cria alerta pela UI; importação CSV da carteira atualiza 4 posições; tema claro/escuro alterna. Os scripts ficam fora do `npm test` porque exigem o web no ar e Playwright instalado (`npx playwright install chromium`).

## Estrutura do repositório

```
.
├── README.md · Makefile · bussola · docker-compose.yml · .env.example · .gitignore
├── apps/web/                  Next.js 15.5.31 (App Router, TypeScript, Tailwind v4)
│   ├── app/                   páginas e rotas de API
│   ├── components/            Header/SearchBox/ThemeToggle, MetricCard, PriceChart, tabs, clientes
│   ├── lib/                   db.ts, queries.ts, format.ts, ta.ts, analysis.ts, screener.ts
│   ├── tests/                 vitest
│   ├── scripts/               smoke.mjs, interactions.mjs
│   └── Dockerfile
├── services/etl/              pacote Python bussola_etl (httpx, psycopg, numpy, pandas)
│   ├── bussola_etl/           cli.py, config.py, db.py, http.py, sources/, calc/, jobs/
│   ├── tests/                 pytest
│   └── Dockerfile · pyproject.toml
├── db/migrations/             0001_init.sql, 0002_compute_extras.sql
├── scripts/                   pg.sh, web.sh, backup.sh, restore_test.sh, cron.bussola
├── docs/                      AMBIENTE, ARQUITETURA, FONTES, METODOLOGIA, PROGRESSO, BLOQUEIOS, exemplos/carteira.csv
└── data/                      gitignored: pg/, raw/, backups/, logs/, quarentena/
```

## Documentação

- [`docs/METODOLOGIA.md`](docs/METODOLOGIA.md) — fórmulas, premissas, regras de N/A e limitações (espelhada em `/como-calculamos`).
- [`docs/FONTES.md`](docs/FONTES.md) — URLs, formatos e observações de cada fonte.
- [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md) — decisões, fluxo de dados, modelo e segurança.
- [`docs/PROGRESSO.md`](docs/PROGRESSO.md) — o que foi entregue por fase, testes, comandos e pendências.
- [`docs/BLOQUEIOS.md`](docs/BLOQUEIOS.md) — obstáculos encontrados (Docker, `/srv`, portas, `make`, tailscale) e contornos.
- [`docs/AMBIENTE.md`](docs/AMBIENTE.md) — inventário da VPS antes de instalar qualquer coisa.

## Limitações conhecidas (v1)

Sem ITR/TTM; sem free float/FRE (short interest usa ações emitidas líquidas de tesouraria, rotulado); sem taxa de aluguel (BTBLoanBalance); sem intraday/VWAP; sem eventos de proventos por ação sem `BRAPI_TOKEN`; sem Focus/BCB; sem nível oficial de IBOV/IFIX (apenas proxy da carteira); sem informes mensais de FII (FIIs/ETFs têm fundamentos N/A); P/L médio dos defensivos de Graham usa P/L corrente como proxy; Altman Z é aproximação fora de indústrias; DCF depende de premissas sensíveis; `daily` completo inclui downloads grandes da COTAHIST. Nada disso é preenchido silenciosamente: cada ausência aparece como `N/A` com motivo na ficha.
