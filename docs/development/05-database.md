# Development data survives `just stop`

`just dev` uses the `smartex-dev` Compose project and its PostgreSQL 18 volume. All worktrees on this Docker engine share that development database. Use `just integration` or `just e2e` for isolated runs.

| Task | Command |
|---|---|
| Start and wait for readiness | `just db-up` |
| Apply pending migrations | `just db-migrate` |
| Append an example exchange | `just db-seed` |
| Open psql or inspect logs | `just db-shell`, `just db-logs` |
| Delete local development history and recreate the schema | `just db-reset` asks for confirmation |

Add numbered migrations to the [Effect SQL loader](../../packages/database/src/index.ts). Leave applied migrations unchanged. The harness discovers a loopback port from Compose and ignores `DATABASE_URL`.
