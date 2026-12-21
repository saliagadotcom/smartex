# Spike 07: Does Workflow make a chat turn durable without owning the transcript?

**Recommendation: use Effect Workflow for automatic continuation only when a killed chat turn must finish without a new user send. Keep the application turn record, model context and Stop signal, and budget one duplicate scripted model call per hard kill.** In the shared book-club contract, a `SIGKILL` after `Tuesday` was persisted left the meeting turn `streaming` with one attempt. The new process's boot sweep relabeled it `interrupted`, reattached by the same execution id, made a second model call, and finished `Tuesday at seven.` with one completed answer and no aborted fragment. A second reopen made no model call and changed nothing. A detached reader did not stop the turn. `Workflow.interrupt` did not cancel the blocked provider stream; an application stop flag did.

The strongest counterexample to "Workflow handles the turn" is Stop. `Workflow.interrupt` returned, `poll` became `absent`, and after 500 ms the provider had not been cancelled and the display still said `Tuesday` `streaming`. The installed engine's own comment says a run reads the interrupt signal only while suspending, and the blocked activity never suspended. The application stop flag cancelled the provider in about 5 ms. Workflow also did not own the turn status, the visible prefix, the next model input, reader fan-out or branch isolation. Those are application code in this spike.

Ran on 2026-12-21 on macOS 27.2.1 (26B131), arm64, Node 26.10.0, with `effect@4.2.1` and `@effect/sql-sqlite-node@4.2.1`, both published 2026-12-06. Every database is a disposable SQLite file under the spike directory. No model provider, network service, Postgres server, browser, tool, credential, `.env` or ARTEX code was used; after package installation, the run is offline. The model is scripted. The kill removed the only process, including its Workflow engine; the new process rebuilt an engine over the same SQLite mailbox. This is a single-process engine restart, not a multi-runner shard handoff.

**Recommendation against the earlier arms:** if explicit retry is acceptable, keep [S02](02-effect-chat.md)'s plain SQL baseline. It needs no cluster mailbox and makes one call. If automatic continuation is a product requirement and the team is already on Effect, Workflow is the better fit than the [S04](04-effect-rivet.md) hybrid: typed activities replace the unchecked SDK handle, and the replay leaves one transcript entry instead of [S03](03-rivet-chat.md)'s aborted fragment plus complete answer. The duplicate call remains. Workflow also brings `effect/cluster` and its SQL mailbox, two modules the installed declarations mark unstable.

## The experiment

The fixture is the shared A-E book club from [the spike plan](README.md): seed `Which book?` / `The Glass Orchard.`, ask `When is the club meeting?`, stream `Tuesday`, ` at `, `seven.`, and block after the first chunk until the driver releases it. Case E copies the completed seed into a second chat and asks `What is the title?` / `Side: The Glass Orchard.` Case C reopens and sends `Still there?` / `Yes.` Every model call records the exact input, so a canned reply cannot pass the isolation checks.

One Workflow execution owns one answer turn. The payload is `{ chatId, turnId, prompt }` and the idempotency key is `${chatId}:${turnId}`. Inside the workflow, an `answer` activity streams the model, writes each delta to application SQL, and returns the full text. A separate `commit` activity writes the complete assistant text and marks the turn `complete`. The workflow layer is `ClusterWorkflowEngine.layer` over `SingleRunner.layer`'s SQL message storage on SQLite.

The application owns five rules that Workflow does not provide:

| Rule | Application behavior |
| --- | --- |
| Turn record | `turn.status` and `turn.provider_attempts`; a boot sweep changes `streaming` to `interrupted` |
| Visible prefix | Every `text-delta` upserts the assistant row before the next chunk |
| Model context | Prior user messages stay, prior assistant messages only from `complete` turns, current turn excluded |
| Stop | A `stop_requested` column; the stream races a poll of that column |
| Branch | Copy completed seed rows into a second `chat_id`; the side turn is a separate execution |

