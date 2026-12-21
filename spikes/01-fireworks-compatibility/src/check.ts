import * as fs from "node:fs"
import * as path from "node:path"
import { spawnSync } from "node:child_process"
import { LIVE_REQUEST_LIMIT, MODEL_ID, OUT_DIR, RESULTS_DIR, SCENARIO_IDS, SPIKE_ROOT } from "./config"
import { liveRequestsUsed } from "./live-gate"
import type { ChatOutcome } from "./providers/types"

/**
 * End-to-end offline check of the real entry point. It runs the full matrix
 * against the mock and then asserts the invariants the spike depends on:
 * one endpoint, the pinned model, the token cap, no tools, no live request.
 */

const failures: Array<string> = []

function check(condition: boolean, message: string): void {
  if (!condition) failures.push(message)
}

const mockLog = path.join(OUT_DIR, "mock-requests.jsonl")
fs.rmSync(mockLog, { force: true })

const liveBefore = liveRequestsUsed()
const run = spawnSync(path.join(SPIKE_ROOT, "node_modules/.bin/tsx"), ["src/run.ts", "--offline"], {
  cwd: SPIKE_ROOT,
  encoding: "utf8"
})

if (run.status !== 0) {
  process.stdout.write(run.stdout ?? "")
  process.stderr.write(run.stderr ?? "")
}
check(run.status === 0, `offline run exited with ${String(run.status)}`)

const results = fs
  .readdirSync(RESULTS_DIR)
  .filter((name) => name.startsWith("offline-") && name.endsWith(".json"))
  .map((name) => path.join(RESULTS_DIR, name))
  .sort()
  .reverse()

const latest = results[0]
check(latest !== undefined, "offline run wrote a results file")
const payload =
  latest === undefined
    ? undefined
    : (JSON.parse(fs.readFileSync(latest, "utf8")) as {
        runs: ReadonlyArray<ChatOutcome>
        liveRequestsUsed: number
        maxGeneratedTokens: number
        model: string
      })

if (payload !== undefined) {
  check(payload.runs.length === 12, `expected 12 runs, saw ${payload.runs.length}`)
  for (const scenario of SCENARIO_IDS) {
    for (const provider of ["direct", "effect", "effect-compat", "pi"] as const) {
      const outcome = payload.runs.find((candidate) => candidate.provider === provider && candidate.scenario === scenario)
      check(outcome !== undefined, `missing ${provider}/${scenario}`)
      if (outcome === undefined) continue
      check(outcome.ok, `${provider}/${scenario} did not succeed`)
      check((outcome.usage?.input ?? 0) > 0, `${provider}/${scenario} reported no input tokens`)
      check((outcome.usage?.output ?? 0) > 0, `${provider}/${scenario} reported no output tokens`)
      check((outcome.text ?? "").length > 0, `${provider}/${scenario} returned no text`)
      if (scenario === "stream") {
        check(outcome.ttftMs !== undefined, `${provider}/${scenario} has no TTFT`)
        check((outcome.chunks ?? 0) >= 2, `${provider}/${scenario} saw fewer than two chunks`)
      }
      if (scenario === "json") check(outcome.jsonValid === true, `${provider}/${scenario} JSON did not validate`)
    }
  }
  check(payload.maxGeneratedTokens === 512, "token cap is not 512 in the results file")
  check(payload.model === MODEL_ID, "results file does not carry the pinned model")
  check(payload.liveRequestsUsed === liveBefore, "offline run changed the live request ledger")
}

const mockRequests = fs
  .readFileSync(mockLog, "utf8")
  .split("\n")
  .filter((line) => line.trim().length > 0)
  .map((line) => JSON.parse(line) as Record<string, unknown>)

check(mockRequests.length === 12, `mock saw ${mockRequests.length} requests, expected 12`)
for (const request of mockRequests) {
  check(request.path === "/inference/v1/chat/completions", `unexpected path ${String(request.path)}`)
  check(request.model === MODEL_ID, "request used another model")
  check(typeof request.maxTokens === "number" && request.maxTokens <= 512, "request exceeded the token cap")
  check(request.hasTools === false, "request carried tools")
  check(request.reasoningEffort === "none", "request did not disable reasoning")
  check(request.rejected === null, `mock rejected a request: ${String(request.rejected)}`)
}

check(liveRequestsUsed() <= LIVE_REQUEST_LIMIT, "live ledger is over the cap")

if (failures.length === 0) {
  process.stdout.write(
    `PASS offline matrix: 12 runs, 12 mock requests, one endpoint, live ledger unchanged at ${liveBefore}\n`
  )
  process.exit(0)
}
process.stdout.write(`FAIL ${failures.length} check(s)\n`)
for (const failure of failures) process.stdout.write(`  - ${failure}\n`)
process.exit(1)
