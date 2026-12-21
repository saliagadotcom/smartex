# Effect 4 `LanguageModel` vs `Chat` for a durable conversation

**Keep the application-owned conversation, turn, attempt and snapshot rows as the system of record; use `LanguageModel` for explicit prompt assembly and side snapshots, and use `Chat` only as an in-call convenience that is rebuilt from those rows after a restart.** Both arms sent identical normalized provider input in both phases and stored identical durable summaries. All 78 checks passed, including a scripted provider call that carried a side-only marker and was caught by the leak guard.

The experiment runs on the prepared clone at `fc8075f`, with `effect@4.2.1`, Node 26.10.0 and macOS arm64. It uses a scripted `LanguageModel` provider and SQLite through `node:sqlite`. No live model, network service, `.env` or shared database was used.

## What ran

```sh copy
just setup
cd spike
npm run check          # tsc --noEmit -p tsconfig.json
npm run spike          # four child processes; 78/78 checks
```

From the clone root, `just verify` passed: formatting, lint, `tsc`, Effect diagnostics (0 errors on 13 files), dependency-cruiser, 3 unit tests, 1 integration test and 2 scripted e2e tests. The spike itself is not in the workspace `tsconfig`, so it is checked separately with `tsc`, `oxlint` and `effect-language-service diagnostics --project spike/tsconfig.json --strict` (0 errors, 0 warnings, 0 messages).

The driver runs `before` and `after` as separate processes for each arm. Each `after` process creates a fresh Effect runtime and reopens the same SQLite file, so the restart is a process restart, not a disposed runtime in one process.

## The two arms produce the same request

`language-model` builds the full prompt from durable complete turns and calls `LanguageModel.generateText`. `chat` rebuilds `Chat.fromPrompt` from the same rows, calls `chat.generateText`, and reads its in-memory history. The scripted provider records the normalized `ProviderOptions.prompt` before answering.

| Observation | `language-model` | `chat` |
| --- | --- | --- |
| Provider input, before phase | 10 calls | 10 calls, normalized input equal |
| Provider input, after phase | 5 calls | 5 calls, normalized input equal |
| Durable summary | 11 attempts, 10 turns | equal |
| Chat history after turn 8 | `null` (no `Chat` instance) | 17 messages (system + 7 pairs + user + assistant) |
| Prompt source on every turn | assembled from rows | `Chat.fromPrompt(rows)`, then appended in memory |
| Survives restart without rows | n/a | no; the next call starts from a new `Chat` |

`Chat` supplies history, streaming and the agentic loop, but not a durable record of a turn, its status or its attempts. `Chat.Persisted` exists (`Chat.ts:893`, `:1062`) but this spike does not use it; the earlier book-club spike already found that it restores a completed conversation but loses a killed turn. The app therefore keeps the rows and treats `Chat` as a per-call view of them.

## A restart preserves the chosen model and ordered history

The conversation is pinned to `scribe-large`. The install default starts as `scribe-small`. The `after` process changes the default to `scribe-vision` before opening the conversation.

| Check | Observed |
| --- | --- |
| Install default before restart | `scribe-small` |
| Install default after restart | `scribe-vision` |
| Pinned conversation after restart | `scribe-large`, source `pin` |
| Provider capture for turn 8 | model `scribe-large` |
| New unpinned conversation | `scribe-vision`, source `default` |
| Turn 8 input | 16 messages: system, then `TURN-1` through `TURN-8` in order |
| Turn 9 input after the failed image turn | `TURN-1` through `TURN-8`, then `TURN-9`; no `IMAGE:` turn |

The turn row stores `resolved_model` and `model_source` at send time. A later default change cannot rewrite an earlier answer's provenance, and the pinned conversation does not follow the new default. The unpinned control proves the default change is real rather than ignored.

## Side questions use a declared snapshot and do not enter main history

At turn 6 the app saves a snapshot: model `scribe-large`, turn ordinal 6, 13 messages (system + six exchanges), and the personalization text current at that moment. The side question contains `SIDE-ONLY-7f3a`. The side answer uses the snapshot model and a separate row.

| Check | Observed |
| --- | --- |
| Side snapshot | turn 6, 13 messages, model `scribe-large` |
| Side provider input | contains `TURN-2` and `TURN-6`, not `TURN-7` |
| Side marker | present in the side provider input |
| Side personalization | the snapshot's text; the later `PERSONALIZATION-AFTER-SNAPSHOT` is absent |
| Next main request (turn 7) | no side marker, full durable history restored |
| First main request after restart (turn 8) | no side marker |
| All main requests after restart | no side marker |
| Leak control | a real provider input with the side exchange appended was caught by the guard |

