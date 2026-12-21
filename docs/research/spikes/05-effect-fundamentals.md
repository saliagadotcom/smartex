# Spike 05: Effect SQL, Cluster and Workflow fundamentals

**Effect 4.2.1 Cluster and Workflow both finish work that a process kill interrupted, and neither is exactly-once.** In the same six-book reading-list import, a `SIGKILL` after the fourth book started left three books on disk in every arm. A new process finished all six through a persisted Cluster entity with no new send, and through a Workflow once its durable rating was signalled. The plain-SQL control stayed at three books, and the same Cluster entity without `Persisted` stored no messages and recovered nothing. Cluster redelivered the interrupted book, so its handler ran twice; Workflow re-ran only the interrupted activity. Both leave message rows behind, and the Workflow arm still needs Cluster's SQL mailbox in a single process.

Ran on 2026-12-21 on macOS 27.2.1 (26B131), arm64, Node 26.10.0, with `effect@4.2.1` and `@effect/sql-sqlite-node@4.2.1`, both published 2026-12-06. Every database is a disposable SQLite file under the spike directory. No model, network service, Postgres server, browser or ARTEX code was used. This supplies the restart evidence that [the Effect research brief](../08-effect-ecosystem.md#reconnect-after-a-server-restart-only-what-was-written-survives) listed as untested, for a benign application rather than a chat turn.

## The experiment

The application is a personal reading list with six fixed books. One shared step shelves a book: it inserts an attempt row, emits an event, waits 300 ms, then inserts the book with `INSERT OR IGNORE`. The attempt row and the book row are separate on purpose, so a kill between them leaves a record that the step started and did not finish. The six books, the step and the kill point are identical in every arm.

The driver starts each arm in a child process, reads its JSON events, and sends `SIGKILL` when the fourth book's attempt event appears. A second process then runs against the same SQLite file. The driver reads the result with `node:sqlite` directly, not through the code under test. Each arm also gets a third, no-op boot to check that nothing replays forever. The code is in [the spike directory](../../../spikes/05-effect-fundamentals/README.md); the raw snapshots are in [evidence.json](../../../spikes/05-effect-fundamentals/results/evidence.json).

| Arm | Implementation | What owns the work |
| --- | --- | --- |
| `control` | Plain Effect SQL in one fiber, plus a startup sweep | The process |
| `cluster` | One Cluster entity, `ClusterSchema.Persisted` on its RPC | The SQL mailbox |
| `cluster-ephemeral` | The same entity without `Persisted` | The process |
| `workflow` | One Workflow, six activities, one durable rating wait | The cluster workflow engine |

## What survived the kill

All four arms had three books and four attempt rows after the kill, because the fourth attempt row commits before its 300 ms wait. What differs is what the next process could do.

| Arm | After `SIGKILL` | Stored messages | After a new process | Attempts per book |
| --- | --- | --- | --- | --- |
| `control` | 3 books, 4 attempts, import `running`, done 3/6 | n/a | 3 books; the sweep marks the import `interrupted` | b01-b04 ×1 |
| `cluster` | 3 books, 4 attempts | 6, of which 3 unanswered | 6 books, all messages answered | b04 ×2, others ×1 |
| `cluster-ephemeral` | 3 books, 4 attempts | 0 | 3 books, nothing resumes | b01-b04 ×1 |
| `workflow` | 3 books, 4 attempts | 5, of which 2 unanswered | 6 books, every book rated 4 | b04 ×2, others ×1 |

The control's sweep is the one-line fix from the earlier brief: `UPDATE reading_import SET status = 'interrupted', reason = 'server_restart' WHERE status = 'running'`. It ran in about 15 ms. It makes the record honest and does not continue the import.

## Cluster: persistence is an annotation, not a default

**The persisted entity stored all six requests before the first one finished, and the new process needed no application call to drain the rest.** The client sent every book with `{ discard: true }`, so the mailbox held six requests while the handler worked on book one. After the kill, `cluster_messages` held six rows and three had no reply: the interrupted book four, plus books five and six. On boot, the same entity began book four about 35 ms into the new process, then five and six, and reported six books at about 1.03 s. That second includes the spike's configured one-second `shardLockExpiration`, which the new process must wait out before it can claim the dead process's shard. The number is configuration, not a fixed Effect constant.

**Redelivery is at least once.** Book four's handler ran twice: once before the kill, once after. Book four has two attempt rows and every other book has one. The reading list still has six rows only because the insert ignores duplicates. A handler with a plain `INSERT` would fail its second delivery on the primary key; that failure mode was not run.

**The annotation is the whole difference.** `cluster-ephemeral` is the same entity, handler, fixture and kill point with `Persisted` set to `false`. It stored zero messages, and a new process left the list at three books. The earlier brief's statement that `Persisted` defaults to `false` is therefore not a formality: without it there is no queue to recover.

**Finished messages are kept.** After recovery the same six rows remain, all answered. No retention job ran, and none was configured. A real deployment needs `MessageRetention` or its own cleanup, or the mailbox grows with every import.

## Workflow: replay skips completed activities and re-runs the interrupted one

**The workflow replayed from its durable execution, kept books one to three at one attempt each, and re-ran only book four.** After the kill, `cluster_messages` held five rows and two were unanswered. The new process recomputed the same execution id from the same idempotency key (`reading-2026-12`), re-attached with `execute(..., { discard: true })`, and book four's activity ran again. Books five and six followed, then the rating activity ran once. The list ended with six books, every rating 4, nine messages and no unanswered rows. Completion took about 1.14 s of process time.

**A fresh `poll` is not a liveness check.** The first poll in the new process returned `absent`, before the execution had been re-attached. The replay events began immediately after `execute` re-attached. The spike does not isolate whether the engine also woke the execution on boot; it only shows that `poll` alone did not load it.

**The durable deferred is the wait.** The workflow suspends on `DurableDeferred.await(Rating)` after book six. The new process built the token from the execution id and succeeded it with 4, and the workflow completed with a rating activity. No approval UI or external signal existed; the same process that re-attached also released the rating. A real approval would come from another request, which this spike did not model.

**Workflow durability still costs a cluster mailbox.** The workflow arm wrote five messages before the kill and nine by completion for a six-book plan. `ClusterWorkflowEngine.layer` requires `Sharding` and `MessageStorage`, and `SingleRunner.layer` supplies both over SQL. A single-process Workflow is not a lighter alternative to Cluster; it is Cluster plus a workflow engine.

The no-op boot confirmed the terminal state: `poll` returned `complete`, and the attempt count stayed at seven. Nothing replayed on a third start.

## Package compatibility: one version line, and 0.x still conflicts

The installed set is small and resolves to one `effect` copy. `npm ls --depth=0` shows `effect@4.2.1` and `@effect/sql-sqlite-node@4.2.1`; the lockfile contains no other `effect` version and no `@effect/*` 0.x package.

| Package | Version | Peer requirement | Role |
| --- | --- | --- | --- |
| `effect` | 4.2.1 | none | Provides `effect/sql`, `effect/cluster`, `effect/workflow`, `effect/rpc` |
| `@effect/sql-sqlite-node` | 4.2.1 | `effect ^4.2.1` | SQLite over `node:sqlite`, no native build |
| `tsx` | 4.21.0 | none | TypeScript runner, dev only |
| `typescript` | 5.9.3 | none | Type check, dev only |
| `@types/node` | 24.10.1 | none | Dev only |

The 0.x packages still publish `latest` tags that peer on Effect 3. On 2026-12-21, `@effect/sql@0.52.1`, `@effect/cluster@0.60.2`, `@effect/workflow@0.19.1` and `@effect/platform@0.97.2` all require `effect ^3.22.x`. Installing the SQL package next to 4.2.1 fails before any code runs:

```text
npm error code ERESOLVE
npm error Found: effect@4.2.1
npm error peer effect@"^3.22.2" from @effect/platform@0.97.2
npm error   peer @effect/platform@"^0.97.1" from @effect/sql@0.52.1
```

The registry `latest` tags have moved since the earlier brief was written: it recorded `@effect/sql@0.52.2`, `@effect/cluster@0.60.5` and `@effect/platform@0.97.4`. The versions differ, the conflict does not. In 4.2.1 the import paths are `effect/sql`, `effect/cluster`, `effect/workflow` and `effect/rpc`; all four resolved from the installed package. `@effect/platform-node@4.2.1` declares an optional `redis >=5.1 <7` peer, and this spike did not need or install it.

## What this means for SmartEx

**Keep the v1 turn record in plain SQL and keep the startup sweep.** The control is the cheapest arm and the only one that needs no new infrastructure. Its weakness is real: a killed import stays `running` until something sweeps it, and nothing continues it. That is acceptable for a turn the user can retry, and the earlier recommendation to sweep on boot stands.

**Adopt Cluster when work must be accepted before it can be done, or when more than one process shares the queue.** The annotation is the switch, and it buys a durable mailbox, not exactly-once execution. Budget for duplicate handler runs, idempotent writes and message retention. This spike gives no reason to put a single-process chat server on Cluster for its own sake.

**Adopt Workflow for multi-step work that waits.** It preserved three completed activities and re-ran only the interrupted fourth, which is the behavior the earlier brief described from source. It fits plan, tool, approval and answer steps. It does not make an external side effect happen once, and in one process it still brings the cluster mailbox. The earlier v1 call to defer both modules is consistent with this evidence, with a sharper boundary: waits and approvals justify Workflow; a single streaming call does not.

**Pin 4.2.1 exactly and re-run this spike after an upgrade.** `effect/cluster` and `effect/workflow` are marked unstable in the installed declarations. The 0.x line is not a fallback; it is Effect 3.

## What this evidence does not cover

- One process, one SQLite file, one machine. No machine reboot, multi-runner shard movement, runner health, Postgres, concurrent writers, HTTP or browser.
- The kill lands after an attempt row commits, during a 300 ms sleep. It does not probe a kill inside a SQLite commit, inside the cluster's message claim or reset, or between a reply and its acknowledgement.
- `SingleRunner` uses in-memory runner storage. Only message storage is SQL, so shard reassignment and lease behavior beyond one process are untested.
- The Workflow has no child workflows, durable clocks, durable queues, retry policies or `SuspendOnFailure`. It has one deferred.
- Idempotency is demonstrated only by `INSERT OR IGNORE`. A non-idempotent handler was not run.
- No message retention policy was applied. Message rows remain after completion.
- The 300 ms wait and the reported milliseconds are a deterministic fixture, not a benchmark. They include Node and `tsx` startup.
- The rating is released by the same process that re-attaches. A separate approver process was not tested.

## Reproduction

From the repository root:

```sh
cd spikes/05-effect-fundamentals
npm ci
npm run check
npm run spike
```

`npm ci` needs network access once; the run itself is offline. Node 22 or newer is required for `node:sqlite`. The expected summary is:

```text
control   after kill: 3 books, 4 attempts, running | after restart: 3 books, 4 attempts, b04 x1 | verify: 4 attempts
cluster   after kill: 3 books, 4 attempts, - | after restart: 6 books, 7 attempts, b04 x2 | verify: 7 attempts
cluster-ephemeral after kill: 3 books, 4 attempts, - | after restart: 3 books, 4 attempts, b04 x1 | verify: 4 attempts
workflow  after kill: 3 books, 4 attempts, - | after restart: 6 books, 7 attempts, b04 x2 | verify: 7 attempts

all checks passed
```

One arm, or a reset:

```sh
node scripts/run.mjs --arm workflow
node scripts/run.mjs --clean
```

The full matrix takes about 21 s. I ran it twice and compared the snapshots, kill points and exit codes: they were identical. I also copied the directory without `node_modules` or `results`, ran `npm ci` and the matrix again, and got the same summary. `npm run check` passes with no output.

## What I inspected and what I ran

Inspected the installed 4.2.1 declarations for `SingleRunner`, `SqlMessageStorage`, `SqlRunnerStorage`, `ClusterWorkflowEngine`, `Entity`, `Workflow`, `Activity`, `DurableDeferred`, `RpcClient` and `SqliteClient`, plus the npm metadata and the resolved lockfile.

Ran four arms twice, plus a third no-op boot per arm, on the versions above. The raw evidence records each phase's exit code, kill point, books, per-book attempts, import row and message counts. The driver also writes one event log per phase beside it.
