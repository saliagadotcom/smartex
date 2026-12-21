# Effect Workflow against the SQL turn baseline

The durable Effect Workflow engine can run the same turn contract on PostgreSQL, but it does not replace the SQL fences. It adds cluster message storage, a provider-start marker, and a startup recovery scan. Keep the SQL baseline for V1.

The same 11 assertions pass on the fiber baseline, the durable Workflow server with per-process owners, and the durable Workflow server with a stable owner. The Workflow variant also finishes two crash points the baseline implementation does not finish automatically: a crash before provider dispatch and a crash after the last committed chunk but before finalization. The naive control shows why neither Workflow memoization nor SQL guards alone is enough.

## What ran

| Piece | Implementation | Persistence |
| --- | --- | --- |
| Durable engine | `ClusterWorkflowEngine.layer` from `effect/cluster` | Workflow runs, activity results, and replies in PostgreSQL `cluster_messages`, `cluster_replies`, `cluster_migrations` |
| Single-node cluster | `SingleRunner.layer({ runnerStorage: "memory" })` | SQL message storage; runner registry in memory |
| In-memory control | `WorkflowEngine.layerMemory` from `effect/workflow` | Process memory only |
| Turn state | Existing `effect/sql` `PgClient` from `@smartex/database` | `messages`, `turns`, `attempts`, `chunks`, `guard_events`, `owner_lease`, `workflow_audit` |

The durable engine requires Cluster. `ClusterWorkflowEngine.layer` requires `Sharding.Sharding` and `MessageStorage`; `SingleRunner` provides both for one process, backed by the SQL message storage. There is no durable engine in this Effect version that runs without the cluster modules. The only non-cluster engine is `WorkflowEngine.layerMemory`, and it cannot replay a run after the process dies.

PostgreSQL was a disposable `postgres:18.6-alpine3.24` container per scenario. No shared database or `.env` was used.

## The same 11 assertions

`spikes/12-turn-ownership/scenario.ts` was changed only to accept a server entry and an optional stable owner. Its assertions are unchanged.

```sh copy Copy commands
node spikes/12-turn-ownership/scenario.ts
SPIKE_SERVER=workflow-server.ts node spikes/12-turn-ownership/scenario.ts
SPIKE_SERVER=workflow-server.ts SPIKE_STABLE_OWNER=1 node spikes/12-turn-ownership/scenario.ts
```

| Check | Fiber baseline | Workflow, per-process owner | Workflow, stable owner |
| --- | --- | --- | --- |
| Normal completion | 3 deltas, completed, 1 start, 3 chunks | same | same |
| Disconnect | 1 delivered delta, 3 committed, completed, 1 start | same | same |
| Stop | 1 committed, late write `turn_not_running`, 1 start | same | same |
| Chunk guards | `duplicate`, `conflict`, `out_of_order` | same | same |
| Delivery retry | same turn and attempt, 1 start | same | same |
| Crash | 2 committed, 1 lost, interrupted, 0 new starts, explicit retry attempt 2 | same | same |
| Regenerate | completed retry 409, 2 turns, 2 starts | same | same |
| Multi-owner | standby 409, old owner 409, owner mismatch 1 | same | same |
| Result | 11/11 | 11/11 | 11/11 |

Crash takeover timings:

| Run | Restart takeover | Starts in dead process | Starts in restarted process before retry |
| --- | --- | --- | --- |
| Fiber baseline | 1269 ms | 1 | 0 |
| Workflow, per-process owner | 1315 ms | 1 | 0 |
| Workflow, stable owner | 411 ms | 1 | 0 |

Multi-owner takeover after the primary's lease was paused and expired: 291 ms on the fiber baseline, 283 ms on Workflow with per-process owners, and 315 ms on Workflow with a stable owner. All three runs returned standby 409 before takeover, old-owner 409 after takeover, and one `owner_mismatch` guard.

The stable-owner restart reclaims the lease immediately because the lease row still names the same `owner_id`. That is a test configuration, not a production fence. Two live processes with the same owner ID could both pass the `owner_id` check. The per-process-owner run avoids that and matches the baseline's takeover time.

## Crash points

`workflow-scenario.ts` kills a real child with SIGKILL, restarts against the same database, and counts starts from each process's independent JSONL provider log. The workflow audit table records which activity bodies re-ran. Cases A and C use the server's `--dispatch-delay-ms` and `--finalize-delay-ms` test hooks to open a deterministic kill window; both default to 0 and are not part of the production path.

