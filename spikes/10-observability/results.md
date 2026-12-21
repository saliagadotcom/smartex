# P1.1: Can one run ID explain a failed conversation without its contents?

**Answer: yes for the failures tested here, using a server-generated run ID and allowlisted stage logs. Adopt the run ID and JSONL logs; defer in-memory trace capture/export.** Logs alone answered which stage failed, how the turn ended, how many deltas arrived and how long each stage took. Spans added parent/child structure and correlated SQL/provider internals, but no new failure reason, and they widen the sanitization surface.

This was an isolated spike at `08bef9b`, using the real handler, the scripted provider, an isolated PostgreSQL container and synthetic data. No `.env`, live provider calls, shared development database or external telemetry were used.

## What was visible before the change

The baseline e2e run sent `When is the review?`, received `Message received.`, waited for completion and reloaded the turn. It wrote no turn record. `server.log` contained only:

```text
API http://127.0.0.1:...
Browser http://127.0.0.1:5173/
```

The baseline failed-request test aborted the browser request. The server log was again empty; the only failure evidence was the browser console's generic `net::ERR_FAILED`. A missing browser event could not distinguish a disconnect from a provider failure or a SQL failure, and there was no ID to correlate anything.

## What the prototype adds

- A server-generated `x-smartex-run-id` response header, one UUID per accepted turn (`apps/server/src/index.ts`).
- JSONL logs with a fixed field allowlist: `runId`, `stage`, `reason`, `outcome`, `deltaCount`, `elapsedMs`, plus `ts` and `level` (`apps/server/src/observability.ts`).
- Spans named `conversation.send`, `provider.stream` and `database.save`, plus a terminal span event. The run ID is propagated to every child span through `References.TracerSpanAnnotations`, so SQL and provider spans correlate without retaining their attributes.
- A sanitized in-memory trace capture. Spans are reduced at `end` to name, IDs, timing, status, allowlisted `smartex.*` attributes and allowlisted `smartex.terminal` events. Exit values, causes, messages, stacks and all other attributes are never serialized.
- HTTP disconnect detection that records `http.response` / `client_disconnect` and deliberately does **not** interrupt the producer.
- An explicit stop seam on the server's return value (`api.stop(runId)`) that interrupts the turn fiber and records `stopped` / `explicit_stop`.

Source paths:

- `apps/server/src/index.ts` - run ID, stages, disconnect and stop handling.
- `apps/server/src/observability.ts` - logger, tracer, sanitizer and capture.
- `scripts/run.ts` - isolated `research` harness mode and telemetry log path.
- `tests/research/observability.test.ts` - scenarios, canary scan and overhead.
- `tests/e2e/chat.spec.ts` - browser payload separation and run ID header.

## Scenarios and observed outcomes

All runs used a fresh isolated database. `just research` ran 11 tests, all passing: one scanner control, seven turn scenarios, two overhead measurements and one artifact-wide scan.

| Scenario | Run IDs | Terminal telemetry | Result |
|---|---|---|---|
| Success and reload | 1 | `conversation.send ok`, provider `ok` delta 2, database `ok` | Turn persisted; 6 log lines |
| Empty provider reply | 1 | provider `ok` delta 0; conversation `failed` / `empty_reply` | No SQL stage, no row |
| Provider failure after 1 chunk | 1 | provider `failed` / `provider_stream_failed` delta 1; conversation `failed` | No SQL stage |
| SQL write failure | 1 | provider `ok` delta 2; database `failed` / `sql_write_failed`; conversation `failed` | No row; client body was empty |
| Client disconnect after 1 chunk | 1 | `http.response closed` / `client_disconnect`; provider `ok` delta 2; database `ok`; conversation `ok` | Producer completed and persisted |
| Explicit stop after 1 chunk | 1 | provider `stopped` / `explicit_stop` delta 1; conversation `stopped` | No SQL stage, no row |
| Two overlapping turns | 2 distinct | Each: provider `ok` delta 2, database `ok`, conversation `ok` | Both persisted; separate trace IDs |

