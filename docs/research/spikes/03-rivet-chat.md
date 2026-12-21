# Spike 03: Which chat-turn behavior does Rivet Agents actually own?

**Recommendation: let Rivet Agents own the turn, but budget one duplicate model call and two assistant entries per hard crash, and render the aborted fragment deliberately.** In the same five-case book club as S02, Rivet kept a run alive when the reader detached, stopped at the prefix with a labeled partial, resumed a killed actor node without a resubmit, and isolated a fork. The strongest counterexample is the restart: the new node made a second model call, and the transcript held both a `stopReason: "aborted"` fragment and a complete answer. An app that renders every assistant entry shows a broken answer; an app that awaits `prompt` and writes its own row can lose the answer entirely. This evidence is a scripted faux model on a local engine, not a hosted provider or Rivet Cloud, and the kill removed the actor node but not the engine.

Ran on 2026-12-21 on macOS 27.2.1 (26B131), arm64, Node 26.10.0, with `rivetkit` 3.1.4, `@rivet-dev/pi` 0.5.9, `@earendil-works/pi-durable` 1.7.0, `@earendil-works/pi-ai` 1.7.0 and `@earendil-works/chord` 1.7.0. The engine is the real `rivet-engine` 3.1.4 binary from `@rivetkit/engine-cli-darwin-arm64`, spawned by RivetKit on a disposable local data directory. No model provider, network service, browser, sandbox or ARTEX code was used. Every store is a fresh directory under the spike, deleted after the evidence is written.

## The experiment

The fixture is a standalone book club chat. It seeds `Which book?` / `The Glass Orchard.`, then asks `When is the club meeting?` and streams three chunks: `Tuesday`, ` at `, `seven.`. The scripted model holds the stream after the first chunk until the driver releases it. A branch asks `What is the title?` and answers `Side: The Glass Orchard.`. Every provider call records its actual model input, so a canned reply cannot pass the isolation test by itself.

The reader is a client connection with `conversation.watch`: the watch returns the full `ConversationView`, later `pi.view` frames carry Chord operations, and the view's `pi.live` document holds the in-flight partial. The provider fixture counts calls independently of those frames. `npm run spike` runs A, B, C, E and D twice from clean storage and writes [evidence.json](../../../spikes/03-rivet-chat/results/evidence.json). The raw reports and per-call logs sit beside it.

| Case | What the driver does | What the reader must see |
| --- | --- | --- |
| A | Release the blocked stream normally. | One ordered answer, one meeting request. |
| B | Detach the reader at the prefix, release, attach a new reader. | The full answer without sending again. |
| C | Abort at the prefix, then send `Still there?` / `Yes.`. | A labeled partial, no late suffix, a usable conversation. |
| D | Kill the actor node mid-stream, reopen the same store, do not resubmit. | One labeled interruption or a completed recovery, never a silent truncation or two completed answers. |
| E | Fork after the seed, answer in the branch, then ask the meeting question on main. | Branch sees the seed; main excludes the side question and answer. |

Both runs passed every check and produced the same check results and key observations. Each run took about 55 s, including two engine startups per case and the 28 s restart case.

| Case | Run 1 | Run 2 | Checks |
| --- | --- | --- | --- |
| A | 2.5 s | 3.1 s | 8 |
| B | 3.4 s | 3.1 s | 9 |
| C | 4.8 s | 4.4 s | 11 |
| E | 3.7 s | 3.4 s | 9 |
| D | 27.9 s | 28.8 s | 14 |
| Total | 54.5 s | 55.0 s | 51 |

## A. The actor owns the run; the reader owns only the view

**The prefix arrived before release, and releasing produced exactly one complete answer from one provider call.** The reader's revisions were `The Glass Orchard.` (the seed), two duplicate seed frames, `Tuesday`, then `Tuesday at seven.`. The meeting attempt count was 1 before release and 1 after. The final history had one user meeting message and one assistant entry for the meeting with `stopReason: "stop"`. The case took 2.5 s.

This is the baseline the other cases compare against. The app does not write the answer to a second database; the reader renders Pi's entries and the live document.

## B. Detaching the reader neither stops nor resends the turn

**The first connection stopped receiving frames and went idle, the run finished, and a new connection saw the whole answer with no second model call.** At the prefix, the reader had received 3 frames. `conn.dispose()` left 3 frames after a 100 ms settle and still 3 after another 500 ms, and the connection status was `idle`. The driver then released the stream. The submission settled `done`, the new reader's initial view was `Tuesday at seven.`, the meeting attempt count was still 1, and the history had one meeting question and one complete assistant entry.

This is the behavior the earlier Rivet brief described from source: `prompt` may reject when the caller disconnects, but the actor keeps running. The spike avoids the rejected-promise trap by using `conversation.submit` and reading through `conversation.watch`, not by awaiting `prompt` and writing an app-side row.

## C. Stop is a first-class operation with a labeled partial

