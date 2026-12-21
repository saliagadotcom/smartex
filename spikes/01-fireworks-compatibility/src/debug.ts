import * as fs from "node:fs"
import * as path from "node:path"
import { OUT_DIR } from "./config"

const debugPath = path.join(OUT_DIR, "debug.log")

// SDK errors can embed request headers. Only record the operation that failed.
export function logDebug(scope: string, _error: unknown): void {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.appendFileSync(debugPath, `[${new Date().toISOString()}] ${scope}\n`)
}
