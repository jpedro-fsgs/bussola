SHELL := /bin/bash
ROOT := $(abspath $(dir $(lastword $(MAKEFILE_LIST))))
VENV := $(ROOT)/services/etl/.venv
PY := $(VENV)/bin/python
WEB := $(ROOT)/apps/web
JOB ?= ping
DOCKER_OK := $(shell docker info >/dev/null 2>&1 && echo yes || echo no)

.PHONY: help env pg-up pg-down up down build start stop restart logs ps status health \
        etl migrate etl-catalog etl-quotes etl-macro etl-fundamentals etl-bdi etl-vlmo \
        etl-indices etl-brapi etl-compute daily test test-py test-web test-e2e smoke \
        backup restore-test install-python install-web docker-up docker-down clean

help:
	@echo "Bússola — alvos principais:"
	@echo "  make up            sobe Postgres local (5433) + Next.js (3100 em 127.0.0.1); usa Docker se acessível, senão fallback local"
	@echo "  make down          para os serviços do fallback local (ou docker compose down se Docker acessível)"
	@echo "  make build         build de produção do Next.js"
	@echo "  make migrate       aplica migrações SQL pendentes"
	@echo "  make etl JOB=quotes  roda um job do ETL (catalog, quotes, macro, fundamentals, bdi, vlmo, indices, brapi, compute, ping)"
	@echo "  make daily         executa a sequência diária de ETLs (BUSSOLA_DAILY_JOBS para personalizar)"
	@echo "  make test          pytest (ETL) + vitest (web)"
	@echo "  make smoke         smoke/E2E com Playwright + axe (requer web no ar e playwright instalado)"
	@echo "  make backup        pg_dump -Fc em data/backups (retenção 14 dias)"
	@echo "  make restore-test  restaura o último backup em banco temporário e compara contagens"
	@echo "  make status        /api/health + portas em escuta"
	@echo "  Docker acessível neste shell: $(DOCKER_OK)"

env:
	@if [ ! -f "$(ROOT)/.env" ]; then cp "$(ROOT)/.env.example" "$(ROOT)/.env" && chmod 600 "$(ROOT)/.env" && echo ".env criado a partir de .env.example (0600)"; fi

install-python: env
	@if [ ! -x "$(PY)" ]; then python3 -m venv --without-pip "$(VENV)" && curl -fsSL https://bootstrap.pypa.io/get-pip.py -o /tmp/get-pip.py && "$(VENV)/bin/python" /tmp/get-pip.py -q; fi
	"$(VENV)/bin/pip" install -q -e "$(ROOT)/services/etl"

install-web: env
	@if [ ! -d "$(WEB)/node_modules" ]; then cd "$(WEB)" && npm install --no-audit --no-fund; fi

pg-up: env
	@"$(ROOT)/scripts/pg.sh" start

pg-down:
	@"$(ROOT)/scripts/pg.sh" stop

build: install-web
	cd "$(WEB)" && npm run build

start: env
	@if [ "$(DOCKER_OK)" = "yes" ]; then echo "Docker acessível: use 'make docker-up' ou 'make up'"; else "$(ROOT)/scripts/web.sh" start; fi

stop:
	@"$(ROOT)/scripts/web.sh" stop || true

up: env
	@if [ "$(DOCKER_OK)" = "yes" ]; then \
		docker compose up -d --build; \
		echo "Docker: aguarde o healthcheck e rode 'make migrate' se necessário"; \
	else \
		echo "Docker indisponível neste shell — usando fallback local (Postgres 16 em 127.0.0.1:5433 + Next.js em 127.0.0.1:3100)"; \
		"$(ROOT)/scripts/pg.sh" start; \
		if [ ! -x "$(PY)" ]; then $(MAKE) install-python; fi; \
		"$(PY)" -m bussola_etl migrate; \
		if [ ! -d "$(WEB)/node_modules" ]; then $(MAKE) install-web; fi; \
		if [ ! -f "$(WEB)/.next/BUILD_ID" ]; then $(MAKE) build; fi; \
		"$(ROOT)/scripts/web.sh" start; \
	fi

down:
	@if [ "$(DOCKER_OK)" = "yes" ]; then docker compose down; else "$(ROOT)/scripts/web.sh" stop || true; "$(ROOT)/scripts/pg.sh" stop || true; fi

restart: stop start

logs:
	@tail -n 80 -f "$(ROOT)/data/logs/web.log"

ps:
	@echo "--- processos Bússola"; ps -eo pid,cmd | grep -E 'next-server \(v15|postgres.*bussola|data/pg' | grep -v grep || true
	@echo "--- portas em escuta (Bússola)"; ss -ltnp 2>/dev/null | grep -E ':(3100|5433)\b' || true

health:
	@curl -sS -m 5 http://127.0.0.1:3100/api/health; echo

status: health ps

migrate:
	@"$(PY)" -m bussola_etl migrate

etl:
	@"$(PY)" -m bussola_etl $(JOB)

etl-catalog: ; @"$(PY)" -m bussola_etl catalog
etl-quotes: ; @"$(PY)" -m bussola_etl quotes
etl-macro: ; @"$(PY)" -m bussola_etl macro
etl-fundamentals: ; @"$(PY)" -m bussola_etl fundamentals
etl-bdi: ; @"$(PY)" -m bussola_etl bdi
etl-vlmo: ; @"$(PY)" -m bussola_etl vlmo
etl-indices: ; @"$(PY)" -m bussola_etl indices
etl-brapi: ; @"$(PY)" -m bussola_etl brapi
etl-compute: ; @"$(PY)" -m bussola_etl compute

daily:
	@"$(PY)" -m bussola_etl daily

test-py:
	cd "$(ROOT)/services/etl" && "$(PY)" -m pytest -q

test-web:
	cd "$(WEB)" && npm test

test: test-py test-web

test-e2e:
	cd "$(WEB)" && node scripts/smoke.mjs

smoke: test-e2e

backup:
	@"$(ROOT)/scripts/backup.sh"

restore-test:
	@"$(ROOT)/scripts/restore_test.sh"

docker-up:
	docker compose up -d --build

docker-down:
	docker compose down

clean:
	rm -rf "$(WEB)/.next" "$(ROOT)/services/etl/.pytest_cache" "$(ROOT)/services/etl/bussola_etl/__pycache__"
