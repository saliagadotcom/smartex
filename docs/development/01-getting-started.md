# A fresh checkout needs two commands

Install Node 26 with npm, Just 1.58+ and Docker with Compose v2.24+ on macOS or Linux. Start the local Docker engine.

```sh
just setup
just verify
```

Setup installs the pinned pnpm under `.tools`, workspace dependencies from the lockfile, Chromium and the PostgreSQL image. No global pnpm, local Postgres or `.env` required. On a minimal Linux host, install browser libraries with `just pnpm exec playwright install-deps chromium` if needed.

**Isolated browser tests:** `just e2e-ui` opens Playwright with a disposable database. Use this when another thread is developing on the same machine.

**Persistent development:** `just dev` starts PostgreSQL, applies migrations, then runs the API and Vite. Open the printed browser address, send a question and reload. You should see the same completed reply. Press Ctrl+C, then `just stop` to stop PostgreSQL without losing history.

This is a local development scaffold. It has one shared transcript, a scripted reply per message and no authentication. Keep it on loopback. The [release goals](../strategy/03-v1-scope.md) go further.

[Commands](02-commands.md) · [Testing](03-testing.md) · [Architecture](04-architecture-rules.md) · [Database](05-database.md) · [Troubleshooting](06-troubleshooting.md)
