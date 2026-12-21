# Spike 01: Fireworks compatibility

A reproducible comparison of three ways to send one text-only chat turn to
Fireworks from TypeScript:

- **direct** — `fetch` plus a hand-written SSE parser.
- **effect** — Effect 4 with a hand-written `LanguageModel` over `effect/http`.
- **effect-compat** — Effect 4 with the shipped `@effect/ai-openai-compat` provider.
- **pi** — the model layer Rivet's `@rivet-dev/pi` 0.5.9 pins
  (`@earendil-works/pi-ai` 1.7.0), OpenAI-completions API.

The findings, measurements and limits are in
[`docs/research/spikes/01-fireworks-compatibility.md`](../../docs/research/spikes/01-fireworks-compatibility.md).

## Pinned set

`effect@4.2.1`, `@effect/ai-openai@4.2.1`, `@effect/ai-openai-compat@4.2.1`,
`@earendil-works/pi-ai@1.7.0`, Node 26.10.0, macOS arm64. The lockfile is
committed.

## Offline is the default

Every leg takes its base URL from the runner. Offline, that is a local mock that
speaks the parts of the Fireworks chat-completions API this spike uses: bearer
auth, `max_tokens`/`max_completion_tokens`, `response_format` JSON schemas,
trailing usage on streams, and `data: [DONE]`. It records request metadata to
`out/mock-requests.jsonl` (never header values) and rejects any other path with
404.

```sh
npm ci
npm run check                      # full 4 x 3 matrix + invariants; no live request
npm run probe:effect-responses     # shows @effect/ai-openai calling /responses
npm run probe:gate                 # proves the cap and the auth/quota stop
```

`npm run check` asserts one endpoint, the pinned model, the 512-token cap, no
tools, `reasoning_effort: "none"`, valid JSON in every JSON cell, and that the
live ledger did not move.

## Live is opt-in and capped

```sh
npm run live -- --providers=direct --scenarios=simple
npm run live -- --scenarios=stream,json
```

Rules the runner enforces, not just documents:

- Only `POST https://api.fireworks.ai/inference/v1/chat/completions`, only
  `accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast`, with
  `max_tokens: 512` and `reasoning_effort: "none"`.
- No tools, no redirects (`redirect: "error"` in every leg), no automatic
  retries (pi-ai's provider retry defaults to 0; nothing calls `Effect.retry`).
- At most **10** live POSTs for the whole spike. `out/live-ledger.json` reserves
  each request before it is sent; the eleventh is refused with exit code 2.
- An auth, quota or rate-limit failure writes `out/live-stop.json` and every
  later live run refuses to start. Delete that file only to acknowledge the
  failure; it is the record, not a switch.
- The key comes from the repository root `.env` (`FIREWORKS_KEY`) at request
  time. It is never printed, logged or written to a result file.

`out/` is gitignored and holds the ledger, the stop record, the mock request log
and `debug.log` (timestamps and operation names only).

## Results

`results/` holds the raw run files: one offline matrix and the live runs in the
order they were made. `results/live-2026-12-21T03-58-58-033Z.json` is the first
live request; the last is `results/live-2026-12-21T04-00-21-923Z.json`.

## Layout

```
src/config.ts              endpoint, model, caps, paths
src/scenarios.ts           three synthetic prompts and the JSON schema
src/live-gate.ts           key loading, request ledger, stop record
src/classify.ts            status-to-error-kind mapping
src/mock-fireworks.ts      local protocol mock
src/run.ts                 CLI runner
src/check.ts               offline end-to-end assertions
src/probes/                the two offline probes
src/providers/             direct, effect, effect-compat, pi
```
