# Spike 09: What do the three book-club stacks cost a developer locally?

**Recommendation: choose the runtime for its behavior, not for its development speed. On this machine the S02 app reaches a seeded conversation in about half a second with 124 MiB installed and 228 MiB resident, while S03 and S04 need 3.6–4.0 s to the same point, 386–473 MiB installed and 434–517 MiB resident, and another 2.3 s to shut the local engine down.** The Effect boundary in S04 is a modest, fixed surcharge on top of native Rivet: one more dependency, 87 MiB more on disk, about 80 MiB more resident memory and 25% more type-check time. It is not a startup surcharge; the engine dominates startup in both Rivet arms.

**The strongest counterexample is the startup comparison itself.** I ran the full matrix three times and the S03/S04 order never settled: medians were 3.8 s and 3.4 s, then 3.3 s and 4.0 s, then 4.0 s and 4.0 s, with raw ranges overlapping every time. Treat the Rivet startup figure as "about 3.5–4 s", not as a ranking, and treat the S02 figure as the stable one. Static measures (lockfile, footprint, type-check time and peak memory) were tight across rounds and did separate.

Ran on 2026-12-21 on macOS 27.2.1 (Darwin 27.2.0), arm64, 16 cores, Node 26.10.0, npm 11.19.1. S02 and S04 used `effect@4.2.1`; only S02 used `@effect/sql-sqlite-node@4.2.1`. S03 and S04 used `rivetkit@3.1.4`, `@rivet-dev/pi@0.5.9` and Pi Durable, Pi AI and Chord at 1.7.0. The one-minute load average fell from 28.7 to 20.9 during the run. Every install came from the local npm cache with `--offline --ignore-scripts`. No external service or live inference was used.

## The experiment

The comparison uses the three packages read-only. For each one the harness copies `package.json`, `package-lock.json`, `tsconfig.json` and `src/` into a disposable copy under `spikes/09-development-costs/work/`, installs it offline, and drops one probe into the copy. It hashes the source files before and after the run and fails if any changed; all 37 files were unchanged.

The milestone is the same for all three: a fresh disposable store in which the seed exchange `Which book?` / `The Glass Orchard.` is persisted and readable, ready for the meeting turn. Each probe is a new process with a new store, so no state is reused between rounds.

| Case | Probe path to the milestone |
| --- | --- |
| S02 app arm | App layer opens the SQLite store (migrate, sweep, rebuild history), then the seed turn is written to the app `turn` and `message` rows. |
| S03 native | Local `rivet-engine` starts, the actor is created, the seed is submitted and settles, and the conversation context is read. |
| S04 hybrid | The same engine and actor, then the seed goes through the Effect service's `ask`, and history is read through the service. |

Each measure runs three times per case and the case order rotates every round: `02, 03, 04`, then `03, 04, 02`, then `04, 02, 03`. Type checks run in that rotation first, then startups. The probes never ask the gated meeting question, so no simulated pause is inside a startup value; the seed itself is a scripted, instant answer (`generateText` in S02, an ungated stream in S03/S04). After the milestone each probe holds for 1.5 s so memory sampling covers steady state, then shuts down. Memory is the sum of RSS for every process the probe started, sampled every 100 ms; RivetKit spawns its engine detached, so the harness finds it through the parent chain and counts it. Sampling stops at the milestone marker, so teardown is outside the peak. The reported startup is the probe's own process uptime at the milestone, which includes Node, `tsx` and the whole module graph.

## The comparison

Lockfile counts and footprint are static; timings are medians of three with the raw values in round order.

| Measure | S02 app arm | S03 native Rivet | S04 hybrid |
| --- | --- | --- | --- |
| Direct dependencies | 5 (2 runtime, 3 dev) | 10 (7, 3) | 11 (8, 3) |
| Lockfile entries | 36 | 294 | 295 |
| Production / development entries | 2 / 34 | 262 / 32 | 263 / 32 |
| Unique package names | 36 | 257 | 258 |
| Platform-specific packages named | 14 | 35 | 35 |
| Installed footprint | 124 MiB, 5,253 files | 386 MiB, 25,063 files | 473 MiB, 29,770 files |
| Largest packages | `effect` 86, `typescript` 23 | engine binary 68, `openai` 34, `pi-coding-agent` 27 | `effect` 86, engine binary 68, `openai` 34 |
| Offline install, warm cache | 1.2 s | 2.3 s | 2.7 s |
| Type check, median (raw) | 912 ms (992 / 907 / 912) | 1,325 ms (1,354 / 1,325 / 1,307) | 1,659 ms (1,662 / 1,580 / 1,659) |
| Startup, median (raw) | 409 ms (469 / 409 / 386) | 3,986 ms (4,496 / 3,986 / 3,628) | 4,017 ms (4,191 / 3,710 / 4,017) |
| Peak RSS, median (raw) | 228 MiB (228 / 230 / 226) | 434 MiB (433 / 439 / 434) | 517 MiB (517 / 504 / 542) |
| Peak node / engine RSS | 228 / — | 365 / 68 | 447 / 67 |

