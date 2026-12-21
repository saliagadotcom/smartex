import { Effect, Layer, Schema, Stream } from "effect"
import { AiError, IdGenerator, LanguageModel, Prompt, Response as AiResponse } from "effect/ai"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import type { ErrorKind } from "../classify"
import { MAX_GENERATED_TOKENS, REASONING_EFFORT, REQUEST_TIMEOUT_MS } from "../config"
import { logDebug } from "../debug"
import { isSampleJson } from "../scenarios"
import type { ChatOutcome, Provider, ProviderInput, Timing, Usage } from "./types"

/**
 * Effect 4's pinned OpenAI provider speaks only the Responses API, so this leg
 * implements the `LanguageModel` service over `effect/http` against the
 * chat-completions endpoint. Everything else stays Effect-native: the prompt is
 * a `Prompt`, structured output goes through `Schema`, and errors are `AiError`.
 */

/** A redirect would change the endpoint under us, so refuse one. */
const strictFetch: typeof globalThis.fetch = (input, init) =>
  globalThis.fetch(input, { ...init, redirect: "error" })

const SampleSchema = Schema.Struct({
  label: Schema.String,
  count: Schema.Int,
  tags: Schema.Array(Schema.String)
})

interface CompletionPayload {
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
  readonly usage?: CompletionPayload["usage"]
}

function toUsage(usage: CompletionPayload["usage"]): Usage {
  const input = usage?.prompt_tokens ?? 0
  const output = usage?.completion_tokens ?? 0
  return { input, output, total: usage?.total_tokens ?? input + output }
}

function usagePart(usage: Usage): AiResponse.Usage {
  return AiResponse.Usage.make({
    inputTokens: { total: usage.input },
    outputTokens: { total: usage.output }
  })
}

function finishReasonOf(reason: string | null | undefined): "stop" | "length" | "other" {
  if (reason === "stop") return "stop"
  if (reason === "length") return "length"
  return "other"
}

function chatMessages(prompt: Prompt.Prompt): ReadonlyArray<{ role: string; content: string }> {
  const messages: Array<{ role: string; content: string }> = []
  for (const message of prompt.content) {
    if (message.role !== "system" && message.role !== "user" && message.role !== "assistant") continue
    const content = message.content
    let text = ""
    if (typeof content === "string") {
      text = content
    } else {
      for (const part of content) {
        if (part.type === "text") text += part.text
      }
    }
    messages.push({ role: message.role, content: text })
  }
  return messages
}

function requestBody(
  input: ProviderInput,
  options: LanguageModel.ProviderOptions,
  stream: boolean
): Record<string, unknown> {
  const responseFormat =
    options.responseFormat.type === "json"
      ? {
          type: "json_schema",
          json_schema: {
            name: options.responseFormat.objectName,
            schema: Schema.toJsonSchemaDocument(options.responseFormat.schema).schema
          }
        }
      : undefined

  return {
    model: input.modelId,
    messages: chatMessages(options.prompt),
    max_tokens: MAX_GENERATED_TOKENS,
    reasoning_effort: REASONING_EFFORT,
    stream,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
    ...(responseFormat === undefined ? {} : { response_format: responseFormat })
  }
}

function post(input: ProviderInput, body: Record<string, unknown>): HttpClientRequest.HttpClientRequest {
  return HttpClientRequest.post(input.endpoint).pipe(
    HttpClientRequest.setHeaders({
      authorization: `Bearer ${input.apiKey}`,
      "content-type": "application/json"
    }),
    HttpClientRequest.bodyJsonUnsafe(body)
  )
}

function toAiError(method: string, cause: { readonly message: string }): AiError.AiError {
  logDebug(`effect.transport.${method}`, cause)
  return AiError.make({
    module: "spike/effect-fireworks",
    method,
    reason: new AiError.NetworkError({
      reason: "TransportError",
      method,
      url: "chat-completions",
      description: "http client failure"
    })
  })
}

function httpError(method: string, status: number, body: string): AiError.AiError {
  let parsed: unknown = body
  try {
    parsed = JSON.parse(body) as unknown
  } catch {
    // Keep the raw text as the body.
  }
  logDebug(`effect.http.${status}`, body)
  return AiError.make({
    module: "spike/effect-fireworks",
    method,
    reason: AiError.reasonFromHttpStatus({ status, body: parsed })
  })
}

