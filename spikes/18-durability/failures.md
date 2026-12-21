# One accepted message, several answer attempts: failure injection report

**Verdict.** The archived ownership fixture survives crashes and lease takeover, but the pre-fix baseline fails five injected recovery cases. Five small changes fix them: reject a changed payload under an accepted key, make the final chunk and completion one locked transaction, say explicitly that Stop is local, deliver from a retention snapshot and keep its sequence high-water mark, and retry finalization after a database outage. All 18 checks pass in four consecutive fixed runs, and `just verify` passes.

The fixture is at `spikes/12-turn-ownership/`. It uses a disposable `docker compose` project named `smartex-spike12-<uuid>`, a scripted provider, and no `.env`, live provider, shared database, or application imports. The original 8-file spike at 6131dd5 is preserved at `.amp/in/baseline-spike12/`; the extended but unfixed fixture is at `.amp/in/extended-baseline-spike12/`.

## Commands

```bash copy Run the fixture
just setup

# Original baseline, unchanged at 6131dd5 (11 checks passed).
cp -R .amp/in/baseline-spike12 spikes/12-turn-ownership-original
node spikes/12-turn-ownership-original/scenario.ts
rm -rf spikes/12-turn-ownership-original

# Extended baseline with failure injection, before the fixes (5 failures).
cp -R .amp/in/extended-baseline-spike12 spikes/12-turn-ownership-baseline
node spikes/12-turn-ownership-baseline/scenario.ts
rm -rf spikes/12-turn-ownership-baseline

# Fixed fixture (18 checks passed).
just pnpm exec tsc --noEmit -p spikes/12-turn-ownership/tsconfig.json
just pnpm exec vitest run spikes/12-turn-ownership/transitions.test.ts
node spikes/12-turn-ownership/scenario.ts
just verify
```

The original baseline run is `evidence/original-baseline-observed.json`. The cited extended baseline is `evidence/baseline-extended-observed.json` (`2026-12-21T18:45:52Z`, project `smartex-spike12-e94b1dc0-bd96-410d-91d6-2e94390d1e14`). The cited fixed run is `evidence/fixed-observed.json` (`project smartex-spike12-a39c67f9-f3f2-4257-a3f5-cfccac4b7b13`). Logs are beside them.

## Baseline failures first

The extended baseline ran 18 checks: the original 11 passed, and 5 of the 7 injected cases failed. The two passing injections are positive controls, not fixes.

| # | Case | Injection | Baseline observation | Fixed observation |
| --- | --- | --- | --- | --- |
| 1 | Provider fails after partial | Scripted provider fails after 2 chunks | **Passes:** `failed`, 2 chunks, 1 attempt and 1 start; explicit retry completes with 2 starts | Same |
| 2 | Lost receipt, same key | Accept, drop the response, retry the same payload | **Passes:** `200 reused`, same turn and attempt, 1 start | Same |
| 3 | Lost receipt, changed payload | Retry the same key with different text or conversation | **Fails:** `200 reused`; the changed payload is silently accepted | `409 message_conflict`; stored text stays `lost receipt`; 1 start |
| 4 | Stop before final commit | Stop after chunk 1, then append seq 2 | **Passes:** `stopped`, 1 chunk, late write `turn_not_running` | Same |
| 5 | Final commit before Stop | Commit seq 3 with `final`, then Stop | **Fails:** Stop `stopped:true`; turn `stopped` with all 3 chunks; attempt `stopped` | Stop `stopped:false`, turn `completed`, 3 chunks, attempt `completed`, 1 start |
| 6 | Local Stop vs provider acknowledgement | Stop after delta 1; inspect the response and provider log | **Fails:** no `providerCancelled` field; 2 produced, 1 committed | `providerCancelled:false`; 2 produced, 1 committed; no `cancelled` or `provider_ack` events |
| 7 | Cursor expiry | Move chunks 1-2 into a snapshot, reconnect from cursor 1 | **Fails:** no snapshot event; turn `failed` with empty text; the snapshot row exists and no chunks remain | Snapshot through 2 (chunks 1-2), delta 3, `completed` with the full text; cursors 2 and 3 send no snapshot |
| 8 | Database interruption | Stop only this project's `db` during a chunk write, then start it | **Fails:** after restore the turn is still `running`, the attempt is `started`, 1 chunk, 1 start | `failed` with 1 chunk, attempt `failed`, 1 start; explicit retry `completed` with 2 attempts and 2 starts |

### The five baseline failures in their own numbers

