# Ambiente — inventário de 25/12/2026

Coletado antes de instalar qualquer coisa, sem alterar serviços existentes.

## Sistema e recursos

| Item | Resultado |
|---|---|
| Kernel | `Linux vmi3843665 6.8.0-155-generic #155-Ubuntu SMP PREEMPT_DYNAMIC Wed Dec 2 2026 x86_64` |
| SO | Ubuntu 24.04.5 LTS (Noble Numbat) |
| CPUs | 6 |
| Memória | 11 GiB totais; ~6,2 GiB disponíveis (`free -h`: 1,8 GiB free + 5,0 GiB buff/cache; 512 KiB de swap usado) |
| Disco `/` | 193 GiB totais, 26 GiB usados, 168 GiB livres (14%) |
| Usuário | `myoui` (uid 1001), grupos `myoui`, `sudo`, `users` |
| Node / npm | Node v22.24.0 (npm disponível) |
| Python | 3.12.3 (sem `pip`/`ensurepip` no sistema; `venv --without-pip` + `get-pip.py` no venv do projeto) |
| Git | disponível |
| Tailscale | `contabovm` = 100.109.199.6; `tailscale serve status` mostra serviços existentes do Langfuse em 443/3031/9090 |
| Diretório do projeto | `/home/myoui/bussola` (`/srv` é do root e não gravável pelo usuário) |

## Docker

```
$ docker --version
Docker version 29.10.2, build 57d3eb8
$ docker compose version
Docker Compose version v5.8.1
$ docker ps
permission denied while trying to connect to the docker API at unix:///var/run/docker.sock
$ sudo -n true
sudo: a password is required
```

`/var/run/docker.sock` é `root:docker` (0660) e `myoui` não pertence ao grupo `docker`; não há socket rootless em `/run/user/1001`.

## Portas em escuta (antes do projeto)

`ss -ltnp` mostrou, entre outras:

- `127.0.0.1:3000` — **ocupada** (aplicação Langfuse/Next.js existente; não foi tocada)
- `127.0.0.1:5432` — **ocupada** (Postgres existente, exige senha; não foi tocado)
- `127.0.0.1:6379`, `8123`, `3030`, `3031`, `9090`, `9091`, `8976`, `9000`, `4340`, `4341`, `35763`, `45367`, `49374`, `64321`, `64322`
- `0.0.0.0:22` e `[::]:22` (SSH, pré-existente)
- `100.109.199.6%tailscale0:58845` (pré-existente)

Portas escolhidas para o fallback local (verificadas livres): app **3100**, Postgres **5433**. O `docker-compose.yml` usa as mesmas portas em `127.0.0.1`.

## Decisão de arquitetura diante dos bloqueios

1. Docker inacessível sem senha → **fallback permitido pelo §1/§3**: PostgreSQL 16.2 local (binários do pacote `pgserver` no venv do ETL) em `data/pg`, escutando apenas `127.0.0.1:5433`, e Next.js em `127.0.0.1:3100`.
2. Sem Supabase self-host (Realtime/Storage/GoTrue/Studio/PostgREST ficam fora). Auth single-user com usuário semeado `local`; acesso direto via `pg` no Next e `psycopg` no ETL. O `docker-compose.yml` entregue permite subir `db` + `web` + `etl` quando o Docker estiver acessível.
3. `/srv/bussola` não é gravável → projeto em `/home/myoui/bussola`.
4. `tailscale serve` não foi alterado porque já existem serviços do Langfuse publicados em 443 e não há permissão garantida para tal; acesso recomendado por túnel SSH (`ssh -L 3100:127.0.0.1:3100 ...`). O comando de exposição está documentado no README.

## Conectividade verificada

| Fonte | Resultado |
|---|---|
| CVM dados abertos (`package_list`) | HTTP 200, 56 pacotes (DFP, ITR, FRE, FCA, VLMO, FII etc.) |
| B3 COTAHIST A2025 / A2026 | HTTP 200, 89.056.788 e 105.151.274 bytes |
| BCB SGS 11 | HTTP 200 |
| B3 BDI `BTBLendingOpenPosition` | HTTP 200, retorna `table.values` (ex.: 18/12/2026) |
| Tesouro Transparente CKAN | HTTP 200 (com reset intermitente; precisa retry) — CSV `precotaxatesourodireto.csv` |
| brapi.dev sem token | HTTP 200 só para PETR4, MGLU3, VALE3 e ITUB4 (janela de 3 meses); `^BVSP`/`IFIX`/outros exigem token |

## Decisões de portas e nomes

- App web: `http://127.0.0.1:3100`
- Postgres: `postgresql://bussola@127.0.0.1:5433/bussola` (trust restrito a loopback)
- Nenhum serviço em `0.0.0.0` ou `::` foi criado pelo projeto.
