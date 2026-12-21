# P1.3: server-owned turns, typed HttpApi SSE and reconnect probes

**Verdict.** A server-owned turn with a UTF-16 cursor makes reconnect, replay and per-turn Stop work over real loopback SSE. Three detaches and three reconnects during one scripted generation produced the exact 78-code-unit answer, one terminal event and one provider start. A deliberately slow reader overflowed a bounded queue (capacity 2, 104 dropped offers) without blocking the producer, and replaying from its last contiguous cursor restored the exact remaining 6,881,280 code units of the 8,388,608-unit answer. Stop and detachment are different: detachment lets generation finish, Stop interrupts one turn and keeps its partial text. A process restart loses turns; a stale id fails with a typed 404 rather than an empty stream.

Worked in the disposable clone at `fc8075f` with Effect 4.2.1. No `.env`, live provider or shared database was used; `just verify` used its own isolated Compose databases.

## What runs

| File | Role |
|---|---|
| `packages/domain/src/p1.ts` | `HttpApi` contract: turn/history/event/stats schemas, typed errors, endpoints. |
| `apps/server/src/p1-fixture.ts` | In-memory turn hub: scripted producer, per-subscriber bounded queues, replay, Stop. |
| `apps/web/src/p1/client.ts` | Typed `HttpApiClient` factory used by the probes (and the browser, with a relative base URL). |
| `tests/unit/p1-sse.test.ts` | Seven loopback probes, each on an ephemeral port. |

```sh copy Copy commands
just setup
node_modules/.bin/vitest run tests/unit/p1-sse.test.ts   # 7 probes, about 5 s
just test                                                # 10 unit tests
just check                                               # format, lint, tsc, Effect diagnostics, arch
just verify                                              # check + unit + isolated integration + e2e
```

`just verify` passed: 17 files with 0 Effect diagnostics, 10 unit tests, 1 integration test, 2 Playwright tests. The prototype patch was applied with `git apply --unidiff-zero`; plain `git apply` misplaces its zero-context hunks. The patch's SQL persistence, Atom variant, bundle/timing scripts and web pages were removed; only the turn contract, fixture, client and probes remain.

## Event contract

`POST /turns` and `GET /turns/:id/stream?cursor=N` both return SSE. Every stream begins with exactly one `started` and ends with at most one terminal event. A cursor is a **UTF-16 code-unit offset**, matching JavaScript string indices.

| Event | Data | Meaning |
|---|---|---|
| `started` | `{turnId, question}` | Stream attached; same turn id on every reconnect. |
| `delta` | `{turnId, text, cursor}` | `cursor` is the answer length after appending `text`. Consecutive deltas are contiguous (`next.cursor === previous.cursor + text.length`) unless the queue dropped events. |
| `done` | `{turnId, answer}` | Producer completed; full answer. |
| `stopped` | `{turnId, answer}` | Stop interrupted the producer; partial answer retained. |

Typed failures before the stream starts:

| Error | Status | Fields |
|---|---|---|
| `P1TurnNotFound` | 404 | `{turnId}` |
| `P1CursorOutOfRange` | 400 | `{turnId, cursor, answerLength, reason}` with `reason` one of `negative`, `not-integer`, `future`, `splits-character`. |

`POST /turns/:id/stop` returns `{stopped}`; unknown turn is a typed 404, an already-finished turn is `{stopped:false}`. `GET /turns/stats` is fixture-only instrumentation: provider starts, completions, stops, opened/current subscriptions, replayed code units, live deliveries, dropped offers, max queue depth, saved turns and queue capacity.

Observed trace from one generation (fixture scripted reply, 250 ms chunks):

```
send         started delta@18                                  | providerCalls 1, live 1, subscriptions 1
reconnect 1  started delta@24                                  | replayed 0, live 2, subscriptions 2
reconnect 2  started delta@32 delta@45                         | replayed 8, live 3, subscriptions 3
reconnect 3  started delta@45 delta@78 done                    | replayed 53, live 5, subscriptions 4, subscribers 0
```

Raw frames from a finished turn (`GET /turns/:id/stream?cursor=0`):

