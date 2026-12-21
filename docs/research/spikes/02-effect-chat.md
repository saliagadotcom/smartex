# Spike 02: How much chat behavior does Effect supply?

**Keep the application turn record as the baseline: Effect 4.2.1's `Chat.Persisted` restores a completed conversation but silently loses a turn that a process kill interrupts, while a small application record restores the prefix and labels it `interrupted`.** In the same book-club chat, a `SIGKILL` after the first streamed chunk left Chat's store at 255 bytes with only the seed `Which book?` / `The Glass Orchard.` The meeting question and `Tuesday` were gone, and reopening showed no turn record. The app arm kept the question, `Tuesday`, one provider attempt and an `interrupted` status, and a second reopen changed nothing. Chat alone passed the complete, leave and side-question cases, and it kept the partial after an explicit Stop, but it has no status, attempt count or label.

Ran on 2026-12-21 on macOS 27.2.1 (26B131), arm64, Node 26.10.0, with `effect@4.2.1` and `@effect/sql-sqlite-node@4.2.1`, both published 2026-12-06. Every database is a disposable SQLite file under the spike directory. No model, network service, Postgres server, browser or ARTEX code was used. This supplies the chat-restart evidence that [the spike plan](README.md#s02-how-much-chat-behavior-does-effect-supply) listed as untested, for a scripted book club rather than a production provider. The evidence is one process, one SQLite file and a scripted model, so it prices chat behavior, not distributed recovery.

**Recommendation: keep the application-owned turn record as the baseline, and use `Chat` for the conversation API rather than as the system of record.** The app arm passed all five cases. Chat alone passed A, B and E, failed C's label requirement and failed D. If the product accepts a labeled interruption without preserving the visible prefix, a smaller hybrid (`Chat.Persisted` plus one `turn` row) is enough. If the reader must see the prefix after a kill, keep the application `message` rows. Do not add a durable workflow for a single streaming call.

## The experiment

Both arms run the same synthetic book club. The seed is a completed exchange: `Which book?` / `The Glass Orchard.` The meeting turn asks `When is the club meeting?` and streams three chunks: `Tuesday`, ` at `, `seven.` The fake provider emits `Tuesday`, then blocks until the driver releases it. Case E branches after the seed with `What is the title?` / `Side: The Glass Orchard.` and then asks the meeting question on the main thread.

The only difference between the arms is who owns persistence:

| Arm | Transcript | Status and attempts | Source lines |
| --- | --- | --- | --- |
| `chat` | `Chat.Persisted` over `Persistence.layerBackingSql` | None | 56 lines |
| `app` | `turn` and `message` rows; `Chat.fromPrompt` rebuilds history on open | `turn.status`, `turn.provider_attempts` | 234 lines |

Both arms use the same `Chat.streamText` and `Chat.generateText` calls and the same scripted `LanguageModel`. The fake model answers from the last user message, not the call order, so a leaked branch or a wrong history changes the answer or fails the run. Every `model.call` event records the exact prompt.

`scripts/run.mjs` starts one child process per case. For D it reads the blocked prefix, inspects the SQLite file with `node:sqlite` directly, sends `SIGKILL`, then reopens the same file in two new processes. The driver releases A, B, C and E through a marker file after the prefix, the first reader's detachment or the explicit Stop. It runs the whole matrix twice from clean storage and compares the normalized observations. Every wait has a bound: the provider's release and the reader's prefix wait 10 s, and the driver kills a phase after 30 s. A timeout is a failure, not a pass. The two passes took about 7.9 s and 8.0 s, including Node and `tsx` startup.

The application code is counted separately from the fixture and driver:

| Part | Source lines |
| --- | --- |
| `src/app` (both arms, shared cases, store) | 508 |
| Fixture, fake model and event log | 189 |
| Entry point | 54 |
| Driver | 445 |

## The contract, case by case

| Case | Chat arm | App arm | SDK supplies | Application supplies |
| --- | --- | --- | --- | --- |
| A. Complete | Pass: prefix `Tuesday`, final `Tuesday at seven.`, four history messages, one meeting request | Same | Streaming, history | Reader display |
| B. Leave | Pass: first reader detached at `Tuesday` with 0 readers, second reader saw the full answer, one provider call | Same | Generation continues once the app forks it | Fork, display snapshot, reader attach/detach |
| C. Stop | **Fail:** partial `Tuesday` survives, no late suffix, follow-up `Yes.`, but no persisted stopped label | Pass: `turn.status = stopped`, same partial and follow-up | Partial history and `Persisted` save on interrupt | Status label, next-turn record |
| D. Restart | **Fail:** store stays at the seed, 255 bytes; question and prefix lost; no replay | Pass: question and `Tuesday` survive, status `interrupted`, one attempt, second reopen unchanged | Restores the seed only | Turn row, delta writes, startup sweep |
| E. Side question | Pass: branch sees the seed, main input and history exclude the side exchange | Same | `exportJson` / `fromJson` in the chat arm | Rebuild from rows in the app arm |

Provider calls excluding the seed were one for A, B and D's start phase, two for C (meeting and follow-up), and two for E (branch and meeting). The last stored answer was `Tuesday at seven.` in A, B and E, `Tuesday` in C for both arms, the seed in chat D and `Tuesday` in app D. No case sent a second meeting request after the reader left. The chat arm's C and D failures are unsupported behavior, not a bug in the case: `Chat` has no API for a turn status, an attempt count or a durable in-flight record. The app arm supplies those records.

## Chat keeps a partial on Stop, but a kill erases the turn

**An explicit Stop leaves the partial text in Chat's history, and `Chat.Persisted` saves it.** `Chat.streamText` commits `completed + parts` in the channel's release, and `Prompt.fromResponseParts` keeps text from a block that never received `text-end`. `Chat.Persisted.streamText` wraps that stream in `Stream.ensuring(saveChat)`, so the same partial reaches SQLite. In case C the chat arm reopened with `assistant: Tuesday` and sent the next model call with that partial in its input. The provider's `Stream.callback` register effect was interrupted, the `provider.cancelled` event fired, and releasing the blocked stream afterwards produced no ` at seven.` suffix.

**A process kill runs no finalizer, so none of that reaches the store.** In case D the driver confirmed the prefix was visible, inspected the store, and sent `SIGKILL`. The chat store held one row, 255 bytes, with the seed question and answer and no meeting question. Reopening returned two messages and no turn records. The second reopen returned the same two messages, and neither reopen made a model call. The visible `Tuesday` and the user's question were lost without a label.

**The app arm records the turn before it calls the model.** `beginTurn` inserts the user message, `status = 'streaming'` and `provider_attempts = 1`. Each `text-delta` upserts the assistant text. `endTurn` writes `complete`, `stopped` or `failed`. On a fresh open, `open` runs `UPDATE turn SET status = 'interrupted' WHERE status = 'streaming'`. After the kill the meeting row still had `streaming`, one attempt and the assistant text `Tuesday`; the reopen swept it to `interrupted` and rebuilt history with the question and the prefix. The verify pass made no model call and changed nothing.

**The sweep is valid only for an isolated owner.** It marks every `streaming` turn interrupted on every open, without an owner id or lease. Here the driver runs one process per SQLite file at a time, so a live writer cannot be swept. A multi-process deployment would need an owner id, a heartbeat or a lease before using the same rule.

## Chat's persistence is a JSON history snapshot, not a turn log

The chat arm's only table is `effect_persistence`. Its row for `store_id = 'bookclub'` and `id = 'bookclub-1'` is a JSON `Prompt` with message ids:

```json
{"content":[
  {"options":{"effect/ai/Chat/Persisted":{"messageId":"id_..."}},"role":"user","content":"Which book?"},
  {"options":{"effect/ai/Chat/Persisted":{"messageId":"id_..."}},"role":"assistant","content":"The Glass Orchard."}
]}
```

There is no status, attempt count, partial-on-kill or turn boundary. The message ids are generated by `IdGenerator`; they change between runs and the driver normalizes them before comparing passes. The app arm's schema is `turn(id, chat_id, prompt, status, provider_attempts, seq, created_at, updated_at)` plus `message(turn_id, seq, role, text)`. The app rows are 167 lines of store code; the arm that wires them to `Chat` is 67 lines. Every row the app reads crosses the boundary through `Schema` (`MessageSchema`, `TurnSchema`, `DisplaySchema`), and `Chat`'s own persistence encodes and decodes `Prompt.Prompt` through Schema internally.

## Consumer lifetime is an application decision

**`Chat.streamText` returns one stream for one consumer; it does not broadcast.** If the reader owns the stream, detaching the reader interrupts generation. Both arms therefore run the stream in a child fiber and let readers poll a display snapshot. In case B the first reader detached at `Tuesday` with zero readers, the generation finished, and a second reader saw `Tuesday at seven.` and `status = complete`. The provider made one meeting request. The SDK supplies the generation and the history; the application supplies the fan-out and the rule that a reader leaving is not a Stop.

## Branches are isolated in both arms

**The branch saw the seed and the main thread never saw the side exchange.** In case E the branch model input was the seed plus `What is the title?`, and the branch history ended with `Side: The Glass Orchard.` The main model input was the seed plus `When is the club meeting?`, and the main history ended with `Tuesday at seven.` Neither the main input nor the main history contained the side question or answer, and the main thread made exactly one meeting request. The chat arm branched with `exportJson` and `fromJson`; the app arm rebuilt a separate `Chat` from the current history. The branch answer was not written to the main transcript in either arm.

## Package compatibility: AI Chat is in `effect/ai`, not `effect/chat`

The installed set is small and resolves to one `effect` copy:

| Package | Version | Role |
| --- | --- | --- |
| `effect` | 4.2.1 | `effect/ai` (`Chat`, `LanguageModel`, `Prompt`, `Response`), `effect/persistence`, `effect/sql` |
| `@effect/sql-sqlite-node` | 4.2.1 | SQLite over `node:sqlite`, no native build |
| `tsx` | 4.21.0 | TypeScript runner, dev only |
| `typescript` | 5.9.3 | Type check, dev only |
| `@types/node` | 24.10.1 | Dev only |

The stateful AI session is `effect/ai` `Chat`. `effect/chat` is a different module: a routed outbound chat service for Slack, Discord and similar adapters. It is not the AI conversation session and this spike does not use it.

`Chat.layerPersisted({ storeId })` needs a `BackingPersistence`. `Persistence.layerBackingSql` supplies one over `SqlClient`, and `SqliteClient.layer` supplies the SQLite client. The app arm shares the same `SqlClient` layer for its own tables. No separate AI package or provider package was installed.

**A fake stream needs `text-start` and `text-end`; deltas alone produce no text.** `Prompt.fromResponseParts` materializes an assistant message from a text block when it sees the start, accumulates deltas, and writes the text on the end. A stream that emits only `text-delta` parts produces an empty assistant message. The meeting stream emits `text-start`, three `text-delta` parts, `text-end` and `finish`; an interrupted block with a start and a delta keeps the partial text.

## What this means for SmartEx

**Keep the application turn record as the v1 baseline.** The app arm passed all five cases. The record is small: one `turn` row per request with status and attempt count, one `message` row per visible message, and a sweep that makes an interrupted turn honest on boot. Chat remains the conversation API and the streaming implementation. This is the same shape as the earlier v1 recommendation to keep the turn record in plain SQL and sweep on startup, now with chat evidence rather than import evidence.

**Chat alone is enough only if the product can explain every incomplete turn without a record.** It passes A, B and E, and its Stop behavior is better than expected: the partial survives and is saved. It fails the two cases that need a label or a record across a kill. If the UI can say "this turn was interrupted" from a client-side flag and the product accepts losing the visible prefix, the chat arm is the smaller baseline. That is a product decision, not an SDK guarantee.

**If continuation is required, price it separately.** The app arm labels an interrupted turn; it does not continue it. A continuation feature needs a durable turn record, a policy for resuming or resubmitting, and an idempotency rule for the provider call. The app arm's one attempt count and `interrupted` status are the minimum record such a feature would build on. Do not treat `Chat.Persisted` as a durable execution log; it is a history snapshot.

**The application must own reader fan-out.** Case B works because the generation runs in its own fiber and readers attach to a display snapshot. A design that runs `Chat.streamText` inside the request that renders the reader will stop generation when the reader leaves. That is application code, and it should be tested separately from the SDK.

**Do not use the startup sweep without an owner boundary.** The sweep is correct for this spike's one-process-per-file setup. In a multi-process deployment it can mark a live turn interrupted. Add an owner id, a heartbeat or a lease before reusing the rule.

## What a Workflow arm would still need to prove

[S05](05-effect-fundamentals.md) showed that Effect 4.2.1 Workflow replays completed activities and re-runs the interrupted one; that activity can run more than once. A Workflow arm for this chat would still need to prove:

- A durable activity can own a streaming provider call and persist the visible prefix before the process dies.
- A replay does not produce two completed answers or a second provider request that the reader can see.
- The partial prefix and its status are durable before the kill, so the next process can label or resume the turn.
- The next model input is reconstructed deterministically, including whether the partial assistant message is sent, labeled or dropped.
- The provider's stream cancellation and the workflow's retry policy agree on what happens to an interrupted attempt.

S02 does not answer those questions. It shows what `Chat` and a plain turn record restore, and it gives the Workflow experiment a fixture and a set of cases to repeat.

## What this evidence does not cover

- One process, one SQLite file, one machine. No concurrent writers, Postgres, multi-runner shard movement, HTTP, browser or UI.
- The kill lands at the blocked prefix, after the first delta has been written. It does not probe a kill inside a SQLite commit, between the provider request and the first delta, or after the last delta but before `finish`.
- The fake model is scripted. No real provider, token usage, billing, retry, fallback or rate limit. The `ms` values include Node and `tsx` startup and the driver's release, so they are not inference timings.
- The app arm labels an interrupted turn; it does not continue it. No recovery, resubmission or resume arm was run.
- The app arm's sweep is valid only for one owner. No lease, owner id, stale-writer detection or multi-process test.
- The chat arm has no turn records by design. The driver counts provider calls from the event log, not from the store. A production app would need its own attempt record even if Chat owns the history.
- The app arm's `message` table stores one text column per message. It does not model tool calls, reasoning parts, files or multiple content blocks.

## Reproduction

From the repository root:

```sh
cd spikes/02-effect-chat
npm ci
npm run check
npm run spike
```

`npm ci` needs network access once; the run itself is offline. Node 22 or newer is required for `node:sqlite`. The expected summary is:

```text
chat A=Tuesday at seven. B=Tuesday at seven. C=stopped D=2 msgs E=Tuesday at seven.
app  A=Tuesday at seven. B=Tuesday at seven. C=stopped D=4 msgs E=Tuesday at seven.
...
all observations matched; two passes identical
```

The full matrix takes about 16 s. I ran it twice and compared the normalized observations; they were identical. `npm run check` passes with no output. The raw evidence is in [evidence.json](../../../spikes/02-effect-chat/results/evidence.json), with one event log per case and phase beside it. `npm run clean` deletes the generated databases, logs and evidence.

## What I inspected and what I ran

Inspected the installed 4.2.1 declarations and source for `Chat`, `Chat.Persisted`, `Chat.makePersisted`, `Chat.layerPersisted`, `LanguageModel.make`, `Prompt.fromResponseParts`, `Response.StreamPart`, `Persistence.layerBackingSql`, `Stream.callback`, `Effect.timeoutOption`, `Fiber.interrupt` and `Cause.hasInterruptsOnly`, plus the npm metadata and the resolved lockfile.

Ran the two-arm matrix twice from clean storage, with two extra reopen passes per D run, on the versions above. The driver recorded each phase's exit code, kill point, stored history, turn rows, model inputs, provider calls and wall time. The two passes differed only in generated message ids, which the comparison normalizes.
