# Fireworks for a standalone chat server

**Use direct HTTP, or `@effect/ai-openai-compat` when the server is Effect-native; Rivet's model layer reaches the same model only after its catalog entry is overridden, and it always streams.** Ten live requests, one per cell, all succeeded: a streamed 98-token answer took 471–534 ms end to end with the first token at 409–475 ms, and every leg returned valid JSON and token usage. The spike used the whole live budget, so every number below is one sample, and the shipped provider's non-streamed and JSON turns were not measured live.

This brief compares three transports for one text-only chat turn against `accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast` on `/chat/completions`: plain `fetch`, Effect 4's AI stack (measured with the shipped compat provider and with a hand-written one), and the model layer Rivet's `@rivet-dev/pi` pins. Research date: 2026-12-21. The pinned set is `effect@4.2.1`, `@effect/ai-openai@4.2.1`, `@effect/ai-openai-compat@4.2.1` and `@earendil-works/pi-ai@1.7.0` on Node 26.10.0, macOS arm64. The working tree is [`spikes/01-fireworks-compatibility/`](../../../spikes/01-fireworks-compatibility/README.md); raw runs are in `results/`.

The request rules were fixed before the first call: one endpoint, one model, no tools, no redirects, no automatic retries, 512 generated tokens at most, and 10 live POSTs for the whole spike. Every leg was built and debugged against a local protocol mock first, so all 10 live requests bought a measured cell.

## What each leg actually calls

| Leg | Package and API | Endpoint | Streaming | Structured output | Source |
| --- | --- | --- | --- | --- | --- |
| direct | `fetch` and a hand-written SSE parser | `/chat/completions` | opt-in | hand-built `response_format`, hand-checked JSON | [`direct.ts`](../../../spikes/01-fireworks-compatibility/src/providers/direct.ts) (184 lines) |
| effect | Effect 4 `LanguageModel` implemented over `effect/http` | `/chat/completions` | opt-in | `generateObject` over a `Schema` | [`effect.ts`](../../../spikes/01-fireworks-compatibility/src/providers/effect.ts) (397 lines) |
| effect-compat | Effect 4 `@effect/ai-openai-compat` | `/chat/completions` | opt-in | `generateObject` over a `Schema` | [`effect-compat.ts`](../../../spikes/01-fireworks-compatibility/src/providers/effect-compat.ts) (169 lines) |
| pi | `@earendil-works/pi-ai` `openai-completions` | `/chat/completions` | always | `samplingParams.response_format`, hand-checked JSON | [`pi.ts`](../../../spikes/01-fireworks-compatibility/src/providers/pi.ts) (150 lines) |

The line counts include types and comments. They are a rough measure of adapter work, not of runtime cost.

Two compatibility details cost nothing but are easy to get wrong. Fireworks accepts `max_completion_tokens` as an alias for `max_tokens`; direct and both Effect legs sent `max_tokens`, Pi sent `max_completion_tokens`, and all succeeded. And Fireworks includes usage on streamed responses by default, so every leg reported input and output tokens for streams without extra work.

## Effect 4 does have a chat-completions provider, under a second package name

**`@effect/ai-openai` is the Responses API, and `@effect/ai-openai-compat` is the one that posts to `/chat/completions`.** Both ship at 4.2.1 from the same release train. The earlier Effect brief lists only `@effect/ai-openai`, so a team following it installs the Responses client; the second package is the OpenAI-compatible provider.

The evidence is direct. The pinned `OpenAiLanguageModel` builds `CreateResponse` payloads, and its client posts to `/responses`. Pointing that client at the mock produced one request to another path and a mapped error:

```
provider call: failed with InvalidRequestError
mock saw: POST /inference/v1/responses -> route
```

The compat package posts to `/chat/completions`, sends `stream_options: { include_usage: true }` on streams, and maps `max_output_tokens` to `max_tokens`. Its model hook takes any model string, so the Fireworks router id works unchanged. It passed all three offline scenarios, and one live streamed request returned 98 tokens with usage and a 463 ms first token.

The custom provider stays in the spike for two reasons: it is the fallback when a wire format is not covered, and it is the leg that produced the live non-streamed and JSON Effect timings, because those were spent before the compat package was found. Its `AiError` mapping is the part worth copying: HTTP statuses become semantic reasons, so `AuthenticationError`, `QuotaExhaustedError` and `RateLimitError` can drive policy without parsing bodies. Direct and Pi only have a status code.