```
event: started
data: {"turnId":"…","question":"When is the review? 🌍"}

event: delta
data: {"turnId":"…","text":"Message received. 你好，世界 🌍 café naïve résumé You wrote: When is the review? 🌍","cursor":78}

event: done
data: {"turnId":"…","answer":"Message received. 你好，世界 🌍 café naïve résumé You wrote: When is the review? 🌍"}
```

A finished turn replays its whole answer as one delta. Chunk boundaries are not part of the contract; only the cursor is.

## What each probe proves

1. **Reconnect.** Detach after the first chunk, reconnect at the live boundary (backlog empty, `replayed` unchanged), reconnect into a replay followed by live deltas (`replayed` and `live` both increase), then reconnect from cursor 0. The final stream is contiguous from 0 to 78, equals the exact ordered answer including `你好，世界`, `🌍`, `café` and `naïve`, and carries exactly one `done`. Across all four streams: one terminal event, `providerCalls 1`, `completed 1`, `stopped 0`, `saved 1`, `subscriptions 4`, `subscribers 0`.
2. **Second subscriber.** Two concurrent SSE subscriptions to one turn both receive the exact answer, each with one terminal event, from one provider start.
3. **Slow reader / queue bounds.** A typed consumer stops pulling for 600 ms while 128 × 64 KiB chunks stream. The socket and undici absorb about 1.5 MB, then the server's sliding queue (capacity 2) overflows: 23 contiguous chunks arrive, the next delta jumps, `dropped 104`, `maxQueueDepth 2`. The terminal still arrives with the full 8,388,608-code-unit answer, the producer completes (`providerCalls 1`, `completed 1`), and resuming at the last contiguous cursor (1,507,328) returns exactly the remaining 6,881,280 code units.
4. **Typed errors.** `-1`, `1.5`, `answer.length + 1` and a cursor inside the `🌍` surrogate pair fail with `P1CursorOutOfRange` and the expected reason; an unknown turn and an unknown Stop fail with `P1TurnNotFound`. None starts a provider or yields an empty stream. Replaying the finished turn still works.
5. **Stop vs detachment.** Detaching after the first delta lets the turn reach `done` with the full answer (`stopped 0`). Stop after the first delta returns `{stopped:true}`, emits one `stopped` terminal with `"Message received. "`, keeps that partial text on replay, and a second Stop returns `{stopped:false}`. Totals: two provider starts, one completion, one stop, two saved turns.
6. **Deliberate duplicate control.** Sending identical text twice creates two distinct turn ids, two provider starts and two saved turns. Text equality cannot identify a retry; only a turn id can.
7. **Restart.** A new process on the same port has no history; the old turn id fails with `P1TurnNotFound` and `providerCalls 0`. Losing active work fails loudly instead of replaying nothing.

## Negative controls

- **Deliberate duplicate send.** Two identical questions produced two turns and two provider starts. A retry cannot be recognized by text equality; a client must resume by turn id.
- **Paused reader at two sizes.** A raw paused SSE response at 640 KiB caused no drops because socket and undici buffers absorbed the stream; the typed consumer at 8 MiB overflowed the queue. The queue bound is real, but it is reached only after the transport buffer fills (about 1.5 MiB here).
- **Invalid cursors and unknown ids.** Negative, non-integer, future and surrogate-splitting cursors all fail with a typed 400; unknown resume and Stop fail with a typed 404. None silently clamps, returns an empty stream or starts a provider.
- **Stop after completion.** A second Stop on a finished turn returns `{stopped:false}` and adds no terminal event.
- **Process restart.** A stale turn id after restart fails typed instead of replaying nothing; an empty history is not mistaken for a completed turn.

## Backpressure and restart guarantees actually proved

**Proved, in one process:**

