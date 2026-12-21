# P1.2 frontend: typed HttpApi, SSE and Atom for one real conversation

**Verdict.** Typed HttpApi plus SSE is what makes reload/resume and per-turn Stop possible, but the current `/api/turns` server cannot express either behavior. On a controlled fixture the transport costs **+189.8 KiB raw / +64.3 KiB gzip** of initial JavaScript over the existing composer (about 1.9×). Adding `@effect/atom-react` for shared turn state costs a further **+19.4 KiB raw / +6.0 KiB gzip** and changed neither behavior nor measured latency in this one-component prototype. Adopt the server contract first, then decide whether the typed client fits the bundle budget, and add Atom only when shared state actually exists.

Worked in a disposable clone at `08bef9b`; parent and sibling clones were not modified. No `.env`, live provider calls, shared dev database or external service was used.

## What A, B and C are

| Variant | UI and state | Transport | Backend |
|---|---|---|---|
| A | exact existing `apps/web/src/main.tsx`; React `useState` | `fetch` + `TextDecoderStream`, raw text | existing `apps/server/src/index.ts` |
| B | shared `ConversationView`; React `useState` | Effect 4.2.1 typed `HttpApiClient` + SSE | controlled fixture `apps/server/src/p1-fixture.ts` |
| C | same view; `@effect/atom-react` writable atoms for turn state and draft | same `client.ts` as B | same fixture as B |

B and C share `apps/web/src/p1/view.tsx`, `state.ts` and `client.ts`. C differs from B only by replacing `useState` with `useAtom` on `conversationAtom`/`draftAtom` and wrapping the root in `RegistryProvider` (+9 lines, one package).

The fixture is clearly separate from production. It adds turn ids, `started`/`delta`/`done`/`stopped` SSE events, a UTF-16 cursor, `GET /turns/:id/stream?cursor=`, `POST /turns/:id/stop`, active turns in history, a server-owned producer, and a fixture-only stats endpoint. Completed turns go to an isolated PostgreSQL table `p1_turns`; active turns live in one process. The real server has none of those endpoints or identities.

Payload and behavior were held constant where possible: the POST body is the same JSON string (`"When is the review?"`), the scripted reply text and 250 ms cadence are the same, CSS/React/Vite production settings are shared, and the response changes only from raw text to an SSE envelope. B/C add Stop and clear the draft when a turn starts (the question now belongs to the turn); A keeps its existing draft behavior.

## Bundle cost

Production Vite 7.3.8 build, minified, no source maps. `zlib.gzipSync(..., { level: 9 })` for every file. Initial = entry plus static imports from the Vite manifest; total = every emitted JS file. No dynamic imports were added, so initial = total in every variant.

| Build | Initial/total raw | Initial/total gzip | Delta |
|---|---:|---:|---:|
| A (fetch) | 224,755 B (219.5 KiB) | 70,053 B (68.4 KiB) | — |
| B (typed HttpApi + SSE) | 419,140 B (409.3 KiB) | 135,907 B (132.7 KiB) | **B−A +194,385 B (+189.8 KiB), +65,854 B (+64.3 KiB) gzip** |
| C (B + Atom) | 438,998 B (428.7 KiB) | 142,020 B (138.7 KiB) | **C−B +19,858 B (+19.4 KiB), +6,113 B (+6.0 KiB) gzip** |

A second shared build, where all three pages are built together, attributes the chunks:

| Chunk | Raw | Gzip | Contents |
|---|---:|---:|---|
| `style-*.js` | 222,966 B | 69,214 B | React 19.3.1 + ReactDOM; shared by A/B/C |
| `view-*.js` | 196,785 B | 66,738 B | Effect client, Schema, Stream, HttpApi, view/state/client; B/C only |
| `c-*.js` | 19,096 B | 6,532 B | `@effect/atom-react` + Atom registry; C only |
| `b-*.js` | 1,304 B | 678 B | B entry |
| `a-*.js` | 2,346 B | 1,183 B | A entry and exact composer |
| `style-*.css` | 1,167 B | 606 B | unchanged CSS, shared by all |