const execute = (method: string, request: HttpClientRequest.HttpClientRequest) =>
  HttpClient.execute(request).pipe(Effect.mapError((cause) => toAiError(method, cause)))

function makeLanguageModel(input: ProviderInput, timing: Timing, started: number) {
  return LanguageModel.make({
    generateText: (options) =>
      withHttp(Effect.gen(function*() {
        const response = yield* execute("generateText", post(input, requestBody(input, options, false)))
        const text = yield* response.text.pipe(Effect.mapError((cause) => toAiError("generateText", cause)))
        if (response.status >= 400) return yield* httpError("generateText", response.status, text)

        let payload: CompletionPayload
        try {
          payload = JSON.parse(text) as CompletionPayload
        } catch (error) {
          logDebug("effect.generateText.parse", error)
          return yield* AiError.make({
            module: "spike/effect-fireworks",
            method: "generateText",
            reason: new AiError.InvalidResponseError({ description: "chat completion body was not JSON" })
          })
        }
        const choice = payload.choices?.[0]
        const content = choice?.message?.content ?? ""
        return [
          { type: "text", text: content },
          {
            type: "finish",
            reason: finishReasonOf(choice?.finish_reason),
            usage: usagePart(toUsage(payload.usage))
          }
        ] satisfies ReadonlyArray<AiResponse.PartEncoded>
      })),

    streamText: (options) =>
      withHttpStream(
        Stream.unwrap(
          Effect.gen(function*() {
          const response = yield* execute("streamText", post(input, requestBody(input, options, true)))
          if (response.status >= 400) {
            const text = yield* response.text.pipe(
              Effect.mapError((cause) => toAiError("streamText", cause)),
              Effect.orElseSucceed(() => "")
            )
            return yield* httpError("streamText", response.status, text)
          }

          const id = "spike-text"
          const state: {
            started: boolean
            reason: string | null | undefined
            usage: Usage | undefined
          } = { started: false, reason: undefined, usage: undefined }

          const bytes = response.stream.pipe(Stream.mapError((cause) => toAiError("streamText", cause)))
          const lines = Stream.splitLines(Stream.decodeText(bytes))
          return Stream.mapAccumArray(
              () => 0,
              (index: number, lines: ReadonlyArray<string>) => {
                const emitted: Array<AiResponse.StreamPartEncoded> = []
                for (const line of lines) {
                  if (!line.startsWith("data:")) continue
                  const data = line.slice(5).trim()
                  if (data === "" || data === "[DONE]") continue
                  let chunk: StreamChunk
                  try {
                    chunk = JSON.parse(data) as StreamChunk
                  } catch {
                    continue
                  }
                  if (chunk.usage !== undefined) state.usage = toUsage(chunk.usage)
                  const choice = chunk.choices?.[0]
                  const delta = choice?.delta?.content ?? ""
                  if (delta.length > 0) {
                    if (timing.ttftMs === undefined) timing.ttftMs = Math.round(performance.now() - started)
                    if (!state.started) {
                      state.started = true
                      emitted.push({ type: "text-start", id })
                    }
                    emitted.push({ type: "text-delta", id, delta })
                  }
                  if (choice?.finish_reason !== null && choice?.finish_reason !== undefined) {
                    state.reason = choice.finish_reason
                  }
                }
                return [index + 1, emitted]
              },
              {
                onHalt: () => {
                  const usage = state.usage ?? { input: 0, output: 0, total: 0 }
                  const parts: Array<AiResponse.StreamPartEncoded> = []
                  if (state.started) parts.push({ type: "text-end", id })
                  parts.push({ type: "finish", reason: finishReasonOf(state.reason), usage: usagePart(usage) })
                  return parts
                }
              }
            )(lines)
          })
        )
      ),

    supportsSystemMessagesInHistory: Effect.succeed(true)
  }).pipe(Effect.provide(IdGeneratorLayer))
}

const IdGeneratorLayer = Layer.succeed(IdGenerator.IdGenerator, IdGenerator.defaultIdGenerator)
const HttpClientLayer = FetchHttpClient.layer

const withHttp = <A, E>(effect: Effect.Effect<A, E, HttpClient.HttpClient>) =>
  effect.pipe(Effect.provide(HttpClientLayer), Effect.provideService(FetchHttpClient.Fetch, strictFetch))

const withHttpStream = <A, E>(stream: Stream.Stream<A, E, HttpClient.HttpClient>) =>
  stream.pipe(Stream.provide(HttpClientLayer), Stream.provideService(FetchHttpClient.Fetch, strictFetch))