The disconnect row is the important distinction. At 264 ms the response closed with `deltaCount: 1`; at 502 ms the provider still finished with `deltaCount: 2`, the database saved, and the conversation ended `ok`. The server did not claim cancellation from the closed browser connection.

The SQL failure row also exposed a product behavior gap: the server had written the deltas, but destroying the response after the SQL error discarded them, so the client received an empty body. Telemetry still recorded `deltaCount: 2` at the provider and SQL stages.

Totals: 49 scenario telemetry lines and 103 captured spans across the seven dumps. 37 spans carried the run ID; the rest were migration/driver spans from starting a fresh server per scenario. A success turn carried five run-scoped spans: the three named stages plus two SQL/driver spans.

## Sanitized sample

Success turn from the e2e run:

```json
{"ts":"2026-12-21T17:54:03.975Z","level":"INFO","runId":"b6861c21-8e03-406a-85dc-32f6893d1b80","stage":"provider.stream","reason":"none","outcome":"started","deltaCount":0,"elapsedMs":0}
{"ts":"2026-12-21T17:54:04.483Z","level":"INFO","runId":"b6861c21-8e03-406a-85dc-32f6893d1b80","stage":"provider.stream","reason":"none","outcome":"ok","deltaCount":2,"elapsedMs":507}
{"ts":"2026-12-21T17:54:04.497Z","level":"INFO","runId":"b6861c21-8e03-406a-85dc-32f6893d1b80","stage":"database.save","reason":"none","outcome":"ok","deltaCount":2,"elapsedMs":13}
{"ts":"2026-12-21T17:54:04.498Z","level":"INFO","runId":"b6861c21-8e03-406a-85dc-32f6893d1b80","stage":"conversation.send","reason":"none","outcome":"ok","deltaCount":2,"elapsedMs":523}
```

Provider failure sample:

```json
{"stage":"provider.stream","reason":"provider_stream_failed","outcome":"failed","deltaCount":1,"elapsedMs":103}
{"stage":"conversation.send","reason":"provider_stream_failed","outcome":"failed","deltaCount":1,"elapsedMs":105}
```

Sanitized success span (abridged):

```json
{
  "name": "provider.stream",
  "traceId": "3de77a973f42ee97b48fbb95682d9064",
  "spanId": "efbfcd877f258dce",
  "parentSpanId": "42f1aaa49363c36c",
  "durationMs": 502,
  "outcome": "ok",
  "attributes": {
    "smartex.run_id": "4c72776c-8aa0-4efa-802d-06fadd9a7142",
    "smartex.stage": "provider.stream",
    "smartex.outcome": "ok",
    "smartex.reason": "none",
    "smartex.delta_count": 2,
    "smartex.elapsed_ms": 501
  },
  "events": [{ "name": "smartex.terminal", "attributes": { "smartex.outcome": "ok" } }]
}
```

## Canary scan

Unique synthetic canaries were injected into the prompt, generated text, provider error message and stack, SQL values and a fake provider credential. The scanner searched every scenario log and serialized span dump.

- 13 canaries registered: 12 scenario canaries plus one positive-control canary.
- 22 artifact files scanned.
- 0 hits.
- Positive control: a serialized span event carrying a canary was detected (1 hit); the clean fixture produced 0 hits.

The SQL test also proved the database error itself contained the canary: a manual insert that violated the temporary check constraint returned the canary on `psql` stderr. That error text never appeared in telemetry. The provider failure used `Effect.die(new Error(...))`; its message and stack canaries were present in the defect but absent from the captured span.

Browser payloads stayed separate. The e2e test recorded `run-id: ... prompt: When is the review?` in `browser.log` and asserted that `telemetry.log` contained the run ID but not the prompt.

## Logs alone versus trace capture

| Capability | JSONL logs | Logs + in-memory spans |
|---|---|---|
| One run ID across stages | Yes | Yes |
| Which stage failed and why | Yes | Yes |
| Terminal outcome | Yes | Yes |
| Delta count and elapsed time | Yes | Yes |
| Parent/child and trace ID | No | Yes |
| SQL/provider internal spans | No | Yes, reduced to run ID |
| Memory cost | File only | Up to 500 spans, configurable |
| Exposure surface | Fixed fields | Span names, events, allowlist |
| Setup | Logger layer | Logger + tracer layer |

