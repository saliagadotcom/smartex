---
name: developing-with-effect
description: Guides SmartEx TypeScript development using the installed Effect 4 source. Use when writing or reviewing Effect services, Layers, schemas, errors, streams, SQL, AI, HTTP or workflows.
license: MIT
---

# Develop against the installed Effect version

Before writing Effect code, read `apps/server/node_modules/effect/AGENTS.md` in full once per context. If missing, run `just setup`. SmartEx pins Effect in individual pnpm workspaces. Never add `effect@latest` at the root to get documentation.

Read only the relevant examples under `apps/server/node_modules/effect/ai-docs/src/` after the guide:

- Services, schemas, errors and lifetimes: `01_effect/`. Compare `Context.Service` and provider Layers in `packages/ai/src/index.ts` with runtime composition in `apps/server/src/index.ts`.
- Streaming model replies: `03_stream/` and `71_ai/`. Verify provider options in `packages/ai/node_modules/@effect/ai-openai-compat/src/OpenAiLanguageModel.ts`.
- SQL and migrations: `40_sql/`. The example uses SQLite. Check PostgreSQL behavior in `packages/database/node_modules/@effect/sql-pg/src/PgClient.ts` and the application loader in `packages/database/src/index.ts`.
- HTTP and distributed execution: `51_http-server/` and `80_cluster/` respectively. For durable workflows inspect `apps/server/node_modules/effect/src/workflow/`.

For uncertain imports, check `apps/server/node_modules/effect/package.json` exports and `apps/server/node_modules/effect/src/`. Older examples using `ServiceMap.Service` or `effect/unstable/*` do not match our installed APIs. Run `just check` after changing contracts. For `floatingEffect`, check whether the caller should yield, compose or return the operation. Assigning it to an unused variable still leaves it unexecuted.

Adapted for SmartEx from [Effect-TS/skills](https://github.com/Effect-TS/skills/blob/155c50c911f9c99c294ef8a4461981c5bbe6453e/skills/effect-ts/SKILL.md). See [LICENSE](LICENSE).
