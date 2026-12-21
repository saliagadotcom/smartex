set positional-arguments
export PATH := justfile_directory() / '.tools/node_modules/.bin' + ':' + justfile_directory() / 'node_modules/.bin' + ':' + env('PATH')
sources := 'apps/*/src packages/*/src scripts tests'
format := sources + ' apps/web/index.html .dependency-cruiser.cjs package.json tsconfig.json apps/*/package.json packages/*/package.json'
compose := 'docker compose --env-file /dev/null -p smartex-dev -f infra/compose.yaml'

default:
    @just --list

doctor:
    @node -e 'console.log(process.version); if(process.versions.node.split(".")[0]!=="26")throw Error("Install Node 26")'
    @npm --version
    @docker compose version
    @docker info --format 'Docker {{ "{{.ServerVersion}}" }}'
    @test -x .tools/node_modules/.bin/pnpm && pnpm -v || echo 'Local pnpm not installed yet; setup installs it'

setup: doctor
    npm install --prefix .tools --no-save --no-fund --no-audit "$(node -p 'require("./package.json").packageManager')"
    pnpm install --frozen-lockfile
    playwright install chromium
    docker image inspect postgres:18.6-alpine3.24 >/dev/null 2>&1 || {{compose}} pull db

pnpm *args:
    pnpm "$@"

dev:
    node --watch scripts/run.ts dev

dev-server:
    node --watch scripts/run.ts server

dev-web:
    node scripts/run.ts web

stop:
    {{compose}} down

logs:
    {{compose}} logs -f

fmt:
    oxfmt --write {{format}}

fmt-check:
    oxfmt --check {{format}}

lint:
    oxlint --deny-warnings {{sources}}

typecheck:
    tsc --noEmit

effect-lint:
    effect-language-service diagnostics --project tsconfig.json --strict

arch:
    depcruise --config .dependency-cruiser.cjs {{sources}}

graph:
    @depcruise --config .dependency-cruiser.cjs -T mermaid --exclude node_modules {{sources}}

check: fmt-check lint typecheck effect-lint arch

fix:
    oxlint --fix {{sources}}
    just fmt

test:
    vitest run --dir tests/unit

watch:
    vitest --dir tests/unit

integration *args:
    node scripts/run.ts integration "$@"

e2e *args:
    node scripts/run.ts e2e "$@"

e2e-live:
    node scripts/run.ts live

e2e-ui:
    node scripts/run.ts e2e --ui

verify: check test integration e2e

db-up:
    {{compose}} up -d --wait

db-migrate:
    node scripts/run.ts migrate

db-seed:
    node scripts/run.ts seed

db-shell: db-up
    {{compose}} exec db psql -U smartex

[confirm('Delete the local smartex-dev database and recreate it?')]
db-reset:
    {{compose}} down -v
    just db-migrate

db-logs: logs
