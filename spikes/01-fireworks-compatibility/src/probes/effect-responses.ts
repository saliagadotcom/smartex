import * as fs from "node:fs"
import * as path from "node:path"
import { OpenAiClient, OpenAiLanguageModel } from "@effect/ai-openai"
import { Effect, Layer, Redacted } from "effect"
import { LanguageModel } from "effect/ai"
import { FetchHttpClient } from "effect/http"
import { OUT_DIR } from "../config"
import { startMockServer } from "../mock-fireworks"

/**
 * Offline evidence for the Effect compatibility gap: point the pinned
 * `@effect/ai-openai` client at the mock and record which path it requests.
 * The mock answers every path except the chat-completions one with 404, so the
 * result also shows how the failure surfaces as an `AiError`.
 */

const mockLog = path.join(OUT_DIR, "mock-requests.jsonl")

function lineCount(): number {
  try {
    return fs.readFileSync(mockLog, "utf8").split("\n").filter((line) => line.trim().length > 0).length
  } catch {
    return 0
  }
}

const mock = await startMockServer()
const before = lineCount()

const program = Effect.gen(function*() {
  const model = yield* LanguageModel.LanguageModel
  return yield* model.generateText({ prompt: "Synthetic probe: reply with one word." })
}).pipe(
  Effect.provide(OpenAiLanguageModel.model("gpt-4o-mini")),
  Effect.provide(
    OpenAiClient.layer({ apiKey: Redacted.make("offline-mock-key"), apiUrl: mock.baseUrl }).pipe(
      Layer.provide(FetchHttpClient.layer)
    )
  )
)

const outcome = await Effect.runPromise(
  program.pipe(
    Effect.map((response) => ({ ok: true as const, text: response.text })),
    Effect.catch((error) => Effect.succeed({ ok: false as const, tag: error.reason._tag }))
  )
)

await mock.close()

const seen = fs
  .readFileSync(mockLog, "utf8")
  .split("\n")
  .filter((line) => line.trim().length > 0)
  .slice(before)
  .map((line) => JSON.parse(line) as Record<string, unknown>)

process.stdout.write(
  [
    `provider call: ${outcome.ok ? "succeeded" : `failed with ${outcome.tag}`}`,
    ...seen.map((request) => `mock saw: ${String(request.method)} ${String(request.path)} -> ${String(request.rejected ?? "accepted")}`),
    ""
  ].join("\n")
)
