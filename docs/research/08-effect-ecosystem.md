# Effect for a standalone chat server

**For an Effect-only design, let the server own the turn and let each browser subscribe.** In the Node probe, closing a request stopped its response stream. The separate SQLite worker kept committed chunks after a crash but left the turn marked running. An Effect-only application would need explicit rules for stopping and recovering a turn. The probes did not test Cluster or Workflow recovery. Compare this baseline with [Rivet Agents](09-rivet-ecosystem.md) before choosing an owner.

This brief answers four user actions for a standalone TypeScript chat app and then assesses Schema, services, AI, Stream, SQL, Cluster and Workflow against one pinned release set. Research date: 2026-12-21. The pinned set is `effect@4.2.1` and the matching `4.2.1` platform, SQL and AI packages, all published 2026-12-06. Sources are the npm registry, the source tree at tag `effect@4.2.1` (commit `97bb35b0d030a3423dd7ddb3517adfe7a1e4592b`), the generated API reference, and local probes on Node 26.10.0. No live model provider, Postgres server, cluster runner or browser was used.

For v1 that means one Node process and Postgres (SQLite for a single-user local build), a `turn` row plus `turn_event` rows, one detached fiber per running turn, and `Chat.Persisted` for model history. The turn and event tables are the record; `Chat.Persisted` only rebuilds model context. Cluster and Workflow wait until there is more than one server or a multi-step turn that must survive restarts. Pin every package to 4.2.1 and do not install the 0.x `@effect/*` modules.

## Four user actions decide the architecture

| The user does this | What survives by default | Who owns it | Evidence | Still unknown |
| --- | --- | --- | --- | --- |
| Closes the tab mid-answer | A partial assistant message, only if a stream finalizer saves it; otherwise nothing | The HTTP request fiber, tied to the socket | Node adapter interrupts the request fiber on `close`; probe stopped at 6 of 20 chunks | Whether the provider cancels upstream work and how it bills |
| Presses Stop | Nothing new: there is no stop endpoint. A cancelled stream leaves a partial only if a finalizer saves it, and no reason is recorded for you | The application, through a fiber handle | `Fiber.interrupt` probe kept `w1 w2 w3` and persisted it | Abort latency at the provider; tool side effects already run |
| Reconnects after a server restart | The last saved history; nothing from the in-flight turn | The SQL store; the runtime owns nothing across restarts | `SIGTERM` marked the turn interrupted; `SIGKILL` left it `running`; history reloaded in a new process | Cluster and Workflow behavior under a real multi-process restart |
| Asks a side question | An independent copy of the history; the main chat is unchanged | The copied `Chat` instance and its own `Ref` | Main history stayed at 2 messages; a shared toolkit still executed a tool | Token cost of copying; provider prompt caching; response-id tracking |

The rest of this brief takes each row in turn, then compares the modules that would implement it.

## How to read the evidence

**Inspected** means I read the pinned source, its generated docs, its tests or the npm metadata. **Ran** means I executed a probe at this revision and report its output. **Unknown** means neither. Recommendations are SmartEx's choices, not Effect behavior.

