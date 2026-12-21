# Spike 09: What does each book-club stack cost a developer locally?

A disposable harness that measures the local development cost of the three
book-club chat spikes: [S02](../../docs/research/spikes/02-effect-chat.md)'s
app-owned Effect arm, [S03](../../docs/research/spikes/03-rivet-chat.md)'s
native Rivet client and [S04](../../docs/research/spikes/04-effect-rivet.md)'s
Effect service over Rivet. The findings and limits are in
[the research brief](../../docs/research/spikes/09-development-costs.md); this
directory is the experiment.

The harness copies each package's own files (`package.json`,
`package-lock.json`, `tsconfig.json`, `src/`) into a disposable copy under
`work/`, installs it offline from the local npm cache, and drops one probe into
the copy. If the cache is cold, it retries once with a normal `npm ci` and
records that in the evidence. It measures:

| Measure | How |
| --- | --- |
| Lockfile dependencies | Entries, production/development split, unique names and platform binaries from `package-lock.json`. |
| Installed footprint | Disk blocks and file count under `node_modules`, plus the largest packages. |
| Type check | `node_modules/.bin/tsc --noEmit`, fresh process, wall clock. |
| Startup to the milestone | Probe process start to a fresh store holding the seed exchange `Which book?` / `The Glass Orchard.` and ready for the meeting turn. |
| Peak memory | Sum of RSS for every process the probe started, sampled every 100 ms until the milestone marker; the detached Rivet engine is found through the parent chain. |

Each measure runs three times per case, and the case order rotates every round
(`02, 03, 04` then `03, 04, 02` then `04, 02, 03`) so no case always runs first
or last. Raw values, medians and the load average are written to
`results/evidence.json`; the harness prints a compact table.

The probes never ask the gated meeting question, so no simulated pause is inside
a startup value. The S02 seed is answered with `generateText` and the S03/S04
seed with an ungated stream; both are scripted and instant.

## Run

```sh
cd spikes/09-development-costs
npm ci
npm run check
npm run spike
```

Node 22 or newer is required. The harness installs the copies with
`npm ci --offline --ignore-scripts`, so it needs a warm npm cache and no network;
a fresh machine needs one online `npm ci` per source package first. The whole
matrix takes about 2 minutes.

Useful variants:

```sh
npm run clean   # delete work/ (copies and installs) and results/
```

## Safety

The source packages are opened read-only: the harness hashes their files before
and after the run and fails if anything changed. Every process is started in its
own process group, and cleanup kills only processes that group started, matched
by pid and command name. A timeout is reported as a failure, never as a pass.
No `.env`, credentials, live inference, ARTEX code or external service is used.

## Layout

| File | Role |
| --- | --- |
| `src/main.ts` | Rounds, rotation, evidence and summary |
| `src/prepare.ts` | Copy, offline install, footprint, lockfile stats, source hash |
| `src/probe.ts` | Process-group run, RSS sampling, bounded timeout, cleanup |
| `src/exec.ts` | One bounded child command |
| `src/report.ts` | Medians, tables, evidence types |
| `probes/probe-02-app.ts` | S02 app arm: store open and seed |
| `probes/probe-03-rivet.ts` | S03: engine, actor, seed |
| `probes/probe-04-hybrid.ts` | S04: engine, actor, seed through the service |
