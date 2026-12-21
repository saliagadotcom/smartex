# Spike 08: Do SDK-derived types replace the unchecked handle without losing the boundary?

**Recommendation: adopt the SDK-derived handle and the consumer-only contract. The `any` seam is gone, every SDK access is checked, and every A–C, E–F behavior is still exercised, with one B status check replaced as described below; the fake Layer still runs the same consumer with no engine. Do not expect a much smaller adapter: it is 350 lines against S04's 359 (274 vs 297 code lines), because the runtime view gate and the separate contract replace most of the 135-line conversion S04 counted. The win is type safety and isolation, not size.**

**The strongest counterexample is the SDK itself.** At `rivetkit` 3.1.4 `InferSchema` resolves the event token to `unknown` and the `pi.view` callback parameter is `unknown`, not `PiViewFrame`; `negative/sdk-gap.ts` asserts both at compile time. The adapter therefore still needs one runtime decode for every frame, view, entries page and history; `docs["pi.live"]` is only `JsonObject`, so live text needs a second small decode. The line count barely moves, and the driver still needs one `as any` for `setupTest`'s vitest context. The evidence is a local engine and a scripted model, one reader at a time; D was not retested.

Ran on 2026-12-21 on macOS 27.2.1 (26B131), arm64, Node 26.10.0, with S04's pinned set: `rivetkit` 3.1.4, `@rivet-dev/pi` 0.5.9, `@earendil-works/pi-durable` 1.7.0, `@earendil-works/pi-ai` 1.7.0, `@earendil-works/chord` 1.7.0 and `effect` 4.2.1. The lockfile is S04's lock with only the root package name changed, so the dependency graph is identical. No model provider, network service, browser, sandbox, ARTEX code or `.env` was used. Every store is a fresh directory under the spike.

## The experiment

The same standalone book club: seed `Which book?` / `The Glass Orchard.`, ask `When is the club meeting?`, stream `Tuesday`, ` at `, `seven.`, and hold after the first chunk until the driver releases it. The branch asks `What is the title?` and answers `Side: The Glass Orchard.` The fixture and actor are S04's, copied unchanged (`fixture.ts` 280, `agent.ts` 27).

The adapter is now three modules:

- `chat.ts` (65) is the contract and the `Chat` service. It imports only `effect`, so the consumer, the fake and the fake runner cannot reach a Rivet or Pi type through it.
- `view.ts` (143) holds the schemas, the projection and the one frame gate. It uses the SDK's `decoder()` for Chord ops and `applyImmutable` to fold them.
- `adapter.ts` (142) holds the typed handle, the SDK calls, the recorder and the Layer.

The handle types are derived, not written:

```ts
export type AgentActor = ReturnType<typeof makeAgent>;
export type AgentHandle = ActorHandle<AgentActor>;
export type AgentAccessor = ActorAccessor<AgentActor>;
```

`client.agent.getOrCreate`/`get` produce `AgentHandle`; `handle.connect()` produces `ActorConn`; `conversation.entries` returns `Page<EntryRecord>`; `conversation.context` returns `ContextView`; `conversation.submit` returns `SubmissionRecord`; `submission.wait` returns the settled union; `harness.root` returns `{ id: ConversationId }`; `agent.fork` takes the resolved string id and returns `AgentHandle`. There is no `Handle = any`, no `as ConversationId`, no `as "done" | "unanswered"`, no `Number(submissionId)`, no `as readonly Op[]` and no `as ConversationView`.

The runtime gate is deliberate. The SDK types describe the wire; they do not validate it. `stepFrame` decodes the frame envelope, decodes the view with the same `ViewSchema` as the initial `watch` value, and runs the frame's ops through the SDK's own `decoder()` before `applyImmutable`. A malformed frame fails the stream as `MalformedView`; it never renders a wrong view. `decodeEntries` and `decodeHistory` keep S04's typed failures for the page and the model-facing history. The live document is the one place where the SDK exposes only `JsonObject`; a small `LiveSchema` reads `generation.message.content`.

| Case | Driver through the service | Checks |
| --- | --- | ---: |
| A | seed, attach, ask the meeting question, release | 11 |
| B | interrupt the ask wait and the reader at the prefix, release, attach a new reader | 12 |
| C | Stop at the prefix, settle, release, ask `Still there?` | 12 |
| E | fork after the seed, answer in the branch, ask on main | 9 |
| F | malformed frame, missing actor, interrupted subscriber | 5 |
| G | the same consumer against the in-memory Layer | 5 |

