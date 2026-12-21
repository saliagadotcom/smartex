# Effect Cluster against the SQL lease for one chat turn

**Recommendation: keep SQL as the authority. Use Effect Cluster only when several
servers must share turns, and then add a per-turn fencing epoch. The cluster
routes, shards, persists the receipt and deduplicates the mailbox. It does not
stop a resumed old owner from writing, and it does not recover interrupted
turns. Those two things are application work in both designs.**

The installed Effect 4.2.1 cluster is real and can run two local runners against
one PostgreSQL database. Under the same contract as `spikes/12-turn-ownership/scenario.ts`
it produced one receipt, one provider start per attempt and one terminal state.
A control that trusts cluster routing alone ended with the old owner overwriting
the peer's `interrupted` state and appending text after completion.

## What ran

All commands ran in this checkout with `just setup` already done. Each run used a
new Docker Compose project, so no run touched the shared `just dev` database. The
baseline file is the untracked `spikes/12-turn-ownership` source from commit
`6131dd5`, run without edits.

```bash copy Copy commands
# 1. Baseline, unchanged
node spikes/12-turn-ownership/scenario.ts

# 2. Cluster, application fence (fencing epoch per turn)
node spikes/12-turn-ownership/cluster/scenario.ts --mode application

# 3. Cluster control, no write fencing
node spikes/12-turn-ownership/cluster/scenario.ts --mode none

# 4. Transport and shard-takeover probe only
node spikes/12-turn-ownership/cluster/probe-driver.ts

# Focused checks
node_modules/.bin/tsc -p spikes/12-turn-ownership --noEmit
node_modules/.bin/vitest run spikes/12-turn-ownership/transitions.test.ts
just verify
```

`just verify` passed: format, lint, typecheck, Effect diagnostics, dependency
rules, 3 unit tests, 1 integration test and 2 e2e tests.

## Outcomes

| Contract point | SQL lease, one server | Cluster, application fence | Cluster control, no fence |
| --- | --- | --- | --- |
| Receipt survives a lost response | one message, one turn, one attempt | duplicate `Accept` through two nodes returned the same turn and attempt, 1 provider start | same |
| Provider starts per attempt | 1, then 2 after explicit retry | 1, then 2 after explicit retry | 1 |
| Stop at the first chunk | partial kept, late write `turn_not_running`, 1 produced chunk discarded | partial kept, late write `turn_not_running` | partial kept, late write **committed** |
| Frozen owner past takeover | lease forced expired; old owner fenced with `owner_mismatch`; takeover 284 ms | peer owned the shard after 2700 ms; recovery 14 ms; stale append `owner_mismatch`; stale terminal write rejected | peer owned the shard after 2661 ms; stale append **committed**; stale terminal write **accepted** |
| One terminal state | interrupted, then explicit retry completes | interrupted at epoch 2; one attempt; retry at epoch 3 completes with prefix plus attempt 2 | final status **completed** after the peer had marked it interrupted; text ends with `stale from old owner` |
| Crash durability | killed process left 2 of 3 chunks committed; restart marked interrupted; no new start until retry | killed owner left 1 of 2 produced chunks committed; third runner marked interrupted; no new start until retry | not run |

The baseline printed 11 checks. The fenced cluster run printed 9 checks and the
control printed 6 observations. Evidence, including each process's provider log
and `observed.json`, is in `spikes/12-turn-ownership/cluster/evidence/`.

## What the cluster guarantees, and what it does not

Observed guarantees:

- One mailbox per entity. Two nodes accepting the same submission key serialized
  into one turn and one attempt, because the turn id is derived from the key.
- Shard ownership with real PostgreSQL advisory locks. A frozen runner's lock
  session is ended by `idle_session_timeout` (set to `shardLockExpiration`), and
  the peer acquires the shard.
- `Accept` and `Stop` are annotated as persisted, which is the cluster's mechanism
  for handing a lost runner's request to the next owner. Redelivery is at least
  once, so handlers must be idempotent. This run observed the idempotent handler
  through the duplicate-receipt check; it did not force a redelivery of an
  unprocessed persisted message.
- Client routing. A request sent to either node reaches the shard owner, and
  after takeover the peer serves the same turn.
- The old owner reacquired the shard after resume in one run. Ownership can move
  back, so the fencing epoch, not the runner identity, is what protects a turn.

Not guaranteed:

