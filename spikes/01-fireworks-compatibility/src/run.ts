import * as fs from "node:fs"
import * as path from "node:path"
import {
  LIVE_BASE_URL,
  LIVE_ENDPOINT,
  LIVE_REQUEST_LIMIT,
  MAX_GENERATED_TOKENS,
  MODEL_ID,
  PROVIDER_IDS,
  RESULTS_DIR,
  SCENARIO_IDS,
  endpointFor,
  type ProviderId,
  type ScenarioId
} from "./config"
import { isStopKind } from "./classify"
import {
  LiveBlocked,
  assertLiveAllowed,
  liveRequestsUsed,
  readFireworksKey,
  reserveLiveRequest,
  settleLiveRequest,
  stopLive
} from "./live-gate"
import { MOCK_KEY, startMockServer, type MockServer } from "./mock-fireworks"
import { directProvider } from "./providers/direct"
import { effectProvider } from "./providers/effect"
import { effectCompatProvider } from "./providers/effect-compat"
import { piProvider } from "./providers/pi"
import type { ChatOutcome, Provider } from "./providers/types"
import { scenarioById } from "./scenarios"

const providers: ReadonlyArray<Provider> = [
  directProvider,
  effectProvider,
  effectCompatProvider,
  piProvider
]

interface Options {
  readonly mode: "offline" | "live"
  readonly providers: ReadonlyArray<ProviderId>
  readonly scenarios: ReadonlyArray<ScenarioId>
}

function parseOptions(argv: ReadonlyArray<string>): Options {
  let mode: Options["mode"] = "offline"
  let providersRequested: ReadonlyArray<ProviderId> = PROVIDER_IDS
  let scenariosRequested: ReadonlyArray<ScenarioId> = SCENARIO_IDS

  for (const arg of argv) {
    if (arg === "--offline") mode = "offline"
    else if (arg === "--live") mode = "live"
    else if (arg.startsWith("--providers=")) {
      providersRequested = arg.slice("--providers=".length).split(",").filter(isProviderId)
    } else if (arg.startsWith("--scenarios=")) {
      scenariosRequested = arg.slice("--scenarios=".length).split(",").filter(isScenarioId)
    } else if (arg === "--help" || arg === "-h") {
      printUsage()
      process.exit(0)
    } else {
      printUsage()
      throw new Error(`unknown argument: ${arg}`)
    }
  }
  return { mode, providers: providersRequested, scenarios: scenariosRequested }
}

function isProviderId(value: string): value is ProviderId {
  return (PROVIDER_IDS as ReadonlyArray<string>).includes(value)
}

function isScenarioId(value: string): value is ScenarioId {
  return (SCENARIO_IDS as ReadonlyArray<string>).includes(value)
}

function printUsage(): void {
  process.stdout.write(
    [
      "usage: tsx src/run.ts [--offline | --live] [--providers=direct,effect,effect-compat,pi] [--scenarios=simple,stream,json]",
      "",
      "  --offline   (default) talk to the local mock; no live request is made",
      `  --live      POST to ${LIVE_ENDPOINT}, at most ${LIVE_REQUEST_LIMIT} requests in total`,
      ""
    ].join("\n")
  )
}

function formatCell(value: string | number | undefined): string {
  return value === undefined ? "—" : String(value)
}

function printTable(outcomes: ReadonlyArray<ChatOutcome>): void {
  const header = ["provider", "scenario", "ok", "ttft ms", "total ms", "out tok", "finish", "json", "chunks"]
  const rows = outcomes.map((outcome) => [
    outcome.provider,
    outcome.scenario,
    outcome.ok ? "yes" : `no (${outcome.error?.kind ?? "unknown"})`,
    formatCell(outcome.ttftMs),
    formatCell(outcome.totalMs),
    formatCell(outcome.usage?.output),
    formatCell(outcome.finishReason),
    formatCell(outcome.jsonValid === undefined ? undefined : outcome.jsonValid ? "valid" : "invalid"),
    formatCell(outcome.chunks)
  ])
  const widths = header.map((title, index) =>
    Math.max(title.length, ...rows.map((row) => (row[index] ?? "").length))
  )
  const line = (row: ReadonlyArray<string>) =>
    row.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join("  ").trimEnd()
  process.stdout.write(`${line(header)}\n${line(widths.map((width) => "-".repeat(width)))}\n`)
  for (const row of rows) process.stdout.write(`${line(row)}\n`)
}