## Rivet's catalog routes this model to the Anthropic API

**Pi lists this exact router under `anthropic-messages`, not `openai-completions`.** In `@earendil-works/pi-ai@1.7.0`, `dist/providers/data/fireworks.json` contains `chat:accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast` with `"api": "anthropic-messages"` and `"baseUrl": "https://api.fireworks.ai/inference"`. Left alone, Pi would call the Anthropic-compatible endpoint, which the spike's single-endpoint rule forbids. The leg pins `api: "openai-completions"` and `baseUrl: ".../inference/v1"` on the same id, which is a supported custom-model path.

Three behaviors follow from Pi's design and matter for a chat product:

| Behavior | What the spike observed | Consequence |
| --- | --- | --- |
| Streaming is not optional | Every Pi request, including the non-streamed scenario, sent `stream: true`; the API returns an event stream and `.result()` | Pi can report TTFT for every request, and cannot make a plain blocking call |
| No response-format option | `StreamOptions` has no `responseFormat`; arbitrary body fields go through `samplingParams` | JSON mode works, but the app builds and validates the schema itself |
| No retries by default at the API layer | The OpenAI SDK client is built with `maxRetries: 0` and `retryProviderRequest` defaults to 0 | A direct Pi call honors a no-retry rule; the agent loop does not, because its default policy is three retries |

The actor is deliberately out of scope. `@rivet-dev/pi` adds an engine, per-actor SQLite and a retry policy; a spike that must not retry cannot delegate its one request to a loop that retries by default. What is measured here is the model layer an actor would use, not actor durability.

## Structured JSON and usage work everywhere; Effect's schema path costs tokens

All four legs return a valid object for `response_format: { type: "json_schema", json_schema: { name, schema } }`; three did so live and the shipped provider did so offline. The differences are in what the caller has to write and what the request costs.

| Leg | Validation | Input tokens (JSON cell) | Output tokens | Result |
| --- | --- | --- | --- | --- |
| direct | hand-written shape check | 127 | 24 | valid |
| effect (custom) | `Schema` decode via `generateObject` | 149 | 24 | valid |
| effect-compat | `Schema` decode via `generateObject` | not measured live | — | valid offline |
| pi | `JSON.parse` and a shape check | 127 | 24 | valid |

Effect's `generateObject` added 22 input tokens over the same prompt, because the `LanguageModel` layer sends the schema to the model as instructions before the request. That is the price of validation at the boundary, and it is small at this size; on a long conversation it repeats with every call.

Of the live cells, direct and Pi returned the object with spaces (`{"label": "sample-a", ...}`) and the custom Effect provider returned it compact. All three passed the same structural check, so formatting is not a compatibility issue.

## Measurements

Live, one request per cell, sequential, `reasoning_effort: "none"`, 512-token cap. TTFT is the first content delta at the adapter; total is the full response.

| Scenario | direct | effect (custom) | effect-compat | pi |
| --- | --- | --- | --- | --- |
| simple, non-streamed | 9147 ms total | 500 ms | not run live | 664 ms TTFT / 675 ms total |
| streamed | 409 / 471 ms, 17 deltas | 414 / 483 ms, 15 deltas | 463 / 534 ms, 15 deltas | 475 / 530 ms, 15 deltas |
| JSON | 417 ms | 643 ms | not run live | 360 / 361 ms |

Usage was consistent for the same prompt: 21 input and 13 output tokens for the simple turn, 35 and 98 for the streamed turn, and 127 and 24 for JSON, except Effect's schema path, which sent 149 input tokens.

Read the table with four cautions. The first request was cold: direct took 9.1 s for the simple turn, while the same shape of request took 0.4–0.7 s afterwards, so treat that cell as a warm-up outlier rather than a transport cost. Pi's simple and JSON cells report a TTFT because it always streams. Fireworks coalesces tokens into deltas, so 98 output tokens arrived in 15–17 SSE events and chunk counts are not token counts. And one sample per cell cannot separate transport overhead from model or router variance; the spread between 471 and 534 ms on identical streamed requests is within that noise.

The offline matrix is the reproducible part. With 15 ms between mock deltas, all four legs landed within a few milliseconds of each other on every scenario, which shows the harness and the parsers agree on the protocol; it says nothing about Fireworks.