S02's 14 platform-specific packages are all esbuild binaries. The Rivet lockfiles name 35, adding the engine, native services, napi and cbor packages. Those are optional packages for other operating systems and architectures; an install keeps only the darwin-arm64 ones, which is why the footprint is smaller than the lockfile suggests. `npm ci --offline` installs in 1.2–2.7 s from a warm cache; a fresh clone's first install needs the network and is not measured.

## S02's edit-run loop is an order of magnitude cheaper to start

**The S02 app is ready for the next turn in about half a second, and almost all of that is loading the module graph.** Its median startup was 409 ms, of which 400 ms was the first probe line: Node, `tsx`, `effect` and the SQLite client. Opening and migrating the store took 6 ms, and writing the seed turn took 3 ms. Shutting down after the hold took about 0.23 s.

**Both Rivet arms spend their time in the engine and the actor, not in the chat code.** Cumulative medians for S03 were 883 ms to the end of module loading, 1,635 ms to a healthy engine, 3,846 ms to an actor, and 3,986 ms to the seeded conversation. For S04 they were 1,040 / 1,668 / 3,969 / 4,017 ms. Module load to a healthy engine took 0.63–0.73 s in the warm rounds of both arms, so the engine boot is the same order and the extra 160 ms the hybrid spends before it is module loading.

| Phase (cumulative, median) | S02 | S03 | S04 |
| --- | ---: | ---: | ---: |
| Module graph loaded | 400 ms | 883 ms | 1,040 ms |
| Engine healthy | — | 1,635 ms | 1,668 ms |
| Actor ready | — | 3,846 ms | 3,969 ms |
| Seed readable (milestone) | 409 ms | 3,986 ms | 4,017 ms |
| Shutdown after the 1.5 s hold | ~230 ms | ~2,346 ms | ~2,340 ms |

S02 has no engine, so its engine row is missing rather than zero. The shutdown figures are derived from the probe's total wall time minus the milestone minus the fixed 1.5 s hold; they are not a separate measurement.

**The engine also makes every restart a multi-second event.** A developer who restarts the process after an edit pays the startup and, if the old process exits normally, the shutdown: roughly 6 s per Rivet cycle against under 1 s for S02. The measured startup spread is wide (S04 ranged 3.7–4.2 s) because the machine was loaded, so the cycle figure is an estimate of the order of magnitude, not a benchmark.

## The hybrid pays in disk, memory and type check, not startup

**S04 adds exactly one package to the lockfile, and that package is 86 MiB.** The entry count goes from 294 to 295 and the direct dependencies from 10 to 11, because `effect` has no further dependencies in this install. The footprint goes from 386 to 473 MiB (+87 MiB, +23%) and the file count from 25,063 to 29,770.

**The resident cost is similar: about 80 MiB more per running stack.** Median peak RSS was 434 MiB for S03 and 517 MiB for S04, with the engine's 67–68 MiB counted in both. The ranges do not overlap (S03 433–439, S04 504–542), so this is one of the separated measures. The earlier matrices put the gap at 66 and 71 MiB. Node itself, including the `tsx` wrapper, accounts for the rest.

**Type checking scales with the code the boundary adds.** S04's median was 1,659 ms against 1,325 ms for S03 (+25%), and all three S04 rounds were slower than all three S03 rounds. The packages type-check 751, 1,297 and 1,810 source lines respectively, so the delta is in line with the extra 513 lines the hybrid carries, not a surprise from Effect's types.

## What the numbers do not separate

**Startup does not order S03 and S04.** Across three full matrices the S03/S04 medians were 3,782 / 3,354 ms, then 3,342 / 3,964 ms, then 3,986 / 4,017 ms. The order flips, and the last run nearly ties. Module loading is the one phase that separates cleanly: S04 pays 130–230 ms more in every round. Report both Rivet arms as "about 3.5–4 s to the first turn" and do not claim either starts faster.

**The machine was busy, and that is the main caveat.** The one-minute load average was 28.7 at the start and 20.9 at the end of the run, on 16 cores, with a virtual machine, browser and Spotlight indexing active; another spike's matrix ran just before. Type check, footprint and memory stayed tight across rounds under that load, but startup did not. The rotation gives each case one first, one middle and one last round, which spreads warm-cache and drift effects; it cannot remove sustained load.

**Caches warm across rounds.** Round 1 was the slowest startup for both Rivet arms (S03 4,496 ms, S04 4,191 ms), consistent with a cold OS page cache for the engine binary and module files. The installs also reuse the npm cache and skip package scripts (`esbuild` and `fsevents` scripts did not run; `tsx` worked in every run). A cold machine, a cold cache or a fresh clone would be slower than these numbers.

**The probes use each spike's own test path.** S03 and S04 start the engine through `rivetkit/test`'s `setupTest` helper, as their case runners do; a production `createClient` may differ. S03's driver settles a submission by polling `submission.status` every 100 ms, while S04's service uses the SDK's own wait, which makes S04's seed phase about 90 ms shorter in every round. That is the probe path, not a runtime difference. The engine is the real local native binary, not Rivet Cloud, and the model is scripted and instant, so no inference, network or retry time is included.