- **Changed payload.** `changedPayloadStatus: 200` and `changedConversationStatus: 200`; `messageText: "lost receipt"`; `starts: 1`, `attempts: 1`. The key was reused, but the changed input was not rejected.
- **Final commit before Stop.** `stopStatus: "stopped"`, `stopped: true`, `status: "stopped"`, `text` the full three chunks, `chunks: 3`, `attempt: "stopped"`, `starts: 1`. The server acknowledged a stop after the whole answer had committed.
- **Local Stop.** `providerCancelled: null`, `produced: 2`, `committed: 1`, `cancelledEvents: 0`, `acknowledgedEvents: 0`. The response did not distinguish a local interrupt from a provider cancellation.
- **Cursor expiry.** `snapshot: null`, `deltaSeqs: []`, `statusEvent: "failed"`, `statusText: ""`, `snapshotRow` containing chunks 1-2, `chunksAfterExpiry: 0`, `retainedChunkSeqs: []`. Delivery ignored the snapshot, and the deleted chunks also broke the in-flight append's sequence check, so the turn failed and the visible text disappeared.
- **Database interruption.** After a 1829 ms outage, `statusAfterRestore: "running"`, `textAfterRestore` the first chunk, `chunksAfterRestore: 1`, `attemptsAfterRestore: ["started"]`, `starts: 1`. The worker fiber was gone, so nothing ever closed the attempt.

## What each fix changes

1. **A submission key is bound to its payload.** `Db.acceptMessage` reads the stored message after the idempotent insert and returns `conflict` when `conversation_id` or `text` differs. The HTTP layer returns `409 message_conflict`. A retry of the same payload still returns the original turn and attempt with `reused: true`.

2. **The final chunk and completion commit together.** `Db.appendChunk` locks the turn row with `SELECT ... FOR UPDATE` and, when the provider marks the last chunk `final`, closes the attempt and completes the turn in the same transaction. `Db.finishAttempt` returns `closed`, `not_started`, or `not_owner` and locks the turn before the attempt, matching `stopTurn` and `appendChunk`. Stop therefore either wins before the final commit (the append sees `stopped`) or loses after it (Stop sees `completed` and returns `stopped:false`).

3. **Stop is explicitly local.** The Stop response includes `providerCancelled: false`. The fixture never invents a remote cancellation acknowledgement.

4. **Delivery reads the retention snapshot.** `Db.turnText` and history prepend the snapshot text, `Ownership.read` returns a snapshot when the requested cursor is older than `through_seq`, and SSE sends one `snapshot` event before the retained deltas. The server advances its position to the snapshot boundary so the snapshot is not resent on every poll. `Db.maxSeq` and the append sequence check use the snapshot's `through_seq` as the high-water mark, so compaction does not turn the next chunk into a gap.

5. **Finalization survives a database outage.** `Ownership.finalizeFailure` retries `Db.finishAttempt` every 250 ms for up to 80 attempts, including when the lease is temporarily lost. A chunk write that fails because the database disappeared ends `failed` with the committed partial text instead of leaving the turn `running` forever.

The minimal product diff is `prototype.patch` (285 lines, five files). The complete fixture from the original 8 files is `fixture.patch` (1987 lines, including the harness and the injection hooks). Both apply with `patch -p1` from the clone root.

## SQL, visible text, starts, and statuses

The fixed run's `evidence/fixed-observed.json` contains the exact rows behind this table. `starts` counts `start` events in each process's provider JSONL, independently of the database's `attempts` table.

| Case | SQL after recovery | Visible SSE text | Provider starts | Terminal status |
| --- | --- | --- | --- | --- |
| Provider fails after partial | 1 message, 1 turn, 1 failed attempt, 2 chunks; after retry 2 attempts and 5 chunks | Deltas 1, 2; status `failed` with `attempt 1 chunk 1. attempt 1 chunk 2. `; retry status `completed` with the partial plus attempt 2 | 1 before retry, 2 after | `failed` then `completed` |
| Lost receipt, changed payload | 1 message with the original text, 1 turn, 1 attempt | No new stream; the changed request is `409` | 1 | Original turn unchanged |
| Stop before final commit | 1 chunk, attempt `stopped`, turn `stopped` | Delta 1; status `stopped` with chunk 1; late append `turn_not_running` | 1 | `stopped` |
| Final commit before Stop | 3 chunks, attempt `completed`, turn `completed` | Replay deltas 1, 2, 3; status `completed` with all three chunks | 1 | `completed`; Stop returned `stopped:false` |
| Local Stop | 1 chunk, attempt `stopped` | Delta 1; status `stopped` with chunk 1 | 1 (2 produced, 1 committed) | `stopped`; `providerCancelled:false` |
| Cursor expiry | Snapshot through 2 (chunks 1-2), 1 retained chunk (seq 3), `snapshotThrough: 2` | Snapshot text chunks 1-2; delta 3; status `completed` with the full text; cursors 2 and 3 send no snapshot | 1 | `completed` |
| Database interruption | 1 chunk, attempt `failed`; after retry 2 attempts and 4 chunks | Status `failed` with chunk 1; retry status `completed` with chunk 1 plus attempt 2 | 1 before retry, 2 after | `failed` then `completed` |