## The guard held for all ten requests

| Rule | Enforcement | Verification |
| --- | --- | --- |
| One endpoint | Constant URL plus an assertion before each live request | Offline mock answers 404 on every other path; the Responses probe shows it |
| One model, no fallback | Model id in config; mock rejects others | 12 of 12 offline requests carried the pinned id |
| 512 generated tokens | `max_tokens` in every body | Mock recorded 512 in all 12 requests; check asserts the cap |
| No tools | No tools in any body | Mock recorded `hasTools: false` for all 12 |
| No automatic retries | pi-ai's provider retry defaults to 0; nothing calls `Effect.retry` | Ledger count equals the number of cells, not a multiple |
| No redirects | `redirect: "error"` in the direct fetch, the Effect `Fetch` reference and Pi's `fetch` option | Code path only; no live redirect was attempted |
| 10 live POSTs | Ledger reserves before send | At 10/10 the next run exited 2 with `live run blocked: budget` and sent nothing |
| Stop on auth or quota | `classifyStatus` plus a stop record | Probe writes the record and asserts every later reservation is refused |
| No credentials in output | Key read at request time from the root `.env`, never logged; results carry no headers | A scan of the spike tree for the key value found nothing |

Two limitations of the guard are worth stating. It counts reservations, not confirmed deliveries, so a request that dies before reaching Fireworks still spends budget. And the stop record is a file in `out/`; deleting it is an explicit human decision, which is the intended behavior.

## What I inspected and what I ran

Inspected: npm metadata for `effect@4.2.1`, `@effect/ai-openai@4.2.1`, `@effect/ai-openai-compat@4.2.1`, `@earendil-works/pi-ai@1.7.0` and the `@rivet-dev/pi@0.5.9` peer ranges; the source of `@effect/ai-openai`'s client, language model and schema; the compat package's client and language model; `effect/ai` `LanguageModel`, `Response`, `Prompt`, `AiError` and `IdGenerator`; `effect/http` `FetchHttpClient` and `HttpClientResponse`; Pi's `providers/fireworks.js`, `providers/data/fireworks.json`, `api/openai-completions.js`, `utils/provider-retry.js` and `types.d.ts`; the earlier [Effect](../08-effect-ecosystem.md) and [Rivet](../09-rivet-ecosystem.md) briefs; and the Fireworks pages for chat completions, structured outputs and OpenAI compatibility.

Ran on Node 26.10.0, macOS arm64:

| Run | Setup | Result |
| --- | --- | --- |
| Offline matrix | 4 legs × 3 scenarios against the mock | 12 of 12 succeeded; 12 mock requests on one path |
| Effect Responses probe | `@effect/ai-openai` pointed at the mock | `POST /inference/v1/responses`, `InvalidRequestError` |
| Guard probe | Fake ledger at 10, then a stop record | Cap refused the eleventh; stop record refused everything; state restored |
| Live 1 | direct, simple | 9147 ms, 13 tokens, stop |
| Live 2–3 | effect and pi, simple | 500 ms; 664 ms TTFT / 675 ms |
| Live 4–9 | three legs × stream and JSON | 471–643 ms; 98 and 24 output tokens; JSON valid |
| Live 10 | effect-compat, stream | 463 ms TTFT / 534 ms, 98 tokens |

Commands, in order:

```sh
cd spikes/01-fireworks-compatibility
npm ci
npm run check
npm run probe:effect-responses
npm run probe:gate
npm run live -- --providers=direct --scenarios=simple
npm run live -- --providers=effect,pi --scenarios=simple
npm run live -- --scenarios=stream,json
npm run live -- --providers=effect-compat --scenarios=stream
```

## Limitations

- One sample per cell, run sequentially. The first live request paid a cold start of about nine seconds.
- No live test of tools, multi-turn history, cancellation, prompt caching or error paths; each would have spent budget the comparison needed.
- Pi was exercised through `@earendil-works/pi-ai` directly, not through a Rivet actor, so actor durability and its retry policy are untested.
- The Effect custom provider is spike code; its timings include this spike's SSE parsing.
- The compat provider was measured live only on the streamed cell. Its non-streamed and JSON cells passed offline.
- The mock encodes this reading of the Fireworks API. It proves the clients agree with each other, not that they agree with Fireworks beyond the ten cells.
- The router alias can move between backends, and results do not transfer to another model id.
- The JSON scenario used one small object; `pattern`, `oneOf` and `$ref` schemas were not exercised.
- TTFT is a floor set by Fireworks' delta buffering, not a per-token latency.

