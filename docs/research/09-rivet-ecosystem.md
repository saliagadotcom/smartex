# Rivet for a standalone chat app

**If we choose Rivet Agents, let the actor own the turn and treat each connection as a subscriber.** In local tests, disconnecting left the run active, Stop kept a labeled partial, and a fork isolated the side answer. After a crash the configured retry policy produced a second model call. Adopting this behavior means accepting a pre-1.0 dependency (`@rivet-dev/pi` 0.5.9) and deciding how to display the aborted fragment.

This brief answers the four actions for a standalone TypeScript chat app, then assesses Agents, Actors and Workflows against one pinned release set. Research date: 2026-12-21. The working set for the chat probes is `rivetkit@3.1.4`, `@rivet-dev/pi@0.5.9`, `@earendil-works/pi-durable@1.7.0`, `@earendil-works/pi-ai@1.7.0` and `@earendil-works/chord@1.7.0`; Workflows was inspected from its repo and npm metadata, and the published version is `@rivet-dev/workflows@1.1.1`. Sources are npm, the four source trees at the commits in the references, the live rivet.dev docs, and scratch probes on Node 26.10.0. No real model provider, hosted Rivet Cloud cluster, browser UI or sandbox was used.

## Four user actions decide the architecture

| The user does this | What survives with no application work | Who owns it | Evidence | Still unknown |
| --- | --- | --- | --- | --- |
| Closes the tab mid-answer | The full answer, because the run is not tied to the connection; the closed tab stops receiving frames | The actor and Pi own the run and the transcript; the app owns reattachment | Docs state it, the repo test covers it, and I reproduced it by disposing the client connection | Whether a retry with the same `requestId` returns the first answer after a disconnect, and how long it waits; an app that did not keep the id must read Pi |
| Presses Stop | A partial assistant entry with `stopReason: "aborted"`, a run that ends `unanswered` with reason `aborted`, and an enabled next prompt; the aborted entry is excluded from model context | The app sends `conversation.abort`; Pi marks and commits; the actor runs it | Docs, Pi source, and a scratch run | Provider billing after cancellation, and sandbox commands that ignore abort |
| Reconnects after a server restart | Every committed step; up to about one second of streamed partial text is lost; the partial is saved as an aborted entry; the model call is retried; the final answer is committed | The engine and storage own durability; Pi owns resume; the app owns the reconnecting view | Docs, the repo crash test, and a hard-kill scratch run | Hosted Rivet Cloud flush and resume behavior |
| Asks a side question | A copy-on-write fork with the conversation up to the last saved step; the main conversation is unchanged; the side answer lives only in the fork until the app discards it | The app creates, aborts, reads and discards the fork; Pi copies; the actor stores the fork | Docs, the `/btw` example, and a scratch run | The race between fork creation and aborting the copied turn; forking an agent with a sandbox |

The rest of this brief takes each row in turn, then compares the three products.

## How to read the evidence

**Inspected** means I read the pinned source, its docs, its tests or npm metadata. **Ran** means I executed a probe at this version and report its output. **Unknown** means neither. Recommendations are SmartEx's choices, not Rivet behavior.

The pinned set matters because the package names and peer ranges are easy to get wrong.

| Component | Version | Source | Note |
| --- | --- | --- | --- |
| `rivetkit` | 3.1.4 | npm; repo commit `97643ff31b4cf702e497c9b80cf64e0b8dc9ac17` | Current Actor SDK. Default `actionTimeout` 60 s, `sleepGracePeriod` 15 s, `sleepTimeout` 30 s |
| `@rivet-dev/pi` | 0.5.9 | npm; agents repo commit `e8609761eb76448dcc01a74f01a82b80fc360c5a` | The Rivet integration for Pi. Pre-1.0 |
| `@earendil-works/pi-durable` | 1.7.0 | npm | The durable agent harness. The `@rivet-dev/pi` peer range is `~1.7.0`; npm's latest is 1.10.0 |
| `@earendil-works/pi-ai` | 1.7.0 | npm | Peer dependency of `@rivet-dev/pi` |
| `@earendil-works/chord` | 1.7.0 | npm | Peer dependency; supplies the view delta operations |
| `@rivet-dev/workflows` | 1.1.1 | npm | Published workflow SDK. The repo at `d977f8f0061d06ed90902f388b77b9254fa41d73` declares 2.3.10, which npm does not serve |
| `@rivetkit/actor` | 2.0.23 | npm | Old v2 line. Not the current SDK |