## Negative controls

- **Normal completion** still produces 3 deltas, 3 committed chunks, 1 start, and `completed`.
- **Delivery retry is not inference.** A concurrent double submit with one `messageId` produced one turn, one attempt, and one provider start.
- **Stop before the final commit** still wins: 1 chunk, `stopped`, and a late write returns `turn_not_running`.
- **Same-key lost receipt** still reuses the turn and attempt with one start; only a changed payload is refused.
- **Retained cursors** do not get a snapshot. After compaction through 2, cursor 2 gets delta 3 and no snapshot; cursor 3 gets no snapshot and the completed status text.
- **Provider failure is not retried silently.** 600 ms after the failure the turn was still `failed` with one attempt and one start; only the explicit retry opened attempt 2.
- **Crash and takeover** still leave `interrupted`, start no new inference, and fence the old owner.

## Local interrupt is not provider acknowledgement

The scripted provider logs `start`, `produced`, and `failed` events in the worker process. In the local Stop run it produced 2 chunks and committed 1; the stop response said `providerCancelled: false`; the log contained no `cancelled` or `provider_ack` event. `producedAfterStop` was 0 in this run because the scripted provider shares the worker fiber, so the local interrupt also stops production. That is the honest limit of this fixture: it proves the server does not claim remote cancellation, but it cannot prove what a real provider does after the local fiber is interrupted. A live adapter must measure whether generation and billing continue.

## Gaps and limits

- **The provider is scripted and in-process.** It has no remote cancellation channel, no billing, and no network. The `final` flag is a fixture contract: a real adapter must know the last delta through an explicit end-of-stream signal or a one-delta lookahead. Buffering the last delta adds one chunk of latency.
- **Compaction is a debug endpoint.** Production needs a retention policy, snapshot versioning, and a cursor contract. The fixture treats a cursor at the snapshot boundary as retained and sends a snapshot only for an older cursor. A client that lost its local text while keeping a boundary cursor would not get a snapshot; a new tab should start from cursor 0.
- **The database outage is a stop/start, not a mid-commit reset.** The observed error is `ECONNREFUSED`; PostgreSQL's transaction atomicity still protects the last committed chunk. The test uses one owner and a fixed free host port so the database returns on the same address; it does not test a takeover during the outage. The finalization retry is bounded at 20 seconds; a longer outage or a process death still needs reconciliation on lease acquisition.
- **The lock order is now turn then attempt.** `finishAttempt`, `stopTurn`, and `appendChunk` agree on that order. A deadlock was possible before this change when Stop and failure finalization ran together.
- **The harness adds a fixed free host port.** Compose assigns a new random host port on stop/start, which would make the server reconnect to a dead address. The per-run override is a test detail; production uses service discovery.
- **No auth, tenant scoping, usage accounting, delivery queue, or live provider.** The fixture remains a single-owner PostgreSQL harness with a lease, as in the archived experiment.
- **`failAfter` and `final` are test-only fields.** They should not enter the production message contract.

## Recommendation

Adopt the five changes: bind the submission key to its payload, finalize the turn with the final chunk under the turn row lock, return an explicit local-only Stop result, deliver from a snapshot with a high-water mark, and retry finalization after a database outage. Keep PostgreSQL as the source of truth and never resume generation silently; retry remains a new attempt opened by an explicit request.

Before production, verify the final-chunk signal and remote cancellation with the real provider, define the retention and cursor contract, and run the database outage with a takeover and a second owner. Measure the cost of a one-delta lookahead against the benefit of atomic completion. The scripted fixture cannot settle provider billing or cancellation semantics.

## Evidence and cleanup

- `evidence/original-baseline-observed.json`: unchanged 6131dd5 run, 11 checks passed.
- `evidence/baseline-extended-observed.json`: pre-fix run, 5 of 18 failed.
- `evidence/fixed-observed.json`: fixed run, 18 passed.
- `evidence/baseline-extended.log`, `evidence/fixed-extended.log`, `evidence/just-verify.log`: console output.
- `prototype.patch`: the five-file minimal product fix.
- `fixture.patch`: the complete fixture from the original 8 files.

Every run creates `smartex-spike12-<uuid>`, uses a fixed free host port for that run, and removes its own database with `down -v` in `finally`. The database case stops and starts only that project's `db` service. After the final runs, no `w3b3` compose project and no `w3b3/spikes/12-turn-ownership/server.ts` child remained. Other worktrees' `smartex-spike12-*` projects were left untouched.