The sweep marks every `streaming` turn `interrupted` on open. That is valid here because one process owns the file at a time. A multi-process deployment needs an owner id, heartbeat or lease before using the same rule.

`scripts/run.mjs` starts each case in a child process. For D it waits for the persisted `Tuesday`, inspects the SQLite file with `node:sqlite` directly, sends `SIGKILL` to that child only, reopens the same file without a new user send, then opens it a second time. The driver runs the whole matrix twice from clean storage and compares normalized observations. Every wait is bounded: release and reader waits are 10 s, case waits are 20 s, and each phase is killed after 30 s. A timeout is a failure.

The two passes took about 7.4 s each. The cases took about 0.7 s for A, 0.8 s for B, 1.9 s for C, 0.6 s for E and 3.3 s for D. These include Node and `tsx` startup, the 500 ms interrupt probe, the driver's release and the 1.5 s second-reopen wait. They are not inference timings.

Application code is counted separately from the fixture and driver:

| Part | Source lines |
| --- | --- |
| `src/workflow.ts` and `src/store.ts` (application) | 446 |
| Fixture, scripted model and event log | 256 |
| Case harness and process entry | 465 |
| Driver | 697 |

## The contract, case by case

Counts exclude the seed `generateText` setup call. "Completed answers" means assistant rows with the final answer text, not streamed prefixes.

| Case | Result | Model calls | Completed answers | Who supplied the behavior |
| --- | --- | ---: | ---: | --- |
| A. Complete | Pass: prefix `Tuesday`, final `Tuesday at seven.`, four messages | 1 | 1 | Workflow execution; app prefix and display |
| B. Leave | Pass: first reader stopped after 2 polls, second reader saw the full answer, no cancellation | 1 | 1 | App polling and fan-out; Workflow kept running |
| C. Stop | Pass via app stop: partial `Tuesday` labeled `stopped`, no suffix, follow-up `Yes.` | 2 | 1 follow-up, 0 meeting | App stop flag and label; `Workflow.interrupt` alone failed to cancel |
| D. Restart | Pass: partial `Tuesday` recovered to one complete answer, two attempts, second reopen unchanged | 2 across 2 processes | 1 | Workflow replay; app sweep, prefix and context |
| E. Side question | Pass: branch saw the seed, main input and history excluded the side exchange | 2 | 1 | App branch copy; two Workflow executions |

Both passes passed every check and produced identical normalized observations. The one recorded limitation is C: `Workflow.interrupt` did not cancel the blocked provider stream.

## D. Replay makes a second call and leaves one answer

**The new process reused the same execution id, replayed the interrupted answer activity, and replaced the partial row with the complete answer.** The partial was durable before the kill, and the next model input did not include it.

| Moment | Meeting turn | Assistant text | Model calls in phase |
| --- | --- | --- | ---: |
| Before `SIGKILL` | `streaming`, 1 attempt | `Tuesday` | 1 |
| New process, after sweep | `interrupted`, 1 attempt | `Tuesday` | 0 |
| After reattach, before release | `streaming`, 2 attempts | `Tuesday` | 1 |
| After release | `complete`, 2 attempts | `Tuesday at seven.` | 1 |
| Second reopen | `complete`, 2 attempts | `Tuesday at seven.` | 0 |

The mailbox held 2 messages with 2 unanswered before the kill. After recovery it held 3 messages with none unanswered, and the second reopen left it unchanged.

The replay call's input was exactly the seed plus one meeting question:

```text
user      Which book?
assistant The Glass Orchard.
user      When is the club meeting?
```

The partial `Tuesday` was not in it, and the meeting question appeared once. The app's context rule excludes the current turn, includes prior user messages even when their turn stopped, and includes prior assistant messages only from completed turns. That rule is application code, not a Workflow guarantee.

