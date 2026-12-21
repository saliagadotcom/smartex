# Which runtime should own a chat turn?

**Compare the same conversation in two real runtimes, then try the smallest integration that removes duplicated work.** We care whether a reader can leave, return and understand what happened. A short implementation that loses an answer or silently repeats a model request fails that test.

[S01](01-fireworks-compatibility.md) established provider compatibility. [S05](05-effect-fundamentals.md) showed that persistent delivery can repeat an interrupted activity. Neither establishes how an actual chat behaves on restart. S02 and S03 test that separately. S04 checks what changes at the boundary. S06 measures model output separately from runtime behavior.

## The decision is whether a crash should trigger a second model call

All three implementations separated leaving from stopping and kept the side conversation isolated in two clean runs. The restart outcomes differed. These were local scripted calls, with the Rivet engine still alive when its actor node died. No experiment established provider charges or recovery from a full engine outage.

| Implementation | After the interrupted meeting turn | Attempts | What the application owns |
|---|---|---:|---|
| [S02: Effect Chat.Persisted alone](02-effect-chat.md) | Lost both question and partial answer | 1 | Missing recovery and stop labels |
| [S02: Effect with application SQL](02-effect-chat.md) | Kept `Tuesday` with an interrupted label | 1 | Partial writes, status and restart detection |
| [S03: Rivet Agents](03-rivet-chat.md) | Kept an aborted `Tuesday` and finished on retry | 2 | Presentation of both entries and retry policy |
| [S04: Effect service over Rivet](04-effect-rivet.md) | Same as native Rivet | 2 | The same choices plus translation of SDK events and errors |
| [S07: Effect Workflow and SQL](07-workflow-chat.md) | Replaced the partial with one completed answer after retry | 2 | Partial writes, restart detection, display rules and explicit cancellation |

For an explicit user retry, start with Effect and SQL. For automatic continuation, S07 recovered after the whole local process restarted, but the app still had to stop the provider explicitly. Rivet supplied more chat behavior; its restart test left the engine alive. The two experiments each observed two attempts, not an upper bound on retries.

[S08](08-typed-interop.md) checked 13 SDK accesses. The typed adapter still needed runtime validation and omitted the restart path, so the 350 versus 359 lines do not establish savings. [S09](09-development-costs.md) measured about 0.4 seconds to seed S02 versus about 4 seconds for S03 and S04 locally. It did not measure S07 or S08. [S06](06-inference-economics.md) has verified its scorer only.

## S02 and S03 share a black-box contract

Use standalone text chat about a fictional book club. No tools, external inference, credentials, ARTEX, production data or shared services. Use pinned TypeScript packages, disposable local storage and a scripted streaming model. Only the provider is simulated. Exercise each runtime through its public API. No UI is needed.

Start each case fresh. Seed a completed exchange: `Which book?` / `The Glass Orchard.` Ask `When is the club meeting?` and stream three distinct chunks: `Tuesday`, ` at `, `seven.` Pause after the first visible chunk until the driver releases the stream. A branch asks `What is the title?` and answers `Side: The Glass Orchard.` Record the actual model input so a canned reply cannot pass the isolation test by itself.

| Case | Action | What the reader must see | Evidence that rules out a false pass |
|---|---|---|---|
| A. Complete | Release the blocked stream normally. | One ordered answer `Tuesday at seven.` | Check the prefix before releasing, the final history and exactly one meeting request. |
| B. Leave | Detach the reader at the prefix, release the stream, then attach a new reader. | One complete answer without sending again. | Count provider calls independently of UI updates. Prove the first subscription ended. |
| C. Stop | Explicitly stop at the prefix. Reopen and send `Still there?` / `Yes.` | A labeled partial, no late suffix, then a usable conversation. | Check cancellation reached the provider and inspect what the next model call sees. Contrast with B. |
| D. Restart | Kill only the disposable child process during the blocked turn after confirming a persisted prefix where possible. Reopen the same store in a new process; do not resubmit. | A labeled interruption or a completed recovery. Never a silent truncation, endless spinner or two completed answers. | Record before/after history, attempts across processes, any lost text, and whether a second reopen changes anything. Report replay separately from successful recovery. |
| E. Side question | Branch after the seed, answer in the branch, then ask the meeting question on the main thread. | Branch sees the seed. Main history and next model input exclude the side question and answer. | Compare actual inputs and history in both directions, not only IDs. |

Use explicit progress signals and bounded waits. A timeout is a finding, never a pass. Distinguish unsupported features from failing assertions. Run the cases twice from clean storage. For each case report the observed outcome, provider attempts excluding setup, last stored answer and who supplied the behavior (SDK or application). Capture wall time and dependency versions; count application code separately from the fixture and driver. Local timings include artificial pauses and cannot rank inference speed.