- Each subscriber has a bounded sliding queue; the producer never waits for a slow reader. When the queue is full, the oldest event is dropped and the newest (including the terminal) is kept.
- A dropped event is detectable without a new event type: the next delta's cursor is not `previous.cursor + text.length`. Resuming from the last contiguous cursor replays exactly the missing text.
- Subscriber cleanup is observable: `subscribers` returns to 0 after every detach, terminal and Stop, and `subscriptions` accounts for every opened stream across three reconnects.
- Detaching does not stop generation; Stop interrupts one turn, persists its partial answer and emits one terminal event.
- Replay after completion works from retained memory; the client can reattach after the generation ended.

**Not proved:**

- End-to-end backpressure for small answers: at 640 KiB the paused reader caused no drops because socket and undici buffers absorbed the stream. The bound only appeared once about 1.5 MB was buffered. The queue bound does not bound the HTTP response buffer.
- Durable active-turn state, retention/pruning, multi-instance fan-out or idempotent finalize across a process restart. The fixture is one process and memory only; there is no “too old” cursor because the whole answer is retained.
- SSE keepalive (configured at 15 s but never waited for), proxy buffering, real network loss, mobile CPU, client memory, or browser reconnect policy.
- Provider cancellation and failure taxonomy. Only scripted streams were stopped; a producer defect currently finalizes as `stopped` and is unexercised.
- Auth/tenant scoping, rate limits, and the `stats` endpoint (fixture-only, unauthenticated).
- `dropped` is counted when an offer sees a full queue; a concurrent take between the size check and the offer could overcount it slightly. The probes assert only that drops occurred, not an exact production drop rate.

## Installed source references

- `apps/server/node_modules/effect/src/http-api/HttpApiSchema.ts` — `StreamSse` (marked `@stability unstable`), named events and `keepAlive`.
- `apps/server/node_modules/effect/src/http-api/HttpApiBuilder.ts` — SSE encoder, reserved `effect/http-api/stream/failure` event, graceful `Queue.end` vs `Queue.shutdown`.
- `apps/server/node_modules/effect/src/http-api/HttpApiClient.ts` — `SuccessType` for SSE streams, SSE decoder, typed error decoding by status.
- `apps/server/node_modules/effect/src/encoding/Sse.ts` — SSE codec/parser.
- `apps/server/node_modules/effect/src/Queue.ts` — `sliding`, `offer`, `size`, `end`, `shutdown`.
- `apps/server/node_modules/effect/src/Stream.ts` — `fromQueue` excludes `Cause.Done` from the error channel.
- `apps/server/node_modules/effect/src/Schema.ts` — `TaggedError`.
- `apps/server/node_modules/effect/ai-docs/src/51_http-server/10_basics.ts` and `fixtures/api/Users.ts` — `HttpApiBuilder`/`HttpApiClient` wiring and `HttpApiSchema.status(404)` on a declared error.

## Recommendation

1. **Adopt the server-owned turn contract before the UI.** `send` creates a turn; every reconnect uses `resume` with a cursor, never `send`. The probes show `send` is not idempotent by design.
2. **Persist active turns and a retained cursor window.** The fixture proves the protocol, not durability. Production needs a durable active-turn record, idempotent finalize/save, and a typed “cursor expired” failure once retention prunes old text.
3. **Treat SSE as lossy and resumable, not durable.** Keep a bounded per-subscriber queue, drop oldest, and recover from the cursor gap. Do not rely on the transport to apply backpressure; large answers buffered about 1.5 MB before the socket stalled.
4. **Keep Stop and detachment separate.** Stop interrupts the provider, persists the partial answer and emits one `stopped`; a closed tab only removes a subscriber.
5. **Add the missing production pieces:** auth/tenant scoping, multi-instance fan-out, keepalive/proxy tests, real-network and mobile measurements, provider cancellation and a failure taxonomy.
6. **Keep the typed client if the bundle budget allows.** The P1.2 study measured about +64 KiB gzip over raw `fetch`; this spike shows the contract and error typing it buys, not a new bundle measurement.

## Gaps

In-memory, single-process fixture; no database, auth, retention or pruning; no browser UI; `stats` is test-only; no keepalive, proxy, mobile or cold-load measurement; provider failure and real cancellation are untested; the slow-reader result depends on socket buffering (about 1.5 MB here) and is not a latency measurement.