**Abort reached the provider, kept the partial as an aborted entry, and removed it from the next model input.** `conversation.abort(root)` resolved in 24 ms. The submission settled `unanswered` with reason `aborted`. The scripted provider recorded `abortedAt`, so the cancellation reached the model adapter rather than only the UI. The visible text stayed `Tuesday` after the abort and after a later gate release, so no late suffix appeared. The history held one assistant entry with `stopReason: "aborted"` and text `Tuesday`.

The next model call's input was exactly:

```text
user      Which book?
assistant The Glass Orchard.
user      When is the club meeting?
user      Still there?
```

The aborted `Tuesday` was not in it. The model context read after the abort also excluded it. The follow-up answered `Yes.` and the conversation returned to a usable state. The case took 4.8 s.

**The contrast with B is the product decision.** B keeps the whole answer because nothing stopped the run. C keeps a visible partial but excludes it from future context. An app that wants "continue from where I stopped" must add the partial text deliberately; Pi's default is to start fresh.

## D. A killed node retries the model call and leaves two entries

**The new node resumed the same submission without a resubmit, made one new model call, and left both the aborted fragment and the complete answer.** Before the kill, the driver waited for the live document itself to hold `Tuesday`, not only for the reader's frame. It then `SIGKILL`ed the actor node's process group. The local engine survived as a separate process, so the new node attached to the same engine and store.

| Moment | Entries | Provider calls |
| --- | --- | --- |
| Before the kill | user seed, assistant seed, user meeting; live document holds `Tuesday` | 1 meeting call |
| After reopen, before release | the same three entries plus assistant `Tuesday` with `stopReason: "aborted"` | 1 retry call, held at the gate |
| After release | the aborted fragment plus assistant `Tuesday at seven.` with `stopReason: "stop"` | 2 meeting calls across 2 processes |

The retry is distinguishable from a second user submission. The start and resume reports name the same submission id, the resume report has `submitted: false`, the final history has one user meeting message, and the provider log has one meeting call from the killed pid and one from the resumed pid. A second submission would add a user entry and a new submission id; neither happened. The second reopen made no model call and changed nothing: the verify process read the same history before and after a 2 s wait.

The wall times include the fixture's gate, the 1.5 s persistence wait and engine startup. They are not a benchmark and cannot rank inference speed.

The effective retry policy is Pi Durable's default at 1.7.0: `enabled: true`, `maxRetries: 3`, `baseDelayMs: 2000`, `maxAgentDelayMs: 60000`. The restart used one of the three retries. The case takes about 28 s because it includes three engine and node startups, a 1.5 s wait for the persisted prefix, the two-second backoff, the held retry, and a second reopen.

**The cost is presentation and one duplicate call.** The final model context held the user meeting message and the complete answer, not the aborted fragment, so the model did not see the half sentence. The transcript did. The SDK handles the retry; the app must decide whether to show, collapse or filter `stopReason: "aborted"` entries. It must not delete them from storage: they are the only record of what the model produced before the kill.

**The boundary is the engine.** The engine outlived the killed node, so this tests an actor-node restart against a live local engine. A full engine kill, a Rivet Cloud node kill and a hosted provider's behavior after a dropped request are untested here. The parent kills the leftover engine by port after the case so the next run starts clean.

## E. A fork is structurally separate in both directions

**The branch saw the seed, the main thread never saw the side question, and discarding the fork removed the side answer.** The main actor and the fork had different actor ids. The side call's input was the seed exchange plus `What is the title?`; the main meeting call's input was the seed exchange plus `When is the club meeting?`. The side history held `Side: The Glass Orchard.` and no meeting question; the main history held `Tuesday at seven.` and no `What is the title?` or `Side:` text. After `discard`, reading the fork's entries failed with `RivetError`. The case took 3.7 s.

The fork starts from saved steps. Because the source was idle after the seed, there was no copied turn to abort. The earlier brief's `/btw` pattern still applies when the fork is taken during a run: abort the copied root before prompting, capture the answer, then discard. The fork is a computation, not a place to keep history; an app that wants the side Q&A later must store it.

## What the SDK removed and what the app still writes

| Behavior | Who handled it | Evidence |
| --- | --- | --- |
| Run survives a detached reader | Rivet actor + Pi | B: no new call, complete answer for a new reader |
| Reattachment returns the full view | `conversation.watch` | B: new reader's first view was complete |
| Stop keeps a partial and labels it | `conversation.abort` + Pi | C: one `aborted` entry, provider saw the abort |
| Aborted text excluded from model context | Pi context rules | C and D: context and next input omit the fragment |
| Resume after a node kill, with retry | Engine + Pi | D: same submission, two calls, one complete answer |
| Fork isolation and discard | Actor fork | E: different actors, both directions clean, `RivetError` after discard |
| Reader projection and Chord apply | Application | `reader.ts`: watch, ops, live document |
| Aborted-fragment presentation | Application | D: two assistant entries unless the app labels or filters one |
| Thread index, fork lifecycle, cleanup | Application | E: the app creates, reads and discards the fork |
| App-side answer copy | Application | Not needed with `submit` + `watch`; still needed with `prompt` + own row |
| In-flight partial after reattach | Application config | `documents: [LiveDoc]` makes `harness.snapshot("pi.live")` readable |