Shared-build initial closures: A 225,312 B / 70,397 B gzip; B 421,055 B / 136,630 B gzip; C 438,847 B / 142,484 B gzip. The shared build confirms the same deltas within chunk-boundary noise: B−A +191.2 KiB raw/+64.7 KiB gzip, C−B +17.4 KiB/+5.7 KiB.

**Lazy chunks:** none. Every emitted JS chunk is statically imported by its page; there are no `dynamicImports` in the manifest. The full transport and Atom costs are therefore paid on first load, not deferred.

The React baseline is large (about 220 KiB raw) but constant. The typed transport is the meaningful new cost: roughly the same size again as the entire existing app.

## Time to first visible chunk and completion

Method: production preview build over loopback; Playwright `addInitScript` records submit time, a `MutationObserver` on `document` records the first non-`…` answer text and the moment status leaves “Receiving reply…”. 10 runs per variant, each a fresh question in the same page, after warm load. Scripted producer sleeps 250 ms before each of two chunks.

| Variant | n | First visible chunk, mean / median (range) | Completion, mean / median (range) |
|---|---:|---:|---:|
| A | 10 | 258 / 258 ms (255–262) | 518 / 518 ms (512–523) |
| B | 10 | 259 / 259 ms (257–260) | 520 / 518 ms (512–530) |
| C | 10 | 257 / 257 ms (255–259) | 518 / 518 ms (512–520) |

Differences are 0–2 ms, below this harness's noise. SSE and Atom did not add measurable per-chunk latency once the page was loaded. This does **not** measure cold-load time; the bundle table is the cold-load proxy. No network latency, CDN, Brotli, HTTP/2 or mobile CPU was tested.

## Browser evidence (Playwright, production preview)

Six tests per phase, phase-gated by design (three skipped in the timing phase, two in the resume phase). All passed. Browser checks used the real composer, not a mock.

- **Same composer:** form, header and ready-state status are byte-identical across A/B/C. Start screenshots for each.
- **Send and reload:** “When is the review?” for each variant; first chunk observed as “Message received.”; completion observed as “Message received. You wrote: …”; reload shows exactly one article for that question and an empty draft. For B/C, provider calls, completions and persisted rows each increase by 10 over the 10 runs.
- **Mid-stream reload/resume (B/C):** reload after the first chunk shows the in-flight turn, status “Receiving reply…”, then completes to the full answer exactly once. Provider calls +1, completions +1, persisted +1. No duplicate text.
- **A mid-stream reload:** after reload A shows no “Receiving reply…” state and keeps the sent question as a draft (`a-reload-in-flight.png`). The in-flight turn is absent until the server finishes and the user reloads again. This is the missing-contract behavior, not a test artifact.
- **Explicit Stop (B/C):** two turns; Stop on the second leaves the first complete and persists the second partial answer (“Message received.”). Provider calls +2, completions +1, stops +1, persisted +2. Reload keeps both.
- **Draft survival on failure (A/B/C):** aborted POST shows “Reply interrupted…”, restores the question in the input, and the draft survives reload.

Screenshots are in `.test-results/p1/e2e/`: `stream-a.png`, `stream-b.png`, `resume-b.png`, `resumed-b.png`, `stopped-b.png`, `a-reload-in-flight.png`, `interrupted-b.png`.

## Node-only probes (Vitest, real HTTP loopback)

`tests/unit/p1-fixture.test.ts` runs the fixture with in-memory persistence and inspects raw SSE frames. Three tests, all passing:

