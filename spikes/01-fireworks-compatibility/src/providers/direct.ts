import { classifyStatus, type ErrorKind } from "../classify"
import { MAX_GENERATED_TOKENS, REASONING_EFFORT, REQUEST_TIMEOUT_MS } from "../config"
import { logDebug } from "../debug"
import { isSampleJson } from "../scenarios"
import type { ChatOutcome, Provider, ProviderInput, Usage } from "./types"

interface CompletionBody {
  readonly choices?: ReadonlyArray<{
    readonly message?: { readonly content?: string | null }
    readonly finish_reason?: string | null
  }>
  readonly usage?: {
    readonly prompt_tokens?: number
    readonly completion_tokens?: number
    readonly total_tokens?: number
  }
}

interface StreamChunk {
  readonly choices?: ReadonlyArray<{
    readonly delta?: { readonly content?: string | null }
    readonly finish_reason?: string | null
  }>
  readonly usage?: CompletionBody["usage"]
}

function toUsage(usage: CompletionBody["usage"]): Usage | undefined {
  if (usage === undefined) return undefined
  const input = usage.prompt_tokens ?? 0
  const output = usage.completion_tokens ?? 0
  return { input, output, total: usage.total_tokens ?? input + output }
}

function body(input: ProviderInput): Record<string, unknown> {
  const { scenario } = input
  return {
    model: input.modelId,
    messages: [
      { role: "system", content: scenario.system },
      { role: "user", content: scenario.user }
    ],
    max_tokens: MAX_GENERATED_TOKENS,
    reasoning_effort: REASONING_EFFORT,
    stream: scenario.stream,
    ...(scenario.stream ? { stream_options: { include_usage: true } } : {}),
    ...(scenario.jsonSchema === undefined
      ? {}
      : { response_format: { type: "json_schema", json_schema: scenario.jsonSchema } })
  }
}

function failure(
  input: ProviderInput,
  kind: ErrorKind,
  totalMs: number,
  status?: number
): ChatOutcome {
  return {
    provider: "direct",
    scenario: input.scenario.id,
    ok: false,
    totalMs: Math.round(totalMs),
    error: { kind, ...(status === undefined ? {} : { status }) }
  }
}

async function readStream(input: ProviderInput, response: Response, started: number): Promise<ChatOutcome> {
  if (response.body === null) return failure(input, "parse", performance.now() - started)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let text = ""
  let chunks = 0
  let finishReason: string | undefined
  let usage: Usage | undefined

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let boundary = buffer.indexOf("\n\n")
    while (boundary !== -1) {
      const event = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      boundary = buffer.indexOf("\n\n")
      for (const line of event.split("\n")) {
        if (!line.startsWith("data:")) continue
        const data = line.slice(5).trim()
        if (data === "" || data === "[DONE]") continue
        let chunk: StreamChunk
        try {
          chunk = JSON.parse(data) as StreamChunk
        } catch (error) {
          logDebug("direct.stream.json", error)
          return failure(input, "parse", performance.now() - started)
        }
        chunks += 1
        if (chunk.usage !== undefined) usage = toUsage(chunk.usage)
        const choice = chunk.choices?.[0]
        const delta = choice?.delta?.content ?? ""
        if (delta.length > 0) {
          if (input.timing.ttftMs === undefined) input.timing.ttftMs = Math.round(performance.now() - started)
          text += delta
        }
        if (choice?.finish_reason !== null && choice?.finish_reason !== undefined) {
          finishReason = choice.finish_reason
        }
      }
    }
  }

  return {
    provider: "direct",
    scenario: input.scenario.id,
    ok: text.length > 0,
    text,
    finishReason: finishReason ?? "unknown",
    ...(usage === undefined ? {} : { usage }),
    ttftMs: input.timing.ttftMs,
    totalMs: Math.round(performance.now() - started),
    chunks,
    ...(text.length > 0 ? {} : { notes: ["stream produced no text"] })
  }
}

export const directProvider: Provider = {
  id: "direct",
  label: "direct HTTP (fetch + hand-written SSE)",
  async run(input) {
    const started = performance.now()
    const signal = AbortSignal.any([input.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
    try {
      const response = await fetch(input.endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${input.apiKey}`,
          "content-type": "application/json",
          accept: input.scenario.stream ? "text/event-stream" : "application/json"
        },
        body: JSON.stringify(body(input)),
        redirect: "error",
        signal
      })

      if (!response.ok) {
        const text = await response.text().catch(() => "")
        logDebug(`direct.http.${response.status}`, text)
        return failure(input, classifyStatus(response.status, text), performance.now() - started, response.status)
      }

      if (input.scenario.stream) return await readStream(input, response, started)

      const payload = (await response.json()) as CompletionBody
      const choice = payload.choices?.[0]
      const text = choice?.message?.content ?? ""
      const usage = toUsage(payload.usage)
      const jsonValid =
        input.scenario.jsonSchema === undefined
          ? undefined
          : (() => {
              try {
                return isSampleJson(JSON.parse(text) as unknown)
              } catch {
                return false
              }
            })()

      return {
        provider: "direct",
        scenario: input.scenario.id,
        ok: text.length > 0,
        text,
        ...(jsonValid === undefined ? {} : { jsonValid }),
        ...(usage === undefined ? {} : { usage }),
        finishReason: choice?.finish_reason ?? "unknown",
        totalMs: Math.round(performance.now() - started),
        ...(jsonValid === false ? { notes: ["JSON parsed but did not match the requested shape"] } : {})
      }
    } catch (error) {
      logDebug("direct.transport", error)
      const kind: ErrorKind = error instanceof DOMException && error.name === "TimeoutError" ? "timeout" : "network"
      return failure(input, kind, performance.now() - started)
    }
  }
}