Two runs from clean storage passed all 54 checks each, with identical normalized observations. Matrix wall time was 35.8 s and 35.4 s; each case is its own process and engine, so process time includes about 5 s of startup. Local timings include the fixture's gate and cannot rank inference speed.

| Case | Run 1 | Run 2 | Checks |
| --- | ---: | ---: | ---: |
| A | 6.9 s | 6.0 s | 11 |
| B | 6.6 s | 6.7 s | 12 |
| C | 7.4 s | 7.8 s | 12 |
| E | 5.7 s | 5.4 s | 9 |
| F | 7.9 s | 8.1 s | 5 |
| G | 1.4 s | 1.4 s | 5 |

## A–C and E: the same outcomes as S04

| Case | Observed through the service | Attempts | Supplied by |
| --- | --- | ---: | --- |
| A | prefix `Tuesday` with no ` at ` in any revision, then `Tuesday at seven.`, one complete assistant entry, meeting question once in history | 1 | SDK: stream, entries, history. App: the display Ref. |
| B | ask fiber ended with one `Interrupt` and no `Fail`; listener closed `idle`; no frames after; no Stop; no provider abort; the same answer to a new reader | 1 | SDK: run survives. App: subscription lifetime. |
| C | Stop resolved in 18 ms; submission `unanswered`/`aborted`; provider observed the abort; `Tuesday` before and after release; one `aborted` entry; next input excludes it; follow-up `Yes.` | 2 (meeting, follow-up) | SDK: abort, label, context rule. App: nothing. |
| E | branch input is seed + `What is the title?`; main input is seed + meeting question; neither history contains the other | 2 (side, meeting) | SDK: actor fork. App: none. |

C's next model input was exactly:

```text
user      Which book?
assistant The Glass Orchard.
user      When is the club meeting?
user      Still there?
```

The aborted `Tuesday` was absent, and the context read after the abort was the seed plus the meeting question. A's last stored answer was `Tuesday at seven.`, B's the same, C's `Tuesday`, E's `Tuesday at seven.`

## B and F: disposal is not Stop, and failures stay typed

**B interrupts the reader and the ask wait; the turn still finishes.** The ask fiber's exit carried one `Interrupt` reason and zero `Fail` reasons. The stream's `acquireRelease` finalizer removed the `pi.view` listener, disposed the connection and recorded `connStatus: "idle"`; no frames arrived after the close and no `conversation.abort` appeared in the event log. The scripted provider recorded no abort, the meeting attempt count stayed at 1, and a new reader's first view was the complete `Tuesday at seven.` with one `stopReason: "stop"` entry.

S04's B also called `settle` to read the submission status after interrupting the ask wait. S08 has no `settle`: the public submission id is a string, the SDK's `SubmissionId` is a branded number, and `idFromNumber` is not exported from `pi-durable` at 1.7.0, so reconstructing it would require the cast this spike is removing. B proves completion from the complete entry and the new reader's answer instead. That is one fewer check than S04's B (12 vs 13), listed under what is not retested.

**C is the opposite and stays a separate method.** `chat.main.stop` recorded `stop.sent` then `conversation.abort`, the provider observed the abort, and the submission settled `unanswered`/`aborted` in 18 ms. The visible text stayed `Tuesday` before and after the gate released, so no late suffix arrived. The aborted fragment stayed in the transcript with `stopReason: "aborted"` but was excluded from both the context read and the next model input. The follow-up answered `Yes.` and the reader showed it. B and C are not interchangeable: interrupting the wait leaves the actor generating; Stop ends it.

**F keeps the three outcomes distinct.**

| Input | Result |
| --- | --- |
| `snapshotFromFrame({ conversationId: 1, seq: 0, value: { entries: "not an array", docs: {} } })` | `MalformedView: view: SchemaError: Expected array at ["entries"]` |
| `ask` on `client.agent.get(["f-missing"])` | `SdkCall / conversation.submit / RivetError: The actor does not exist or was destroyed.` |
| interrupted idle subscriber | `Interrupt` only; `Cause.hasInterruptsOnly` true; listener closed; no Stop |

