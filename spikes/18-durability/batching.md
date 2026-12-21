# Commit policy benchmark: 25 ms batches by default

Commit batching works and the recommended default is a **25 ms commit window**: it commits 12 chunks in about 4 transactions instead of 12, cuts completion latency at every concurrency level tested, and keeps time to first visible delta within noise of committing every chunk. A 100 ms window buys two fewer writes than 25 ms and costs about 100–125 ms of first-delta latency, so reject it. No policy lost displayed text across a crash, and the negative control proves the crash comparison detects loss when it exists.

This measures the spike's real path: Effect SQL against a disposable PostgreSQL container, the existing SSE endpoint reading committed rows, and a scripted provider producing the same twelve chunks for every reply. It does not measure a live model provider, billing, or cancellation.

## Commands

```bash copy Copy commands
# The unchanged baseline scenario (11 checks).
node spikes/12-turn-ownership/scenario.ts

# The full benchmark: 3 policies x 3 concurrency levels x 3 runs, plus a
# 5 ms poll sensitivity, a crash case per policy and a negative control.
node spikes/12-turn-ownership/bench.ts

# A one-minute smoke run (1 run, 3 replies, concurrency 1).
node spikes/12-turn-ownership/bench.ts --smoke

# Focused checks.
just pnpm tsc -p spikes/12-turn-ownership/tsconfig.json
just pnpm vitest run spikes/12-turn-ownership/transitions.test.ts
just verify
```

The benchmark writes per-server logs, JSONL event logs, `bench-results.json` (with every raw sample) and `summary.md` under `.test-results/spike12-bench-<timestamp>/`. The numbers below come from `spike12-bench-2026-12-21T18-46-51-845Z`.

## Method

- **Policies.** `immediate` commits each chunk as it arrives (`batchMs = 0`). `batch-25` and `batch-100` group the provider stream with `Stream.groupedWithin(1_000_000, "<N> millis")` and commit each group in one `Db.appendChunks` transaction with the same lease/turn/attempt/sequence fence. A partial group is emitted when the stream ends (the final short batch), and the attempt is finished only after that flush.
- **Workload.** Every reply produces the identical 12 chunks (`chunk 01 ` … `chunk 12`, 107 characters) at a 10 ms cadence, so a reply streams for about 120 ms. Content is identical across policies and concurrency levels. One reply is one message, one turn, one attempt, one provider start.
- **Timing.** `first` is client time from sending `POST /api/messages` until the first `delta` event arrives on the SSE stream. `done` is the same clock until the terminal `status` event. `accept` is the POST round trip. Timestamps come from one client process; the server's own event log supplies ordering for commit/finish checks. Percentiles use linear interpolation over pooled samples.
- **Sample sizes.** Each cell is 3 independent runs. Each run starts a fresh server process against the policy's disposable database, warms up with one wave (min(concurrency, 10) replies), then measures 30 replies (50 at concurrency 50, one wave of 50). Pooled n is 90 per policy at concurrency 1 and 10, and 150 at concurrency 50. Total measured replies: 990; warmup replies: 189.
- **Resources.** Waves run one at a time, at most 50 concurrent replies, 20 s stream timeouts, 12 chunks per reply (40 in the crash cases), 3 compose projects total, each torn down with `down -v`. Peak server RSS is sampled in-process every 25 ms and read from `/api/stats`.

## Results

Pooled across runs. Times in milliseconds. `writes/reply` counts committed transactions per reply; committed rows are always 12.

| policy | batch ms | concurrency | n | first p50 | first p95 | done p50 | done p95 | writes/reply | peak RSS MB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| immediate | 0 | 1 | 90 | 64.5 | 83.3 | 275.7 | 361.2 | 12 | 135.4 |
| immediate | 0 | 10 | 90 | 65.6 | 69.7 | 223.1 | 233.8 | 12 | 138.7 |
| immediate | 0 | 50 | 150 | 162.8 | 189.7 | 325.5 | 424.8 | 12 | 142.4 |
| batch-25 | 25 | 1 | 90 | 67.0 | 124.3 | 192.4 | 259.2 | 4.1 | 123.8 |
| batch-25 | 25 | 10 | 90 | 63.6 | 70.6 | 171.4 | 189.6 | 4 | 137.2 |
| batch-25 | 25 | 50 | 150 | 132.6 | 143.7 | 305.5 | 320.4 | 4 | 141.2 |
| batch-100 | 100 | 1 | 90 | 177.3 | 200.3 | 224.7 | 260.2 | 2 | 124.1 |
| batch-100 | 100 | 10 | 90 | 189.5 | 220.7 | 200.1 | 238.2 | 2 | 139.1 |
| batch-100 | 100 | 50 | 150 | 235.3 | 237.9 | 290.4 | 293.8 | 2 | 142.0 |

Accept p50 is 7.5–9.8 ms at concurrency 1–10 and 26.9–32.6 ms at concurrency 50. The SSE loop polls every 50 ms in the actual path, so first-delta includes up to one poll interval; that floor is why immediate and 25 ms look alike here.

### Poll sensitivity

Same workload at concurrency 10 with a 5 ms delivery poll (1 run, n = 10), which separates commit policy from poll latency.

