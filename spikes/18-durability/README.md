# Lost receipt, repeated detach and a worker crash

This patch extends the [turn ownership experiment](../13-turn-lifecycle/results.md). It combines SQL acceptance, a scripted producer, loopback SSE and a real child process restart. The application does not import this code.

Run from the repository root with Node 26, Just and Docker. Each run uses its own PostgreSQL volume. The temporary checkout retains `.test-results/<run>/observed.json` and per-process event logs.

```bash copy Run the shared baseline
(
  set -eu
  work=$(mktemp -d)
  echo "Checkout: $work"
  git archive 6131dd54989a9f3157dbfc410da7c58f7d879471 | tar -x -C "$work"
  git -C "$work" apply --unidiff-zero "$PWD/spikes/13-turn-lifecycle/prototype.patch"
  git -C "$work" apply --unidiff-zero "$PWD/spikes/18-durability/contract.patch"
  cd "$work"
  just setup
  just pnpm exec tsc -p spikes/12-turn-ownership/tsconfig.json
  node spikes/12-turn-ownership/scenario.ts
)
```

The client discards the first successful response body, resubmits the same key, reads one delta at cursor 0 and another at cursor 1, disconnecting each time. The harness kills the worker before its third chunk commits. The replacement takes ownership and serves the terminal status at cursor 2.

In the reference run all 11 checks passed. PostgreSQL held one message, one turn and both visible chunks. The third produced chunk never reached the reader. The first worker logged one scripted start. The replacement logged none until explicit retry. The test checks chunk ownership by attempt because the fixture also exposes a concatenated text field. That field is unsuitable for presenting distinct answers.

The fixture uses one installation-wide lease, a client message ID as the submission key and a sequence number per committed chunk. It does not implement owner-scoped receipt lookup, first-conversation creation, remote cancellation or a real provider. The [concurrent SQL experiment](../12-effect-sql/results.md) covers first-conversation creation separately.

## Compare one variant at a time

Use a fresh baseline for each row. From the repository root, set `work` to the printed checkout path and run `git -C "$work" apply --unidiff-zero "$PWD/spikes/18-durability/workflow.patch"`, substituting the patch below. Run the experiment inside that checkout. The reports describe the original working clones. Their local evidence directories and logs are not part of the patches.

| Patch | Command after `cd "$work"` |
| --- | --- |
| [workflow.patch](workflow.md) | `SPIKE_SERVER=workflow-server.ts node spikes/12-turn-ownership/scenario.ts` then `node spikes/12-turn-ownership/workflow-scenario.ts` |
| [cluster.patch](cluster.md) | `node spikes/12-turn-ownership/cluster/scenario.ts --mode application` then repeat with `--mode none` for the unsafe control |
| [before.patch](failures.md) | `node spikes/12-turn-ownership/scenario.ts` should expose five failures |
| [failures.patch](failures.md) | `node spikes/12-turn-ownership/scenario.ts` should pass all 18 checks |
| [batching.patch](batching.md) | `node spikes/12-turn-ownership/bench.ts` or add `--smoke` for a shorter run |