The rejected call now reaches a missing actor through `get`, which never creates one, instead of forging a nonexistent conversation id. The call crossed the real wire and returned an action error after about 2.4 s of client retries; the event log shows `conversation.submit` then `conversation.watch` and no model attempt. The malformed payload was injected into the same `stepFrame` the live subscription uses, not through the engine, so this proves the decode and the error mapping, not what the engine does with a corrupt frame.

## G: the consumer runs against memory with no engine

`consumer.ts` (33 lines) imports only `effect` and `./chat.js`; `fake.ts` (82) implements `ChatShape` with an in-memory store and `Stream.fromEffect`. The fake process ran the same program, got `The Glass Orchard.` and `Tuesday at seven.`, and recorded only two `ask` calls. It imported no engine and started none: `RIVET_RUN_ENGINE` and `RIVETKIT_STORAGE_PATH` were unset. The leak check now also covers `chat.ts`, and it passed. The consumer's module graph is stronger than S04's grep: it cannot name an SDK type because its only import is the contract.

## The line comparison: the types do not shrink the adapter

| Scope | S04 | S08 | Change |
| --- | ---: | ---: | ---: |
| Contract + adapter (`service.ts` vs `chat.ts` + `view.ts` + `adapter.ts`) | 359 | 350 | −9 (−2.5%) |
| Same, code lines only (no blanks or comment-only lines) | 297 | 274 | −23 (−7.7%) |
| SDK-bound body (`service.ts` minus its contract blocks, lines 12–53 and 190–213 = 293) vs `view.ts` + `adapter.ts` | 293 | 285 | −8 (−2.7%) |
| Consumer + fake | 127 | 115 | −12 (−9.4%) |
| Fixture (`fixture.ts` + `agent.ts`) | 307 | 307 | 0 (copied) |
| Driver | 1550 including D | 1143 without D | not comparable |

**Where the lines went.** S04's 135-line conversion section became `view.ts` at 143 lines: it still has the schemas and projection, and now also holds the frame/ops gate, the live decode and the entries/history gates. The SDK calls and Layer fell from about 145 to 142 because `settle`, the `submissionId ?? id` guess, the `Number()` conversion and the casts are gone. The contract moved to its own 65-line module, one line shorter than S04's contract blocks. The consumer and fake lost 12 lines because `settle` and the duplicate `Settled.entries` field are gone; the consumer reads `chat.main.entries` when it needs the transcript. The driver number is not comparable: S04's includes `restart.ts` (214) and the D sections of `run.mjs`, which S08 does not have.

**The honest conclusion is that the line hypothesis is mostly false.** Removing `any` does not remove much code here because S04's adapter was already thin; the conversion it did was mostly replaced by the gate that keeps the checks. What changed is that every SDK access in the adapter — nine action calls, `connect`, `on`, `dispose` and the `connStatus` read — is now checked, and the `any` generics in `fork`, the `as ConversationId`, the status cast, the `as readonly Op[]` cast and the structural casts over message blocks and the live document are gone.

## Remaining SDK gaps

- **The `pi.view` event payload is `unknown`.** `InferSchema` resolves `Type<PiViewFrame>` to `unknown` at `rivetkit` 3.1.4, so `conn.on("pi.view", (frame) => ...)` gives an `unknown` frame. `negative/sdk-gap.ts` asserts that with a compile-time `IsUnknown` check. If a later SDK fixes the inference, that canary fails and the frame gate can be revisited.
- **`docs["pi.live"]` is `JsonObject`.** `ConversationView.docs` is `Record<string, JsonObject>`, so the typed `LiveState` is not reachable through the view. The adapter decodes the few fields it reads.
- **No client-side response validation.** The SDK types the action results but does not validate them at runtime. The adapter gates the fields it reads (entries, messages, the view, live text); a malformed `conversation` record or an unknown document is not fully validated.
- **No exported `SubmissionId` parser.** `idFromNumber` exists in `pi-durable`'s `ids` module but is not in its package exports. Without a typed way to turn the persisted string back into a `SubmissionId`, a resume path would need a cast. That is why `settle` is absent here.
- **`setupTest` wants a vitest `TestContext`.** The driver passes `{ onTestFinished() {} } as any`; it is the only explicit `any` in `src/`, it is outside the adapter, and `scripts/guard.mjs` lists it as allowed rather than hiding it.

