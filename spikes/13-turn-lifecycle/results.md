# Turn ownership: one server, one attempt, no silent retry

**Verdict.** Effect 4 fibers plus a leased PostgreSQL fence make the message, turn and attempt identities explicit, and the crash test behaved as intended: after SIGKILL following the first committed partial, history showed exactly that partial as `interrupted`, the restarted process started no inference, and only an explicit retry opened attempt 2. Recommend keeping this model, committing each chunk, fencing every write with the lease, and never resuming generation automatically.

The spike is at `spikes/12-turn-ownership/` and is outside application imports and workspace checks, as `AGENTS.md` requires. It used a disposable `docker compose` project with a random host port and no `.env`, live provider, or shared database. `observed.json` in this directory is the run quoted below.

## The identities and the two lifetimes

| Identity    | Created by                      | Reused when                                          | Counts as inference        |
| ----------- | ------------------------------- | ---------------------------------------------------- | -------------------------- |
| `messageId` | client submission key           | a delivery retry or double submit sends the same key | no                         |
| `turnId`    | server, on accept or regenerate | retry continues the same turn                        | no                         |
| `attemptId` | server, on each inference start | never                                                | yes, one row in `attempts` |

| Concern                | Lifetime                                                           | Ends on                                        | Crash effect                                                                 |
| ---------------------- | ------------------------------------------------------------------ | ---------------------------------------------- | ---------------------------------------------------------------------------- |
| Message delivery       | client retry until the server answers                              | an idempotent accept returns the existing turn | none; same turn and attempt                                                  |
| Generation             | an Effect fiber forked into the service scope, fenced by the lease | completed, stopped, failed, or takeover        | uncommitted provider chunks are lost; the attempt is closed as `interrupted` |
| Delivery to the reader | one SSE subscriber, cursor over committed chunks                   | disconnect, or a terminal status               | only the subscriber ends; generation continues and commits                   |

The current application server has neither split: it appends to a local `answer` string and saves after the stream ends (`apps/server/src/index.ts`), so a crash leaves nothing and a disconnect has no handle. This spike adds the identities the V1 recovery rows need.

## Allowed transitions

A turn starts `running`. Only retry reopens a turn, and it always opens a new attempt. Regeneration is not a turn transition: it creates a new turn for the same message.

| From        | Event                                 | To                  | Guard                                                             |
| ----------- | ------------------------------------- | ------------------- | ----------------------------------------------------------------- |
| none        | accept with a new `messageId`         | running             | lease held; message, turn and attempt inserted in one transaction |
| running     | attempt reaches its last chunk        | completed           | attempt is `started`; lease held                                  |
| running     | explicit Stop                         | stopped             | lease held, turn owner matches; generation fiber interrupted      |
| running     | provider defect                       | failed              | attempt is `started`                                              |
| running     | another owner takes the expired lease | interrupted         | reconciler retires the old owner's running turns                  |
| stopped     | explicit retry                        | running             | lease held; new attempt; committed text retained                  |
| failed      | explicit retry                        | running             | same                                                              |
| interrupted | explicit retry                        | running             | same                                                              |
| completed   | regenerate                            | a new turn, running | new turn records `supersedes`; old turn stays `completed`         |
| completed   | retry                                 | rejected `409`      | regeneration is the only way forward                              |
| running     | retry or regenerate                   | rejected `409`      | the current attempt must end first                                |
| terminal    | any late attempt or chunk write       | rejected            | attempt is no longer `started`                                    |

| Attempt                                 | Allowed next                            |
| --------------------------------------- | --------------------------------------- |
| started                                 | completed, stopped, failed, interrupted |
| completed, stopped, failed, interrupted | none; a retry creates a new attempt     |

Chunk commits are guarded by five checks in one transaction: lease owner, turn owner, turn `running`, attempt `started`, and `seq = max(seq) + 1`. A duplicate sequence with identical text is `duplicate`; the same sequence with different text is `conflict`; a gap is `out_of_order`; a write after Stop is `turn_not_running`; a write after takeover is `owner_mismatch`.

## Commands