| Case | Kill point | Provider starts | Result |
| --- | --- | --- | --- |
| A | Before dispatch, with a 1200 ms dispatch delay | 0 before kill, 1 after replay | Completed, 3 chunks, 1 attempt |
| B | After provider start, before first commit | 1 before kill, 0 after replay | Interrupted with no text; explicit retry opens attempt 2 and completes with `full(2)` |
| C | After last commit, before finalization | 1 before kill, 0 after replay | Completed with the original 3 chunks; `generate` did not replay, `finalize` replayed once |
| D | Naive replay after 1 committed chunk | 1 before kill, 1 after replay, 2 total | Completed with 4 chunks; first chunk appears twice |
| E | Stop after first chunk | 1 | Stopped with 1 chunk; late write `turn_not_running` |
| F | In-memory engine after provider start | 1 before kill, 0 after restart | Interrupted with no text; 0 `generate` replays |

Which activities replay:

- **B:** the `generate` body re-ran in the restarted process. Its audit shows `generate:enter` and `generate:already-dispatched`; the provider marker stopped the second call.
- **C:** `generate` completed before the kill, so its result was memoized. The restarted process has 0 `generate:enter` events and 1 `finalize:enter` event. Finalization replayed without regeneration.
- **A:** the run message was already durable. The restarted process adopted the undispatched attempt and ran `generate` once.
- **F:** the in-memory engine had no run to replay. The new owner interrupted the SQL row; 0 `generate:enter` events.

Case C depends on the same owner still holding the lease. A different owner would run `claimForWorkflow`, see the provider marker, and interrupt the dispatched attempt. That combination was not run.

## Negative control: SQL guards do not make replay safe

The naive workflow has one activity with no provider marker and no replay check. It commits chunks through the same SQL guard as the guarded variant. After one committed chunk, the process is killed and restarted.

Observed text:

```text
attempt 1 chunk 1. attempt 1 chunk 1. attempt 1 chunk 2. attempt 1 chunk 3.
```

The replay started the provider a second time and appended from `max(seq) + 1`, so the first chunk landed at sequence 2. The SQL guard accepted it because the sequence was new and the turn was still running. The guard rejects same-sequence duplicates, conflicting text at the same sequence, and gaps. It cannot tell that a replayed provider stream is semantically repeating earlier text.

Workflow memoization alone does not close this either. Activity results are stored only after the activity completes. A crash inside `generate` re-runs its body. The guarded variant avoids the second call with `attempts.provider_started_at`: the marker is written before the provider call, and a replay that finds it marks the attempt interrupted instead of calling again. Safety comes from the combination of the deterministic workflow execution ID, activity memoization, the provider marker, the SQL fences, and explicit retry.

## Code and wiring

| File | Lines | Role |
| --- | --- | --- |
| `workflow.ts` | 299 | `TurnWorkflow`, `NaiveTurnWorkflow`, `generate` and `finalize` activities |
| `workflow-database.ts` | 264 | Workflow migration, provider marker, claim policy, audit, running-turn scan |
| `workflow-ownership.ts` | 226 | Same accept/stop/retry/read service contract, dispatching Workflow executions |
| `workflow-server.ts` | 354 | Same HTTP routes and JSON, durable/memory/naive modes |
| `workflow-scenario.ts` | 624 | Six crash-point and control checks |
| `workflow-overhead.ts` | 264 | One-reply latency and database measurement |
| Baseline `ownership.ts` + `database.ts` + `server.ts` | 288 + 531 + 292 = 1111 | Fiber implementation of the same contract |
| Workflow variant total | 299 + 264 + 226 + 354 = 1143 | 32 lines more than the baseline trio |

Wiring:

- `TurnWorkflow.toLayer` registers the workflow with the engine.
- Accept, retry, and regenerate call `Workflow.execute({ turnId, attemptId }, { discard: true })`.
- The execution ID is deterministic from `turnId:attemptId`, so a repeated dispatch joins the same run.
- Stop calls `Db.stopTurn` first, then `Workflow.interrupt(executionId)` for the latest attempt.
- Startup `recover()` queries running turns and re-dispatches them. This closes the gap between committing an accepted turn and saving its workflow run message.
- `claimForWorkflow` adopts a running attempt whose `provider_started_at` is null and interrupts one whose provider already started.
- `provider_started_at` is the non-idempotent-call fence.
- `workflow_audit` records activity entry, provider start, stream completion, finalization, and dispatch with the process ID.

Custom recovery removed:

- The in-memory fiber map and `Effect.forkIn` launch path.
- The per-attempt fiber failure handler that inspected interrupt causes.
- The `Db.reconcile` call on lease acquisition, replaced by the workflow-aware claim.

Custom recovery retained or added:

- The PostgreSQL lease and every chunk, turn, attempt, sequence, and owner guard.
- The provider-start marker and the `already-dispatched` branch.
- The adoption/interruption policy in `claimForWorkflow`.
- The startup running-turn scan.
- The stale-belief health check that keeps a paused owner reporting `owner=true` until another owner takes the lease row.

The Workflow variant did not remove enough custom recovery to pay for the cluster engine. It replaced fiber bookkeeping with workflow registration, a marker, a claim policy, and a recovery scan.

## Database and latency overhead