**The fresh `poll` was `absent` before reattach.** The new process had to call `execute(payload, { discard: true })` with the same payload and execution id. That call wrote no new turn row and no new user message. This matches [S05](05-effect-fundamentals.md)'s finding that a poll alone is not a liveness check. "No new user send" means no new `beginTurn`, not no engine call.

**The visible partial is lost after recovery.** The answer activity clears the assistant row on the replay's `text-start` and writes the new deltas into the same row. The final transcript has one assistant entry, not S03's aborted fragment plus complete answer. An app that needs the pre-kill fragment for audit must keep an attempt log; the transcript row cannot serve both purposes.

**The cost is one duplicate model call.** S03 also made two calls, but left two assistant entries. S07 made two calls and left one. S03's engine outlived its killed node; S07's engine died with the only process, so S07 tests a full single-process engine restart. The reader is spared the broken entry, and the app must decide whether a replay that resets the visible prefix is acceptable. This spike did not attach a reader during D's replay, so it did not observe that reset in a UI.

**Memoization of a completed activity is not independently proven here.** No activity completed before the kill; the kill landed inside the first activity. [S05](05-effect-fundamentals.md) supplied the evidence that completed activities are skipped on replay. The separate `commit` activity is designed for a kill after the answer result is stored but before the visible commit, but that kill point was not run.

## C. Stop is application code, and `Workflow.interrupt` is not enough

**`Workflow.interrupt` did not reach the blocked provider stream.** The case called it at the prefix, then waited 500 ms. `poll` returned `absent`, the display still said `Tuesday` `streaming`, and the scripted provider had recorded zero cancellations. The installed cluster engine says a run reads `InterruptSignal` only while suspending, so an activity blocked inside a provider stream does not see it. The execution detached without cancelling the call.

**The application stop flag did reach the provider.** The case set `stop_requested = 1`. The answer activity's stream raced a 10 ms poll of that column. The stream ended, the provider recorded `provider.cancelled` about 5 ms after the request, and the activity's interrupt finalizer wrote `stopped`. The display stayed `Tuesday`, and releasing the blocked stream afterward produced no ` at seven.` suffix. The workflow's own state after the app stop was `failed`; the application's turn status was `stopped`.

The next model call saw:

```text
user      Which book?
assistant The Glass Orchard.
user      When is the club meeting?
user      Still there?
```

It kept the meeting question, excluded the stopped `Tuesday`, and excluded the suffix. The follow-up answered `Yes.` and the conversation continued. This is the same context shape S03 used for an aborted fragment, supplied by application SQL rather than by Pi.

**The default activity interrupt policy would spend provider calls.** The installed `Activity.make` retries an interrupted activity up to ten times unless the workflow is suspending. This spike passes `interruptRetryPolicy: Schedule.recurs(0)` so an explicit Stop cannot become a retry loop. A process kill is not an interrupt, so D still replayed once. This is a deliberate application choice and should be rechecked on upgrade.

**Unsupported for chat Stop:** `Workflow.interrupt` on a blocked streaming activity, and any Workflow-owned stopped status. The application must add a cooperative cancellation path and test that it reaches the provider. Do not present `Workflow.interrupt` as a chat Stop.

## B. Reader detachment is not Stop

**The reader is an application poll, not a Workflow subscription.** Workflow has no chat reader stream. The first reader polled the stored display twice, then the driver interrupted the polling fiber. Its `onInterrupt` set a stopped flag, its read count froze, and the Workflow execution continued. The provider made one meeting call. The second reader read `Tuesday at seven.` `complete`. No provider cancellation occurred.

This is the same product rule as S02 and S03: leaving is not stopping. The app owns fan-out and reattachment. A design that runs the provider stream inside the reader's request would stop generation when the reader leaves; this spike does not do that.

## E. Branch isolation is application code

**The branch and main chat had separate executions and separate inputs.** The app copied the completed seed turn and messages into `bookclub-1-side`, then ran a side Workflow for `What is the title?`. The side input was the seed plus the side question; the side history ended `Side: The Glass Orchard.` The main input was the seed plus the meeting question, and the main history never contained the side question or answer. The two execution ids differed. Each thread made one stream call.

