# PROMPT — Bússola (referência)

O enunciado completo da tarefa foi entregue em 25/12/2026 na mensagem da sessão de construção (fora do repositório) e não é duplicado aqui para evitar divergência entre cópia e original. Os pontos vinculantes estão implementados e documentados em:

- Produto, rotas e comportamento: `README.md`, `apps/web/` e `docs/PROGRESSO.md`.
- Fontes, URLs e contratos: `docs/FONTES.md` e `services/etl/bussola_etl/sources/`.
- Fórmulas, premissas e regras de N/A: `docs/METODOLOGIA.md` e `/como-calculamos`.
- Ambiente, bloqueios e decisões: `docs/AMBIENTE.md`, `docs/BLOQUEIOS.md`, `docs/ARQUITETURA.md`.
- Critérios de aceite por fase: `docs/PROGRESSO.md`.

Resumo dos princípios invioláveis seguidos:

1. Nenhum dado inventado/estimado/hardcoded como real; sem fonte ⇒ `N/A` com motivo.
2. Nada de scraping de HTML; somente arquivos/APIs públicas oficiais do escopo (brapi opcional com token).
3. Nenhum sinal de compra/venda/recomendação/“IA diz”; valuation em faixa e cenários com premissas visíveis.
4. Serviços do projeto somente em `127.0.0.1` (app `:3100`, Postgres `:5433` no fallback local); sem tocar em serviços existentes da VPS.
5. Sem serviços pagos ou chaves obrigatórias (brapi é opcional).