The first trap is the package names. `@rivetkit/agent` and `@rivetkit/workflow` return 404 on npm; the current packages are `@rivet-dev/pi` and `@rivet-dev/workflows`. `@rivetkit/actor` is the old v2 SDK, not a current Agents package. The docs quickstart runs `npm add @rivet-dev/pi @earendil-works/pi-durable rivetkit`; on 2026-12-21 that command resolved `@rivet-dev/pi` 0.5.9, `@earendil-works/pi-durable` 1.7.0 and `rivetkit` 3.1.4, not the latest 1.10.0 of Pi Durable. Installing `@earendil-works/pi-durable@latest` explicitly would step outside the peer range. The install also resolved `@earendil-works/pi-telemetry` and `@earendil-works/pi-schema` at 1.7.0, and `@earendil-works/pi-coding-agent` at 1.7.0 as a dependency of `@rivet-dev/pi`.

**The numbers that look contradictory are not.** Pi's progress policy commits a partial every 100 ms but defers persistence so it lands within one second ([agent.ts:37-41](https://github.com/earendil-works/pi/blob/fb0fe823539f6d04850f6e34748c01f01f212e1f/packages/durable/src/harness/agent.ts#L37-L41)). The docs say "about once a second" because that is the durability bound, not the commit interval ([durability.mdx:176](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/docs/actors/agents/durability.mdx#L176)). Likewise, Pi's ten-minute action wait and fifteen-minute sleep grace are Pi overrides of RivetKit's one-minute and fifteen-second defaults ([actor-config.ts:4-5](https://github.com/rivet-dev/agents/blob/e8609761eb76448dcc01a74f01a82b80fc360c5a/packages/pi/src/actor-config.ts#L4-L5), [actor-config.ts:60-67](https://github.com/rivet-dev/agents/blob/e8609761eb76448dcc01a74f01a82b80fc360c5a/packages/pi/src/actor-config.ts#L60-L67)). Plain Actors keep the shorter defaults.

## Close a tab mid-answer: the run is not the socket

**Rivet's default is that the actor owns the run, and the tab owns only a subscription.** `prompt` is an action that submits input and waits for the submission to settle. The wait runs on `BACKGROUND_CONTEXT`, so RivetKit's action signal can end the caller's wait without ending the run; the Pi source says so directly ([runtime.ts:315-322](https://github.com/rivet-dev/agents/blob/e8609761eb76448dcc01a74f01a82b80fc360c5a/packages/pi/src/runtime.ts#L315-L322)). The docs are equally direct: if `prompt` times out or its client disconnects, `prompt` rejects and the run keeps going until it finishes ([conversations.mdx:52](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/docs/actors/agents/conversations.mdx#L52)). Only `abort` stops a run.

The repo test covers the same case. It starts a slow model answer, aborts the caller's action signal, asserts that the call rejects, then waits for the actor to sleep only after the answer is saved; the final message has `stopReason: "stop"` and the full story ([caller-disconnect.test.ts:69-92](https://github.com/rivet-dev/agents/blob/e8609761eb76448dcc01a74f01a82b80fc360c5a/packages/pi/tests/caller-disconnect.test.ts#L69-L92)). I reproduced it with a real client connection: `conn.prompt(...)`, wait for streaming, `conn.dispose()`, then read the conversation. The promise rejected, the conversation gained one `pi.user` entry and one complete `pi.assistant` entry, and the model was called once.

| What survives a tab close | Where it lives | Status |
| --- | --- | --- |
| The human message | Pi conversation entry in the actor's SQLite | Observed |
| The partial stream already delivered | The closed tab's memory only | Observed |
| The rest of the answer | Pi conversation entry in the actor's SQLite | Observed |
| The run's ability to finish | The actor's scheduled work | Observed |
| The app's own copy of the answer | Not unless the app writes it or retries the `requestId` | Inspected |