| policy | batch ms | first p50 | first p95 | done p50 |
| --- | --- | --- | --- | --- |
| immediate | 0 | 22.5 | 22.6 | 173.0 |
| batch-25 | 25 | 49.5 | 52.9 | 148.3 |
| batch-100 | 100 | 137.2 | 137.8 | 154.5 |

The 25 ms window adds about 27 ms to first delta and the 100 ms window about 115 ms, as designed. Completion still favours batching because the stream finishes sooner.

### Crash after a visible delta

SIGKILL after the first delta is delivered, restart against the same database, then compare what the reader saw with persisted history.

| case | batch ms | visible deltas | visible chars | persisted chars | visible not persisted | persisted not visible | committed chunks | status | starts after restart |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| immediate | 0 | 1 | 9 | 27 | 0 | 18 | 3 | interrupted | 0 |
| batch-25 | 25 | 1 | 9 | 27 | 0 | 18 | 3 | interrupted | 0 |
| batch-100 | 100 | 1 | 9 | 81 | 0 | 72 | 9 | interrupted | 0 |

No policy lost visible text: every delivered character is in persisted history. The batched policies simply keep more committed text that had not reached the reader yet (batch-100: 9 committed chunks, 1 delivered). Each turn kept one attempt and the restarted process started no provider call.

### Negative control

Delivery mode `optimistic` publishes produced-but-uncommitted chunks (300 ms batch, 40 chunks) so the crash case should lose text. All three control runs delivered 9 visible characters with 0 persisted characters: `visible not persisted = 9`. The comparison detects the loss, so the zero above is evidence about the policies, not a blind check.

### Verification

All 27 measured cells report zero errors, zero guard events, and:

- visible and terminal text equal the expected 107 characters for every reply;
- every turn reaches `completed` and the terminal count equals replies plus warmups (31/31, 40/40, 60/60 per run);
- provider starts equal replies plus warmups (one per turn);
- committed rows equal 12 per reply (372, 480 and 720 per run);
- the last commit includes sequence 12 and the attempt finishes after it, so the final short batch is flushed;
- batch sizes are 1 for immediate (12 commits per reply), 3 for most 25 ms groups (with occasional 1–2), and mostly 9–10 followed by 2–3 for 100 ms.

The unchanged scenario still passes all 11 checks, the spike typechecks, its 4 transition tests pass, and `just verify` passes (format, lint, typecheck, Effect diagnostics, architecture, 3 unit tests, 1 integration test, 2 e2e tests).

## What the numbers say

Batching mainly reduces write transactions and the time they add to the stream. In this path each `appendChunks` runs its fence inside one transaction, and chunk commits serialize with generation, so immediate commits make the 120 ms stream take about 275 ms at concurrency 1. Four commits take about 192 ms and two take about 225 ms.

The 25 ms window is the balanced point. First-delta p50 stays within 3 ms of immediate at concurrency 1 and 10 (and is 30 ms better at 50), while completion p95 improves from 361 to 259 ms at concurrency 1, 234 to 190 ms at 10, and 425 to 320 ms at 50. Its one weakness is a first-delta p95 tail at concurrency 1 (124 ms vs 83 ms): a 25 ms flush can land just after a 50 ms poll tick and wait almost a full interval. At a 5 ms poll that tail is 53 ms.

The 100 ms window is not worth it. It saves two more writes per reply and improves completion only at concurrency 50 (p50 290 vs 305 ms), while adding about 100–125 ms to first visible delta at every level.

At concurrency 50 every policy degrades (first delta 133–235 ms, completion 290–325 ms) because 50 SSE readers poll the database and 600–720 fence transactions compete. Batching helps most there, which is the case a busy product would hit.

Peak server RSS is 124–142 MB against about 105 MB after startup. Batching does not raise memory in this workload; differences between policies are within run-to-run noise.

## Recommendation

Use commit-before-display with a **25 ms commit window** as the default. It preserves the guarantee the crash cases verify, cuts write transactions by about 3x, and makes replies complete sooner. Keep `immediate` available for the lowest possible first token when delivery is polled tightly and write cost is not a concern; reject `100 ms` unless write throughput later proves to be the bottleneck.

Revisit this if the SSE delivery loop changes (a lower poll makes batch latency visible, a higher one hides it), if the provider cadence or chunk size changes substantially, or if commit cost per row grows with real payloads.

## Machine contention and limitations

- One Apple M3 Max, 16 CPUs, macOS, Docker Desktop, loopback only. Load average was 4.9–6.9 during the run from unrelated work, and two unrelated spike PostgreSQL containers were running throughout. Nothing was pinned or isolated, so absolute numbers are not portable; comparisons within this run are the usable result.
- The provider is scripted: no network, no token-size variance, fixed 10 ms cadence, identical text. Live provider billing, retries and remote cancellation are not measured.
- PostgreSQL runs with default durability (`fsync`, `synchronous_commit = on`) on a Docker volume, so commit latency depends on this host's disk.
- RSS is sampled every 25 ms inside the server process and includes the Node/Effect baseline; short spikes between samples can be missed.
- The crash case kills once per policy after the first visible delta, not at every batch boundary, and the restart is a single-process lease takeover. Multi-owner takeover under load is not measured.
- The 5 ms poll sensitivity covers concurrency 10 only, one run, n = 10.
- Run-to-run medians at concurrency 1 differ by up to about 60 ms, so treat single-run cells as indicative and pooled cells as the result.
