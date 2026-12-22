# A fresh checkout needs two commands

Install Node 26 with npm, Just 1.58+ and Docker with Compose v2.24+ on macOS or Linux. Start the local Docker engine.

```sh
just setup
just verify
```

Setup installs the pinned pnpm under `.tools`, workspace dependencies from the lockfile, Chromium and the PostgreSQL image. No global pnpm, local Postgres or `.env` required. On a minimal Linux host, install browser libraries with `just pnpm exec playwright install-deps chromium` if needed.

**Isolated browser tests:** `just e2e-ui` opens Playwright with a disposable database. Use this when another thread is developing on the same machine.

## First run with persistent data

1. Run `just dev`. All worktrees share `smartex-dev`. The server applies pending migrations. Use `just e2e first-run.spec.ts` instead for a disposable installation.
2. Open the printed browser address. On a fresh installation, the API terminal prints **a file path**, never the setup token. Open that private temporary file locally, copy its contents into Setup token and choose a new password of at least 12 characters. Never share the file or paste the token into a thread.
3. Setup creates one owner and opens Tasks at `/function/tasks`. Sign out from the profile menu and sign back in with the same password. The shell shows placeholder pages. Open Preferences to change appearance or language.
4. Press Ctrl+C, then `just stop`. Normal shutdown removes the token file. Restarting before setup issues a new token. After setup, restart keeps the owner and does not issue another token.

Keep this development stack on loopback. The separate simulator at `/simulator.html` and `/api/turns` remain unauthenticated and share a transcript. Use synthetic messages only. See the [research plan](../plan.md) for product decisions.

[Commands](02-commands.md) · [Testing](03-testing.md) · [Architecture](04-architecture-rules.md) · [Database](05-database.md) · [Troubleshooting](06-troubleshooting.md)
