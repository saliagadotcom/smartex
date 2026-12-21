# Spike 04: Does an Effect boundary preserve Rivet's behavior?

**Recommendation: adopt a thin, conversation-scoped Effect service, because every native result in A–C, E and D survives it and the reader's lifetime becomes one finalizer instead of a hand-written dispose pair. It does not remove Rivet's retry cost, and it makes fiber interruption mean "stop watching", never "stop the turn".** In the same book club, A and B made one provider attempt, C kept a labeled `aborted` partial and excluded it from the next model input, and D produced the same result as S03: one aborted fragment plus a completed retry, two attempts in two processes, no resubmit, and a second reopen that changed nothing. The boundary's own behavior is in F: a malformed frame became a typed `MalformedView`, a rejected SDK call became a typed `SdkCall`, and an interrupted subscriber ended as an interrupt with no typed failure and no Stop. G ran the same 33-line consumer program against an in-memory layer with no engine.

**The strongest counterexample is the adapter's own size and type story.** `src/service.ts` is 359 lines: 135 of Schema and view conversion that Pi already types, 54 of boundary types, and 170 of interface, SDK calls, recorder and Layer. The composition root hands the adapter `handle: any`, so its 10 SDK call sites plus `handle.connect()` are unchecked at compile time and only fail at runtime, which is exactly what F exercises. A team that expects `Fiber.interrupt` on a turn to stop the turn will be surprised: it cancels the wait, and the model keeps streaming. **The evidence is a local engine and a scripted model**, one reader at a time, and the restart kills the actor node but not the engine.

Ran on 2026-12-21 on macOS 27.2.1 (26B131), arm64, Node 26.10.0, with `effect` 4.2.1 added to S03's pinned set: `rivetkit` 3.1.4, `@rivet-dev/pi` 0.5.9, `@earendil-works/pi-durable` 1.7.0, `@earendil-works/pi-ai` 1.7.0 and `@earendil-works/chord` 1.7.0. No model provider, network service, browser, sandbox or ARTEX code was used. Every store is a fresh directory under the spike.

## The experiment

