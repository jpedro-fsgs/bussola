# Bloqueios e desvios

Registro de obstáculos encontrados, com comando, saída e contorno adotado.

## B-001 — Docker sem permissão para o usuário do projeto

- **Comando**: `docker ps --format '{{.Names}}\t{{.Image}}\t{{.Ports}}'`
- **Saída**: `permission denied while trying to connect to the docker API at unix:///var/run/docker.sock`
- **Diagnóstico**: `sudo -n true` → `sudo: a password is required`; socket `root:docker` 0660; `myoui` não está no grupo `docker`.
- **Contorno**: fallback previsto no §1/§3 — PostgreSQL 16.2 local (binários `pgserver` no venv) em `127.0.0.1:5433` + Next.js em `127.0.0.1:3100`. O `docker-compose.yml` é entregue e validado sintaticamente, mas não pode ser iniciado neste ambiente sem elevar privilégio.
- **Impacto nas fases**: `docker compose up -d` não é executável aqui; os critérios equivalentes são verificados via `make up` (fallback local), `/api/health` e processos em `127.0.0.1`.

## B-002 — `/srv/bussola` não gravável

- **Comando**: `touch /srv/.bussola_write_test`
- **Saída**: `touch: cannot touch '/srv/.bussola_write_test': Permission denied`
- **Diagnóstico**: `/srv` é `root:root 0755`; usuário `myoui` (uid 1001).
- **Contorno**: projeto em `/home/myoui/bussola` (permitido pelo enunciado quando já se está em outro diretório).

## B-003 — Porta 3000 e Postgres 5432 já ocupados

- **Comando**: `ss -ltnp` / `curl -sS -D - http://127.0.0.1:3000/`
- **Saída**: `127.0.0.1:3000` responde 200 com aplicação Langfuse existente; `127.0.0.1:5432` é Postgres existente que exige senha.
- **Contorno**: app na porta **3100**, Postgres do projeto na **5433**; serviços existentes não foram tocados.

## B-004 — Sem `pip`/`ensurepip` no Python do sistema

- **Comando**: `python3 -m venv services/etl/.venv`
- **Saída**: `The virtual environment was not created successfully because ensurepip is not available.`
- **Contorno**: `python3 -m venv --without-pip`, download de `https://bootstrap.pypa.io/get-pip.py` e instalação do pip dentro do venv. Nenhum pacote global foi instalado.

## B-005 — Sem binário servidor do PostgreSQL no sistema

- **Comando**: `ls /usr/lib/postgresql/16/bin`
- **Saída**: apenas clientes (`psql`, `pg_dump`, `createdb`…); não há `postgres`/`initdb`.
- **Contorno**: pacote PyPI `pgserver==0.1.4` fornece PostgreSQL 16.2 completo em `services/etl/.venv/lib/python3.12/site-packages/pgserver/pginstall/bin`; cluster próprio em `data/pg`, porta 5433.

## B-006 — `tailscale serve` não aplicado

- **Comando**: `tailscale serve status`
- **Saída**: já existem publicações do Langfuse em `https://langfuse.numbat-aeolian.ts.net` (443), `:3031` e `:9090`.
- **Decisão**: não alterar a configuração da tailnet para não interferir nos serviços existentes. Acesso local via `http://127.0.0.1:3100` e remoto via túnel SSH `ssh -L 3100:127.0.0.1:3100 myoui@contabovm` (ou `tailscale serve --bg --https=8443 http://127.0.0.1:3100`, a critério do João).

## B-007 — Índices IBOV/IFIX sem fonte pública oficial no contrato

- **Comando**: `curl https://brapi.dev/api/quote/^BVSP` (sem token)
- **Saída**: `{"error":true,"message":"Token de autenticação não fornecido..."}`
- **Decisão**: não há endpoint oficial de cotação de índice no contrato (§4). O cartão macro exibe IBOV/IFIX apenas como **proxy declarado** calculado a partir da composição oficial (`indexCall/GetPortfolioDay`) ou `N/A — sem dado público` quando a composição não estiver disponível; nunca um nível oficial inventado.

## B-008 — `make` não instalado na VPS

- **Comando**: `make help`
- **Saída**: `bash: make: command not found`
- **Contorno**: além do `Makefile` (entregue e revisado, com tabs válidos), foi criada a CLI `./bussola` com os mesmos alvos principais (`up`, `down`, `etl`, `daily`, `test`, `smoke`, `backup`, `restore-test`, `status`). Toda a documentação operacional usa `./bussola`; o `Makefile` fica para ambientes que tenham GNU make.

## B-009 — Cron do sistema não instalado e `tailscale serve` não alterado

- **Decisão**: o arquivo `scripts/cron.bussola` traz a agenda de referência (horário de Brasília), mas não foi instalado em `crontab` sem confirmação de permissão. Execute `crontab scripts/cron.bussola` como administrador ou rode `./bussola etl daily`/alvos individuais. O `tailscale serve` existente publica o Langfuse em 443/3031/9090; não foi modificado. Acesso remoto: `ssh -L 3100:127.0.0.1:3100 myoui@contabovm`.

*(Novos bloqueios serão adicionados aqui durante as fases.)*