Two facts frame everything. First, `Chat` is a service whose history is a `Ref`, guarded by a per-instance semaphore: `Semaphore.makeUnsafe(1)` in [Chat.ts:470](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ai/Chat.ts#L470), and the history is updated when a stream ends or is interrupted in [Chat.ts:538-553](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ai/Chat.ts#L538-L553). Second, a `Chat` provided once through a `Layer` is one conversation for every request that reuses that layer. The API example builds exactly that: `Layer.effect(Chat.Chat, Chat.empty)` in the [Chat docs](https://effect.website/docs/v4/api/effect/ai/Chat). In a multi-user server, create a `Chat` per conversation instead.

## Close a tab mid-answer: the socket kills the turn

**Effect's default is that the request owns the answer.** The Node server registers a `close` listener and interrupts the request fiber when the response has not finished, with a `ClientAbort` annotation: [NodeHttpServer.ts:380-388](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/node/src/NodeHttpServer.ts#L380-L388). The annotation is a cause key ([HttpServerError.ts:272-280](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpServerError.ts#L272-L280)), so a finalizer can distinguish a closed tab from an explicit stop that uses its own annotation. `HttpRouter` routes are made interruptible before the handler runs ([HttpRouter.ts:268-272](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpRouter.ts#L268-L272)); RPC servers interrupt a disconnected client's in-flight requests ([RpcServer.ts:662-668](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/rpc/RpcServer.ts#L662-L668)). For an `HttpRouter` route, the model stream sits inside an interruptible handler, so structured concurrency aborts it.

The probe agrees. A Node server streamed 20 chunks at 100 ms intervals and inserted a row per chunk into SQLite. `curl --max-time 0.65` read 6 chunks; the stream then ended and its finalizer wrote `interrupted`. A full read of the same route wrote 20 chunks and `complete`. The same result held for a raw `HttpServer.serve` response, whose handler Effect is uninterruptible by default ([HttpServer.ts:88-95](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/http/HttpServer.ts#L88-L95)). That looks like a contradiction, and it is one of wording: the *handler* finishes immediately because it only builds the response, while the *response body* is consumed separately and stops when the socket closes.

What survives depends on where you write it:

| Where the turn lives | After a tab close | Why |
| --- | --- | --- |
| `Chat.empty` created inside the request | Nothing | The `Ref` dies with the request |
| `Chat` provided at application scope | The partial answer stays in memory, shared by every user | One `Ref` for the process, not per conversation |
| `Chat.Persisted` with SQL backing | The partial assistant message is saved by `Stream.ensuring` ([Chat.ts:956-962](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ai/Chat.ts#L956-L962)) | The finalizer runs on interruption; a hard kill saves nothing, not even the user message |
| Application turn and event rows | Whatever the finalizer wrote before the process died | The application owns the record |

The persisted path was verified separately: interrupting `chat.streamText` after 450 ms left a 4-message history whose last assistant message was `"w1 w2 w3 "`, and the SQL-backed store held the same value. A second process reloaded it. There is no status field in that record. A reader cannot tell a stopped answer from a short one, and a reconnect has nothing to resume.

**Recommendation:** do not let the HTTP request own the turn. Fork a turn fiber when the message is accepted, keep a `FiberHandle` per conversation in a `FiberMap`, write `turn` and `turn_event` rows as the stream produces parts, and fan out live parts through a `PubSub`. The HTTP handler subscribes first, replays rows after the client's cursor, then drops live events at or below that cursor, so nothing falls between the two. Closing the tab then removes a subscriber, not the work. Cap the turn with a deadline and a token budget, because an unwatched turn still costs money. The per-chat semaphore serializes a second generation, so refuse a second send in the UI while a turn runs. If you would rather cancel on close to save that cost, keep the request-owned fiber and write `client_disconnected` in the finalizer; you lose the answer, but the record stays honest.

## Explicit stop: the application owns the cancel

**There is no stop API in Effect, only interruption.** Keep the turn's fiber handle and call `Fiber.interrupt` (or `FiberHandle.clear`) from a `POST /turns/:id/stop` route. `FiberHandle` is stable and is built for exactly this: it holds one fiber, interrupts it on scope close, and removes it on completion ([FiberHandle.ts:1-12](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/FiberHandle.ts#L1-L12)). If the transport is Effect RPC rather than HTTP, cancelling the client's stream sends an `Interrupt` message for that request id ([RpcMessage.ts:123-133](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/rpc/RpcMessage.ts#L123-L133), [RpcClient.ts:430-435](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/rpc/RpcClient.ts#L430-L435)); HTTP needs the route.

Interruption is cooperative. Finalizers run uninterruptibly, so a `Stream.ensuring` or `Effect.onInterrupt` can still write the partial answer and the reason. The probe shows both halves: the partial stayed in `Chat.Persisted`, and the generic crash worker's finalizer wrote `interrupted` on `SIGTERM`. Neither wrote a user-visible reason. `Chat` has no place for one, so the turn row must carry `status` and `reason`, for example `stopped_by_user`.

Two limits matter. A provider call that is blocked in a non-interruptible section delays the stop until it yields; Effect cannot preempt it. And tools that already ran are not undone. If a side effect matters, record it as an event and compensate, do not rely on interruption.

**Recommendation:** stop means "interrupt the fiber, keep the partial, write `stopped_by_user`, allow the next message". Do not delete the partial. Do decide whether the partial assistant message stays in the model context for the next turn; if it does, the model will treat an unfinished sentence as its own prior answer.

## Reconnect after a server restart: only what was written survives

**A restart is a new runtime; nothing in memory crosses it.** That includes fibers, `PubSub` subscribers, application-scoped `Chat` histories and the live half of a stream. What crosses is what the process wrote to SQL before it died. `Chat.Persisted` reloads the exported history from `effect_persistence` ([Persistence.ts:543-560](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/persistence/Persistence.ts#L543-L560)); the probe reloaded the partial answer in a second process.

On the client, a dropped HTTP response stream fails; it does not resume. The browser reports a network failure and the app must fetch the turn snapshot and subscribe again. Effect RPC fails the in-flight request too; the server interrupts it and the client does not replay it. Only the application's own cursor and snapshot let the user pick up where the stream stopped.

The failure case is a hard kill. The crash probe started a turn, inserted a row per chunk and marked the turn complete at the end. `SIGTERM` at 1.3 s ran the finalizer and left `status='interrupted'` with 9 chunks. `SIGKILL` at the same point left `status='running'` with 9 chunks and no finalizer. On restart, nothing sweeps that row. A client that reconnects sees a turn that claims to be running, and no process is working on it. The detail is in [the failure case](#the-failure-case-a-hard-kill-leaves-a-turn-running-forever).

Effect offers three heavier answers, all opt-in:

| Mechanism | What it persists | What resumes | Cost |
| --- | --- | --- | --- |
| `Chat.Persisted` | Exported prompt history per chat id | Nothing in flight; the next call appends | One SQL table; each save rewrites the full history |
| Cluster entity with `Persisted` | Mailbox request and reply chunks | Unprocessed messages are redelivered; duplicate requests resume from the last reply | Sharding, message storage, retention, at-least-once handlers |
| Workflow with a durable engine | Completed activity results | Replay from the last completed activity | Cluster engine for durability, idempotent side effects |

Cluster persistence is off by default: `ClusterSchema.Persisted` has `defaultValue: false` ([ClusterSchema.ts:41-49](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/cluster/ClusterSchema.ts#L41-L49)). With it on, SQL message storage recovers mailbox state, redelivers unprocessed messages, deduplicates by primary key and replays reply chunks until acknowledged ([SqlMessageStorage.ts:1-9](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/cluster/SqlMessageStorage.ts#L1-L9)). A duplicate request with a terminal reply returns that reply; otherwise it is re-delivered with `lastReceivedReply` so the handler can continue chunk sequencing ([Runners.ts:230-247](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/cluster/Runners.ts#L230-L247), [Entity.ts:649-655](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/cluster/Entity.ts#L649-L655)). The handler still has to rebuild or resume its own model stream; Effect persists the reply, not the provider call. Stream chunks are saved and delivered immediately, even if the transaction later rolls back, so a viewer can see chunks from an attempt that ultimately fails ([ClusterSchema.ts:76-79](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/cluster/ClusterSchema.ts#L76-L79)). Delivery can repeat, so handlers must tolerate retries.

Workflow durability has the same shape. `Activity` memoizes only completed results; an activity that suspends re-runs its body on replay, so side effects before the suspension must be idempotent ([Activity.ts:130-139](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/workflow/Activity.ts#L130-L139)). The in-memory engine is explicitly "not suitable for production workflows that require durability" ([WorkflowEngine.ts:725-736](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/workflow/WorkflowEngine.ts#L725-L736)). The cluster engine represents executions and activities as persisted entity messages and interrupts a run for "durable redelivery" when an activation shuts down ([ClusterWorkflowEngine.ts:1-6](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/cluster/ClusterWorkflowEngine.ts#L1-L6), [:580](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/cluster/ClusterWorkflowEngine.ts#L580)). The cluster engine's own tests cover "shuts down without waiting for a queued activity and replays it after restart" ([ClusterWorkflowEngine.test.ts:486](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/test/cluster/ClusterWorkflowEngine.test.ts#L486)); I inspected that test, I did not run it.

**Recommendation:** write a startup sweep that closes every `running` turn as `interrupted` with `reason='server_restart'`, keep the partial, and never silently continue a stream. Offer Retry, which starts a new attempt with a new idempotency key. Adopt Workflow only when a turn has several steps that must survive restarts at step boundaries; a single model stream does not benefit, because the stream itself is not durable. If you do adopt it, derive the execution id from the conversation and turn so a reconnecting client can poll it without an opaque id.

## Side questions: copy the history, drop the toolkit

**A side question is safe when it is a separate `Chat` value built from an export.** `chat.export` encodes the prompt, `Chat.fromExport` decodes it into a new `Ref`, and the copy has its own semaphore. The probe asked a side question against an exported main history and the main history stayed at 2 messages. That is a structural guarantee, not a convention: the only mutable state is the `Ref` inside each `Chat` ([Chat.ts:469-478](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ai/Chat.ts#L469-L478)).

The trap is tools. When a toolkit is supplied, `LanguageModel` resolves tool calls by default; `disableToolCallResolution: true` is the opt-out ([LanguageModel.ts:315-324](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ai/LanguageModel.ts#L315-L324)). The probe confirmed both directions: with a toolkit, the handler ran once and history gained a `tool-result`; with resolution disabled, the handler did not run again and history ended with the unresolved `tool-call`. A side question that reuses the main toolkit therefore has the same side effects as the main turn.

`Chat.streamText` defaults to one model round (`maxSteps = 1`, [Chat.ts:78-90](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ai/Chat.ts#L78-L90)), so a side question without tools is one provider call. If you also use `ResponseIdTracker` to continue provider-side conversations, keep one tracker per conversation; it is a mutable service keyed by prompt identity, and sharing it lets a side call continue the main provider response ([ResponseIdTracker.ts:1-12](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/ai/ResponseIdTracker.ts#L1-L12)).

**Recommendation:** snapshot `(conversationId, turnId, lastEventSeq)` when the side question is asked, export the history at that point, and pass no toolkit. Persist the side thread as its own chat id in the same `Chat.Persistence` store. Show the snapshot turn in the UI so the user knows what the answer was based on. Accept the token cost of resending the history, or add a summary step later.

## Module assessment against effect@4.2.1

### The pinned set

Effect 4 changed versioning: every ecosystem package shares one version and releases together, and the core modules moved into `effect` ([MIGRATION.md:14-38](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/MIGRATION.md#L14-L38)). `effect@4.0.0` shipped 2026-10-01; `4.2.1` is the current `latest`, published 2026-12-06.

| Package | Version | Peer requirement | Role |
| --- | --- | --- | --- |
| `effect` | 4.2.1 | none | Core, plus `effect/schema`, `effect/ai`, `effect/http`, `effect/rpc`, `effect/sql`, `effect/cluster`, `effect/workflow` |
| `@effect/platform-node` | 4.2.1 | `effect ^4.2.1` | Node HTTP server, runtime, cluster HTTP/socket transports |
| `@effect/sql-pg` | 4.2.1 | `effect ^4.2.1` | Postgres driver |
| `@effect/sql-sqlite-node` | 4.2.1 | `effect ^4.2.1` | Local and test driver on `node:sqlite` (Node 22+) |
| `@effect/ai-openai` | 4.2.1 | `effect ^4.2.1` | OpenAI Responses API provider |
| `@effect/ai-anthropic` | 4.2.1 | `effect ^4.2.1` | Anthropic Messages API provider |
| `@effect/vitest` | 4.2.1 | `effect ^4.2.1`, `vitest >=5 <6` | Effect-aware tests |
| `@effect/atom-react` | 4.2.1 | `effect ^4.2.1`, `react >=19 <20` | Optional client state |
| `@effect/opentelemetry` | 4.2.1 | `effect ^4.2.1`, OpenTelemetry 3.x | Optional tracing |

**The compatibility trap is the 0.x packages.** npm still tags `@effect/ai@0.37.1`, `@effect/sql@0.52.2`, `@effect/cluster@0.60.5`, `@effect/workflow@0.19.1`, `@effect/rpc@0.76.4`, `@effect/platform@0.97.4` and `@effect/experimental@0.61.3` as `latest`, and every one of them peers on `effect ^3.x`. Installing `@effect/ai` next to `effect@4.2.1` gets the v3 line and a broken or duplicated service graph. In v4 the imports are `effect/ai`, `effect/sql`, `effect/cluster`, `effect/workflow`, `effect/rpc` and `effect/http`. The v3 cluster transports `@effect/cluster-node` and `@effect/cluster-workflow` are also v3-only; v4 uses `@effect/platform-node/NodeClusterHttp` and `NodeClusterSocket` ([NodeClusterHttp.ts:1-12](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/platform/node/src/NodeClusterHttp.ts#L1-L12)).

### What each module gives you

| Module | Import in 4.2.1 | Stability | What ships | What the application still owns | Verdict |
| --- | --- | --- | --- | --- | --- |
| Schema | `effect/Schema` | stable; `effect/schema` submodule unstable | Data shapes, codecs, JSON Schema, classes, errors | Persistence schema and its versions; what a partial turn means | Adopt |
| Services | `effect` (`Context`, `Layer`) | stable | `Context.Service`, layers, scoped lifetimes | One `Chat` per conversation, not one per process | Adopt |
| AI | `effect/ai` plus `@effect/ai-*` | unstable | `Chat`, `LanguageModel`, `Prompt`, `Tool`, `Toolkit`, provider layers | Turn store, status, tool policy, cancellation, replay | Adopt behind an adapter |
| Stream | `effect/Stream` | stable | Backpressure, finalizers, `PubSub`, `broadcast` | Durability and replay; a stream is not a record | Adopt for live fan-out |
| SQL | `effect/sql` plus `@effect/sql-*` | unstable | `SqlClient`, transactions, `Migrator`, `SqlSchema`, `SqlResolver`, `SqlModel` | Table design, migrations, idempotent writes | Adopt |
| Cluster | `effect/cluster` | unstable | Entities, sharding, SQL mailbox, `SingleRunner`, retention | `Persisted` per RPC, idempotency, retention job, transport | Defer to multi-process |
| Workflow | `effect/workflow` | unstable | Activities, `DurableDeferred`, `DurableClock`, `DurableQueue` | Engine choice, idempotent activities, chunk persistence | Defer to multi-step turns |
| HTTP and RPC | `effect/http`, `effect/rpc` | unstable | Router, streaming responses, typed RPC with interrupts | Replay protocol, stop route, reconnect cursor | Use HTTP first |

**Schema** is the stable part of the stack and the right place for every persisted shape: turn rows, event payloads, side-question snapshots. The root module is marked stable ([Schema.ts:1-9](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/Schema.ts#L1-L9)); the lowercase `effect/schema` namespace that holds `Model` and the compilers is marked unstable ([schema/index.ts:1-2](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/schema/index.ts#L1-L2)). Use the stable root and avoid `SqlModel` if you want to stay off the unstable schema submodule.

**Services** are stable, but the lifetime is the design decision. `Context.Service` replaces `Context.Tag` in v4 ([services.md:1-5](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/migration/services.md#L1-L5)), and v4 reuses layers already built by an enclosing `Effect.provide` ([layer-memoization.md:1-13](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/migration/layer-memoization.md#L1-L13)). That makes an application-scoped `Chat` layer a shared conversation. Build `Chat.makePersisted` inside a per-request `Effect.scoped`, or key a `LayerMap` by conversation id.

**AI** is unstable and is a conversation toolkit, not a chat product. `Chat` keeps history in a `Ref`; `Persisted` adds save and load; nothing models a turn, a stop reason, a viewer, a sequence number or a retry. `Persisted` writes the whole exported prompt as one value per chat id, so its write cost grows with the conversation. Provider packages are separate and pinned to the same version. The OpenAI provider uses the Responses API ([OpenAiLanguageModel.ts:1-10](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/ai/openai/src/OpenAiLanguageModel.ts#L1-L10)), which supports continuing from a previous response; `ResponseIdTracker` packages that continuation and must stay per conversation.

**Stream** is stable and is the right tool for the live half: one `PubSub` per running turn, `Stream.fromPubSub` for subscribers, `Stream.broadcast` if you need a bounded replay buffer in memory. It is not the record. A stream's finalizer runs on interruption and failure, but not on `SIGKILL`, so persistence belongs in the pipeline, not only in the finalizer.

**SQL** is unstable but is the only durable substrate in this set that does not drag in Cluster. `SqlClient` provides transactions and `SqlSchema`/`SqlResolver` provide typed, batched access ([SqlResolver.ts:1-18](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/sql/SqlResolver.ts#L1-L18)). Use Postgres in production and SQLite for tests; the SQLite driver serializes through one connection and uses `BEGIN IMMEDIATE` for writable transactions ([SqliteClient.ts:1-12](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/sql/sqlite-node/src/SqliteClient.ts#L1-L12)).

**Cluster** is the durable mailbox, not a chat feature. It requires sharding, runner storage, message storage and serialization. For a single process, `SingleRunner.layer` wires a SQL-backed mailbox with no-op runner communication and no-op health checks ([SingleRunner.ts:1-12](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/cluster/SingleRunner.ts#L1-L12)). Persisted entities keep every request and reply, so you also need `MessageRetention` or storage grows without bound ([MessageRetention.ts:1-7](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/cluster/MessageRetention.ts#L1-L7)). Delivery can repeat, so handlers must tolerate retries.

**Workflow** is durable orchestration, not durable streaming. `Workflow.make` derives a deterministic execution id from a tag and an idempotency key ([Workflow.ts:459-490](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/workflow/Workflow.ts#L459-L490)); `execute` can discard and poll, and `interrupt`/`resume` are explicit. Activities memoize only completed results, and `DurableQueue` delivery is at least once ([DurableQueue.ts:11-16](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/packages/effect/src/workflow/DurableQueue.ts#L11-L16)). A single streaming model call gains little, because the call has to finish before its result is durable. A turn with plan, tools, approval and final answer gains a lot.

### Shipped, unstable, examples, your job

- **Shipped and stable:** `Effect`, `Schema`, `Stream`, `Layer`, `Context`, `Scope`, `Ref`, `PubSub`, `Queue`, `FiberHandle`, `FiberMap`. These carry the turn lifecycle.
- **Shipped but unstable:** `effect/ai`, `effect/http`, `effect/rpc`, `effect/sql`, `effect/cluster`, `effect/workflow`, `effect/persistence`, `effect/eventlog`. Their APIs may change in minor releases and gain features in patches. Every package other than `effect` is in this bucket ([MIGRATION.md:40-51](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/MIGRATION.md#L40-L51)).
- **Experimental:** an API-level tag inside stable modules, used for example by parts of `Schema`. There is no separate preview channel: `effect@4.2.1` is the normal `latest`.
- **Examples, not products:** the API docs include a `Chat` example that provides one chat through a layer; the cluster and workflow test suites show restart semantics. The repository has no production chat application to copy.
- **Your job:** the turn table and its status machine, the event sequence and replay cursor, the stop route, the startup sweep, tool policy, idempotency keys, retention, authentication and tenancy. Effect supplies the concurrency and persistence primitives for each; none of the four scenarios is a shipped feature.

## Contradictions in the sources

1. **Schema is listed as unstable in the migration guide but marked stable in the source.** `MIGRATION.md` includes `schema` in its unstable module list ([MIGRATION.md:65-67](https://github.com/Effect-TS/effect/blob/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b/MIGRATION.md#L65-L67)), while `packages/effect/src/Schema.ts` declares `@stability stable` and `packages/effect/src/schema/index.ts` declares `@stability unstable`. Resolution: the root `effect/Schema` module is stable; the lowercase `effect/schema` namespace is not. Cite the source tag, not the list.
2. **The v3 AI documentation calls the AI packages "experimental / alpha"; the v4 API marks them "unstable".** Resolution: the v3 page is stale for v4. The operative contract is the `@stability unstable` tag in the 4.2.1 source, which permits breaking changes in minor releases.
3. **The HTTP docs say a client disconnect does not stop the effect; the probe shows the response stream stops.** Resolution: the docs describe the effect that *produces* the response, which runs uninterruptibly by default. The response body is consumed separately; when the socket closes, the request fiber is interrupted and the body stream ends. For a streaming answer, the body is the part that matters.
4. **"Durable workflows" overstates what you get by default.** Durability depends on the engine (`layerMemory` is explicitly not durable), on the `Persisted` annotation for cluster messages (default `false`), and on activities completing before their results are memoized. Resolution: read "durable replay from the last completed activity", not "exactly-once execution" or "resumable stream".
5. **The docs site shows `effect/unstable/cluster/...` paths; the 4.2.1 package exports `effect/cluster`.** The docs generator keeps an older URL scheme for some pages. Resolution: import paths come from `packages/effect/package.json` at the tag, which has no `unstable` segment.
6. **`effect/chat` sounds like the chat feature and is not.** It contains adapters for Discord, Slack, Teams, Telegram and WhatsApp. Conversation state is `effect/ai/Chat`. Resolution: do not build the chat product on `effect/chat`.

## The failure case: a hard kill leaves a turn running forever

**The discriminating result is `SIGKILL` versus `SIGTERM`.** The worker inserted a `turn` row with `status='running'`, streamed 30 chunks at 100 ms, inserted one row per chunk, and marked the turn complete at the end. I killed it at 1.3 s, after roughly 9 chunks.

| Signal | Finalizer | Stored status | Chunks kept | What a reconnect sees |
| --- | --- | --- | --- | --- |
| `SIGTERM` | Ran, wrote `interrupted` | `interrupted` | 9 | A stopped turn with a partial answer |
| `SIGKILL` | Did not run | `running` | 9 | A turn that claims to be running with no worker |

The second row is the defect. Nothing in Effect sweeps it on startup. The client cannot distinguish "still generating" from "the server died", and a naive UI shows a spinner forever. The same shape applies to `Chat.Persisted`: it saves in a finalizer, so a hard kill keeps the previous completed turn and loses the in-flight one, with no marker. A second probe killed a `Chat.Persisted` stream at 1.4 s; a new process reloaded 0 messages. `Chat.Persisted` writes history only when a generation ends, so it does not make the human turn durable before the model call either.

The smallest fix is application state, not a library:

```ts
// On accept: insert the turn as running, then fork it outside the request scope.
const turn = yield* Turns.create({ conversationId, userMessageId })
yield* Effect.forkDetach(
  runTurn(turn).pipe(
    // Turns.finish maps Exit.isInterrupted to status='interrupted'.
    Effect.onExit((exit) => Turns.finish(turn.id, exit))
  )
)
```

On boot, run one statement before serving traffic:

```sql
UPDATE turn
SET status = 'interrupted', reason = 'server_restart', ended_at = now()
WHERE status = 'running';
```

That makes the record honest. In a multi-process deployment, scope the sweep to turns owned by this process or to an expired lease; a blanket update would close turns another server is still running. A small vocabulary covers the four actions: status `running`, `complete`, `failed` or `interrupted`; reason `stopped_by_user`, `client_disconnected`, `server_restart` or `provider_error`. Whether the turn should then resume is a separate product decision: retry the model call as a new attempt, or show the partial and let the user continue. Do not resume a stream that no longer exists.

## What I inspected and what I ran

Inspected at `effect@4.2.1` (commit `97bb35b`): `Chat`, `LanguageModel`, `Prompt`, `Toolkit`, `HttpServer`, `HttpRouter`, `NodeHttpServer`, `RpcServer`, `RpcMessage`, `ClusterSchema`, `SqlMessageStorage`, `MessageRetention`, `SingleRunner`, `ClusterWorkflowEngine`, `Workflow`, `Activity`, `DurableQueue`, `WorkflowEngine`, `Persistence`, `Schema`, `schema/index.ts`, `FiberHandle`, `MIGRATION.md`, the migration notes for services and layer memoization, the `Chat` and `Workflow` API pages, npm metadata for all pinned packages, and the cluster workflow restart tests.

Ran on Node 26.10.0, macOS arm64, with `effect@4.2.1`, `@effect/platform-node@4.2.1` and `@effect/sql-sqlite-node@4.2.1`:

| Probe | Setup | Result |
| --- | --- | --- |
| Tab close, router | 20 chunks at 100 ms; client disconnects at 0.65 s | 6 chunk rows, finalizer row `interrupted` |
| Tab close, raw `HttpServer.serve` | Same, different port | 6 chunk rows, stream ended |
| Full read control | Same route, client reads to the end | 20 chunk rows, `complete` |
| Hard kill | `SIGKILL` at 1.3 s | 9 chunks, `status='running'`, no finalizer |
| Graceful stop | `SIGTERM` at 1.3 s | 9 chunks, `status='interrupted'`, finalizer ran |
| Chat partial on interrupt | `Chat.Persisted` + SQL, `Fiber.interrupt` after 450 ms | 4 messages, last assistant text `"w1 w2 w3 "` |
| Chat hard kill | `Chat.Persisted` + SQL, `SIGKILL` at 1.4 s | 0 messages reloaded in a new process |
| Chat reload | New process, same SQLite file | Same 4 messages, same partial text |
| Side isolation | `Chat.fromExport` of the main history | Main history 2 messages before and after |
| Tool policy | Toolkit handler with a counter, one tool-call round | Handler ran once by default; no second run with `disableToolCallResolution: true` |

Not run: a live OpenAI or Anthropic call, a Postgres-backed `SqlClient`, a real `ClusterWorkflowEngine` restart, a browser UI, or the repository's cluster test suite. Those claims rest on source and inspected tests. The tab-close probe also did not distinguish an interrupt from a failed write to a destroyed socket; either way the finalizer ran and generation stopped.

## References

- `effect@4.2.1` on npm: https://www.npmjs.com/package/effect/v/4.2.1 (published 2026-12-06).
- Source at tag `effect@4.2.1`, commit `97bb35b0d030a3423dd7ddb3517adfe7a1e4592b`: https://github.com/Effect-TS/effect/tree/97bb35b0d030a3423dd7ddb3517adfe7a1e4592b
- `packages/effect/src/ai/Chat.ts`: history, streaming, partial output, persistence.
- `packages/effect/src/ai/LanguageModel.ts`: tool resolution and `disableToolCallResolution`.
- `packages/effect/src/http/HttpServer.ts`, `HttpRouter.ts`: interruptibility and disconnect behavior.
- `packages/platform/node/src/NodeHttpServer.ts`: request fiber interruption on socket close.
- `packages/effect/src/rpc/RpcServer.ts`, `RpcMessage.ts`: disconnect interruption and the `Interrupt` message.
- `packages/effect/src/cluster/ClusterSchema.ts`, `SqlMessageStorage.ts`, `MessageRetention.ts`, `SingleRunner.ts`: durable mailbox, at-least-once delivery, retention.
- `packages/effect/src/workflow/Activity.ts`, `Workflow.ts`, `WorkflowEngine.ts`, `DurableQueue.ts`; `packages/effect/src/cluster/ClusterWorkflowEngine.ts`: durable execution.
- `packages/effect/src/persistence/Persistence.ts`: SQL-backed `effect_persistence` store used by `Chat.Persisted`.
- `packages/effect/src/Schema.ts` and `packages/effect/src/schema/index.ts`: the stable and unstable Schema surfaces.
- `MIGRATION.md`, `migration/services.md`, `migration/layer-memoization.md`: v4 versioning, services and layer lifetime.
- API reference: https://effect.website/docs/v4/api/effect/ai/Chat and https://effect.website/docs/v4/api/effect/workflow/Activity
- v3 AI introduction, for the "experimental / alpha" wording that no longer applies: https://effect.website/docs/v3/ai/introduction