The S03 fixture and actor are copied (`src/fixture.ts`, `src/agent.ts`; only the fixture's import path was renamed) as a snapshot; this spike does not import from or edit `spikes/03-rivet-chat/`. The service wraps the same native client:

```ts
interface Conversation {
  readonly snapshots: Stream.Stream<Snapshot, ChatFailure, Scope.Scope>  // one scoped subscription
  readonly ask: (text: string) => Effect.Effect<Settled, ChatFailure>     // submit + native wait
  readonly settle: (submissionId: string) => Effect.Effect<Settled, ChatFailure>
  readonly stop: Effect.Effect<void, ChatFailure>                         // Conversation.abort()
  readonly entries: Effect.Effect<ReadonlyArray<EntryView>, ChatFailure>
  readonly history: Effect.Effect<ReadonlyArray<MessageView>, ChatFailure>
}
interface ChatShape { readonly main: Conversation; readonly fork: (label: string) => Effect.Effect<Conversation, ChatFailure> }
```

The service holds no transcript, no turn status, no attempt counter, no retry policy and no timer. Rivet stays the one transcript authority. `ask` is `conversation.submit` then the SDK's own `submission.wait`, not a poll loop; `settle` waits without submitting, which D needs. Every payload the SDK returns crosses one Schema decode, and every frame is applied with the SDK's own `apply` before that decode.

| Case | What the driver does through the service | Checks |
| --- | --- | --- |
| A | `ask(seed)`, subscribe, fork `ask(meeting)`, release | 11 |
| B | interrupt the subscriber **and** the ask fiber at the prefix, release, `settle`, attach again | 13 |
| C | `stop` at the prefix, `settle`, release, `ask(Still there?)` | 12 |
| D | kill the child node at a persisted prefix, reopen, `settle` the same submission | 14 |
| E | `fork`, `ask` in the branch, then `ask` on main | 9 |
| F | malformed frame, rejected call, interrupted subscriber | 5 |
| G | the same consumer program against an in-memory layer | 5 |

Two runs from clean storage passed all 69 checks with identical normalized observations. Matrix wall time was 62 s in both runs; each case is its own process and engine, so process time includes about 5 s of startup.

| Part | Lines |
| --- | --- |
| `src/service.ts` (types, Schema, conversion, interface, SDK calls, Layer) | 359 |
| `src/consumer.ts` + `src/fake.ts` (consumer program and in-memory service) | 33 + 94 |
| Fixture (`fixture.ts`, `agent.ts`) | 280 + 27 |
| Driver (`engine.ts`, `observe.ts`, `cases.ts`, `case-runner.ts`, `restart.ts`, `fake-runner.ts`, `run.mjs`) | 124 + 85 + 471 + 68 + 214 + 45 + 543 |

## A–C and E: the same outcomes as S03

| Case | Observed through the service | Attempts | Supplied by |
| --- | --- | --- | --- |
| A | prefix `Tuesday` with no ` at ` in any revision, then `Tuesday at seven.`, one complete assistant entry, meeting question once in history | 1 | SDK: streaming, history. App: the display Ref. |
| B | ask fiber ended `Interrupt` only; listener closed with `connStatus: "idle"` and no further frames; no `stop.sent`; provider saw no abort; same submission settled `done`; new subscriber saw the full answer | 1 | SDK: run survives. App: subscription lifetime. |
| C | `stop` resolved in 22 ms, submission `unanswered`/`aborted`, visible `Tuesday` before and after release, one `aborted` entry, context and next input exclude it, follow-up `Yes.` | 2 (meeting, follow-up) | SDK: abort, label, context rule. App: nothing. |
| E | branch input is seed + `What is the title?`, main input is seed + meeting question, neither history contains the other side | 2 (side, meeting) | SDK: actor fork. App: none. |

C's next model input was `Which book?` / `The Glass Orchard.` / `When is the club meeting?` / `Still there?`; the aborted `Tuesday` was absent. A's last stored answer was `Tuesday at seven.`, B's the same, C's `Tuesday`, E's `Tuesday at seven.`.

## B and F: the finalizer closes the listener, and only Stop sends Stop

**Interrupting the subscriber fiber ran the stream's `Effect.acquireRelease` finalizer: it removed the `pi.view` listener, disposed the connection and recorded `connStatus: "idle"`.** The provider then released `Tuesday at seven.` with one attempt, and `settle` returned the same submission as `done` without a second submit. No `conversation.abort` call appears in the event log, and the scripted provider recorded no abort. In S03 the driver wrote the same `off()` plus `conn.dispose()` pair by hand in `reader.ts`; here it is one `Stream.callback` scope, and the same program also interrupted the ask fiber, whose exit carried one `Interrupt` reason and zero `Fail` reasons.

**Explicit Stop is the opposite and is a separate method.** C recorded `stop.sent` then `conversation.abort`, the provider observed the abort, and the submission settled `unanswered`/`aborted`. The two are not interchangeable: interrupting `ask` leaves the actor generating, `stop` ends it. A UI that wires "close the tab" to fiber interruption gets Leave; a UI that wires "Stop" to interruption gets a turn that finishes behind the user's back.

## F: typed failures, a rejected call, and interruption are three different things

| Input | Result |
| --- | --- |
| Frame with `value.entries: "not an array"` | `MalformedView: frame: SchemaError: Expected array at ["value"]["entries"]` |
| `ask` on conversation `999999` | `SdkCall` / `conversation.submit` / `RivetError: Conversation 999999 does not exist.` |
| Interrupted idle subscriber | `Interrupt` reason only; `Cause.hasInterruptsOnly` true; listener closed; no Stop |

The malformed payload was injected into the same `snapshotFromFrame` the live subscription uses, not through the engine, so this proves the decode and the error mapping, not what the engine does with a corrupt frame. The rejected call did cross the real wire and came back as a Rivet action error. The service never catches interruption: `Effect.tryPromise` maps promise rejections, so an interrupted fiber keeps an interrupt cause and cannot be mistaken for `SdkCall`.

## G: the consumer runs against memory with no engine

`src/consumer.ts` is the program the fake runs: `ask` each prompt, then read the first snapshot. It imports `effect` and `./service.js` and names no Rivet, Pi or wire type. `src/fake.ts` implements `ChatShape` with a `Ref`-free in-memory store and a `Stream.fromEffect` view. The fake process ran the program, got `The Glass Orchard.` and `Tuesday at seven.`, and recorded only two `ask` calls. It imported no engine and started none: `RIVET_RUN_ENGINE` and `RIVETKIT_STORAGE_PATH` were unset, and `scripts/run.mjs` fails the run if `consumer.ts`, `fake.ts` or `fake-runner.ts` mention `@earendil-works`, `@rivet-dev` or `rivetkit`. That check passed.

## D: the boundary changes nothing about recovery

| Moment | Entries | Meeting attempts |
| --- | --- | --- |
| Blocked, before kill | seed question and answer, meeting question; live document holds `Tuesday` | 1 (killed pid) |
| Reopen, before release | same three plus assistant `Tuesday`, `stopReason: "aborted"` | 2 (retry held at the gate) |
| After release | aborted fragment plus `Tuesday at seven.`, `stopReason: "stop"` | 2 across 2 processes |
| Second reopen | unchanged before and after 2 s; no model call | 2 |

The resume process called `settle` with the start report's submission id (12 in run 1), never `ask`, and the report has `submitted: false`; the same submission id settled `done`. One user meeting message, one complete answer, at most one aborted fragment. This is S03's D result reproduced through the service, so the Effect boundary neither helps nor hurts the retry. The retry is Pi Durable's default policy (three retries, 2 s base delay), which the adapter does not configure.

## What the adapter costs

**Conversion code is the bulk.** Of 359 lines, 135 are Schema and view conversion, 54 are boundary types, 170 are the interface, SDK calls, recorder and Layer. S03's hand-written `reader.ts` was 156 lines for the same projection without Schema. The decode buys one thing: a payload the app cannot read fails the subscription as `MalformedView` instead of rendering a wrong view.

**No extra SDK calls.** One turn is `conversation.submit`, `submission.wait`, `conversation.entries`. S03 polled `submission.status` every 100 ms and then read entries, so the adapter does fewer calls on a long turn and the same three on a short one. A subscription adds `connect` and `conversation.watch`; `stop` adds one `conversation.abort`; `fork` adds `agent.resolve`, `agent.fork` and `harness.root`. The event log in `results/case-*.json` lists them per case.

**One connection per subscriber.** Two subscribers are two connections and two `conversation.watch` calls; the service does not fan one view out to many readers. A multi-tab UI still needs an application broadcast, as S02's reader did.

**The SDK surface is typed `any` at the seam.** `conversation(handle, id)` takes an untyped handle and calls 10 SDK methods plus `connect()`. Inside `service.ts` the results are decoded, but the calls themselves are checked only by the runtime. That is the price of not depending on `@rivet-dev/pi`'s generated client types in the service signature; it is also why F's rejected-call test matters.

## What this means for SmartEx

**Use the boundary, and keep it this small.** It preserves every behavior S03 measured and removes two concrete S02 responsibilities: the reader's `off()`/`dispose()` bookkeeping (now one scope) and the polling loop that waited on a submission (now `submission.wait`). It does not add a transcript, a scheduler, a retry policy or a second owner, so the "two independent owners" failure mode is absent.

**Do not let fiber interruption mean Stop.** The honest mapping is: interrupting a subscription or an `ask` wait means the reader left; `stop` means the user stopped the turn. Encode that in the UI, and test both, because they differ in the transcript: Leave ends `done`, Stop ends `unanswered`/`aborted`.

**Keep the retry choice explicit.** A hard crash still costs one duplicate model call and two assistant entries. The service cannot hide that; the product decides whether to show, collapse or filter the `aborted` entry.

**Substitute the fake in consumer tests, not in integration tests.** G shows the consumer contract runs without Rivet; it says nothing about whether Rivet behaves, so the A–E matrix still needs the real engine.

## What this evidence does not cover

- A real model provider, hosted Rivet Cloud, or a full engine kill. The engine outlived the killed node in every restart run.
- A malformed frame arriving over the wire; F injects the payload into the same decoder.
- More than one concurrent subscriber, a stop racing a fork, steering, tools, compaction or long turns.
- The adapter against a different `@rivet-dev/pi` or Pi Durable version; the set is pinned.
- Any claim about billing, token usage or inference speed. The `ms` values include engine startup and the fixture's gate.

## Reproduction

From the repository root:

```sh
cd spikes/04-effect-rivet
npm ci
npm run check
npm run spike
```

`npm ci` needs network access once; the run itself is offline. Expected summary:

```text
run 1 A pass 6s
run 1 B pass 7s
run 1 C pass 7s
run 1 E pass 6s
run 1 F pass 6s
run 1 G pass 1s
run 1 D pass 29s
...
reproducible: true
consumer imports: clean
```

One case: `npx tsx src/case-runner.ts A` (or `B`, `C`, `E`, `F`); the fake consumer alone: `npx tsx src/fake-runner.ts`. `npm run clean` deletes `results/`. The evidence is in [evidence.json](../../../spikes/04-effect-rivet/results/evidence.json) with one report per case and per D phase beside it; the databases and engine caches are disposable and ignored by Git.

## What I inspected and what I ran

Inspected the installed `effect` 4.2.1 declarations for `Context.Service`, `Layer.succeed`, `Stream.callback`, `Effect.acquireRelease`, `Effect.tryPromise`, `Effect.timeoutOption`, `Cause.hasInterruptsOnly`, `Fiber.await` and `Queue.failCauseUnsafe`, and the S03 client for `conversation.watch`, `submit`, `abort`, `submission.wait` and `agent.fork`. Ran the seven-case matrix twice from clean storage with a real local engine per case and compared check results and key observations: they matched. Ran `npm run check` (TypeScript 5.9.3, no output) and the fake consumer in its own process.
