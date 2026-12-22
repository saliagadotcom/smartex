# Use `just verify` before handoff

1. `just check` runs formatting, lint, strict TypeScript, Effect diagnostics and architecture checks.
2. `just test` runs Vitest, including intentional violations in a temporary workspace.
3. `just integration` opens a fresh PostgreSQL database and restarts the API against it.
4. `just e2e` runs Chromium against Vite, the API, scripted Effect streams and a separate PostgreSQL instance. Filter with `just e2e --grep 'failed request'` or debug with `just e2e-ui`.

Use `just integration restart.test.ts` to run one file or `just integration -t 'new server'` to run a matching scenario against a fresh database. Each invocation starts its own database. Tests selected together still share it.

**First run:** `just e2e first-run.spec.ts` checks pending and aborted status requests, then uses the real API and PostgreSQL for setup in two browser profiles, sign-out, Back, sign-in and cookie loss. Start a new invocation for a fresh installation. The test uses a synthetic proof and disables tracing and automatic failure captures. `just integration access.test.ts` covers overlapping setup on two HTTP servers, expiry and recovery. `just e2e preferences.spec.ts` uses scripted access responses.

**Navigation and companies:** `just e2e routing.spec.ts` checks desktop and phone routes, history, missing pages and signed-out redirects with scripted access. `just integration access.test.ts -t 'directory|company names'` checks the owner API against disposable PostgreSQL.

Parallel runs get distinct Compose projects, ports and output directories. The harness removes test volumes and the temporary Vite cache on exit. It keeps reports and screenshots for review. Browser tests in one run share a database. Use a unique message or assert on the turn you created.

**On failure:** open the printed `.test-results/<project>/` directory. Look for `server.log`, `browser.log`, `summary.json`, `report/index.html` and `artifacts/`. Use `just pnpm exec playwright show-report <report-directory>` or `just pnpm exec playwright show-trace <trace.zip>`. Keep traces local because they contain browser data.

## Match the runner to the behavior

| What needs proof?                                            | Follow this example                                                            |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| A pure schema accepts the boundary and rejects invalid input | [Plain Vitest assertions](../../tests/unit/question.test.ts)                   |
| A scripted reply stops between chunks                        | [Effect test with a Layer and virtual clock](../../tests/unit/replies.test.ts) |
| Accepted exchanges survive a server restart                  | [Real HTTP and PostgreSQL](../../tests/integration/restart.test.ts)            |
| A person can recover a draft after a connection failure      | [Playwright with a failed request](../../tests/e2e/chat.spec.ts)               |

`it.effect` runs on a test clock. Fork the work before advancing time so the parent can wake the child. Check the exit cause as well as the visible output. A crash could also stop the second chunk.

`just effect-lint` treats warnings and errors as failures. Use the workspace TypeScript version in your editor for the same plugin. The [tooling study](../research/16-effect-development.md) explains why CI runs the CLI separately from `tsc`.

## Live inference costs money

`@provider-smoke` runs against the local simulator by default. Only `just e2e-live` selects this case and reads `FIREWORKS_KEY` from the root `.env` for real inference. See [the template](../../.env.example). The server uses Fireworks Chat Completions and the DeepSeek 1017 Ultra Fast router. The test sends one synthetic question, checks the reply and reloads it from PostgreSQL.

The adapter caps outgoing requests at three per run and output at 128 tokens per request. The stream times out after 30 seconds. Playwright retries are off. Read the server log for request count and reported token usage before considering another paid run. CI uses only `just verify`.
