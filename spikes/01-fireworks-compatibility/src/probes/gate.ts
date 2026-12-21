import * as fs from "node:fs"
import * as path from "node:path"
import { classifyStatus, isStopKind } from "../classify"
import { LIVE_REQUEST_LIMIT, OUT_DIR } from "../config"
import { LiveBlocked, readLedger, readStopRecord, reserveLiveRequest, stopLive } from "../live-gate"

/**
 * Proves the live guard without sending anything: the cap refuses the eleventh
 * reservation, the stop record refuses every later request, and auth and quota
 * statuses are classified as stopping conditions. The ledger and stop record are
 * restored to their previous state on exit.
 */

const ledgerPath = path.join(OUT_DIR, "live-ledger.json")
const stopPath = path.join(OUT_DIR, "live-stop.json")
const savedLedger = fs.existsSync(ledgerPath) ? fs.readFileSync(ledgerPath, "utf8") : undefined
const savedStop = fs.existsSync(stopPath) ? fs.readFileSync(stopPath, "utf8") : undefined

const failures: Array<string> = []
function check(condition: boolean, message: string): void {
  if (!condition) failures.push(message)
}

function expectBlocked(reason: LiveBlocked["reason"], action: () => void): void {
  try {
    action()
    failures.push(`expected a ${reason} block, the action was allowed`)
  } catch (error) {
    check(error instanceof LiveBlocked && error.reason === reason, `expected a ${reason} block, got another error`)
  }
}

function fakeLedger(count: number): void {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.writeFileSync(
    ledgerPath,
    `${JSON.stringify(
      {
        requests: Array.from({ length: count }, (_, index) => ({
          index: index + 1,
          at: new Date().toISOString(),
          provider: "probe",
          scenario: "simple"
        }))
      },
      null,
      2
    )}\n`
  )
}

try {
  fs.rmSync(stopPath, { force: true })

  fakeLedger(LIVE_REQUEST_LIMIT)
  expectBlocked("budget", () => reserveLiveRequest({ provider: "probe", scenario: "simple" }))
  check(readLedger().requests.length === LIVE_REQUEST_LIMIT, "a blocked reservation still wrote a ledger entry")

  fakeLedger(LIVE_REQUEST_LIMIT - 1)
  const reservation = reserveLiveRequest({ provider: "probe", scenario: "simple" })
  check(reservation.index === LIVE_REQUEST_LIMIT, "the last allowed reservation got the wrong index")
  check(readLedger().requests.length === LIVE_REQUEST_LIMIT, "the last allowed reservation was not recorded")

  stopLive("auth", 401)
  check(readStopRecord()?.kind === "auth", "the stop record was not written")
  expectBlocked("stopped", () => reserveLiveRequest({ provider: "probe", scenario: "simple" }))
  fakeLedger(0)
  expectBlocked("stopped", () => reserveLiveRequest({ provider: "probe", scenario: "simple" }))
  check(readLedger().requests.length === 0, "a stopped run still wrote a ledger entry")

  check(classifyStatus(401) === "auth", "401 is not classified as auth")
  check(classifyStatus(403) === "auth", "403 is not classified as auth")
  check(classifyStatus(402) === "quota", "402 is not classified as quota")
  check(classifyStatus(429) === "rate-limit", "429 is not classified as a rate limit")
  check(classifyStatus(400, '{"error":{"code":"insufficient_quota"}}') === "quota", "a quota body is not classified")
  check(classifyStatus(500) === "http", "500 is not classified as an http error")
  check(isStopKind("auth") && isStopKind("quota") && isStopKind("rate-limit"), "a stop kind is not fatal")
  check(!isStopKind("http") && !isStopKind("network"), "a non-stop kind is fatal")
} finally {
  if (savedLedger === undefined) fs.rmSync(ledgerPath, { force: true })
  else fs.writeFileSync(ledgerPath, savedLedger)
  if (savedStop === undefined) fs.rmSync(stopPath, { force: true })
  else fs.writeFileSync(stopPath, savedStop)
}

if (failures.length === 0) {
  process.stdout.write(`PASS live guard: cap at ${LIVE_REQUEST_LIMIT}, stop record blocks, auth and quota stop\n`)
  process.exit(0)
}
process.stdout.write(`FAIL ${failures.length} check(s)\n`)
for (const failure of failures) process.stdout.write(`  - ${failure}\n`)
process.exit(1)