1. **Producer outlives subscription:** while subscribed, stats show `providerCalls: 1`, `subscribers: 1`, `completed: 0`. After the client cancels, `subscribers: 0`, `completed: 0`. After 800 ms, `completed: 1`, `persisted: 1`. Subscription cleanup and producer finalization are separate.
2. **Cursor resume:** after receiving `started` and the first delta at cursor 18, resume at 18 returns exactly `You wrote: Second question` as the suffix, no repeated `Message received.`, then `done` with the full answer. `providerCalls` is unchanged across the resume; completions and persisted rows increase by one.
3. **Stop targets one turn:** first turn completes, second is stopped after its first delta. First remains `done` with its full answer; second is `stopped` with `Message received.`. Provider calls +2, completions +1, stops +1, persisted +2.

Raw frames show `started` immediately, the first `delta` at ~250 ms, and the second `delta` plus `done` at ~500 ms.

## What the current server cannot support

`apps/server/src/index.ts` exposes only `GET /api/turns` (saved history) and `POST /api/turns` (raw text chunks). It has no turn id, status, cursor, SSE event names, resume endpoint, Stop endpoint, or active-turn history. It appends to a local `answer` string and saves only after the stream ends. A client disconnect drops the subscription; the server keeps producing and saves, but the client has no way to identify, resume or stop that turn. That is why B/C require the fixture and why A's mid-stream reload loses the turn.

The fixture's missing production pieces: durable active-turn state across process restart, multi-instance fan-out, idempotent finalize/save, verified remote provider cancellation (only scripted streams were tested), auth/tenant scoping, reconnect/backoff policy, SSE proxy/keepalive behavior, and an error taxonomy for failed finalization. The fixture's in-memory hub is one process only.

## API and peer verification

- Installed `effect` 4.2.1 in the workspace. Verified `effect/http-api` exports `HttpApi`, `HttpApiGroup`, `HttpApiEndpoint`, `HttpApiBuilder`, `HttpApiClient`, `HttpApiSchema.StreamSse`; `effect/encoding` exports `Sse`; `effect/reactivity` exports `Atom`. No `effect/unstable/*` import was used.
- `HttpApiSchema.StreamSse` is marked `@stability unstable` in installed source. It encodes named events and a reserved `effect/http-api/stream/failure` event.
- `@effect/atom-react` 4.2.1 peers: `react >=19 <20` (resolved 19.3.1), `effect ^4.2.1` (4.2.1), `scheduler >=0.25 <0.29` (0.28.0, via ReactDOM). All satisfied; scheduler was not added directly.
- `@effect/platform-node` 4.2.1 is used only by the fixture server, not by the browser bundle. Its peer is `effect ^4.2.1`.

Package changes: `apps/web` adds `effect@4.2.1` and `@effect/atom-react@4.2.1`; `apps/server` adds `@effect/platform-node@4.2.1`; `pnpm-lock.yaml` grows by 150 lines. `packages/domain` and `packages/database` add prototype modules but no new package dependencies.

## Complexity

| Area | A | B | C |
|---|---:|---:|---:|
| Client source | 114 lines | 88 + 84 view + 52 state + 44 client = 268 | 97 + same 180 shared = 277 |
| Server/contract | existing | 67 domain + 323 fixture + 32 database = 422 | same |
| New runtime packages | 0 | 2 (web effect, server platform-node) | 3 (+ atom-react) |

Total prototype, including tests and harness: about 1,595 lines. B/C require a turn contract, event schema, cursor semantics, producer lifetime and Stop; A requires none. C is only 9 lines larger than B but adds an unstable package and a registry/provider concept. For a single component, React state is simpler; Atom pays off only when several components or non-React writers share turn state.

## Failures and gotchas