**The failure is app-side, not actor-side.** If the app awaits `prompt` and writes the returned text to its own database, a tab close rejects that promise and the app never writes the row. The answer still exists in Pi, but the app's transcript does not have it. The app can recover by re-sending the prompt with the same `requestId`, which the docs say returns the first answer instead of running twice, or by reading Pi. If it does neither, the answer is missing from the app's copy. Two durable designs avoid the gap: use `conversation.submit` and render from `conversation.watch`, or use `onAnswer` to write the answer to app storage. `onAnswer` runs inside the run, so an answer that finishes after a crash or restart is still delivered, but it can run again for the same answer if the actor stops while it is running ([conversations.mdx:70-79](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/docs/actors/agents/conversations.mdx#L70-L79)). Any app-side write from `onAnswer` needs an idempotency key. It runs only in conversations that use the default extensions; a conversation that selects its extensions by name does not get it ([conversations.mdx:79](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/docs/actors/agents/conversations.mdx#L79)).

The client SDK makes reattachment cheap. A dropped connection reconnects on its own; `conversation.watch` returns the full view, including an answer in progress, and then sends `pi.view` frames to that connection only ([client-sdk.mdx:42-65](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/docs/actors/agents/client-sdk.mdx#L42-L65)). If a `seq` number is missing, the client calls `watch` again for a new view. Many clients can watch the same conversation at once.

**Recommendation:** send with `submit`, render from `conversation.watch`, and keep `prompt` for server-to-server calls where a caller can wait. Do not abort on `beforeunload`. A closed tab should mean "stop showing me frames", not "stop the work". Show a "still running" state when the user returns.

## Explicit stop: keep the partial, label it, exclude it from context

**Stop is a first-class Pi operation, and it leaves a record.** `conversation.abort(id)` withdraws queued inputs, marks every live non-background task the conversation reaches, signals them, and resolves once the scope is idle ([scheduler.ts:701-726](https://github.com/earendil-works/pi/blob/fb0fe823539f6d04850f6e34748c01f01f212e1f/packages/durable/src/harness/scheduler.ts#L701-L726)). A committed generation partial becomes an assistant entry with `stopReason: "aborted"` ([generation.ts:728-737](https://github.com/earendil-works/pi/blob/fb0fe823539f6d04850f6e34748c01f01f212e1f/packages/durable/src/harness/generation.ts#L728-L737)). The run ends `unanswered` with reason `aborted` ([live.ts:97-120](https://github.com/earendil-works/pi/blob/fb0fe823539f6d04850f6e34748c01f01f212e1f/packages/durable/src/harness/live.ts#L97-L120)).

I ran the path with a slow faux model. After 700 ms of streaming, `conversation.abort(root.id)` made the pending `prompt` return `{ status: "unanswered", reason: "aborted" }`. The transcript held one `pi.user` entry and one `pi.assistant` entry with `stopReason: "aborted"`. `conversation.context` held only the user message; the aborted entry was not in the model context. A second prompt on the same conversation returned `{ status: "done" }`.

| What survives a stop | Where it lives | Status |
| --- | --- | --- |
| The partial text produced so far | `pi.assistant` entry with `stopReason: "aborted"` | Observed |
| The reason | Run failure `aborted`; submission `unanswered` | Observed for the submission; inspected for the run failure |
| Queued inputs | Withdrawn in the abort commit | Inspected |
| The next prompt | Conversation returns to idle | Observed |
| The aborted text in future model context | Excluded by `EXCLUDED_STOP_REASONS` | Observed |

The context exclusion is the subtle part. Pi excludes assistant messages whose stop reason is `aborted`, `error` or `deferred` from the derived model context ([context.ts:10](https://github.com/earendil-works/pi/blob/fb0fe823539f6d04850f6e34748c01f01f212e1f/packages/durable/src/harness/context.ts#L10)). The user can see the partial, but the model does not. If the product wants "continue from where I stopped", the app must add the partial text deliberately; otherwise the next turn starts without it.

Two limits matter. Abort stops a command still running in the sandbox, but Daytona cannot cancel a command, so it runs until it exits or times out ([conversations.mdx:64](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/docs/actors/agents/conversations.mdx#L64)). And abort hooks run inside the abort handler, so a slow hook delays the abort ([types.ts:1212](https://github.com/earendil-works/pi/blob/fb0fe823539f6d04850f6e34748c01f01f212e1f/packages/durable/src/harness/types.ts#L1212)). The app should show "stopping" until `abort` resolves, not assume the command is gone immediately.

**Recommendation:** render `stopReason: "aborted"` as an interruption chip or divider, not as prose. Keep the partial. Offer Retry, which starts a new prompt. Decide explicitly whether Retry includes the partial text or starts fresh; Pi's default is fresh.

## Reconnect after a server restart: resume from the step, retry the model call

**A restart loses memory, not committed steps.** Each agent is an Actor with its own SQLite database. Pi saves each model call, tool call and task phase before the next one starts. On wake, it reads the saved steps and carries on from the step it reached ([durability.mdx:101-109](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/docs/actors/agents/durability.mdx#L101-L109)). If the model was answering, the in-flight call counts as a failed attempt, the committed partial is saved as an aborted message, and the model call is sent again after the retry backoff. With no retries left, the run ends `unanswered` with reason `interrupted`.

The default retry policy is three retries with a two-second base delay and a sixty-second cap ([agent.ts:23-28](https://github.com/earendil-works/pi/blob/fb0fe823539f6d04850f6e34748c01f01f212e1f/packages/durable/src/harness/agent.ts#L23-L28)). The repo crash test kills the child process and its engine during a tool call, starts a new engine on the same data with no client call, and waits for `wake`, `tool`, `answer`, `sleep` in order; the submission then reads `done` ([crash-recovery.test.ts:52-83](https://github.com/rivet-dev/agents/blob/e8609761eb76448dcc01a74f01a82b80fc360c5a/packages/pi/tests/crash-recovery.test.ts#L52-L83)).

I ran the harder variant: a model answer cut off mid-stream, not a tool call. A child process started a run with a 30-token-per-second faux model, wrote `STARTED` and `STREAMING`, and then I killed the child and its engine with `SIGKILL` after 1.5 seconds. A new process started an engine on the same depot and called nothing. The `onAnswer` hook fired, and the conversation then contained:

| Entry | Stop reason | Text length | Meaning |
| --- | --- | --- | --- |
| `pi.user` | none | 14 JSON chars | The prompt |
| `pi.assistant` | `aborted` | 80 text chars | The last persisted partial before the kill |
| `pi.assistant` | `stop` | 599 text chars | The retried, complete answer |

`conversation.context` held the user message and the complete answer, not the aborted fragment. The restarted process made one new model call; the killed process had already made one. The transcript retained the fragment. The fake provider cannot establish whether a real provider charges for both attempts.

| What survives a hard restart | Where it lives | Status |
| --- | --- | --- |
| Committed conversation entries | Actor SQLite, replicated by the engine | Observed |
| Up to about one second of streamed partial text | Lost | Inspected bound; observed a fragment |
| The last persisted partial | `pi.assistant` with `stopReason: "aborted"` | Observed |
| The in-flight model call | Retried as a failed attempt | Observed |
| The final answer | New `pi.assistant` with `stopReason: "stop"` | Observed |
| In-memory `c.vars`, connections, timers | Gone | Inspected |

**The failure is presentation and cost, not data loss.** The answer survives. The aborted fragment survives too, and a UI that renders every assistant entry shows a half sentence followed by a full answer. An app that awaited `prompt` to write its own row has a worse problem: the promise rejected at the kill, and the app may have no answer at all. `onAnswer`, a re-read of Pi, or a retry with the same `requestId` fixes that.

Deployments are gentler than hard kills. A deploy gives a running turn up to `sleepGracePeriod`, fifteen minutes by default, to finish before the actor restarts on the new version; work still running then resumes on wake ([durability.mdx:182-188](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/docs/actors/agents/durability.mdx#L182-L188)). Destroying the actor stops work at once. Pi Durable is roll-forward only: an older version cannot open data a newer version wrote, so a rollback after an upgrade is not a recovery plan.

**Recommendation:** treat a hard restart as a normal state, not an exception. Label or collapse aborted fragments, show the final answer, and budget one duplicate model call per crash. If the product cannot tolerate a duplicate fragment, filter `stopReason: "aborted"` entries from the rendered transcript while keeping them in storage. Do not filter them from storage; they are the only record of what the model produced before the crash.

## Side question: fork, abort the copied turn, discard

**A side question is a fork, and a fork is structurally separate.** A fork is a new Rivet Actor that starts with the source's SQLite database, schedules and workflow progress; writes to the fork never reach the source, and writes to the source never reach the fork. Forks are copy-on-write, so the shared history is stored once and the fork stores only what it writes afterwards ([fork.mdx:7-9](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/docs/actors/fork.mdx#L7-L9)). Forking never calls the source agent, so the main turn keeps working ([btw.ts:7-15](https://github.com/rivet-dev/agents/blob/e8609761eb76448dcc01a74f01a82b80fc360c5a/examples/docs/branch-conversations/btw.ts#L7-L15)).

The `/btw` example is the pattern to copy. Fork the agent by ID with a `btw` input, abort the root conversation in the fork so the copied turn does not continue, prompt the side question, return the answer, and destroy the fork in `finally` ([btw.ts:8-25](https://github.com/rivet-dev/agents/blob/e8609761eb76448dcc01a74f01a82b80fc360c5a/examples/docs/branch-conversations/btw.ts#L8-L25)). `onFork` schedules a ten-minute `discard` so a client that crashes before its `finally` still gets cleaned up ([server.ts:7-15](https://github.com/rivet-dev/agents/blob/e8609761eb76448dcc01a74f01a82b80fc360c5a/examples/docs/branch-conversations/server.ts#L7-L15)).

I ran the pattern against a main answer that was still streaming. The main model produced a 599-character story; the fork was created, its root was aborted, and the side question produced a 42-character answer. The main conversation held only the story, the fork held only the side answer, and the process made two model calls in total: one for the main turn and one for the side question. The abort won the race, so the copied turn did not call the model.

| What survives a side question | Where it lives | Status |
| --- | --- | --- |
| The main conversation | Unchanged in the source actor | Observed |
| The side answer | The fork's conversation, until the fork is destroyed | Observed |
| The fork's copied history | Copy-on-write storage shared with the source | Inspected |
| The side answer after `discard` | Gone unless the app stored it | Inspected |
| A fork listed under its source | Nowhere; the app keeps its own thread list | Inspected |

The gotchas are part of the contract, not edge cases. A fork starts from saved steps, so text the main agent is writing at the moment of the fork is not in the fork ([branch-conversations.mdx:94](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/guides/branch-conversations.mdx#L94)). The copied turn would continue and repeat its model calls if the fork did not abort it ([branch-conversations.mdx:93](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/guides/branch-conversations.mdx#L93)). A fork is not idempotent; a keyed fork fails with `actor.duplicate_key` on retry, and a keyless fork is right for `/btw` ([fork.mdx:149-151](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/docs/actors/fork.mdx#L149-L151)). A fork of an agent with a sandbox copies the sandbox record, so both agents would run tools in the same sandbox ([branch-conversations.mdx:99](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/guides/branch-conversations.mdx#L99)). Fork depth is 16, the fork call deadline is 30 seconds, `onFork` has 5 seconds and the first start has 15 seconds ([fork.mdx:137-145](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/docs/actors/fork.mdx#L137-L145)).

**Recommendation:** make `/btw` keyless, abort the copied root before prompting, capture the answer before `discard`, and schedule a cleanup discard in `onFork`. Keep the side Q&A in app storage if the user expects to find it later; the fork is a computation, not a history feature. For a chat app with tools, use a no-sandbox agent for side questions or accept that the fork shares the main sandbox.

## Agents, Actors and Workflows

**Rivet's LLM investment is Agents, not Actors or Workflows.** Actors is the durable substrate that makes any stateful backend possible. Workflows is durable automation for fixed multi-step jobs. Agents is the only product that implements an open-ended model loop with conversation state, streaming, stop and branching. The three share the same Actor runtime, storage and control plane, but they answer different questions.

| | Actors (`rivetkit`) | Agents (`@rivet-dev/pi` plus Pi Durable) | Workflows (`@rivet-dev/workflows`) |
| --- | --- | --- | --- |
| What it is | Stateful actor runtime: actions, events, SQLite, schedules, sleep and wake, forks | An agent loop running inside an Actor: conversations, model calls, tools, streaming, stop, compaction | An Actor whose `run` is a durable, replayable workflow of named steps |
| Chat-turn fit | Substrate, not a chat loop | Best fit; implements the turn | Poor fit; a chat turn is dynamic, not a fixed step graph |
| Durability unit | Actor SQLite; the app defines the rows | Model call, tool call and task phase | Named step result, queue message, timer |
| Streaming | Events to connections; the app builds the protocol | `conversation.watch` returns a full view, then frames | Progress through state and events; the app builds the view |
| Stop | The app implements it with `AbortController` and `c.abortSignal` | `conversation.abort` marks tasks, keeps the partial, waits for idle | Workflow failure handling and rollback; not a chat stop |
| Branching | Actor fork, copy-on-write | Conversation fork on top of the actor fork | Not a branching primitive for chat |
| Hosted | Rivet Cloud control plane and storage, or self-host | Same runtime; there is no hosted agent API | Same runtime; the dashboard adds a run inspector and step replay |
| What the app still owns | Schema, loop, state machine, UI, auth | UI, auth, thread index, app-side copy, fork cleanup | Deterministic control flow, step names, idempotency, versioning |
| Version inspected | 3.1.4 | 0.5.9 with Pi Durable 1.7.0 | 1.1.1 published; repo HEAD declares 2.3.10 |

### What is a guarantee, what is an example, what is hosted, what is yours

The docs mix four kinds of claims. Separating them changes what SmartEx must build.

| Concern | SDK guarantee | Example, not guarantee | Hosted feature | App responsibility |
| --- | --- | --- | --- | --- |
| Turn durability | Pi saves each model call, tool call and task phase before the next; a crash resumes from the step; a partial becomes an aborted entry | The `/btw` and background-agent examples | Actor storage and control plane; Cloud or self-host | Render and label aborted entries; choose retry policy; budget duplicate model calls |
| Streaming | `conversation.watch` returns the full view and then `pi.view` frames; many clients can watch | The React `useAgentChat` example | Gateway routes events to the connection | Apply Chord operations; re-watch on a `seq` gap; build the UI |
| Stop | `conversation.abort` withdraws queued inputs, marks tasks, keeps the partial, waits for idle | The Stop button in the React example | The actor runtime executes the abort | Show a stopping state; decide whether the partial stays in context |
| Side question | A fork is copy-on-write; writes are isolated in both directions | The `/btw` pattern, `onFork` discard, abort the copied turn | Fork storage and the 16-deep limit | Create, abort, capture, discard; keep the thread index; clean up after a client crash |
| Multi-user access | Connections and token grants; events go only to the connection that asks | The browser token example | Gateway authentication | Identity, ownership checks, short-lived token minting |
| Tools | Tool calls run in the backend; a sandbox is optional | E2B, Daytona, Freestyle and agentOS examples | Sandbox providers are external services | Tool design, secrets, sandbox configuration, `replay: "safe"` choices |
| Fixed jobs | `ctx.step` records a result and replays it; queues, timers, retries, joins, races and rollback | The AI workflow examples | Dashboard run inspector and eligible-step replay | Stable step names, idempotent side effects, version gates, migrations |

The guarantee column is what the SDK does without app code. The example column is a pattern the docs demonstrate but do not enforce. The hosted column is what Rivet Cloud or the local engine supplies. The last column is work that remains even if every SDK feature works.

Workflows carries the same kind of caveat. `ctx.step` records a result and replays it, but a step can run more than once if the process dies after the side effect and before the result is recorded; external calls need idempotency keys ([ai-workflows.mdx:123-124](https://github.com/rivet-dev/workflows/blob/d977f8f0061d06ed90902f388b77b9254fa41d73/docs/content/guides/ai-workflows.mdx#L123-L124)). That is a good contract for fixed jobs and a poor one for a chat turn, where the model chooses the next step.

### The investment verdict

**Among the Rivet options, prefer Agents for the chat turn and evaluate Workflows separately for fixed jobs.** Repository tests cover caller disconnect and crash recovery, and local runs reproduced both. With Actors alone the application would own step persistence, partial commits, cancellation, retries, conversation forks and view updates. Compare that responsibility with the [Effect alternative](08-effect-ecosystem.md) before choosing a runtime.

The cost is concentrated in a few places.

- **A pre-1.0 LLM layer.** `@rivet-dev/pi` is 0.5.9, and its durable core is Earendil's `@earendil-works/pi-durable`, not a Rivet-native runtime. The API is still moving; the docs were updated on December 15 and 16, 2026, and the repo tests are the best contract.
- **A pinned peer range.** `@rivet-dev/pi` 0.5.9 peers on `@earendil-works/pi-durable ~1.7.0`, while npm's latest is 1.10.0. The docs command resolves 1.7.0, but an explicit `@latest` install steps outside the range. Pin the working set and test upgrades.
- **Pi owns the transcript schema.** `pi()` takes over the actor database and rejects a `db` option ([actor.ts:278-282](https://github.com/rivet-dev/agents/blob/e8609761eb76448dcc01a74f01a82b80fc360c5a/packages/pi/src/actor.ts#L278-L282)). The app can read through Pi's actions and can use `c.db`, but the durable schema and migrations are Pi's. Keep the app's thread index, ownership and analytics in an app-owned database, and mirror answers through `onAnswer` if the app needs its own copy.

Security is not included. The docs state that anyone who can connect to an agent can prompt it and read every one of its conversations, and that keys are not secret ([security.mdx:69-73](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/docs/actors/agents/security.mdx#L69-L73)). The app must authenticate the user, check that the user owns the thread, and mint a short-lived token for that one agent. A browser should never hold the Rivet credentials.

Hosted Rivet Cloud is optional. It runs the control plane and storage, and you can bring your own actor nodes or self-host the whole stack under Apache 2.0. Pricing is per control-plane plan plus actor nodes, not per model token: the free plan includes one control plane node and one actor node, Hobby is $18 per month, Team is $156 per month, and actor nodes range from $18 to $327 per month ([pricing](https://rivet.dev/pricing)). Model and sandbox costs are separate and stay with the app. For a chat app, an actor per thread that sleeps when idle is a good cost shape; the model bill, not the actor bill, dominates.

The lock-in is moderate. The conversation lives in an actor SQLite database behind Pi's API, so exporting it means reading Pi's entries, not running arbitrary SQL against a documented schema. The app's own thread index and UI state stay portable. If portability matters more than speed, put the chat loop behind a small adapter with `submit`, `watch`, `abort`, `fork` and `readEntries`, and keep the adapter's contract independent of Pi's types.

## The failure case: a hard kill leaves an aborted fragment and a second model call

**This is the failure to design for, and it is reproducible.** The actor survives, the answer survives, and the user still sees a broken transcript if the UI renders every assistant entry.

The probe used a child process with a `pi()` agent and a faux model streaming at 30 tokens per second. The child started the run with `conversation.submit`, printed `STARTED` and `STREAMING`, and I killed the child and its engine with `SIGKILL` 1.5 seconds later. A new process started an engine on the same depot and called nothing. The recovery wake started the actor, the run resumed, and `onAnswer` fired before any client read the conversation.

| Observed entry | Stop reason | Text | Interpretation |
| --- | --- | --- | --- |
| `pi.user` | none | 14 JSON chars | The prompt was committed before the model call |
| `pi.assistant` | `aborted` | 80 text chars | The last partial persisted before the kill |
| `pi.assistant` | `stop` | 599 text chars | The retried complete answer |

`conversation.context` held the user message and the complete answer. The aborted fragment was visible in `conversation.entries` but excluded from the model context. The restarted process made one model call; the killed process had already made one. One prompt cost two model calls and produced two assistant entries.

The mechanism is simple. A committed partial is converted to an assistant entry with `stopReason: "aborted"` ([generation.ts:728-737](https://github.com/earendil-works/pi/blob/fb0fe823539f6d04850f6e34748c01f01f212e1f/packages/durable/src/harness/generation.ts#L728-L737)). The in-flight model call counts as a failed attempt, and the retry policy sends it again after the backoff ([agent.ts:23-28](https://github.com/earendil-works/pi/blob/fb0fe823539f6d04850f6e34748c01f01f212e1f/packages/durable/src/harness/agent.ts#L23-L28)). Persistence lands within one second, so the fragment is at most about a second behind the stream. The docs describe the same sequence as "the partial answer is saved as a stopped message" ([durability.mdx:105](https://github.com/rivet-dev/rivet/blob/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17/docs/actors/content/docs/actors/agents/durability.mdx#L105)).

What the user sees depends on the app:

| App behavior | What the user sees after the restart |
| --- | --- |
| Renders every assistant entry | A truncated sentence, then the full answer |
| Filters `stopReason: "aborted"` from the view | The full answer only; storage still keeps the fragment |
| Awaited `prompt` and wrote its own row | A rejected send and possibly no answer at all |
| Uses `submit` plus `watch` or `onAnswer` | The full answer, with the fragment available if the UI wants it |

**Recommendation:** label or collapse aborted fragments, never delete them from storage, and make the final answer the visible one. Use `submit` plus `watch` or `onAnswer` so a crash does not depend on a browser promise. Budget one duplicate model call per hard crash, and add a CI test that kills the process mid-stream and checks for exactly one aborted entry and one complete entry. If the product cannot show a fragment at all, filter it from the rendered view; that is a presentation choice, not a data choice.

**What would change the verdict:** if a hosted Rivet Cloud hard kill does not resume the run, the durability promise is local-only and needs a different design. If `@rivet-dev/pi` cannot move to a newer Pi Durable without a rewrite, the pre-1.0 dependency is a dead end. If the app needs its transcript in its own relational schema, Pi's database ownership is the wrong fit, and Actors plus a custom loop is the safer base.

## What remains unknown

| Unknown | Why it matters | Smallest check |
| --- | --- | --- |
| Hosted Cloud behavior after a node kill | The local engine resumed; Cloud storage and flush may differ | Deploy a test agent, kill its node mid-answer, restart, read entries |
| Upgrade to Pi Durable 1.10.0 | The peer range excludes it; Pi is roll-forward only | Install 1.10.0 with the next `@rivet-dev/pi`, run the four actions, check schema |
| Browser reattachment | The client SDK promises a full view; the React hook may add its own state | Refresh mid-answer, open a second tab, compare views |
| Runs longer than ten minutes | `prompt` times out; the run continues, but the UI must reattach | Fake a slow model, wait past the action timeout, watch the UI |
| Concurrent clients | Many clients can watch; steering and stop from two tabs can race | Two connections, one conversation, steer and stop from both |
| Fork race under load | The abort must beat the copied turn's resume | Fork repeatedly during a run, count model calls per fork |
| Workflows 1.1.1 API | The docs show APIs from a repo that declares 2.3.10 | Run a simple workflow with `tryStep`, `getVersion` and rollback |
| App tables inside a Pi actor | Pi owns the schema and migrations | Add an app table in an action, upgrade Pi, check it survives |

## References

- [Durable Agents](https://rivet.dev/docs/actors/durable-agents): the product overview, quickstart and the Agents-versus-Actors framing. Last updated December 15, 2026.
- [Durability](https://rivet.dev/docs/actors/agents/durability): what survives sleep, crash and upgrade; the partial and retry rules. Last updated December 16, 2026.
- [Conversations](https://rivet.dev/docs/actors/agents/conversations): `prompt`, `submit`, `abort`, `whenBusy`, disconnect behavior and `onAnswer`. Last updated December 16, 2026.
- [Client SDK](https://rivet.dev/docs/actors/agents/client-sdk): connections, watch, full views, `seq` gaps and multi-client streaming.
- [Forking](https://rivet.dev/docs/actors/fork): copy-on-write, `onFork`, limits and idempotency.
- [Fork a conversation (`/fork` and `/btw`)](https://rivet.dev/guides/branch-conversations): the side-question pattern and its gotchas.
- [Workflows](https://rivet.dev/docs/actors/workflows): the Actor workflow shape and the two ways to run workflows.
- [Rivet Workflows](https://rivet.dev/ecosystem/rivet-workflows/): steps, queues, timers, rollback, versioning and the dashboard inspector.
- [Lifecycle](https://rivet.dev/docs/actors/lifecycle): sleep, wake, shutdown, `keepAwake` and the abort signal.
- [SQLite](https://rivet.dev/docs/actors/sqlite): per-actor durable storage and replication.
- [Security](https://rivet.dev/docs/actors/agents/security): what reaches the sandbox, where secrets live, and who can connect.
- [Pricing](https://rivet.dev/pricing): control-plane plans, actor nodes, self-host and BYOC.
- [rivet-dev/rivet at 3.1.4](https://github.com/rivet-dev/rivet/tree/97643ff31b4cf702e497c9b80cf64e0b8dc9ac17): `rivetkit`, the Actors SDK, docs and examples.
- [rivet-dev/agents at 0.5.9](https://github.com/rivet-dev/agents/tree/e8609761eb76448dcc01a74f01a82b80fc360c5a): `@rivet-dev/pi`, the `/btw` example and the caller-disconnect and crash-recovery tests.
- [earendil-works/pi at 1.7.0](https://github.com/earendil-works/pi/tree/fb0fe823539f6d04850f6e34748c01f01f212e1f): Pi Durable's scheduler, partial conversion, context exclusions and retry defaults. This is the peer version `@rivet-dev/pi` 0.5.9 installs. npm's latest is 1.10.0.
- [rivet-dev/workflows at d977f8f](https://github.com/rivet-dev/workflows/tree/d977f8f0061d06ed90902f388b77b9254fa41d73): the workflow SDK, docs and AI workflow example.
- npm: [`rivetkit@3.1.4`](https://www.npmjs.com/package/rivetkit/v/3.1.4), [`@rivet-dev/pi@0.5.9`](https://www.npmjs.com/package/@rivet-dev/pi/v/0.5.9), [`@earendil-works/pi-durable@1.7.0`](https://www.npmjs.com/package/@earendil-works/pi-durable/v/1.7.0), [`@rivet-dev/workflows@1.1.1`](https://www.npmjs.com/package/@rivet-dev/workflows/v/1.1.1).

## Checks run

The scratch project lived outside the shared checkout at `~/Development/amp_clones/rivet-research/verify`. It installed the chat packages with npm and ran Vitest 3.2.4 on Node 26.10.0. The four behavior probes used a faux provider from `@earendil-works/pi-ai`, not a real model.

```sh
cd ~/Development/amp_clones/rivet-research/verify
npx vitest run close-tab.test.ts abort.test.ts restart.test.ts side.test.ts
```

Each test passed when run on its own. The restart test is the slow one because it kills a child process and its engine, then waits for the recovery wake.

| Probe | Setup | Observed result |
| --- | --- | --- |
| Install resolution | `npm install @rivet-dev/pi @earendil-works/pi-durable rivetkit` | `@rivet-dev/pi` 0.5.9, `@earendil-works/pi-durable` 1.7.0, `rivetkit` 3.1.4 |
| Close tab | `conn.prompt`, wait for streaming, `conn.dispose` | The promise rejected; one user entry and one complete assistant entry; one model call |
| Stop | `conversation.abort` 700 ms into a slow answer | `unanswered`/`aborted`; one aborted assistant entry; context held only the user; next prompt succeeded |
| Hard restart | `SIGKILL` the child and its engine 1.5 s into a stream; start a new engine; call nothing | `onAnswer` fired; one aborted fragment and one complete answer; two model calls total |
| Side question | Main answer streaming; fork; abort fork root; side prompt; discard | Main answer unchanged; side answer only in the fork; two model calls total |

These probes prove the SDK behavior at the pinned versions with a local engine. They do not prove a real provider's cancellation or billing behavior, hosted Cloud behavior, the browser UI, the sandbox providers or the Workflows runtime.