The application code is small but not zero: 183 lines for the actor config and reader projection (`agent.ts` 27, `reader.ts` 156). The scripted model fixture is 280 lines. The driver is 1,350 lines across `cases.ts`, `driver.ts`, `case-runner.ts`, `restart-child.ts` and `scripts/run.mjs`. The fixture and driver are not application responsibilities; they exist to make the five cases reproducible.

## Package compatibility and runtime notes

`npm ci` resolves one copy of each Rivet and Pi package. `npm ls --depth=0` shows `rivetkit@3.1.4`, `@rivet-dev/pi@0.5.9`, `@earendil-works/pi-durable@1.7.0`, `@earendil-works/pi-ai@1.7.0`, `@earendil-works/chord@1.7.0`, `@earendil-works/pi-schema@1.7.0` and `@earendil-works/pi-telemetry@1.7.0`. TypeScript 5.9.3 and `tsx` 4.21.0 are dev-only.

Three details cost time and belong in the integration notes:

- **The client action result is a record, not a convenience result.** `conversation.submit` returns a `SubmissionRecord` whose id is `id`; the `prompt` convenience action returns `{ status, text, submissionId }`. The spike reads `id` and waits with `submission.status`.
- **The live partial needs an explicit document export.** `pi()` exposes app documents to `harness.snapshot`; the built-in `pi.live` document is not readable by kind unless the actor config includes `documents: [LiveDoc]`. Without it, a client cannot confirm a persisted prefix before a kill.
- **The local engine is a separate process.** `SIGKILL` on the node's process group left the engine serving on its port. That is the durable store doing its job, but it means the driver must stop the engine by port after the case, and a "kill the whole server" test is a different experiment.

Pi owns the actor's SQLite schema and migrations; the app can read through Pi's actions and `c.db`, but it cannot bring its own `db` option. The spike keeps no second transcript database.

## What this means for SmartEx

**Use `submit` plus `watch` as the default chat path.** It preserves the answer when the reader disappears and avoids the rejected-`prompt` hole. Keep `prompt` for server-to-server calls that can wait.

**Render aborted fragments as an interruption, not as prose.** Keep them in storage, label them, and make the complete answer the visible one. If the product cannot show a fragment, filter it from the view; that is a presentation choice, not a data choice.

**Budget the retry.** One hard crash can cost one duplicate model call and two assistant entries. Set the retry policy deliberately and add a crash test that checks for exactly one aborted entry and one complete entry.

**Expose the live document if the UI needs the partial after a reattach.** That is one config line and one app read; without it the UI can show the committed entries but not the in-flight text.

**Keep the thread index and fork lifecycle in app storage.** The fork is a computation. Capture the side answer before `discard`, and schedule cleanup for a client that disappears before its `finally`.

**Price the pre-1.0 dependency.** `@rivet-dev/pi` is 0.5.9 and peers on Pi Durable `~1.7.0`, so an upgrade is outside the peer range. Pin the set, test upgrades, and assume Pi is roll-forward only.

## What this evidence does not cover

- A real model provider. The scripted provider records inputs and observes aborts, but it cannot show billing, network retry behavior, provider-side cancellation or token usage.
- A hosted Rivet Cloud cluster. The engine is local and native; Cloud storage, flush, node kill and reattachment are untested.
- A full engine kill. The engine survived the node kill in every restart run.
- A browser or React client. The reader is a Node client connection, not the browser hook.
- More than one concurrent reader, steering from two tabs, or a stop racing a fork under load.
- Tools, a sandbox, compaction, long turns, or a turn longer than the action timeout.
- An upgrade of `@rivet-dev/pi` or Pi Durable, and app tables inside a Pi actor.
- Application code outside the reader: auth, ownership checks, token minting and the thread list.

## Reproduction

From the repository root:

```sh
cd spikes/03-rivet-chat
npm ci
npm run check
npm run spike
```

`npm ci` needs network access once; the run itself is offline. The expected summary is:

```text
run 1 A pass 3s
run 1 B pass 3s
run 1 C pass 5s
run 1 E pass 4s
run 1 D pass 28s
run 2 A pass 3s
run 2 B pass 3s
run 2 C pass 4s
run 2 E pass 3s
run 2 D pass 29s
reproducible: true
```

One case, or a reset:

```sh
node scripts/run.mjs --clean
npx tsx src/case-runner.ts A
```

`npm run spike` deletes and recreates `results/`, runs the matrix twice, writes `results/evidence.json`, and removes the engine data directories. The evidence keeps the per-case reports, the call logs and the two run summaries; the databases and engine caches are disposable and ignored by Git.

## What I inspected and what I ran

Inspected the installed 3.1.4 / 0.5.9 / 1.7.0 declarations and source for `pi()`, `conversation.watch`, `submit`, `abort`, the fork action, `LiveDoc`, the context exclusion and the retry defaults. Ran the five-case matrix twice from clean storage, with a real local engine per case, and compared the check results and key observations: they matched. The raw evidence is [evidence.json](../../../spikes/03-rivet-chat/results/evidence.json).
