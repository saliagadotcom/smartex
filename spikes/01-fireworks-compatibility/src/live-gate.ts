import * as fs from "node:fs"
import * as path from "node:path"
import { LIVE_REQUEST_LIMIT, OUT_DIR, ROOT_ENV } from "./config"

export type StopKind = "auth" | "quota"

export interface LedgerEntry {
  readonly index: number
  readonly at: string
  readonly provider: string
  readonly scenario: string
  ok?: boolean
  status?: number
  ms?: number
}

interface Ledger {
  requests: Array<LedgerEntry>
}

interface StopRecord {
  readonly at: string
  readonly kind: StopKind
  readonly status?: number
}

export class LiveBlocked extends Error {
  constructor(readonly reason: "missing-key" | "budget" | "stopped") {
    super(`live run blocked: ${reason}`)
    this.name = "LiveBlocked"
  }
}

const ledgerPath = path.join(OUT_DIR, "live-ledger.json")
const stopPath = path.join(OUT_DIR, "live-stop.json")

/**
 * Reads the key from the repository root `.env` at call time. The value is never
 * returned to a logger, written to a result file, or included in an error.
 */
export function readFireworksKey(): string {
  let contents: string
  try {
    contents = fs.readFileSync(ROOT_ENV, "utf8")
  } catch {
    throw new LiveBlocked("missing-key")
  }
  for (const line of contents.split("\n")) {
    const match = /^\s*FIREWORKS_KEY\s*=\s*(.*)$/.exec(line)
    if (match === null) continue
    const value = (match[1] ?? "").trim().replace(/^['"]|['"]$/g, "")
    if (value.length > 0) return value
  }
  throw new LiveBlocked("missing-key")
}

export function readLedger(): Ledger {
  try {
    const parsed = JSON.parse(fs.readFileSync(ledgerPath, "utf8")) as Ledger
    return Array.isArray(parsed.requests) ? parsed : { requests: [] }
  } catch {
    return { requests: [] }
  }
}

function writeLedger(ledger: Ledger): void {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.writeFileSync(ledgerPath, `${JSON.stringify(ledger, null, 2)}\n`)
}

export function liveRequestsUsed(): number {
  return readLedger().requests.length
}

export function readStopRecord(): StopRecord | undefined {
  try {
    return JSON.parse(fs.readFileSync(stopPath, "utf8")) as StopRecord
  } catch {
    return undefined
  }
}

/** Throws before a request is sent, so the cap can never be crossed. */
export function assertLiveAllowed(): void {
  if (readStopRecord() !== undefined) throw new LiveBlocked("stopped")
  if (liveRequestsUsed() >= LIVE_REQUEST_LIMIT) throw new LiveBlocked("budget")
}

/** Writes the reservation before the request leaves the process. */
export function reserveLiveRequest(input: {
  readonly provider: string
  readonly scenario: string
}): LedgerEntry {
  assertLiveAllowed()
  const ledger = readLedger()
  const entry: LedgerEntry = {
    index: ledger.requests.length + 1,
    at: new Date().toISOString(),
    provider: input.provider,
    scenario: input.scenario
  }
  ledger.requests.push(entry)
  writeLedger(ledger)
  return entry
}

export function settleLiveRequest(
  index: number,
  patch: { readonly ok: boolean; readonly status?: number; readonly ms: number }
): void {
  const ledger = readLedger()
  const next = ledger.requests.map((entry) => (entry.index === index ? { ...entry, ...patch } : entry))
  writeLedger({ requests: next })
}

/** After an auth or quota failure no further live request may be sent. */
export function stopLive(kind: StopKind, status?: number): void {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  const record: StopRecord = { at: new Date().toISOString(), kind, ...(status === undefined ? {} : { status }) }
  fs.writeFileSync(stopPath, `${JSON.stringify(record, null, 2)}\n`)
}
