# Spike 05: Effect SQL, Cluster and Workflow fundamentals

A disposable reading-list import used to measure what Effect 4.2.1's SQL, Cluster
and Workflow modules keep across a process kill. The findings and limits are in
[the research brief](../../docs/research/spikes/05-effect-fundamentals.md); this
directory is the experiment.

Four arms share one six-book fixture and one shelving step:

| Arm | Implementation |
| --- | --- |
| `control` | Plain Effect SQL in one fiber, plus a startup sweep |
| `cluster` | One Cluster entity with `ClusterSchema.Persisted` |
| `cluster-ephemeral` | The same entity without `Persisted` |
| `workflow` | One Workflow with six activities and a durable rating wait |

`scripts/run.mjs` starts each arm in a child process, SIGKILLs it after the
fourth book starts, boots a new process against the same SQLite file, and reads
the result with `node:sqlite` directly.

## Run

```sh
cd spikes/05-effect-fundamentals
npm ci
npm run check
npm run spike
```

Node 22 or newer is required because the SQLite driver uses `node:sqlite`.
Tested on Node 26.10.0, macOS arm64. After `npm ci` the experiment is offline.

Useful variants:

```sh
node scripts/run.mjs --arm workflow   # one arm
node scripts/run.mjs --clean          # delete generated databases and evidence
```

The run writes `results/evidence.json`, one event log per phase, and one SQLite
file per arm. The databases are disposable and ignored by Git.
