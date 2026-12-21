import * as path from "node:path"

export const SPIKE_ROOT = path.resolve(import.meta.dirname, "..")
export const OUT_DIR = path.join(SPIKE_ROOT, "out")
export const RESULTS_DIR = path.join(SPIKE_ROOT, "results")
export const ROOT_ENV = path.resolve(SPIKE_ROOT, "../../.env")

/** The only endpoint this spike is allowed to call live. */
export const LIVE_ENDPOINT = "https://api.fireworks.ai/inference/v1/chat/completions"
export const LIVE_BASE_URL = "https://api.fireworks.ai/inference/v1"

/** The only model this spike is allowed to call live. */
export const MODEL_ID = "accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast"

/** Hard cap on generated tokens per request. */
export const MAX_GENERATED_TOKENS = 512

/** Hard cap on live POSTs for the whole spike, including debugging. */
export const LIVE_REQUEST_LIMIT = 10

export const REQUEST_TIMEOUT_MS = 60_000

/**
 * DeepSeek V4.1 on Fireworks reasons by default at the "high" tier. The spike
 * turns reasoning off so every leg measures the same plain chat turn and the
 * 512-token cap is spent on the answer rather than on thinking.
 */
export const REASONING_EFFORT = "none"

export const PROVIDER_IDS = ["direct", "effect", "effect-compat", "pi"] as const
export type ProviderId = (typeof PROVIDER_IDS)[number]

export const SCENARIO_IDS = ["simple", "stream", "json"] as const
export type ScenarioId = (typeof SCENARIO_IDS)[number]

export function endpointFor(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/chat/completions`
}