The leak control is deliberately wrong: it builds the prompt a shared `Chat` would have after answering a side question in the main session, sends it through the provider, and checks the captured input. The guard caught it. The only main-kind capture that contains the marker is that control; no real main turn does.

## Budgeting drops oldest turns and records the decision

Turn 6 uses a 120-token budget. The app estimates tokens as `chars / 4 + 4` per message, keeps the system message and the current user message, and drops complete exchanges from the oldest end.

| Observation | Value |
| --- | --- |
| Budget | 120 |
| Dropped complete turns | 3 (`TURN-1`, `TURN-2`, `TURN-3`) |
| Kept turns | `TURN-4`, `FAIL: TURN-5`, `TURN-6` |
| App estimate | 111 |
| Provider-reported input | 131 |
| Next turn (turn 7) | all seven complete turns restored from rows |

The estimate and the reported count differ, which is the point: the estimate is a pre-call planning value, not a measurement. The spike records `overBudget` but does not refuse an over-budget request; the budget control shows that a guard rejects a 46-token prompt against a 10-token limit. Production should reject or further truncate before the provider call rather than send and record.

## Personalization is explicit and snapshots are immutable

| Step | Request system text |
| --- | --- |
| Turn 1 | `Answer in one short sentence.` |
| Turn 3 after change | `Answer in exactly two words.`; the old sentence is gone |
| Side after snapshot | `Answer in exactly two words.`; the after-snapshot change is absent |
| Turn 7 after change | `PERSONALIZATION-AFTER-SNAPSHOT` |
| Turn 8 after restart | `PERSONALIZATION-AFTER-SNAPSHOT` |

The personalization is a preference row, not model memory. Changing it affects the next assembled request. The side snapshot keeps the text it was captured with, which is the correct provenance rule for a citation.

## Failure, capability and usage are separate facts

Turn 5 fails with `RateLimitError`, records a failed attempt with missing usage and cost `null`, then succeeds on an explicit retry. The retry creates a second attempt on the same turn. The failed attempt remains visible and is not counted as a priced call.

An image prompt to `scribe-large`, which declares no image input, fails with `InvalidUserInputError`, produces no answer, and leaves a failed turn. The same image prompt to `scribe-vision` succeeds. The failed image turn is excluded from the next main request; the successful turn is not.

| Attempt | Usage source | App estimate | Reported input | Reported output | Cost (micro-units) |
| --- | --- | ---: | ---: | ---: | ---: |
| Turn 3 | `missing` | 102 | not reported | not reported | `null` |
| Turn 4 | `reported` zero | 135 | 0 | 0 | `0` |
| Turn 5, attempt 1 | `missing` after `RateLimitError` | 168 | not reported | not reported | `null` |
| Turn 5, attempt 2 | `reported` | 168 | 197 | 7 | 1,160 |
| Turn 6, budgeted | `reported` | 111 | 131 | 6 | 805 |
| Side question | `reported` | 262 | 312 | 7 | 1,735 |
| Turn 8 after restart | `reported` | 260 | 304 | 8 | 1,720 |

After the `after` phase the main conversation has 11 attempts: 8 priced, 3 with missing usage, and 1 reported zero. Known cost is 8,075 micro-units; the side answer adds 1,735; the combined known cost is 9,810. The 3 missing attempts are unknown, not zero, so `knownCostMicros` is not presented as the total. Estimated input across attempts is 1,973 while reported input is 1,380; they are different measurements.

Costs are list-price estimates from reported usage, using illustrative prices. There is no bill, invoice or provider-attested identity.

## Durable rows versus ephemeral provider state

| Durable in SQLite | Ephemeral in the runtime |
| --- | --- |
| Conversation title and pinned `model_id` | Provider input capture log (resets per process: 10 calls before, 5 after) |
| Install default and personalization preferences | `Chat` history `Ref` for one call |
| Turn ordinal, status, user text, answer, `resolved_model`, `model_source` | Built `LanguageModel`/`Chat` Layer instances |
| Attempt ordinal, status, error tag, estimate, reported usage and cost | The scripted provider's `failOnce` set |
| Declared snapshot messages, model, instructions and capture time | The current `overBudget` flag and dropped-turn count |
| Side question, answer, model, usage and snapshot id | |

The provider capture log is intentionally not durable. It is the evidence source, and the after-phase check `captures.length < summary.attempts` proves it is not being used as storage.

## Negative controls