One normal reply with `chunkDelayMs: 50`, measured once on each server against the same disposable database.

| Measure | Fiber baseline | Workflow |
| --- | --- | --- |
| Accept response | 26 ms | 17 ms |
| First visible delta | 89 ms | 128 ms |
| Completion | 254 ms | 286 ms |
| Provider starts | 1 | 1 |
| Business rows written | 6: 1 message, 1 turn, 1 attempt, 3 chunks | 19: the same 6 plus 3 `cluster_messages`, 3 `cluster_replies`, 7 `workflow_audit` |
| Database size after the run | 8,246,975 bytes | 8,664,767 bytes |

The workflow run added 13 rows per reply: 3 cluster messages, 3 cluster replies, and 7 audit events. The 418 KB database growth includes creating the cluster and workflow schemas, so it is not a steady-state per-reply size. The latency numbers are one sample, not a p95 or a load test.

The 7 audit events for one reply were `workflow:claimed`, `workflow:dispatch`, `generate:enter`, `generate:provider-start`, `generate:stream-complete`, `finalize:enter`, and `finalize:completed`.

## Limitations

- The provider is scripted and writes JSONL. No live model call, billing, or remote cancellation semantics were tested.
- The cluster is a single `SingleRunner` process. No multi-runner cluster, network partition, or runner death was tested.
- The stable-owner test hook lets a restarted process reclaim the lease immediately. Production needs a fencing epoch written with every attempt and chunk, or a unique per-process owner plus an outbox dispatcher.
- The provider marker is at-most-once. A crash after the marker commits but before the provider call loses that attempt: no call, interrupted status, explicit retry. The exact window was not measured.
- A lost owner's in-flight provider call is fenced at its next chunk write, not cancelled remotely. The old process may keep producing until the stream is interrupted or the next append is rejected. Remote cancellation was not measured.
- `generate` is one activity. An incomplete activity re-runs its body. The marker prevents a duplicate call but loses uncommitted text. A resumable provider stream or provider idempotency keys would be needed to recover that text without a retry.
- Case C completes on replay only while the same owner holds the lease. A takeover at that point would interrupt the dispatched attempt.
- `cluster_messages`, `cluster_replies`, and `workflow_audit` have no retention policy in this spike.
- The spike did not test database loss during a chunk commit, an expired SSE cursor, or 25/100 ms batching at 1/10/50 streams. Those remain open items from the research plan.
- The HTTP server is a spike copy of `server.ts`. The routes and JSON are the same, but the code is duplicated. No `apps/server` code changed.
- `just verify` covers the application, not the spike. The spike was checked separately with `tsc` and the Effect language service.
- No commit or push was made. The spike sources and this report are untracked in the clone.

## Recommendation

Keep SQL alone for V1. The SQL baseline already meets the 11-check contract, and the durable Workflow variant adds cluster storage, a provider marker, a startup scan, and 13 rows per reply without removing the SQL fences.

If the team adopts Workflow later, use it for the two recoveries it proved here:

- Re-dispatch an accepted but undispatched turn from a durable run message.
- Finalize after the last committed chunk without calling the provider again.

Before that, add a fencing epoch to the lease, use provider idempotency keys or a resumable stream, add retention for cluster messages and audit rows, and test a real multi-runner takeover. Re-run the cost comparison at 1, 10, and 50 streams before choosing it over a narrower SQL outbox worker.

## Reproduce

```sh copy Copy commands
just setup
node spikes/12-turn-ownership/scenario.ts
SPIKE_SERVER=workflow-server.ts node spikes/12-turn-ownership/scenario.ts
SPIKE_SERVER=workflow-server.ts SPIKE_STABLE_OWNER=1 node spikes/12-turn-ownership/scenario.ts
node spikes/12-turn-ownership/workflow-scenario.ts
node spikes/12-turn-ownership/workflow-overhead.ts
./node_modules/.bin/tsc -p spikes/12-turn-ownership/tsconfig.json
./node_modules/.bin/effect-language-service diagnostics --project spikes/12-turn-ownership/tsconfig.json --strict
just verify
```

The original experiment saved these files in `spikes/12-turn-ownership/results/`. The archive contains the runnable source rather than generated logs:

- `baseline-11.json`
- `workflow-11-stable-owner.json`
- `workflow-11-random-owner.json`
- `workflow-crash-6.json`
- `overhead.json`

Source references:

- [Workflow source and scenarios](workflow.patch) apply to the [shared baseline](README.md) under `spikes/12-turn-ownership/`.
- [Research note 19](../../docs/research/19-conversation-foundations.md)
- Installed engine: `apps/server/node_modules/effect/src/cluster/ClusterWorkflowEngine.ts`, `apps/server/node_modules/effect/src/cluster/SingleRunner.ts`, `apps/server/node_modules/effect/src/workflow/WorkflowEngine.ts`, `apps/server/node_modules/effect/src/workflow/Activity.ts`