The logs answered the support question for every tested failure. Spans were useful for proving stage nesting and for tying unnamed SQL spans to a turn, but they did not change the diagnosis. The trace capture also captured migration spans when each scenario started a server; a long-lived server would migrate once, reducing that noise.

## Overhead

Per-event microbenchmark, 2,000 events per sample, median of three runs:

| Mode | Median ms/event |
|---|---|
| Telemetry disabled | 0.0024 |
| Logs only | 0.0271 |
| Logs + trace | 0.0278 |

The logs and logs+trace medians are within 3% of each other; at this scale the sanitized span capture added no measurable cost beyond writing the log line. A turn emits six log events, about 0.16 ms of logging before HTTP and PostgreSQL work.

End-to-end benchmark, 50 requests per round, six rounds, first round discarded, median:

| Mode | Median ms/request |
|---|---|
| Telemetry disabled | 3.40 |
| Logs only | 3.51 |
| Logs + trace | 4.15 |

The round spread was larger than the differences (disabled rounds ranged from 121 to 205 ms per 50 requests; logs+trace rounds from 156 to 245 ms). A second run measured 4.24 / 4.28 / 4.37 ms per request, which shows how much the host moved between runs. Treat the end-to-end difference as indicative, not precise; the HTTP and PostgreSQL path dominates.

## Limitations and skipped cases

- No live Fireworks call was made. The real `fireworks` Layer and `@effect/ai-openai-compat` spans were not exercised; a live provider may add its own span attributes containing prompts, which the sanitizer would drop but which should be reviewed against the allowlist before export.
- No real Stop endpoint or UI exists. `api.stop(runId)` is a harness seam. A browser disconnect is not treated as cancellation; the product still needs an explicit stop control before claiming a turn was stopped.
- The existing e2e failed-request test aborts in the browser before any server request, so it has no run ID and no server telemetry. The disconnect scenario uses a real in-flight request and is the evidence for HTTP disconnect behavior.
- A provider that silently ends after one chunk without an error is indistinguishable from a short answer. The prototype records `ok` with `deltaCount: 1`; it does not claim interruption.
- The 30-second timeout path was not exercised. The classifier maps `TimeoutError` to `reason: "timeout"`, but that branch has no scenario test.
- The in-memory capture is a bounded array, not a durable store. It is process-local and disappears on restart. The logger writes synchronously with `appendFileSync`; a production logger should batch or use a non-blocking sink. The telemetry logger also replaces the default Effect logger in this prototype; production should merge it with the existing logger.
- The raw Effect span still holds its original attributes until the fiber releases it. The capture stores only the sanitized projection, but an exporter must never serialize the raw span.
- The client received an empty body after the SQL failure even though deltas had been produced. That is existing response behavior, not a telemetry defect.
- `just verify` covers the unit, integration and e2e suites. The research scenarios are separate under `tests/research` and run with `just research` so they cannot disturb the integration test's exact-history assertion.

## Reproduction

```bash copy
just setup
just research          # isolated PostgreSQL, 11 research tests, telemetry under .test-results/<run>/
just verify            # static checks, 3 unit, 1 integration, 2 e2e
just e2e --grep 'conversation streams and survives reload'
```

Research artifacts: `.test-results/<run>/p1-*.log`, `p1-*-spans.json`, `p1-canary-scan.json`, `p1-overhead.json`, `p1-micro-overhead.json`. E2E artifacts: `telemetry.log`, `browser.log`, `report/`.

## Recommendation

Adopt the `x-smartex-run-id` header and the allowlisted JSONL stage logs now. They answer the P1.1 question with a small, fixed exposure surface and negligible per-turn cost. Keep the span names, run-ID propagation and sanitizer in the prototype for review, but defer in-memory trace capture and any OTLP export until a concrete need for cross-span latency or provider-internal diagnosis appears. If trace capture is adopted, keep the allowlist, never serialize exit causes or raw span attributes, bound the buffer per run, and add a second review of provider spans before enabling export.
