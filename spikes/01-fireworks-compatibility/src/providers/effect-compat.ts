import { OpenAiClient, OpenAiLanguageModel } from "@effect/ai-openai-compat"
import { Effect, Layer, Redacted, Schema, Stream } from "effect"
import { LanguageModel, type Response as AiResponse } from "effect/ai"
import { FetchHttpClient } from "effect/http"
import type { ErrorKind } from "../classify"
import { MAX_GENERATED_TOKENS, REASONING_EFFORT, REQUEST_TIMEOUT_MS } from "../config"
import { logDebug } from "../debug"
import { isSampleJson } from "../scenarios"
import type { ChatOutcome, Provider, ProviderInput, Usage } from "./types"

/**
 * The shipped Effect 4 provider for OpenAI-compatible chat completions. This is
 * the package that speaks `/chat/completions`; `@effect/ai-openai` is the
 * Responses API and cannot call this endpoint.
 */

const strictFetch: typeof globalThis.fetch = (input, init) =>
  globalThis.fetch(input, { ...init, redirect: "error" })

const SampleSchema = Schema.Struct({
  label: Schema.String,
  count: Schema.Int,
  tags: Schema.Array(Schema.String)
})

function promptOf(input: ProviderInput) {
  return [
    { role: "system" as const, content: input.scenario.system },
    { role: "user" as const, content: input.scenario.user }
  ]
}

function usageOf(usage: AiResponse.Usage): Usage {
  const input = usage.inputTokens.total ?? 0
  const output = usage.outputTokens.total ?? 0
  return { input, output, total: input + output }
}

function classify(error: unknown): { kind: ErrorKind } {
  if (typeof error === "object" && error !== null && "reason" in error) {
    const reason = (error as { reason?: { _tag?: string } }).reason
    switch (reason?._tag) {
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

export const effectCompatProvider: Provider = {
  id: "effect-compat",
  label: "Effect 4 AI (@effect/ai-openai-compat, shipped provider)",
  async run(input) {
    const started = performance.now()
    const markFirstDelta = (part: { readonly type: string }) =>
      Effect.sync(() => {
        if (part.type === "text-delta" && input.timing.ttftMs === undefined) {
          input.timing.ttftMs = Math.round(performance.now() - started)
        }
      })

    const program = Effect.gen(function*() {
      const model = yield* LanguageModel.LanguageModel
      if (input.scenario.jsonSchema !== undefined) {
        const response = yield* model.generateObject({
          objectName: input.scenario.jsonSchema.name,
          prompt: promptOf(input),
          schema: SampleSchema
        })
        return {
          text: JSON.stringify(response.value),
          jsonValid: isSampleJson(response.value),
          usage: usageOf(response.usage),
          finishReason: response.finishReason,
          chunks: undefined
        }
      }
      if (input.scenario.stream) {
        const parts = Array.from(
          yield* model
            .streamText({ prompt: promptOf(input) })
            .pipe(Stream.tap(markFirstDelta), Stream.runCollect)
        )
        const text = parts
          .filter((part): part is AiResponse.TextDeltaPart => part.type === "text-delta")
          .map((part) => part.delta)
          .join("")
        const finish = parts.find((part): part is AiResponse.FinishPart => part.type === "finish")
        return {
          text,
          jsonValid: undefined,
          usage: finish === undefined ? undefined : usageOf(finish.usage),
          finishReason: finish?.reason ?? "unknown",
          chunks: parts.filter((part) => part.type === "text-delta").length
        }
      }
      const response = yield* model.generateText({ prompt: promptOf(input) })
      return {
        text: response.text,
        jsonValid: undefined,
        usage: usageOf(response.usage),
        finishReason: response.finishReason,
        chunks: undefined
      }
    })

    const outcome = await Effect.runPromise(
      program.pipe(
        Effect.timeout(REQUEST_TIMEOUT_MS),
        Effect.map((value) => ({ ok: true as const, value })),
        Effect.catch((error) => {
          logDebug("effect-compat.run", error)
          return Effect.succeed({ ok: false as const, error })
        }),
        Effect.provide(
          OpenAiLanguageModel.model(input.modelId, {
            max_output_tokens: MAX_GENERATED_TOKENS,
            reasoning_effort: REASONING_EFFORT
          })
        ),
        Effect.provide(
          OpenAiClient.layer({
            apiKey: Redacted.make(input.apiKey),
            apiUrl: input.baseUrl
          }).pipe(Layer.provide(FetchHttpClient.layer))
        ),
        Effect.provideService(FetchHttpClient.Fetch, strictFetch)
      )
    )

    if (!outcome.ok) {
      return {
        provider: "effect-compat",
        scenario: input.scenario.id,
        ok: false,
        totalMs: Math.round(performance.now() - started),
        ttftMs: input.timing.ttftMs,
        error: classify(outcome.error)
      } satisfies ChatOutcome
    }

    const value = outcome.value
    return {
      provider: "effect-compat",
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