- A process that no longer owns the shard cannot write. The control committed a
  late chunk and a late terminal write, ending in `completed` after recovery had
  set `interrupted`.
- Recovery of a running turn. Marking another owner's running turns interrupted
  and bumping their epoch is application code (`Store.recoverTurn`).
- Stopping in-flight provider work on shard loss. The public entity API gives a
  handler a request scope, and the entity activation scope is internal
  (`effect/cluster/internal/*` is not exported), so generation here is forked
  detached. `Stop` interrupts it through the app's fiber handle; a shard handoff
  does not. A provider that ignores cancellation would keep writing, which is
  why the write fence matters.

## Failover and overhead

| Measurement | Result |
| --- | --- |
| Runner ready (spawn to first `READY`) | 367 to 414 ms across runs |
| Freeze to peer owns the shard, 2 s lock expiration | 1637 to 2700 ms across runs; 2700 ms in the final fenced run |
| Recovery after takeover (`Recover` RPC) | 6 to 22 ms; 14 ms in the final fenced run |
| Cluster `Accept` round trip, p50 of 5 | 21 to 36 ms across runs; 36 ms in the final fenced run |
| Same acceptance as local SQL, p50 of 5 | 7 to 8 ms across runs; 8 ms in the final fenced run |
| First chunk produced to committed | about 900 ms, dominated by the scripted chunk delay |
| Application writes per reply (from the code) | 1 acceptance transaction, 1 transaction per chunk with 5 statements, 1 terminal transaction; the cluster adds its own mailbox transaction per persisted request |

The failover time is lock release plus health detection plus assignment refresh
plus lock acquisition. The default health checker is much slower: `RunnerHealth.layerPing`
allows 10 s per ping and retries 5 times, so a frozen peer can look healthy for
about a minute. The fixture replaces it with a 300 ms ping budget so the
measurement reflects shard takeover rather than the health timeout. The default
`shardLockExpiration` is 35 s, not 2 s.

## Dependencies and limits

Runtime: Node 26.10.0, Effect 4.2.1, `@effect/sql-pg` 4.2.1, PostgreSQL
18.6-alpine3.24. Cluster modules come from `effect/cluster`; no `@effect/cluster`
package is installed. `@effect/platform-node` is not a dependency, so
`cluster/transport.ts` serves `HttpRunner.toHttpEffect` through `node:http` and
dials it with `FetchHttpClient` plus `RpcSerialization.layerNdjson`. A production
deployment would use `NodeClusterSocket` or `HttpRunner.layerHttp` with a platform
`HttpServer` instead of this bridge.

Limits of the evidence:

- Two or three local child processes on one machine. `SIGSTOP`/`SIGCONT` stands in
  for a frozen runner; there was no real network partition, multi-host clock skew
  or process scheduler pause.
- The provider is scripted. Provider starts are counted from each process's JSONL
  log. No claim about billing or real cancellation.
- One shard group with two shards; cluster and application tables share one
  database.
- Entity state is a fiber reference only. All truth is in PostgreSQL, and only an
  explicit retry opens a second attempt.
- A handler defect, such as a missing table, restarts the entity and replays the
  persisted request. The client waits without a failure reply. Set
  `disableFatalDefects` or fail handlers with a typed error.
- No full integration was blocked. The narrower real probe
  (`cluster/probe-driver.ts`) is what established that the transport, SQL runner
  storage and shard takeover work before the application contract was layered on.

## Files

- `spikes/12-turn-ownership/scenario.ts`: baseline, unchanged.
- `spikes/12-turn-ownership/cluster/store.ts`: application tables, acceptance,
  append and terminal writes, recovery, per-turn fencing epoch.
- `spikes/12-turn-ownership/cluster/entity.ts`: the `Turn` entity and generation.
- `spikes/12-turn-ownership/cluster/node.ts`: one runner plus the JSON API.
- `spikes/12-turn-ownership/cluster/live.ts`: cluster storage, sharding and
  transport layers.
- `spikes/12-turn-ownership/cluster/transport.ts`: node HTTP bridge for runner RPCs.
- `spikes/12-turn-ownership/cluster/protocol.ts`: RPC payloads and results.
- `spikes/12-turn-ownership/cluster/scenario.ts`: the comparison driver.
- `spikes/12-turn-ownership/cluster/probe.ts`, `probe-driver.ts`: transport and
  takeover probe.
- `spikes/12-turn-ownership/cluster/evidence/`: logs and observations from the
  runs reported above.