## What this means for SmartEx

**Use the typed seam, and keep the gate at the push boundary.** Deriving the handle from `ReturnType<typeof makeAgent>` removes the unchecked seam without wrapping every SDK method. The adapter still needs one decode for the pushed view; that is the price of not trusting the wire, and it is also what makes F meaningful.

**Keep the consumer contract SDK-free.** The module split does what S04's grep only checked: `chat.ts` imports `effect`, and the consumer and fake import `chat.ts`. A consumer test cannot accidentally depend on Rivet types.

**Do not map interruption to Stop.** B and C preserve the distinction: interrupting a subscription or an `ask` wait means the reader left; `stop` means the user stopped the turn. The transcript differs (`done` vs `unanswered`/`aborted`).

**The retry cost is unchanged.** Pi Durable still owns the retry policy; the adapter does not configure it. S08 did not retest D, so S04's restart result stands rather than being reproduced. If automatic resume is a product requirement, solve the submission-id type gap explicitly (an SDK-exported parser or a service-owned branded handle), not with `as`.

## What is not retested

- D (restart across processes) and the `settle`/resume path; S04's result stands.
- B's "submission settled `done`" status check, because the ask fiber is interrupted and `settle` is gone; completion is inferred from the complete entry and the new reader.
- A malformed frame arriving over the wire; F injects it into the same decoder.
- A frame for another conversation. The adapter decodes the frame before it can compare ids, so a malformed frame for another conversation would fail the stream; each subscription watches one conversation, so this did not occur.
- More than one concurrent subscriber, a stop racing a fork, steering, tools, compaction or long turns.
- A real model provider, hosted Rivet Cloud, a full engine kill or any billing claim. The `ms` values include engine startup and the fixture's gate.
- The adapter against a different `@rivet-dev/pi`, Pi Durable or `rivetkit` version; the set is pinned.
- The matrix is sequential by design. Starting two cases at once can race the local engine (one early run failed with `incompatible_engine`); `npm run spike` does not do that.

## Reproduction

From the repository root:

```sh
cd spikes/08-typed-interop
npm ci
npm run check
npm run spike
```

`npm ci` needs network access once; the run itself is offline. Expected summary:

```text
run 1 A pass 7s
run 1 B pass 7s
run 1 C pass 7s
run 1 E pass 6s
run 1 F pass 8s
run 1 G pass 1s
...
reproducible: true
consumer imports: clean
any guard: clean
negative control: as expected
```

`npm run check` runs `tsc --noEmit`, the `any` guard and the compile-time control. The control compiles four invalid calls and requires the exact diagnostics `TS2345` (string vs `SubmissionId`), `TS2345` (number vs `ConversationId`), `TS2769` (a string frame callback) and `TS2322` (`whenBusy: "queue"`); the valid file and the `unknown`-payload canary must compile cleanly. The guard scans the contract, view, adapter, consumer and fake for inferred `any` and scans every source file for `as any`/`as unknown`, allowing only the `setupTest` line.

One case: `npx tsx src/case-runner.ts A` (or `B`, `C`, `E`, `F`); the fake consumer alone: `npx tsx src/fake-runner.ts`. `npm run clean` deletes `results/`. The evidence is in [evidence.json](../../../spikes/08-typed-interop/results/evidence.json) with one report per case beside it; the databases and engine caches are disposable and ignored by Git.

## What I inspected and what I ran

Inspected the installed declarations for `PiActions`, `PiEvents`, `PiViewFrame`, `PiActorDefinition`, `ActorHandle`, `ActorConn`, `ActorAccessor`, `ForkOptions`, `ConversationView`, `EntryRecord`, `ContextView`, `SubmissionRecord`, `SettledSubmissionRecord`, the chord `Op`/`decoder`/`applyImmutable` API and effect's `tryPromise`/`Stream.callback`. Ran `npm run check` and `npm run spike` twice from clean storage with a real local engine per case and compared check results and key observations: they matched. Proved the guard catches a regression by temporarily adding `const regression: any = {}; regression.conversation.submit(1)` to `adapter.ts`; the guard reported the explicit `any` and three inferred-`any` nodes, and was clean again after restoring the file. Compared S04's source checksums before and after; they are unchanged.
