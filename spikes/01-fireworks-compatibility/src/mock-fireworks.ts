import * as fs from "node:fs"
import * as http from "node:http"
import * as path from "node:path"
import { MODEL_ID, OUT_DIR } from "./config"

/**
 * A local stand-in for the Fireworks chat-completions endpoint. It follows the
 * parts of the published API this spike depends on:
 *
 * - `POST /inference/v1/chat/completions` only; every other path answers 404.
 * - Bearer auth is required (`offline-mock-key`), so the 401 path can be tested
 *   without a live call.
 * - `max_tokens` and `max_completion_tokens` are accepted as aliases, and both
 *   are capped at 512.
 * - `response_format: { type: "json_schema" }` returns a conforming object.
 * - Streaming sends role, content deltas, one final chunk with `finish_reason`
 *   and `usage`, then `data: [DONE]`.
 *
 * It records request metadata (never header values) to `out/mock-requests.jsonl`.
 */

export const MOCK_KEY = "offline-mock-key"

export interface MockServer {
  readonly port: number
  readonly baseUrl: string
  close(): Promise<void>
}

const numbers = [
  "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen", "twenty",
  "twenty-one", "twenty-two", "twenty-three", "twenty-four", "twenty-five", "twenty-six", "twenty-seven",
  "twenty-eight", "twenty-nine", "thirty", "thirty-one", "thirty-two", "thirty-three", "thirty-four",
  "thirty-five", "thirty-six", "thirty-seven", "thirty-eight", "thirty-nine", "forty"
]

const sampleJson = { label: "sample-a", count: 3, tags: ["alpha", "beta"] }

function record(line: Record<string, unknown>): void {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.appendFileSync(
    path.join(OUT_DIR, "mock-requests.jsonl"),
    `${JSON.stringify({ at: new Date().toISOString(), ...line })}\n`
  )
}

function errorBody(message: string, code: string): string {
  return JSON.stringify({ error: { message, type: "invalid_request_error", code } })
}

function contentFor(body: Record<string, unknown>): { text: string; chunks: ReadonlyArray<string> } {
  const format = body.response_format as { type?: string } | null | undefined
  if (format?.type === "json_schema" || format?.type === "json_object") {
    const text = JSON.stringify(sampleJson)
    return { text, chunks: [text] }
  }
  const messages = (body.messages ?? []) as ReadonlyArray<{ role?: string; content?: unknown }>
  const prompt = messages.map((message) => String(message.content ?? "")).join("\n")
  if (/one to forty/i.test(prompt)) {
    return { text: numbers.join(", "), chunks: numbers.map((word, index) => `${index === 0 ? "" : ", "}${word}`) }
  }
  return { text: "Red, yellow, and blue.", chunks: ["Red, ", "yellow, ", "and blue."] }
}

function usageFor(text: string): Record<string, number> {
  const output = Math.max(1, Math.ceil(text.length / 4))
  const input = 32
  return { prompt_tokens: input, completion_tokens: output, total_tokens: input + output }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export async function startMockServer(): Promise<MockServer> {
  const deltaDelayMs = Number.parseInt(process.env.MOCK_DELAY_MS ?? "15", 10)

  const server = http.createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1")
      const chunks: Array<Buffer> = []
      for await (const chunk of request) chunks.push(chunk as Buffer)
      const rawBody = Buffer.concat(chunks).toString("utf8")

      if (request.method !== "POST" || url.pathname !== "/inference/v1/chat/completions") {
        record({ method: request.method, path: url.pathname, rejected: "route" })
        response.writeHead(404, { "content-type": "application/json" })
        response.end(errorBody(`no route ${url.pathname}`, "not_found"))
        return
      }

      const auth = request.headers.authorization
      if (auth !== `Bearer ${MOCK_KEY}`) {
        record({ path: url.pathname, rejected: "auth" })
        response.writeHead(401, { "content-type": "application/json" })
        response.end(errorBody("invalid api key", "invalid_api_key"))
        return
      }

      let body: Record<string, unknown>
      try {
        body = JSON.parse(rawBody) as Record<string, unknown>
      } catch {
        record({ path: url.pathname, rejected: "json" })
        response.writeHead(400, { "content-type": "application/json" })
        response.end(errorBody("body is not JSON", "invalid_json"))
        return
      }

      const maxTokens = body.max_tokens ?? body.max_completion_tokens
      const stream = body.stream === true
      const format = body.response_format as
        | { type?: string; json_schema?: unknown }
        | null
        | undefined

      record({
        path: url.pathname,
        model: body.model,
        stream,
        maxTokens,
        maxTokensField:
          typeof body.max_tokens === "number"
            ? "max_tokens"
            : typeof body.max_completion_tokens === "number"
              ? "max_completion_tokens"
              : null,
        responseFormat: format?.type ?? null,
        reasoningEffort: body.reasoning_effort ?? null,
        hasTools: Array.isArray(body.tools) && body.tools.length > 0,
        messageCount: Array.isArray(body.messages) ? body.messages.length : 0,
        rejected: null
      })

      const reject = (status: number, message: string, code: string) => {
        response.writeHead(status, { "content-type": "application/json" })
        response.end(errorBody(message, code))
      }

      if (body.model !== MODEL_ID) return reject(404, "model not found", "model_not_found")
      if (Array.isArray(body.tools) && body.tools.length > 0) return reject(400, "tools are not allowed here", "tools")
      if (typeof maxTokens !== "number" || maxTokens > 512) return reject(400, "max_tokens over cap", "max_tokens")
      if (!Array.isArray(body.messages) || body.messages.length === 0) return reject(400, "messages required", "messages")
      if (format?.type === "json_schema" && typeof format.json_schema !== "object") {
        return reject(400, "json_schema required", "response_format")
      }

      const { text, chunks: parts } = contentFor(body)
      const created = Math.floor(Date.now() / 1000)
      const id = `chatcmpl-mock-${created}`

      if (!stream) {
        response.writeHead(200, { "content-type": "application/json" })
        response.end(
          JSON.stringify({
            id,
            object: "chat.completion",
            created,
            model: MODEL_ID,
            choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
            usage: usageFor(text)
          })
        )
        return
      }

      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" })
      const send = (payload: unknown) => response.write(`data: ${JSON.stringify(payload)}\n\n`)
      const base = { id, object: "chat.completion.chunk", created, model: MODEL_ID }

      send({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] })
      for (const part of parts) {
        await delay(deltaDelayMs)
        send({ ...base, choices: [{ index: 0, delta: { content: part }, finish_reason: null }] })
      }
      send({
        ...base,
        choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        usage: usageFor(text)
      })
      response.write("data: [DONE]\n\n")
      response.end()
    })().catch((error: unknown) => {
      record({ path: request.url, rejected: "handler", error: error instanceof Error ? error.name : "unknown" })
      if (!response.headersSent) response.writeHead(500, { "content-type": "application/json" })
      response.end(errorBody("mock handler failed", "mock_error"))
    })
  })

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  if (address === null || typeof address === "string") throw new Error("mock server did not bind a port")

  return {
    port: address.port,
    baseUrl: `http://127.0.0.1:${address.port}/inference/v1`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error === undefined || error === null ? resolve() : reject(error)))
      })
  }
}
