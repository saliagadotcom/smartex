# M1 delivery and acceptance

**Waves A–E delivered first run and the shared shell.** See the [closeout](#wave-e-engineering-closeout) and [remaining product decisions](README.md#decisions-before-product-sign-off). The original schedule below records dependencies.

## Each task has one writer

Paths below are proposed ownership areas, not instructions to create empty modules. The coordinator owns `package.json` files, `pnpm-lock.yaml`, `justfile`, `scripts/run.ts`, shared test configuration and application entry points. Agree on dependency versions, development routing and browser-safe exports once. Use `just pnpm` for dependency changes. Do not edit another track's files to unblock a task.

| Wave | Task | Requires | Owner and output | Exit check |
| --- | --- | --- | --- | --- |
| A | M1.1 | None | UI: `apps/web/src/ui/` and theme styles. Expose the form frame and accessible primitives. | Compare reference widths, tab order and focus states in an isolated rendering. |
| A | M1.2 | None | Contracts: `packages/domain/src/` and `tests/unit/access-contract.test.ts`. Publish schemas, operations and example outcomes. | `just test`, `just check`; browser imports no server code. |
| B | M1.3 | M1.2 | Storage: `packages/database/src/` and `tests/integration/installation.test.ts`. Add migration and transactional operations. | `just integration`; independent readers verify commit, conflict and rollback. |
| B | M1.4a | M1.1, M1.2 | Access UI: `apps/web/src/access/` and `tests/unit/access-state.test.ts`. Render setup and login against typed scripted outcomes. | Check every state transition, late response and form boundary in the [access spec](first-run.md). |
| B | M1.5 | M1.1 | Shell: `apps/web/src/shell/` and `tests/e2e/shell.spec.ts`. Own navigation, drawer and profile slots. | Check responsive and keyboard paths with fixture content. |
| B | M1.6 | M1.1 | Preferences: `apps/web/src/preferences/`, `apps/web/src/i18n/` and `tests/unit/preferences.test.ts`. Own display state, dictionaries and popover. | Check defaults, storage failures, locale fallback and reset. |
| C | M1.4b | M1.2, M1.3 | Server: `apps/server/src/access/` and `tests/integration/access.test.ts`. Compose access logic and real handlers. | Verify generated client, two servers, lost reply and restart. |
| C | M1.7a | M1.4a, M1.5, M1.6 | Web integrator: `apps/web/src/main.tsx`, `apps/web/index.html` and `tests/e2e/preferences.spec.ts`. Wire access, shell and preference slots. | Both sizes and translated states work with scripted HTTP outcomes. |
| D | M1.7b | M1.4b, M1.7a | Coordinator: `apps/server/src/index.ts`, harness, `tests/e2e/first-run.spec.ts` and development docs. Connect real services, verify the demo and restore. | Run the acceptance matrix below on the integrated revision. |

Before B, freeze the shared UI boundary: the shell accepts page content, preference controls and a sign-out action. Preferences owns appearance choices; the shell owns drawer visibility. Access UI consumes the typed client and reports access state without importing either feature. The web integrator supplies these dependencies. Before C, settle the operator channel and session mechanism. Only the coordinator changes shared entry points or assigns them to the named integrator for that wave.

## Preserve the feedback loop

- During A, the coordinator prepares a test-only browser entry for isolated renders and a way to run independent database scenarios. During B, move the simulator smoke tests to their isolated entry before C changes the product root. During C, exercise the access handlers with the integration harness before D mounts them in the application.
- The current simulator and its smoke tests use `/` and `/api/turns`. Keep the simulator reachable in an isolated development/test entry point when the product takes over `/`. Update [browser smoke tests](../../../tests/e2e/chat.spec.ts) and the [runner](../../../scripts/run.ts) together. Keep both scripted regression cases. Do not expose a simulator shortcut in the product or turn it into the post-login destination.
- Preserve the [workspace boundaries](../../development/04-architecture-rules.md). Use public `@smartex/*` exports. Keep reference fixtures, mock implementations and test helpers outside application imports. Run `just arch` whenever dependencies change.
- Use a fresh disposable database per independent setup scenario. The current harness supplies a database per command, not per test. Isolate scenarios explicitly and close servers and pools in `finally`. Never reset `smartex-dev`. Adapt the [restart pattern](../../../tests/integration/restart.test.ts) rather than depending on test order.
- Use synthetic data and scripted services. Ensure retained screenshots, traces and logs contain no real credentials or session material. Use the [testing guide](../../development/03-testing.md) to inspect failed runs. No paid inference is required.

## M1.7 acceptance matrix

| ID | Exercise | Evidence required |
| --- | --- | --- |
| A1 | Fresh startup, pending status, API offline, database unavailable after startup, recovery | Playwright checks the form stays hidden until a confirmed fresh response and Retry recovers. Distinguish simulated outages from real service failures. |
| A2 | Invalid, valid and simultaneous initialization, interruption before commit, lost reply after commit | Contract and PostgreSQL tests show no partial writes, one owner, no overwrite and a safe reread. |
| A3 | Setup, sign-out, sign-in, expired access, browser Back and restart | Real browser/API journey with independent browser contexts. Check visibility, redirects and persisted state separately. |
| A4 | Desktop, phone, breakpoint edges, drawer resize, keyboard search, focus and zoom | Inspect matched captures against the [interface spec](interface.md). Exercise interactive behavior through DOM and focus assertions. |
| A5 | Settings, reset, French reload, sibling tab, blocked storage and fresh profile | Check applied styles, language and persistence independently. Confirm no server-side synchronization is required. |
| A6 | Repeat migrations, restart and isolated backup restoration | Compare original and restored synthetic owner and installation records. A successful health response alone is insufficient. |
| A7 | Simulator and dependency regressions | Existing scripted smoke tests pass, imports remain acyclic, and a fresh checkout follows the documented setup. |

Run `just test` and `just check` during development, `just integration` for real SQL and `just e2e` for browser integration. Run `just verify` once on the integrated revision. Record A1–A7 as passed, failed or blocked with revision, environment, evidence and remaining gaps. Apply the [review checklist](../../development/08-review.md) and require independent review and CI on the integrated commit before marking M1 complete. Do not claim the current simulator test run proves any new M1 behavior.

## Wave D passed local acceptance

Base `464cf57`, integrated code `9e0ed70`. On macOS arm64 with Node 26.10, Chromium and disposable PostgreSQL 18, a clean checkout passed `just setup` and `just verify`: 45 unit, 19 integration and 22 browser tests. No paid inference or shared development database was used.

| ID | Local result | Evidence |
| --- | --- | --- |
| A1 | Passed | `first-run.spec.ts` held then aborted the initial status request. Separately, disconnecting the API's PostgreSQL connection after startup produced HTTP 503 and no form. Reconnecting and clicking Retry restored setup. |
| A2 | Passed | `installation.test.ts` and `access.test.ts` covered invalid requests, two servers racing, rollback and lost replies. A second browser received 409 and returned to sign-in. |
| A3 | Passed | `first-run.spec.ts` used real HTTP for setup, reload, logout, Back, sign-in and cookie loss. `access.test.ts` checked server-side expiry. A separate Chromium run restarted the API after logout and confirmed the original password still worked and setup stayed closed. |
| A4 | Passed | `shell.spec.ts` exercised desktop and phone widths, 767/768, resize, keyboard and focus. A separate Chromium run at 200% zoom with scripted signed-in status reached Restore Defaults and returned focus on Escape without horizontal overflow. |
| A5 | Passed | `preferences.spec.ts` used scripted access and real browser storage. French appeared in the sibling tab only after reload. Reset, blocked storage and independent profiles passed. |
| A6 | Passed | `restart.test.ts` rejected repeat setup after restart. `installation.test.ts` repeated migrations and restored synthetic owner and installation records into a separate empty database. This checks record recovery, not an operational backup system. |
| A7 | Passed | Both simulator smoke tests passed at `/simulator.html`. The clean checkout passed dependency checks across 119 modules. |

Independent review caught a report-retention risk and a cleanup ordering bug. Disposable tests now use a synthetic proof. Development uses a random token in an owner-only temporary file. Cleanup attempts both server shutdowns even if file removal fails.

## Wave E engineering closeout

`21a8d4a` → `be90f36` completes the visual pass. Local `just verify` passed 53 unit, 19 integration and 23 browser tests. A1–A7 retain the Wave D evidence above; the manual outage and zoom runs were not repeated in Wave E. The production web build passed. No paid provider calls ran.

- A4: [14 paired views](https://ampcode.com/artifacts/m1-visual-review-c0c2ce9d-2a5b-4735-8601-71c3b840f108?version=2) compare scripted states at 1280 × 900 and 390 × 844. Playwright checks navigation, rail and drawer icon spacing, preference sizing and focus. These checks do not establish pixel parity across entire pages.
- A5: first-run strings and navigation now cover English and eight translations. Browser checks cover French reload and translated form layout. Only Geist is bundled.

**Release remains separate.** The SmartEx mark, account label, private-file setup instructions and provisional terms await final approval. The current Dashboard fallback and single company option are fixtures. The [M2 proposal](../m2/README.md) addresses routing and company selection. Require independent review and green CI on the integrated revision before sign-off. See [first run](../../development/01-getting-started.md) and [test commands](../../development/03-testing.md).