## What remains unknown

| Unknown | Why it matters | Smallest check |
| --- | --- | --- |
| Multi-turn history and reasoning history | A chat turn is rarely the first | Send two turns, compare content and usage |
| Tool calling through each leg | The product may need it; the compat package supports tools | One request with one tool, compare payloads |
| Cancellation and billing after abort | The stop button has a cost | Abort mid-stream, read usage |
| Prompt caching and cache-read tokens | Cost at scale | Repeat a long prompt, compare `prompt_tokens_details` |
| effect-compat non-streamed and JSON live | Only the streamed cell was measured | Two requests |
| Pi through a Rivet actor | Retries and durability change the picture | Run the actor, count POSTs per prompt |
| Inter-delta timing | TTFT hides throughput | Record each delta's timestamp |
| Richer JSON schemas | Product schemas will use them | One schema with `pattern` and `oneOf` |

## Recommendation

**For v1, put one small `ChatProvider` interface in front of direct HTTP and keep the option to swap it.** Direct needs no AI framework and about 184 lines including the SSE parser and usage parsing, returns usage on streams, and needs no dependency beyond `fetch`. It also has the weakest error model: status codes only.

If the server is Effect-native, use `@effect/ai-openai-compat`, not `@effect/ai-openai`. It gives `Schema`-validated structured output and semantic `AiError` reasons for about 22 extra input tokens on object generation, and the adapter is 169 lines of glue because the provider ships in the package. Do not hand-write a `LanguageModel` unless a provider's wire format is genuinely uncovered.

If the choice is Rivet, override the model entry to `openai-completions` or accept the Anthropic-compatible endpoint, and keep the turn's retry policy under application control. The agent loop's default three retries conflict with a hard request budget, and Pi's always-stream behavior means the product should render a stream even for "simple" requests.

For chat latency, turn reasoning off. DeepSeek V4.1 on Fireworks reasons at the `high` tier by default; `reasoning_effort: "none"` kept every measured answer at 13–98 output tokens.

**What would change this verdict:** if `@effect/ai-openai-compat` diverges from `@effect/ai-openai` in the next release, or if Fireworks stops accepting `max_completion_tokens` (Pi's default field), one leg breaks. If the product needs tools, the comparison has to be redone with tools, because the three legs expose very different tool APIs.

## References

- [Spike 01 README](../../../spikes/01-fireworks-compatibility/README.md): layout, commands, guard rules and result files.
- [Fireworks: Create Chat Completion](https://docs.fireworks.ai/api-reference/post-chatcompletions): `max_tokens` and its `max_completion_tokens` alias, `response_format`, `stream_options.include_usage`, and the `reasoning_effort` map for DeepSeek V4.1.
- [Fireworks: Structured outputs](https://docs.fireworks.ai/structured-responses/structured-response-formatting): `json_object` and `json_schema`, and the supported JSON Schema keywords.
- [Fireworks: OpenAI compatibility](https://docs.fireworks.ai/tools-sdks/openai-compatibility): usage in streaming responses.
- npm: [`effect@4.2.1`](https://www.npmjs.com/package/effect/v/4.2.1), [`@effect/ai-openai@4.2.1`](https://www.npmjs.com/package/@effect/ai-openai/v/4.2.1), [`@effect/ai-openai-compat@4.2.1`](https://www.npmjs.com/package/@effect/ai-openai-compat/v/4.2.1), [`@earendil-works/pi-ai@1.7.0`](https://www.npmjs.com/package/@earendil-works/pi-ai/v/1.7.0), [`@rivet-dev/pi@0.5.9`](https://www.npmjs.com/package/@rivet-dev/pi/v/0.5.9).
- `@earendil-works/pi-ai@1.7.0`: `dist/providers/data/fireworks.json` (catalog entry under `anthropic-messages`), `dist/providers/fireworks.js`, `dist/api/openai-completions.js`, `dist/utils/provider-retry.js`.
- [Effect for a standalone chat server](../08-effect-ecosystem.md) and [Rivet for a standalone chat app](../09-rivet-ecosystem.md): the runtime comparison this spike feeds.
