# Spike 03: Rivet Agents chat turn

A disposable book-club chat used to measure what Rivet Agents removes from a chat
application. The findings and limits are in
[the research brief](../../docs/research/spikes/03-rivet-chat.md); this directory
is the experiment.

Five cases share one seed (`Which book?` / `The Glass Orchard.`) and one scripted
meeting answer streamed as `Tuesday`, ` at `, `seven.` with a gate after the first
chunk:

| Case | Driver action |
| --- | --- |
| `A` | Release the blocked stream normally. |
| `B` | Detach the reader at the prefix, release, attach a new reader. |
| `C` | Abort at the prefix, then send `Still there?`. |
| `D` | Kill the actor node mid-stream, reopen the same store, do not resubmit. |
| `E` | Fork after the seed, answer in the branch, then ask the meeting question on main. |

The actor is `pi()` from `@rivet-dev/pi` on the real local `rivet-engine` 3.1.4
binary. The model is a scripted faux provider; it records every model input and
observes abort signals. The reader is a Node client connection with
`conversation.watch`; it applies Chord operations and reads the `pi.live`
document. No UI, real provider, credentials or external service is used.

## Run

```sh
cd spikes/03-rivet-chat
npm ci
npm run check
npm run spike
```

Node 22 or newer is required. Tested on Node 26.10.0, macOS arm64. `npm ci` needs
network access once; the run itself is offline. The matrix takes about 54 s per
pass and runs twice from clean storage.

One case, or a reset:

```sh
node scripts/run.mjs --clean
npx tsx src/case-runner.ts A
```

`npm run spike` writes `results/evidence.json`, per-case reports, one call log per
case and the run logs, then removes the engine data directories. The databases
and engine caches are disposable and ignored by Git.

## Layout

| File | Role |
| --- | --- |
| `src/agent.ts` | The Pi actor config: model, registry, `LiveDoc` export, discard action |
| `src/reader.ts` | Watch, Chord apply, live partial and visible-entry projection |
| `src/scripted-model.ts` | The faux provider, gate, call records and staged JSONL log |
| `src/cases.ts` | A, B, C and E |
| `src/driver.ts` | Fresh engine/store, client, submit and bounded waits |
| `src/restart-child.ts` | D's start, resume and verify processes |
| `scripts/run.mjs` | Matrix, kill orchestration, comparison and evidence |
