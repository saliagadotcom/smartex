# SmartEx

- Run `just setup` in a new checkout. Use `just pnpm` rather than a global pnpm. See [setup](docs/development/01-getting-started.md) and [troubleshooting](docs/development/06-troubleshooting.md).
- Follow the [research plan](docs/plan.md). Preserve reference behavior and navigation unless the owner approves a difference. The simulator and historical research do not define product scope.
- Keep `ARTEX/` and `spikes/` out of application imports, workspace tooling and application commits.
- Use TypeScript and Effect 4. Compose services in `apps/server`, render React in `apps/web`, keep shared contracts in `packages/domain`, PostgreSQL in `packages/database` and provider logic in `packages/ai`.
- Before writing or reviewing Effect code, load [developing-with-effect](.agents/skills/developing-with-effect/SKILL.md). For Effect tests also load [testing-effect](.agents/skills/testing-effect/SKILL.md). If your agent has no skill loader, read the linked files directly.
- Import other packages through `@smartex/*` public exports. Run `just arch` after moving imports. Fix the dependency direction instead of adding exceptions. See [architecture rules](docs/development/04-architecture-rules.md).
- Use `just test` for fast feedback and `just check` for static checks. Run `just effect-lint` to isolate Effect diagnostics that `tsc` misses. Run `just verify` before handing back code. Report any skipped or blocked checks.
- Use `just integration` or `just e2e` for isolated databases and automatic cleanup. `just dev` shares persistent data across worktrees. Never reset it to fix a test. See [database](docs/development/05-database.md).
- Use scripted replies by default. Only run `just e2e-live` with explicit paid-call approval for the current task. Never print, stage or copy `.env` into a worktree. Use synthetic messages in tests.
- On failure, inspect the printed run directory and repeat the smallest failing command. See [testing](docs/development/03-testing.md) for the report and trace commands.