Workflow has no chat fork. The copy is application code, and an app that wants to keep the side Q&A later must store it. The branch was taken after the seed, so there was no in-flight turn to abort.

## What Workflow supplied and what the application still owns

| Behavior | Who supplied it | Evidence |
| --- | --- | --- |
| Durable execution and replay after a process kill | Workflow engine over the SQL mailbox | D: same execution id, second call, complete answer |
| Interrupted activity re-runs | Workflow engine | D: answer activity ran in both processes |
| Completed activity memoization | Workflow engine, shown by S05 | Not independently tested here |
| Deterministic execution id from the idempotency key | Workflow | D: stored and recomputed id match |
| Reattach without a new user send | Workflow `execute` | D: no new turn or message; one meeting question |
| Turn status and labels | Application | D sweep `interrupted`; C finalizer `stopped` |
| Visible prefix before the kill | Application | D: `Tuesday` in SQLite before `SIGKILL` |
| Next model input | Application | C and D: partial excluded, question kept once |
| Reader fan-out and detachment | Application | B: poll, frozen reads, one call |
| Stop cancellation | Application | C: stop flag, provider cancelled, no suffix |
| Branch isolation | Application | E: copied seed, separate chat and execution |
| Mailbox retention | Cluster | D: 2 rows at kill, 3 after recovery, none removed |

## Package and runtime notes

`npm ls --depth=0` shows one `effect@4.2.1` and one `@effect/sql-sqlite-node@4.2.1`; `tsx@4.21.0`, `typescript@5.9.3` and `@types/node@24.10.1` are dev-only. The imports are `effect/workflow`, `effect/cluster`, `effect/ai`, `effect/sql` and `@effect/sql-sqlite-node`. No `@effect/*` 0.x package is installed. The 0.x line still peers on Effect 3 and is not a fallback, as [S05](05-effect-fundamentals.md) recorded.

Four details cost time and belong in the integration notes:

- **`Chat.empty` is an Effect, not a `Chat` value.** Use `yield* Chat.empty` before `generateText` or `streamText`. `Chat.fromPrompt` is also an Effect.
- **`Stream.interruptWhen` ends the stream normally.** The activity must check the stop flag after the stream and self-interrupt; otherwise the commit activity marks the partial `complete`.
- **The cluster mailbox is required even for one process.** `ClusterWorkflowEngine.layer` requires `Sharding` and `MessageStorage`. `SingleRunner.layer` supplies sharding and SQL message storage; this spike uses in-memory runner storage. A single-process Workflow is Cluster plus a workflow engine, not a lighter alternative.
- **The Workflow engine logs a `No healthy runners available` warning during shutdown.** The checks still passed; it is a shutdown warning from `SingleRunner`, not a case failure.

## What this means for SmartEx

**Use Workflow when automatic continuation is a product requirement.** It recovered the killed turn without a resubmit, reused the execution id, made exactly one duplicate model call, and left one completed answer. That is better presentation than S03 and a cleaner boundary than S04's unchecked SDK handle. Keep the application turn record, prefix writes, context rule and stop flag. Price the duplicate call, the cluster mailbox and two unstable modules.

**Keep S02's plain SQL baseline when explicit retry is acceptable.** A killed turn stays `interrupted`, the user retries, and no second model call happens without a send. That is the simpler v1. The product decision is whether a crash should silently spend a model call to finish a turn the reader may have left.

**Do not use `Workflow.interrupt` as Stop.** It did not cancel the blocked provider stream. Implement a cooperative stop that races the provider, verify the provider sees the cancellation, and label the partial in application SQL. Keep the workflow's failed state separate from the turn's stopped status.

**Do not attach reader lifetime to the Workflow execution.** Workflow has no reader subscription. Poll or project the stored display, and make detaching a reader a no-op for the turn. B passed because the app owned that rule.