| Control | What it proves | Result |
| --- | --- | --- |
| Append the side exchange to a main prompt and send it | The leak guard is not vacuous | Caught; marker in the real provider input |
| Assemble a 46-token prompt against a 10-token budget | The budget guard is not vacuous | Caught |
| Resolve a pinned conversation and an unpinned one after a default change | The pin is read, not the default | `scribe-large/pin` vs `scribe-vision/default` |
| Treat missing usage as zero | Missing and zero are distinct | `null` cost vs `0` cost |
| Send an image to a model without image input, then to one with it | Refusal is capability-specific | `InvalidUserInputError` vs complete |
| Reconcile priced and missing attempts | Coverage is explicit | `8 + 3 = 11` |

## Installed source references

All paths are in this clone, with `effect@4.2.1` installed under `apps/server/node_modules/effect`.

- [`LanguageModel.make`](apps/server/node_modules/effect/src/ai/LanguageModel.ts#L890-L960) builds the service from `generateText`/`streamText` hooks.
- [`ProviderOptions`](apps/server/node_modules/effect/src/ai/LanguageModel.ts#L780-L840) is the exact prompt, tools, response format and tool choice the provider receives.
- [`GenerateTextOptions`](apps/server/node_modules/effect/src/ai/LanguageModel.ts#L279-L330) has no model field; model selection is a Layer decision.
- [`GenerateTextResponse.usage`](apps/server/node_modules/effect/src/ai/LanguageModel.ts#L497-L514) reads the finish part.
- [`Chat`](apps/server/node_modules/effect/src/ai/Chat.ts#L125-L360), [`Chat.fromPrompt`](apps/server/node_modules/effect/src/ai/Chat.ts#L677-L730), [`Chat.Persisted`](apps/server/node_modules/effect/src/ai/Chat.ts#L893-L1062).
- [`Response.Usage`](apps/server/node_modules/effect/src/ai/Response.ts#L2579-L2616): every total and cache field is optional, so missing and zero are different.
- [`AiError`](apps/server/node_modules/effect/src/ai/AiError.ts#L1680-L1710), [`RateLimitError`](apps/server/node_modules/effect/src/ai/AiError.ts#L494-L530), [`InvalidUserInputError`](apps/server/node_modules/effect/src/ai/AiError.ts#L1506-L1540).
- Installed examples: [`30_chat.ts`](apps/server/node_modules/effect/ai-docs/src/71_ai/30_chat.ts) and [`10_language-model.ts`](apps/server/node_modules/effect/ai-docs/src/71_ai/10_language-model.ts).
- Existing application usage: [`packages/ai/src/index.ts`](packages/ai/src/index.ts#L27-L58) streams through `LanguageModel`; [`apps/server/src/index.ts`](apps/server/src/index.ts#L9-L71) owns the `ManagedRuntime`.
- Prior restart evidence: [`02-effect-chat.md`](docs/research/spikes/02-effect-chat.md#L3-L7).

## Recommendation

1. Persist the conversation pin, install default, personalization, complete and failed turns, every provider attempt, the declared snapshot and the side rows. Treat the transcript as the system of record.
2. Resolve the model once per turn and store `resolved_model` plus `model_source` on the turn. Do not derive an answer's model from the conversation's current pin.
3. Use `LanguageModel` when the application must assemble a prompt explicitly, especially for a side snapshot or a budgeted request. Use `Chat` when its in-call history, streaming or tool loop is useful, but rebuild it from rows after a restart and do not let it own durability.
4. Model usage as a closed choice: `reported` with optional counts, or `missing`. A reported zero is a measurement; a missing record has `null` cost. Keep estimated and reported counts separate and label cost as a list-price estimate.
5. Record `droppedTurns`, the estimate and the budget on every budgeted request. Reject an over-budget request before the provider call; the spike's guard shows the check, but its send path currently sends and records instead.
6. Keep side questions on an immutable snapshot with their own table, model and usage. Never append a side exchange to main history, and check every main provider input for the side marker.

## Gaps

- The provider is scripted. No live model, real cache reporting, real tokenizer or provider invoice was used.
- `streamText` is not exercised. `Chat.streamText`, partial persistence on Stop, cancellation and the agentic tool loop are untested here; the earlier book-club spike covers some of them.
- SQLite is a single-process stand-in for PostgreSQL. There is no lease, concurrent writer or multi-process restart sweep.
- The app estimate is `chars / 4 + 4`; it is not a model tokenizer.
- The side snapshot stores normalized text messages, not file parts. Side summary/rolling budget beyond the trim is not implemented.
- `controlLeak` is a harness call that simulates a shared `Chat`; it is not a UI path.
- The recorded model is the model the app configured and sent, not a provider-attested identity.
- Costs are illustrative list prices; there is no bill, tax, discount or currency conversion.
- Structured output is refused by the provider adapter but its success path and `generateObject` decoding are not exercised.
- `just verify` does not include the spike; its `tsc`, lint and Effect diagnostics were run separately and are reported above.
