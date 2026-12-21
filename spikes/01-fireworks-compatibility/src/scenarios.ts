import type { ScenarioId } from "./config"

/**
 * Synthetic prompts only. Nothing here comes from the repository, the product or
 * a user. Every scenario asks for a short answer so one request stays well under
 * the 512-token cap.
 */
export interface Scenario {
  readonly id: ScenarioId
  readonly stream: boolean
  readonly system: string
  readonly user: string
  /** Present for the structured-JSON scenario. */
  readonly jsonSchema?: {
    readonly name: string
    readonly schema: Record<string, unknown>
  }
}

const sampleSchema = {
  type: "object",
  properties: {
    label: { type: "string" },
    count: { type: "integer" },
    tags: { type: "array", items: { type: "string" } }
  },
  required: ["label", "count", "tags"],
  additionalProperties: false
} as const

export const scenarios: ReadonlyArray<Scenario> = [
  {
    id: "simple",
    stream: false,
    system: "You answer synthetic test prompts in one short sentence.",
    user: "Name the three primary colors."
  },
  {
    id: "stream",
    stream: true,
    system: "You answer synthetic test prompts exactly as instructed, with no preamble.",
    user: "Write the numbers one to forty in words, separated by commas, and nothing else."
  },
  {
    id: "json",
    stream: false,
    system: "You reply with JSON only. No prose, no Markdown fences.",
    user:
      "Return one JSON object with label \"sample-a\", count 3, " +
      "and tags [\"alpha\", \"beta\"]. Use exactly those three keys.",
    jsonSchema: { name: "synthetic_sample", schema: sampleSchema }
  }
]

export function scenarioById(id: ScenarioId): Scenario {
  const scenario = scenarios.find((candidate) => candidate.id === id)
  if (scenario === undefined) throw new Error(`unknown scenario: ${id}`)
  return scenario
}

/** Minimal structural check a caller has to write by hand without a schema layer. */
export function isSampleJson(value: unknown): boolean {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.label === "string" &&
    typeof record.count === "number" &&
    Number.isInteger(record.count) &&
    Array.isArray(record.tags) &&
    record.tags.every((tag) => typeof tag === "string")
  )
}