1. **Closing a subscriber queue with `Queue.shutdown` turned completion into an SSE failure.** The client received `event: effect/http-api/stream/failure` with an `Interrupt` cause instead of `done`. `Queue.end` (graceful) fixed it; `HttpApiBuilder` encodes stream interruption as that reserved failure event, so producer/finalizer code must end queues deliberately.
2. **HttpApi group layers carry request-level service requirements.** `HttpApiBuilder.group` leaves `Request<"Requires", Turns>`, not plain `Turns`; providing `Turns` to the group layer still left `Layer<never, ServeError, Turns>`. The service must be provided to the `HttpRouter.serve` layer, after `serve`, which converts the request marker into a normal requirement.
3. **The first harness blocked its own servers.** Running Playwright with `spawnSync` froze the Node event loop that served Vite preview and the fixture, so `page.goto` hung. Async `spawn` fixed it. Fixed ephemeral ports were introduced in the same change; port 0 was not independently diagnosed.
4. **A mid-stream reload initially restored the sent question as a draft.** B/C now clear `sessionStorage` at send and restore it only on failure; A keeps its old behavior. The `a-reload-in-flight.png` screenshot shows A's draft and missing turn.
5. **Playwright init scripts cannot observe `document.documentElement` before the parser creates it.** The observer silently failed; observing `document` fixed the timing capture.
6. **Vite warns that `"use client"` directives in `@effect/atom-react` dist are ignored.** Harmless for this client-only build; no behavior change observed.

## Recommended adoption sequence

1. **Do not ship B/C against today's endpoint.** First add the server contract: turn id, status, cursor, active-turn history, SSE event schema, resume, Stop, and a producer owned by the server rather than the request. Prove it with the Node probes and the existing browser reload/stop tests.
2. **Then adopt typed HttpApi + SSE (B) if the budget allows.** It buys compile-time endpoint/event agreement, decoded named events and a real resume/stop path. Budget about **+190 KiB raw / +64 KiB gzip** on top of today's 220 KiB/68 KiB initial JS. If that is too much, keep raw `fetch` and decode the same event schema with `Schema`, or lazy-load the transport; neither alternative was measured here.
3. **Add Atom (C) only when shared turn state exists.** Its marginal cost is small (+19 KiB raw/+6 KiB gzip) but it did not improve timing or behavior in one component. Use it for a turn store read by transcript, composer and status, or written by non-React code; otherwise keep B's React state.
4. **Harden before production:** durable active-turn storage, multi-instance fan-out, idempotent finalize, provider cancellation (not just scripted interruption), SSE keepalive/proxy behavior, reconnect/backoff, auth and failure taxonomy.
5. **Re-measure on the real network** with Brotli, cold cache and a mobile profile; this study used loopback, gzip level 9 and a warm page for timing.

## Reproduce

```sh copy Copy commands
just setup
node scripts/p1-build.ts          # 3 standalone builds + 1 shared build; writes .test-results/p1/bundle.json
node scripts/p1-e2e.ts            # isolated Postgres, both fixtures, production preview, Playwright
node scripts/p1-timing.ts         # writes .test-results/p1/timing-summary.json
just test                         # includes tests/unit/p1-fixture.test.ts
just verify                       # formatting, lint, tsc, Effect diagnostics, arch, unit, integration, existing e2e
```

`P1_SKIP_BUILD=1 node scripts/p1-e2e.ts` reuses the last shared build; omit it after changing client code. `scripts/p1-e2e.ts` starts and stops its own Compose project and closes both fixtures and both preview servers. The isolated database is named `smartex-p1-<uuid>` and is removed with `compose down -v`.

## Sources

- Installed Effect 4.2.1: `apps/server/node_modules/effect/src/http-api/HttpApiSchema.ts` (`StreamSse`), `HttpApiBuilder.ts` (SSE encoder and reserved failure event), `HttpApiClient.ts` (`SuccessType` and SSE decoder), `encoding/Sse.ts` (event codec/parser).
- Installed `@effect/atom-react` 4.2.1: `dist/Hooks.d.ts`, `dist/RegistryContext.d.ts`; package peers.
- `docs/research/16-effect-development.md`, especially its React/Atom follow-up and the earlier study at https://ampcode.com/threads/T-01a299aa-598b-75aa-9a76-702fc9afc562.
- Prototype sources: `packages/domain/src/p1.ts`, `packages/database/src/p1.ts`, `apps/server/src/p1-fixture.ts`, `apps/web/src/p1/*`, `tests/p1/p1.spec.ts`, `tests/unit/p1-fixture.test.ts`, `scripts/p1-*.ts`.