**Pin 4.2.1 and re-run this spike after an upgrade.** `effect/workflow` and `effect/cluster` are marked unstable in the installed declarations. The activity interrupt policy and the cluster engine's interrupt behavior are the two places most likely to change.

## What this evidence does not cover

- One process, one SQLite file, one machine. The kill removed the only engine; no second runner, Postgres, separate-engine outage with a surviving node, machine reboot, HTTP, browser or UI.
- The kill lands at the blocked prefix, after `Tuesday` is written. It does not probe a kill inside a SQLite commit, between the answer activity result and the commit activity, or after the last delta but before `finish`.
- The model is scripted. No real provider, token usage, billing, retry, fallback, rate limit or dropped request. The milliseconds include Node and `tsx` startup, artificial waits and the driver's release.
- The reader is a poll, and no reader was attached during D's replay. The visible prefix reset was not observed in a UI.
- No message retention policy ran. The mailbox kept 3 rows after completion.
- The default activity interrupt policy was not measured; this spike disabled interrupt retries. `Workflow.interrupt` was probed in the same process, not from a second process.
- The activity's stop finalizer treats any interrupt as a user stop. No child workflow, durable clock or deferred wake was present to distinguish a suspension.
- The boot sweep has no owner id or lease; it is safe only while one process owns the file.
- The branch copy stores one text column per message. It does not model tools, reasoning parts, files or multiple content blocks.

## Reproduction

From the repository root:

```sh
cd spikes/07-workflow-chat
npm ci
npm run check
npm run spike
```

`npm ci` needs network access once; the run itself is offline. Node 22 or newer is required for `node:sqlite`. The expected summary is:

```text
pass 1
  A Tuesday at seven. | 1 meeting call | 1 answer
  B Tuesday at seven. | 1 meeting call | 1 answer
  C partial Tuesday (stopped) | interrupt probe cancelled=0 | 2 calls | follow-up Yes.
  D partial Tuesday -> Tuesday at seven. | 2 meeting calls across 2 processes | 1 answer | second reopen 0 calls
  E branch Side: The Glass Orchard. | main Tuesday at seven. | 2 calls
pass 2
  A Tuesday at seven. | 1 meeting call | 1 answer
  B Tuesday at seven. | 1 meeting call | 1 answer
  C partial Tuesday (stopped) | interrupt probe cancelled=0 | 2 calls | follow-up Yes.
  D partial Tuesday -> Tuesday at seven. | 2 meeting calls across 2 processes | 1 answer | second reopen 0 calls
  E branch Side: The Glass Orchard. | main Tuesday at seven. | 2 calls
all checks passed; two passes identical
```

The full matrix takes about 15 s. `npm run check` passes with no output. The raw evidence is in [evidence.json](../../../spikes/07-workflow-chat/results/evidence.json), with one event log per case and phase beside it. `npm run clean` deletes the generated databases, logs and evidence.

## What I inspected and what I ran

Inspected the installed 4.2.1 declarations and source for `Workflow`, `Activity`, `ClusterWorkflowEngine`, `SingleRunner`, `SqlMessageStorage`, `WorkflowEngine`, `Chat`, `Chat.empty`, `Chat.fromPrompt`, `LanguageModel`, `Response.StreamPart`, `Stream.interruptWhen`, `Stream.callback`, `Schedule.recurs`, `Effect.onInterrupt`, `Effect.forkChild` and `SqliteClient`, plus the npm metadata and the resolved lockfile.

S02, S03 and S05 were read-only references; this spike did not modify them. Ran the two-pass matrix from clean storage, then copied the directory without `node_modules` or `results`, ran `npm ci`, `npm run check` and the matrix again. The summaries and normalized observations matched. The driver recorded each phase's exit code, kill point, stored rows, mailbox counts, model inputs, provider cancellations and wall time. The only recorded limitation is the `Workflow.interrupt` probe in C.