**One earlier S04 startup failed before the milestone.** During a validation run at load 33 one S04 probe exited 1 after starting the engine and never produced a result; all three completed matrices passed all nine startup runs. The cause was not captured, so startup reliability under heavy load is unmeasured rather than proven good.

## What this means for choosing

- If the team's daily loop matters most and S02's labeled-interruption behavior is acceptable, S02 is the cheapest to run: about 0.4–0.5 s to the first turn, 124 MiB installed, 228 MiB resident, about 0.9 s to type-check.
- If Rivet's turn ownership is required, budget the engine: about 3.5–4 s to the first turn and 2.3 s to stop, 3.1–3.8× the install size, 4.8–5.7× the file count and about twice the resident memory. Two running stacks are roughly 1 GiB.
- The Effect boundary is a fixed, modest surcharge on top of Rivet: one dependency, 87 MiB on disk, about 80 MiB resident, 0.33 s of type check. If S04's semantics are worth that, it does not make the startup loop measurably slower; if they are not, native Rivet is cheaper.
- Type-check differences (0.9 / 1.3 / 1.7 s) are smaller than startup differences. If editor feedback is the concern, none of the three is slow; the hybrid simply checks 40% more lines than native Rivet.
- Install size matters for CI images and laptops: 25,000–30,000 files per checkout against 5,253. That is a disk and file-watching cost that repeats for every worktree.

These are local development costs on one machine. They say nothing about hosted latency, Rivet Cloud, scaling, inference cost or production memory.

## What this evidence does not cover

- One machine, one OS, one Node version. No Linux, Windows, CI container, cold npm cache or Docker image size.
- No editor, language server, bundler, HMR or test runner. Type check is a full `tsc --noEmit`, not incremental editor feedback.
- Startup is measured through `tsx` with no build step. A compiled server, `node --experimental-strip-types` or a bundled dev server would produce different absolute numbers.
- Fresh stores only. No reopen of an existing store, which is the more common edit-run case, and no measurement of how store size changes startup.
- Peak RSS at 100 ms resolution over the process tree, including the `tsx` wrapper and esbuild; it is not a heap profile and excludes teardown. The `ps` sampling itself adds a small load.
- The scripted model is instant and ungated; no live provider, token usage, retry, rate limit or network.
- S02's milestone has no engine phase, so that row is missing, not zero. S03 and S04 use the test helper's client.
- No production extrapolation: nothing here predicts user-facing latency, hosted cost or scaling behavior.

## Reproduction

From the repository root:

```sh
cd spikes/09-development-costs
npm ci
npm run check
npm run spike
```

`npm ci` needs network access once; the harness then installs each copy with `npm ci --offline --ignore-scripts`, so a warm-cache matrix is offline. A cold cache falls back to one online `npm ci`, recorded in the evidence. Node 22 or newer is required. The whole matrix takes about 2 minutes. The expected summary is:

```text
dependencies and installed footprint
case  package                             direct  entries   prod/dev   unique   bins    install       footprint   files
02    spikes/02-effect-chat               5       36        2/34       36       14      1,191 ms      124 MiB     5,253
03    spikes/03-rivet-chat                10      294       262/32     257      35      2,259 ms      386 MiB     25,063
04    spikes/04-effect-rivet              11      295       263/32     258      35      2,684 ms      473 MiB     29,770

type check: node_modules/.bin/tsc --noEmit, ms, in run order
case  round 1    round 2    round 3    median
02    992 ms     907 ms     912 ms     912 ms
03    1,354 ms   1,325 ms   1,307 ms   1,325 ms
04    1,662 ms   1,580 ms   1,659 ms   1,659 ms

startup to the milestone: process start -> seed exchange readable, ms, in run order
case  round 1    round 2    round 3    median     engine ready   peak RSS    peak engine
02    469 ms     409 ms     386 ms     409 ms     —              228 MiB     —
03    4,496 ms   3,986 ms   3,628 ms   3,986 ms   1,635 ms       434 MiB     68 MiB
04    4,191 ms   3,710 ms   4,017 ms   4,017 ms   1,668 ms       517 MiB     67 MiB
```

The raw per-run values, phase timestamps, peak process lists and load averages are in [evidence.json](../../../spikes/09-development-costs/results/evidence.json). `npm run clean` deletes `work/` and `results/`.

## What I inspected and what I ran

Inspected the three spikes' package files, lockfiles, tsconfigs and source entry points, and the installed `rivetkit` engine-spawn path to confirm that the engine is detached and therefore needs parent-chain tracking. Ran the harness six times while building it: the first exposed the probe-exit hang, the second exposed the detached engine missing from group-only sampling, the third exposed a 64 KiB process-table cap, and the last three completed matrices, with the fourth using a narrower platform-package pattern and the sixth reported here. Between them I ran single probes to confirm that the engine's RSS and cleanup are captured. Every startup run in the three completed matrices passed its milestone checks, and the source hash was identical before and after.
