# Use `just verify` before handoff

1. `just check` runs formatting, lint, strict TypeScript and architecture checks.
2. `just test` runs Vitest, including intentional violations in a temporary workspace.
3. `just integration` opens a fresh PostgreSQL database and restarts the API against it.
4. `just e2e` runs Chromium against Vite, the API, scripted Effect streams and a separate PostgreSQL instance. Filter with `just e2e --grep 'failed request'` or debug with `just e2e-ui`.

Parallel runs get distinct Compose projects, ports and output directories. The harness removes test volumes and the temporary Vite cache on exit. It keeps reports and screenshots for review. Browser tests in one run share a database. Use a unique message or assert on the turn you created.

**On failure:** open the printed `.test-results/<project>/` directory. Look for `server.log`, `browser.log`, `summary.json`, `report/index.html` and `artifacts/`. Use `just pnpm exec playwright show-report <report-directory>` or `just pnpm exec playwright show-trace <trace.zip>`. Keep traces local because they contain browser data.

## Live inference costs money

`@provider-smoke` runs against the local simulator by default. Only `just e2e-live` selects this case and reads `FIREWORKS_KEY` from the root `.env` for real inference. See [the template](../../.env.example). The server uses Fireworks Chat Completions and the DeepSeek 1017 Ultra Fast router. The test sends one synthetic question, checks the reply and reloads it from PostgreSQL.

The adapter caps outgoing requests at three per run and output at 128 tokens per request. The stream times out after 30 seconds. Playwright retries are off. Read the server log for request count and reported token usage before considering another paid run. CI uses only `just verify`.