```bash copy Run the spike
just setup
just pnpm exec tsc -p spikes/12-turn-ownership/tsconfig.json
just pnpm exec vitest run spikes/12-turn-ownership/transitions.test.ts
node spikes/12-turn-ownership/scenario.ts
just verify
```

`scenario.ts` starts `smartex-spike12-<uuid>` from `infra/compose.yaml`, reads its random host port, runs the scenarios against real child `node server.ts` processes, and removes the database with `down -v`. Logs and per-process provider JSONL files stay under `.test-results/<project>/`; `observed.json` is rewritten on every run.

## Observed history and counts

Run at `2026-12-21T18:21:56Z`. All 10 checks passed. The exact committed texts were `attempt 1 chunk 1. ` for the partial and `attempt 1 chunk 1. attempt 2 chunk 1. attempt 2 chunk 2. attempt 2 chunk 3.` after retry.

| Scenario                         | What history shows                                                                                 | Inference starts                       |
| -------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Normal completion                | `completed`, 3 chunks, 3 deltas                                                                    | 1                                      |
| Reader disconnects after 1 delta | `completed`, 3 chunks; delivery stopped, generation did not                                        | 1                                      |
| Explicit Stop after 1 delta      | `stopped`, 1 chunk; 2 chunks produced, 1 discarded; late write `turn_not_running`                  | 1                                      |
| Duplicate / conflict / gap       | history unchanged at 1 chunk; `duplicate`, `conflict`, `out_of_order`                              | 1                                      |
| Double submit of one `messageId` | same turn and attempt; one `reused` response                                                       | 1                                      |
| SIGKILL after first partial      | `interrupted`, 1 chunk, attempt `interrupted`; restart started no inference                        | 1 before retry, 2 after explicit retry |
| Regenerate a completed turn      | 2 turns for the message, new turn `supersedes` the old, both `completed`; retry on completed `409` | 2                                      |
| Standby server while one owns    | standby accept `409`; after takeover the turn is `interrupted`, old owner is fenced                | 1 before retry, 2 after                |

Crash details: `SIGKILL`, 2 chunks produced, 1 committed, 1 lost. The lost chunk was produced 7 ms before the kill; the measured commit latency for the first chunk was 502 ms, which is the upper bound of this policy's loss window. The restarted process came up as a standby 326 ms after the kill and took over at 1289 ms. The dead process had 1 attempt row and 1 provider `start`; the restarted process had 0 attempt rows and 0 `start` events until the explicit retry, then 1 of each. The global stats counter was 6 because earlier scenarios share the database; the per-turn count is the asserted one.

Multi-owner details: the standby's first accept returned `409`. The old owner still reported `owner: true` when its lease was paused and expired; the standby took over 292 ms later. Takeover recorded one `owner_mismatch` guard for the old owner's next chunk, the old owner's health then reported `owner: false`, its next accept returned `409`, and the new owner completed attempt 2.

## Negative controls

- **Delivery retry is not inference.** A concurrent double submit with one `messageId` produced one turn, one attempt, and one provider start; an explicit retry produced a second attempt.
- **No silent retry.** 900 ms after restart the turn was still `interrupted` with one attempt, and the restarted provider log had zero starts. Only the retry endpoint changed that.
- **Late writes after Stop are fenced.** A debug append after Stop returned `turn_not_running`; after another 700 ms the text and chunk count were unchanged.
- **Duplicates and reordering cannot rewrite history.** Identical duplicate ignored, same-sequence conflict rejected, gap rejected; committed text stayed `attempt 1 chunk 1. `.
- **Disconnect is not Stop.** The disconnected turn completed with all three chunks; the stopped turn kept one and ended `stopped`.
- **Crash is not Stop.** Crash leaves `interrupted` and waits for lease expiry; Stop ends immediately as `stopped` and interrupts the fiber.
- **Invalid transitions are refused.** Retry on `completed` returned `409`; a standby or fenced owner cannot accept; a takeover fences the old owner's writes.

## The uncommitted loss window

