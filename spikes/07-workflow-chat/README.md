# Spike 07: Effect Workflow chat under the A-E contract

A disposable book-club chat used to measure what Effect 4.2.1's Workflow,
Cluster SQLite mailbox and AI `Chat` keep across a reader leaving, an explicit
Stop and a process kill. The findings and limits are in
[the research brief](../../docs/research/spikes/07-workflow-chat.md); this
directory is the experiment.

One Workflow execution owns each answer turn. An `answer` activity streams the
model, writes every delta to application SQL, and returns the full text. A
separate `commit` activity marks the turn complete. The transcript, turn status,
provider attempts and model context are application rows; the Workflow engine
owns execution, activity results and replay. The cluster mailbox is SQLite
through `SingleRunner` and `ClusterWorkflowEngine`.

The fixture seeds `Which book?` / `The Glass Orchard.`, asks `When is the club
meeting?` and streams `Tuesday`, ` at `, `seven.`. The scripted provider blocks
after `Tuesday` until the driver releases it. Case E copies the seed into a
second chat and asks `What is the title?` / `Side: The Glass Orchard.` The fake
model records the exact prompt it received on every call.

`scripts/run.mjs` starts each case in a child process. For D it waits for
`Tuesday` in the SQLite file, inspects the file with `node:sqlite` directly,
sends `SIGKILL` to that child only, reopens the same file without a new user
send, then opens it a second time. The whole matrix runs twice from clean
storage and compares the normalized observations.

The Stop path has two parts. The case first calls `Workflow.interrupt` and
records that the blocked provider stream is not cancelled. It then sets an
application-owned stop flag that the streaming activity races; that path
cancels the provider, labels the partial `stopped`, and leaves the Workflow
execution failed. The brief treats the first as unsupported for chat Stop and
the second as application code.

## Run

```sh
cd spikes/07-workflow-chat
npm ci
npm run check
npm run spike
```

Node 22 or newer is required because the driver uses `node:sqlite`. Tested on
Node 26.10.0, macOS arm64. After `npm ci` the experiment is offline.

Useful variant:

```sh
npm run clean   # delete generated databases, event logs and evidence
```

The run writes `results/evidence.json`, one event log per phase, one SQLite file
per case, and a release marker per blocked case. The databases and logs are
disposable and ignored by Git.
