# Fontes de dados e contratos

Regra geral: apenas arquivos e APIs públicas oficiais listados no escopo; nada de scraping de HTML. `User-Agent: Bussola/1.0 (pessoal)`, timeout padrão 30 s, retry com backoff em 5xx/timeout/transporte. Cada arquivo bruto é salvo em `data/raw/<fonte>/<AAAA-MM-DD>/` e registrado em `source_files` (URL, SHA-256, bytes, data).

| Fonte | URL / endpoint | Uso na Bússola | Observações verificadas em 25/12/2026 |
|---|---|---|---|
| CVM DFP | `https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/DFP/DADOS/dfp_cia_aberta_{ANO}.zip` | Fundamentos anuais (2016–2025), composição de capital, índice point-in-time | ZIP ~13 MB; latin-1; `;`; `DRE/BPA/BPP/DFC_MI/DVA_con`; `ORDEM_EXERC=ÚLTIMO`; `VL_CONTA` em milhares quando `ESCALA_MOEDA=MIL`. |
| CVM FCA | `.../DOC/FCA/DADOS/fca_cia_aberta_{ANO}.zip` | Empresas, setor (`Setor_Atividade`), ticker → CNPJ (`Codigo_Negociacao`) | 715 empresas e 530 tickers em 2025; 683/511 em 2026. |
| CVM VLMO | `.../DOC/VLMO/DADOS/vlmo_cia_aberta_{ANO}.zip` | Negociações de insiders | Arquivo `vlmo_cia_aberta_con_ANO.csv`: `Tipo_Movimentacao` inclui Compra/Venda à vista/termo, Saldo Inicial etc. Várias versões por (CNPJ, data ref.) — usada a maior. |
| B3 COTAHIST | `https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A{ANO}.zip` | Cotações diárias, volume, ISIN, tipo | 2025: 89.056.788 bytes, 250 pregões; 2026: 105.151.274 bytes, 244 pregões até 23/12. BDI 02 (ações/units), 12 (FIIs), 14 (ETFs). |
| B3 BDI | `POST https://arquivos.b3.com.br/bdi/table/BTBLendingOpenPosition/{AAAA-MM-DD}/{AAAA-MM-DD}/{página}/{tamanho}` body `{}` | Posições em aberto de aluguel | `size=1000` funciona (3 páginas/dia); datas recentes podem retornar vazio; excluir `Type=Total`. |
| B3 carteiras de índices | `GET https://sistemaswebb3-listados.b3.com.br/indexProxy/indexCall/GetPortfolioDay/{base64({"index":"IBOV","language":"pt-br"})}` | Composição vigente IBOV/IBXX/SMLL/IDIV/IFIX/IFIL e proxy de variação | `IBRX100` não é aceito; usar `IBXX`. Carteiras vêm com data futura (28/12/2026 em 25/12); proxy usa último pregão com cotação. |
| BCB SGS | `GET https://api.bcb.gov.br/dados/serie/bcdata.sgs.{código}/dados/ultimos/{n}?formato=json` (n ≤ 20) e `.../dados?formato=json&dataInicial=dd/mm/aaaa&dataFinal=dd/mm/aaaa` | Selic 11, CDI 12, IPCA 433, PTAX 1 | `ultimos` acima de 20 retorna 400; IPCA usa 12 meses; CDI/Selic histórico via intervalo (~3 anos). |
| Tesouro Transparente | CKAN `package_show?id=df56aa42-484a-4a59-8184-7676580c81e3` → CSV `precotaxatesourodireto.csv` | NTN-B real (Rf e Y) | CSV ~15 MB, latin-1, `;`, decimal com vírgula; base mais recente 23/12/2026; `Tesouro IPCA+` (principal) 2050 = 7,28% e ~10a (2035) = 7,49% (taxa venda). |
| brapi.dev | `GET https://brapi.dev/api/quote/{TICKER}?range=1y&interval=1d&dividends=true` com `Authorization: Bearer $BRAPI_TOKEN` | Eventos de proventos por ação (opcional) | Sem token só PETR4/MGLU3/VALE3/ITUB4 em 3 meses; por isso o job só roda com token. Chave `dividendsData.cashDividends` (`exDate`, `paymentDate`, `rate`, `label`). |
| B3 TradeInformationConsolidated | `requestname?fileName=...&date=AAAA-MM-DD` + download por token | Não usado na v1 (cliente não implementado) | Mantido fora do escopo para priorizar COTAHIST. |

## Decisões e desvios

- **Sem Supabase**: Docker inacessível sem senha e sem Postgres server no sistema; fallback autorizado com PostgreSQL 16.2 (binários `pgserver`) em loopback e auth single-user local. Ver `docs/BLOQUEIOS.md`.
- **Sem Focus/BCB**: opcional no escopo; não coletado.
- **Sem ITR/TTM**: só DFP anual.
- **Sem free float/FRE**: short interest usa ações emitidas líquidas de tesouraria, explicitamente rotulado.
- **Sem scraping**: nenhuma página HTML da B3/Investidor10 etc. é raspada.