function classify(error: unknown): { kind: ErrorKind } {
  if (error instanceof AiError.AiError) {
    switch (error.reason._tag) {
      case "AuthenticationError":
        return { kind: "auth" }
      case "QuotaExhaustedError":
        return { kind: "quota" }
      case "RateLimitError":
        return { kind: "rate-limit" }
      case "NetworkError":
        return { kind: "network" }
      case "StructuredOutputError":
      case "InvalidOutputError":
      case "InvalidResponseError":
        return { kind: "validation" }
      default:
        return { kind: "http" }
    }
  }
  if (error instanceof Error && error.name === "TimeoutError") return { kind: "timeout" }
  return { kind: "network" }
}

function promptOf(input: ProviderInput): Prompt.Prompt {
  return Prompt.make([
    { role: "system", content: input.scenario.system },
    { role: "user", content: input.scenario.user }
  ])
}

export const effectProvider: Provider = {
  id: "effect",
  label: "Effect 4 AI (custom LanguageModel over effect/http)",
  async run(input) {
    const started = performance.now()
    const program = Effect.gen(function*() {
      const model = yield* makeLanguageModel(input, input.timing, started)
      if (input.scenario.jsonSchema !== undefined) {
        const response = yield* model.generateObject({
          objectName: input.scenario.jsonSchema.name,
          prompt: promptOf(input),
          schema: SampleSchema
        })
        return {
          text: JSON.stringify(response.value),
          jsonValid: isSampleJson(response.value),
          usage: {
            input: response.usage.inputTokens.total ?? 0,
            output: response.usage.outputTokens.total ?? 0,
            total: (response.usage.inputTokens.total ?? 0) + (response.usage.outputTokens.total ?? 0)
          },
          finishReason: response.finishReason,
          chunks: undefined
        }
      }
      if (input.scenario.stream) {
        const parts = Array.from(yield* model.streamText({ prompt: promptOf(input) }).pipe(Stream.runCollect))
        const text = parts
          .filter((part): part is AiResponse.TextDeltaPart => part.type === "text-delta")
          .map((part) => part.delta)
          .join("")
        const finish = parts.find((part): part is AiResponse.FinishPart => part.type === "finish")
        return {
          text,
          jsonValid: undefined,
          usage:
            finish === undefined
              ? undefined
              : {
                  input: finish.usage.inputTokens.total ?? 0,
                  output: finish.usage.outputTokens.total ?? 0,
                  total: (finish.usage.inputTokens.total ?? 0) + (finish.usage.outputTokens.total ?? 0)
                },
          finishReason: finish?.reason ?? "unknown",
          chunks: parts.filter((part) => part.type === "text-delta").length
        }
      }
      const response = yield* model.generateText({ prompt: promptOf(input) })
      return {
        text: response.text,
        jsonValid: undefined,
        usage: {
          input: response.usage.inputTokens.total ?? 0,
          output: response.usage.outputTokens.total ?? 0,
          total: (response.usage.inputTokens.total ?? 0) + (response.usage.outputTokens.total ?? 0)
        },
        finishReason: response.finishReason,
        chunks: undefined
      }
    })

    const outcome = await Effect.runPromise(
      program.pipe(
        Effect.timeout(REQUEST_TIMEOUT_MS),
        Effect.map((value) => ({ ok: true as const, value })),
        Effect.catch((error) => {
          logDebug("effect.run", error)
          return Effect.succeed({ ok: false as const, error })
        })
      )
    )

    if (!outcome.ok) {
      return {
        provider: "effect",
        scenario: input.scenario.id,
        ok: false,
        totalMs: Math.round(performance.now() - started),
        ttftMs: input.timing.ttftMs,
        error: classify(outcome.error)
      } satisfies ChatOutcome
    }

    const value = outcome.value
    return {
      provider: "effect",
      scenario: input.scenario.id,
      ok: value.text.length > 0,
      text: value.text,
      ...(value.jsonValid === undefined ? {} : { jsonValid: value.jsonValid }),
      ...(value.usage === undefined ? {} : { usage: value.usage }),
      finishReason: value.finishReason,
      ttftMs: input.timing.ttftMs,
      totalMs: Math.round(performance.now() - started),
      ...(value.chunks === undefined ? {} : { chunks: value.chunks })
    } satisfies ChatOutcome
  }
}
