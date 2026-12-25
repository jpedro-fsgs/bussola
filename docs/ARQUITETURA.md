# Arquitetura

```
┌──────────────────────────────┐        ┌────────────────────────────────────────────┐
│ Fontes públicas oficiais     │        │  VPS (loopback only)                       │
│ CVM DFP/FCA/VLMO · B3        │        │                                            │
│ COTAHIST/BDI/indexCall · BCB │        │  services/etl (Python 3.12)                │
│ SGS · Tesouro Transparente   │───────▶│   └─ etl_runs / source_files / data/raw   │
│ brapi (opcional, com token)  │ httpx  │   └─ jobs: catalog, quotes, macro,        │
└──────────────────────────────┘        │      fundamentals, bdi, vlmo, indices,     │
                                        │      brapi, compute, daily                 │
                                        │              │ psycopg                     │
                                        │              ▼                             │
                                        │  PostgreSQL 16 — 127.0.0.1:5433            │
                                        │   (fallback local em data/pg; no Docker    │
                                        │    compose: postgres:16-alpine)            │
                                        │              │ pg (somente leitura nas    │
                                        │              ▼  páginas/APIs)              │
                                        │  Next.js 15 App Router — 127.0.0.1:3100    │
                                        │   Server Components + Route Handlers       │
                                        │   Client Components (charts, filtros)      │
                                        └────────────────────────────────────────────┘
                                                         ▲
                                     túnel SSH / tailnet │ (sem 0.0.0.0)
```

## Decisões

1. **Sem ORM**: SQL puro com `psycopg` (ETL) e `pg` (web). Migrações em `db/migrations/*.sql` aplicadas por `python -m bussola_etl migrate` (tabela `schema_migrations`); no Docker, também montadas em `/docker-entrypoint-initdb.d`.
2. **Cálculo no ETL, leitura no Next**: indicadores fundamentalistas, qualidade, valuation, técnica, volume profile, níveis, fluxo e alertas são calculados em `compute` e gravados em snapshots. As páginas apenas leem o banco; nenhuma chamada a fonte externa em tempo de request. Exceções deliberadas e rotuladas: (a) overlays/painéis técnicos no navegador para visualização; (b) simulador local do Graham revisado; (c) carteira marca a mercado e compara com CDI/BOVA11 usando snapshots do banco.
3. **Idempotência**: upserts por chave natural; `COPY` em tabela temporária + `INSERT ... ON CONFLICT` para lotes grandes (`fs_raw`, `fs_canonical`, `quotes`). Tabelas derivadas de técnica são limpas por símbolo antes de recálculo.
4. **Single-user**: usuário semeado `local`; `user_id` presente em watchlist, alerts, portfolio_positions, portfolio_trades. Sem autenticação de tela na v1 (acesso restrito à tailnet/SSH tunnel).
5. **Rede**: `127.0.0.1` em tudo. O compose publica `127.0.0.1:${WEB_PORT:-3100}:3100` e `127.0.0.1:${POSTGRES_PORT:-5433}:5432`. Nenhum `0.0.0.0`/`::` é criado pelo projeto.
6. **Tema**: dark padrão e light em `[data-theme="light"]`, com script inline anti-flash; sem dependência de fonte externa em runtime.
7. **Frontend**: Next.js 15.5.31, React 19.1, Tailwind CSS v4 (utilitários + design system em `app/globals.css`), lightweight-charts 4.2.3 (candles/linha/volume/overlays), Recharts 2.15 (barras), TanStack Table 8 (screener), lucide-react (ícones).
8. **ETL**: pacote instalável `bussola_etl`; entrypoint `python -m bussola_etl <job>`; dependências `httpx`, `psycopg[binary]`, `numpy`, `pandas`; `pgserver` apenas para o fallback local do Postgres. CLI operacional `./bussola` e `Makefile`.

## Estrutura de diretórios

```
/home/myoui/bussola            (equivalente a /srv/bussola; /srv não é gravável neste ambiente)
├── README.md · Makefile · bussola · docker-compose.yml · .env.example · .gitignore
├── apps/web/                  Next.js 15 (App Router, TypeScript)
│   ├── app/                   rotas e API handlers (health, search, watchlist, alerts, portfolio)
│   ├── components/            Header, SearchBox, MetricCard, PriceChart, tabs da ficha, clientes
│   ├── lib/                   db.ts, queries.ts, format.ts, ta.ts, analysis.ts, screener.ts
│   ├── tests/                 vitest (formatação, TA, análise, screener)
│   └── scripts/               smoke.mjs e interactions.mjs (Playwright + axe)
├── services/etl/
│   ├── bussola_etl/           cli, config, db, http, sources/, calc/, jobs/
│   ├── tests/                 pytest (45 unitários + 7 integração com banco)
│   └── Dockerfile · pyproject.toml
├── db/migrations/             0001_init.sql, 0002_compute_extras.sql
├── scripts/                   pg.sh, web.sh, backup.sh, restore_test.sh
├── docs/                      AMBIENTE, ARQUITETURA, FONTES, METODOLOGIA, PROGRESSO, BLOQUEIOS, exemplos/
└── data/                      gitignored: pg/, raw/, backups/, logs/, quarentena/
```

## Modelo de dados

32 tabelas em `0001_init.sql` + extensão em `0002_compute_extras.sql` (`indicators_fundamentais.qualidade_detalhe jsonb`). Principais grupos:

- Catálogo: `users`, `companies`, `tickers`, `sectors`, `sector_members`.
- Auditoria/execução: `source_files`, `etl_runs`, `schema_migrations`.
- Mercado: `quotes` (bruto + `close_adj`), `corporate_actions`, `indices`, `index_members`.
- Fundamentos: `fs_raw`, `fs_canonical`, `shares`, `indicators_fundamentais` (inclui `qualidade_detalhe`, `motivos`), `valuation`.
- Técnica: `indicators_tech`, `tech_levels`, `tech_volume_profile`.
- Fluxo: `flow_daily`, `flow_monthly`, `insider_tx`.
- Macro: `macro_series`, `macro_values`, `macro_snapshot`, `tesouro_rates`.
- Usuário: `watchlist`, `alerts`, `portfolio_positions`, `portfolio_trades`.
- Reservada: `fii_monthly` (não populada na v1).

## Segurança e operação

- `.env` 0600 e gitignored; `.env.example` documenta tudo. O fallback local usa trust restrito a `127.0.0.1:5433`.
- Backups em `data/backups/` com `pg_dump -Fc`, checksum SHA-256 e retenção de 14 dias; `scripts/restore_test.sh` restaura em banco temporário e compara contagens.
- Observabilidade: `/api/health`, `/status`, `etl_runs` por job, `source_files`.
- Falha de job é isolada: `etl_runs.status = error` com mensagem; `daily` continua os jobs seguintes e termina com erro se algum falhou.