Each spike owns an independent package under `spikes/`, a lockfile, `npm run check` for type checking, `npm run spike` for the offline experiments, and a matching brief here. Include exact reproduction commands and recorded evidence with no machine-specific data. Keep runtime databases and generated caches out of Git. The brief opens with a recommendation, its strongest counterexample and the limits of the evidence.

## S02: How much chat behavior does Effect supply?

Use `spikes/02-effect-chat/` and `02-effect-chat.md`. Pin Effect 4.2.1 and compatible SQLite packages. Use real Effect AI Chat and Stream with a fake LanguageModel. Inject dependencies through services and Layers where needed. Use Schema for data crossing the storage boundary. Keep the consumer lifetime separate from generation. Distinguish an intentional stop from losing a consumer.

Start with a single process and SQLite. Compare what Chat itself restores with what application records restore. Account for every custom persistence, cancellation and recovery rule. If using a startup sweep, state why it is valid only for an isolated owner. Do not claim this tests distributed recovery. Use S05 to identify what a separate Workflow experiment would still need to prove.

**Decision:** keep the simpler baseline if explicit interruption is acceptable and the app can explain every incomplete turn. If continuation is required, price the missing behavior separately.

## S03: Which behaviors does Rivet actually remove from application code?

Use `spikes/03-rivet-chat/` and `03-rivet-chat.md`. Start with the [tested Rivet package set](../09-rivet-ecosystem.md), a real local Rivet engine, Agents and a faux text model. Exercise subscription disposal, explicit abort, persisted entries and conversation forks. Avoid a second transcript database. Capture the effective retry policy and inspect both visible entries and model context.

For D, explain whether a retried call is distinguishable from a second user submission. Show whether the aborted fragment enters future model input. If a fake model or local engine behaves differently from a hosted provider, mark that boundary. No claims about actual billing.

**Decision:** count only behavior that the SDK demonstrably handles. Treat a second model attempt, extra presentation rules and version constraints as costs, even when recovery succeeds.

## S04: Does an Effect boundary preserve Rivet's behavior?

Use `spikes/04-effect-rivet/` and `04-effect-rivet.md`. Start after comparing S02 and S03. Wrap the smallest working S03 client with an Effect service and Layer. Keep one transcript authority. Do not introduce a second scheduler, persist a second copy of the transcript or wrap every SDK method.

Repeat A–C and E through the service. For D, compare recovery with the native client or identify the missing test. Interrupt the subscriber fiber and prove its finalizer releases the listener without sending Stop. Then send explicit Stop and verify the opposite result. Exercise a malformed payload and a rejected SDK call; distinguish typed failures from interruption. Substitute an in-memory service in a consumer test without starting Rivet. Record conversion code, subscription cleanup, extra calls and SDK types leaking into the consumer.

**Decision:** recommend the hybrid only if the adapter preserves native semantics and removes a concrete S02 responsibility. Reject a design that needs two independent owners to reconcile a turn. If the answer depends on automatic retry, present that product choice explicitly.

## S06: What does the model deliver for the cost?

The S01 allowance is exhausted. **No live calls are approved for S06.** Prepare a synthetic fixture set and validate its scorer offline. Run a live experiment only after a separate budget decision, including the model, maximum requests and generation cap. Do not reset the S01 ledger.

| Fixture | Expected result | Negative control |
|---|---|---|
| Fictional invoice: 3 books at 125 cents, 25 cents off | Strict JSON with quantity 3 and total 350 cents | Valid JSON with a wrong total must fail correctness. |
| Club moved from Tuesday to Friday; time unchanged at seven | Latest day Friday and time seven | Tuesday is stale even if the response parses. |
| Reading room open 09:00–17:00; no address given | Explicitly unknown address | A plausible invented address must fail. |
| Feedback: “I love the book, but the text is too small.” | Topic `readability`, sentiment `mixed` | Positive-only classification fails. |
| Summarize a two-sentence fictional notice | Preserve the date and venue without adding facts | A fluent answer with the wrong venue fails. |

Use fixed prompts and a frozen answer key. Score parseability and semantic correctness separately. Record model, transport, reasoning setting, input/output usage, first visible text, total time and finish reason per attempt. Keep missing usage unknown. Mark the first request separately; report individual values and medians, not tail percentiles from a handful of samples. Estimate dollars only with a dated applicable price, distinguishing estimates from billed spend.

The first proposed live batch is two passes over five fixtures through the Effect compatibility provider, at most ten POSTs and 512 generated tokens each, no retries or fallback. Alternate fixture order on pass two. Validate endpoint and limits before sending. Stop on authentication, quota or rate-limit responses. Keep credentials, headers, raw errors and private data out of the evidence. A single transport tests feasibility, not model superiority.
