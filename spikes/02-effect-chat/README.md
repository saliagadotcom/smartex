# Spike 02: Effect AI Chat under the A-E contract

A disposable book-club chat used to measure what Effect 4.2.1's `Chat` and
`Chat.Persisted` restore across a reader leaving, an explicit Stop and a process
kill. The findings and limits are in
[the research brief](../../docs/research/spikes/02-effect-chat.md); this
directory is the experiment.

Two arms share one synthetic fixture, one scripted `LanguageModel` and one
SQLite file per case:

| Arm | Who owns the transcript |
| --- | --- |
| `chat` | `Chat.Persisted` over `Persistence.layerBackingSql` |
| `app` | Application `turn` and `message` rows; `Chat` is rebuilt from them on every open |

Both arms use the same `Chat` streaming API and the same fake provider. The
only difference is persistence, status and attempt records.

The fixture seeds `Which book?` / `The Glass Orchard.`, asks `When is the club
meeting?` and streams `Tuesday`, ` at `, `seven.`. The provider blocks after
`Tuesday` until the driver releases it. Case E branches with `What is the
title?` / `Side: The Glass Orchard.` The fake model records the exact prompt it
received on every call.

`scripts/run.mjs` starts each case in a child process. For D it reads the
blocked prefix, inspects the SQLite file with `node:sqlite` directly, sends
`SIGKILL`, then reopens the same file in two new processes. The whole matrix
runs twice from clean storage and compares the normalized observations.

## Run

```sh
cd spikes/02-effect-chat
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
