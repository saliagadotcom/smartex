import { normalizeContext, type Model } from "@earendil-works/pi-ai"
import { stream } from "@earendil-works/pi-ai/api/openai-completions"
import { classifyStatus, type ErrorKind } from "../classify"
import { MAX_GENERATED_TOKENS, REASONING_EFFORT, REQUEST_TIMEOUT_MS } from "../config"
import { logDebug } from "../debug"
import { isSampleJson } from "../scenarios"
import type { ChatOutcome, Provider, ProviderInput, Usage } from "./types"

/**
 * This is the model layer Rivet's `@rivet-dev/pi` 0.5.9 pins and drives
 * (`@earendil-works/pi-ai` 1.7.0). The actor and its retry policy are left out
 * on purpose: the spike must not retry, and the actor would also add storage,
 * an engine and a turn loop that say nothing about provider compatibility.
 *
 * Pi's own catalog routes this model through `anthropic-messages`. The spike
 * pins `openai-completions` on the same model id so every leg posts to the same
 * endpoint, and records the catalog mismatch as a finding.
 */

const strictFetch: typeof globalThis.fetch = (input, init) =>
  globalThis.fetch(input, { ...init, redirect: "error" })

function modelFor(input: ProviderInput): Model<"openai-completions"> {
  return {
    id: input.modelId,
    name: "Fireworks DeepSeek V4.1 Flash 1017 Ultra-fast (spike)",
    api: "openai-completions",
    provider: "fireworks",
    baseUrl: input.baseUrl,
    reasoning: true,
    input: ["text"],
    cost: { input: 1.2, output: 4.8, cacheRead: 0.024, cacheWrite: 0 },
    contextWindow: 1_000_000,
    maxTokens: 384_000,
    compat: { supportsStore: false, supportsReasoningEffort: false }
  }
}

function usageOf(usage: { input: number; output: number; totalTokens: number }): Usage {
  return { input: usage.input, output: usage.output, total: usage.totalTokens }
}

export const piProvider: Provider = {
  id: "pi",
  label: "Rivet model layer (@earendil-works/pi-ai openai-completions)",
  async run(input) {
    const started = performance.now()
    const signal = AbortSignal.any([input.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
    let status: number | undefined

    try {
      const events = stream(
        modelFor(input),
        normalizeContext({
          systemPrompt: input.scenario.system,
          messages: [{ role: "user", content: input.scenario.user, timestamp: Date.now() }]
        }),
        {
          apiKey: input.apiKey,
          maxTokens: MAX_GENERATED_TOKENS,
          signal,
          fetch: strictFetch,
          onResponse: (response) => {
            status = response.status
          },
          samplingParams: {
            reasoning_effort: REASONING_EFFORT,
            ...(input.scenario.jsonSchema === undefined
              ? {}
              : { response_format: { type: "json_schema", json_schema: input.scenario.jsonSchema } })
          }
        }
      )

      let text = ""
      let chunks = 0
      let failure: ErrorKind | undefined

      for await (const event of events) {
        if (event.type === "text_delta") {
          if (event.delta.length === 0) continue
          if (input.timing.ttftMs === undefined) input.timing.ttftMs = Math.round(performance.now() - started)
          text += event.delta
          chunks += 1
        } else if (event.type === "error") {
          logDebug("pi.stream.event", event.error.errorMessage ?? event.reason)
          const match = /(?:^|\D)([45]\d\d)(?:\D|$)/.exec(event.error.errorMessage ?? "")
          status = status ?? (match === null ? undefined : Number.parseInt(match[1] ?? "", 10))
          failure = status === undefined ? "network" : classifyStatus(status, event.error.errorMessage)
        }
      }

      if (failure !== undefined) {
        return {
          provider: "pi",
          scenario: input.scenario.id,
          ok: false,
          totalMs: Math.round(performance.now() - started),
          ttftMs: input.timing.ttftMs,
          error: { kind: failure, ...(status === undefined ? {} : { status }) }
        } satisfies ChatOutcome
      }

      const final = await events.result()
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
        provider: "pi",
        scenario: input.scenario.id,
        ok: text.length > 0 && final.stopReason !== "error",
        text,
        ...(jsonValid === undefined ? {} : { jsonValid }),
        usage: usageOf(final.usage),
        finishReason: final.stopReason,
        ttftMs: input.timing.ttftMs,
        totalMs: Math.round(performance.now() - started),
        chunks,
        ...(final.stopReason === "length" ? { notes: ["stopped at the token cap"] } : {})
      } satisfies ChatOutcome
    } catch (error) {
      logDebug("pi.run", error)
      const message = error instanceof Error ? error.message : ""
      const match = /(?:^|\D)([45]\d\d)(?:\D|$)/.exec(message)
      const parsed = match === null ? undefined : Number.parseInt(match[1] ?? "", 10)
      const kind: ErrorKind =
        error instanceof Error && error.name === "AbortError"
          ? "timeout"
          : parsed === undefined
            ? "network"
            : classifyStatus(parsed)
      return {
        provider: "pi",
        scenario: input.scenario.id,
        ok: false,
        totalMs: Math.round(performance.now() - started),
        ttftMs: input.timing.ttftMs,
        error: { kind, ...(parsed === undefined ? {} : { status: parsed }) }
      } satisfies ChatOutcome
    }
  }
}
