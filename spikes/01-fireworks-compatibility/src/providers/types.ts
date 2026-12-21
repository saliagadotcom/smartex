import type { ErrorKind } from "../classify"
import type { ProviderId, ScenarioId } from "../config"
import type { Scenario } from "../scenarios"

export interface Usage {
  readonly input: number
  readonly output: number
  readonly total: number
}

/** Wall-clock timings. `ttftMs` is set only for streamed requests. */
export interface Timing {
  ttftMs?: number
}

export interface ChatOutcome {
  readonly provider: ProviderId
  readonly scenario: ScenarioId
  readonly ok: boolean
  readonly text?: string
  readonly jsonValid?: boolean
  readonly usage?: Usage
  readonly finishReason?: string
  readonly ttftMs?: number
  readonly totalMs: number
  readonly chunks?: number
  readonly notes?: ReadonlyArray<string>
  readonly error?: { readonly kind: ErrorKind; readonly status?: number }
}

export interface ProviderInput {
  readonly scenario: Scenario
  readonly modelId: string
  /** Full chat-completions URL, always `${baseUrl}/chat/completions`. */
  readonly endpoint: string
  /** Base URL in the form both SDKs expect, such as `https://api.fireworks.ai/inference/v1`. */
  readonly baseUrl: string
  readonly apiKey: string
  readonly signal: AbortSignal
  readonly timing: Timing
}

export interface Provider {
  readonly id: ProviderId
  readonly label: string
  run(input: ProviderInput): Promise<ChatOutcome>
}