The commit policy is one transaction per chunk, and delivery reads only committed rows. A chunk exists in the provider log as soon as it is produced, but becomes history only after its insert commits. In the crash run, chunk 2 was produced and then lost because the process died during its 500 ms sleep. The observed loss was one chunk, 7 ms after production; the worst case under this policy is one chunk delay, measured at 502 ms. A batching policy would multiply the window by the batch size; committing per token would shrink it at the cost of more transactions.

The attempt row commits at start, so history still shows that an attempt existed and was interrupted even when its text never landed. That is the honest record: partial text plus an explicit interrupted attempt, never a completed-looking short answer.

## Recovery limits with multiple owners

The lease row is the fence, not the fiber's belief. Every write checks the lease and the turn owner in the same transaction, so a paused or stale owner cannot commit even while it still believes it owns the turn. In the test the old owner's health stayed true until its next chunk was rejected, then reported false.

The limits are real:

- Takeover waits for the lease TTL (1.2 s here, renewed every 300 ms). Shorter TTLs narrow the outage and widen the chance of two live owners during a pause; longer TTLs do the opposite.
- A new owner can retire committed state, but cannot recover chunks that were only in the dead process's memory, and cannot resume a provider stream that was cut mid-flight.
- The scripted provider has no remote cancellation check. Whether a provider keeps generating and billing after the local fiber is interrupted remains unverified.
- Reconciliation retires every running turn owned by another owner. It deliberately does not retry them; that decision belongs to the reader.
- This is a single-server design with a lease for safe handover, not multi-instance fan-out: no durable delivery queue, no per-tenant scoping, no auth, and no usage accounting.

## Recommendation

Adopt the message/turn/attempt split and the submission key. Commit each chunk and let delivery read only committed history. Fence every write with a lease and turn owner. Make retry explicit and refuse it on completed turns; make regeneration create a new turn. Show `interrupted` with the partial text and the attempt count rather than auto-resuming.

Before production, verify provider cancellation and stream resumption with a live adapter, tune the commit cadence against usage cost, and decide the lease TTL against the acceptable takeover outage. Keep the delivery stream read-only over committed state so a reader can reconnect by turn id and cursor without another inference.

## Source references

- `docs/strategy/03-v1-scope.md`: slices 02 and 03, the recovery table row "The service dies after a partial answer", and default 1, explicit retry.
- `docs/research/17-observability.md`: a generation run ID is separate from the submission key; a clean early stream can still look like success.
- `docs/research/18-effect-frontend.md`: reconnect needs a server-owned turn; the earlier fixture kept active work in memory and left restart recovery open.
- `docs/research/04-conversation-lifecycle.md`: identity comes from the id, not from a guess about the list; the same rule applies to turns and attempts.
- `apps/server/src/index.ts`: the current request-owned stream and save-after-completion behavior.
- `packages/database/src/index.ts`: the `PgClient` and `Migrator` pattern this spike follows.
- `packages/ai/src/index.ts`: the scripted 250 ms chunk cadence reused here.
- `spikes/11-effect-frontend/results.md`: producer outlives subscription, explicit Stop, restart recovery still open.
- `apps/server/node_modules/effect/AGENTS.md`, `Scope.forkIn`, `Stream.fromEffectSchedule`, `SqlClient.withTransaction`: the Effect 4 primitives used for the fiber scope, delivery polling and fenced transactions.
- Spike source: `spikes/12-turn-ownership/{domain,database,ownership,provider,server,scenario}.ts`, `transitions.test.ts`, `observed.json`.

## Gaps

- Scripted provider only. Remote cancellation, provider-side billing after interruption, stream resumption, and live timeouts are unverified.
- One process plus a lease. Clock skew, database failover, network partitions and a real multi-instance deployment are untested.
- Delivery polls the database every 50 ms. No multi-subscriber fan-out, backpressure, keepalive policy, or durable cursor.
- No fault injection inside the commit transaction; the loss argument relies on PostgreSQL transaction atomicity, not on a killed commit.
- No auth, tenant scope, attachments, usage accounting, or UI. The spike imports `packages/database` by relative path because `spikes/` is outside the workspace packages; production should use the `@smartex/database` export.
- `just verify` covers the application, not this spike. The focused typecheck, transition test and scenario above are the spike's checks.