function writeResults(input: {
  readonly options: Options
  readonly endpoint: string
  readonly startedAt: string
  readonly outcomes: ReadonlyArray<ChatOutcome>
}): string {
  fs.mkdirSync(RESULTS_DIR, { recursive: true })
  const stamp = input.startedAt.replace(/[:.]/g, "-")
  const file = path.join(RESULTS_DIR, `${input.options.mode}-${stamp}.json`)
  const payload = {
    spike: "01-fireworks-compatibility",
    mode: input.options.mode,
    startedAt: input.startedAt,
    node: process.version,
    endpoint: input.endpoint,
    model: MODEL_ID,
    maxGeneratedTokens: MAX_GENERATED_TOKENS,
    liveRequestLimit: LIVE_REQUEST_LIMIT,
    liveRequestsUsed: liveRequestsUsed(),
    runs: input.outcomes
  }
  fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`)
  return file
}

async function main(): Promise<number> {
  const options = parseOptions(process.argv.slice(2))
  const startedAt = new Date().toISOString()
  let mock: MockServer | undefined
  let apiKey: string
  let baseUrl: string

  if (options.mode === "live") {
    assertLiveAllowed()
    apiKey = readFireworksKey()
    baseUrl = LIVE_BASE_URL
  } else {
    mock = await startMockServer()
    apiKey = MOCK_KEY
    baseUrl = mock.baseUrl
  }

  const endpoint = endpointFor(baseUrl)
  const outcomes: Array<ChatOutcome> = []
  let stopReason: string | undefined

  try {
    outer: for (const scenarioId of options.scenarios) {
      const scenario = scenarioById(scenarioId)
      for (const providerId of options.providers) {
        const provider = providers.find((candidate) => candidate.id === providerId)
        if (provider === undefined) continue

        if (options.mode === "live" && endpoint !== LIVE_ENDPOINT) {
          throw new Error("refusing to run: endpoint is not the pinned live endpoint")
        }

        const reservation = options.mode === "live" ? reserveLiveRequest({ provider: providerId, scenario: scenarioId }) : undefined
        const timing: { ttftMs?: number } = {}
        const controller = new AbortController()
        process.stdout.write(`> ${providerId} / ${scenarioId}${reservation === undefined ? "" : ` (live request ${reservation.index}/${LIVE_REQUEST_LIMIT})`}\n`)

        const outcome = await provider.run({
          scenario,
          modelId: MODEL_ID,
          endpoint,
          baseUrl,
          apiKey,
          signal: controller.signal,
          timing
        })
        outcomes.push(outcome)

        if (reservation !== undefined) {
          settleLiveRequest(reservation.index, {
            ok: outcome.ok,
            ...(outcome.error?.status === undefined ? {} : { status: outcome.error.status }),
            ms: outcome.totalMs
          })
        }

        if (outcome.error !== undefined && isStopKind(outcome.error.kind)) {
          stopLive(outcome.error.kind === "auth" ? "auth" : "quota", outcome.error.status)
          stopReason = `${outcome.error.kind} failure at ${providerId}/${scenarioId}`
          break outer
        }
        if (outcome.error?.kind === "budget") {
          stopReason = "live request budget exhausted"
          break outer
        }
      }
    }
  } finally {
    await mock?.close()
  }

  process.stdout.write("\n")
  printTable(outcomes)
  const file = writeResults({ options, endpoint, startedAt, outcomes })
  process.stdout.write(`\nresults: ${path.relative(process.cwd(), file)}\n`)
  process.stdout.write(`live requests used: ${liveRequestsUsed()}/${LIVE_REQUEST_LIMIT}\n`)
  if (stopReason !== undefined) {
    process.stdout.write(`stopped early: ${stopReason}\n`)
    return 3
  }
  const failed = outcomes.filter((outcome) => !outcome.ok)
  if (failed.length > 0) {
    process.stdout.write(`failed runs: ${failed.map((outcome) => `${outcome.provider}/${outcome.scenario}`).join(", ")}\n`)
    return 1
  }
  return 0
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    if (error instanceof LiveBlocked) {
      process.stderr.write(`live run blocked: ${error.reason}\n`)
      process.exit(2)
    }
    process.stderr.write(`run failed: ${error instanceof Error ? error.name : "unknown error"}\n`)
    process.exit(1)
  }
)
