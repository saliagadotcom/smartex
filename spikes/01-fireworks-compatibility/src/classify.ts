export type ErrorKind =
  | "auth"
  | "quota"
  | "rate-limit"
  | "http"
  | "network"
  | "timeout"
  | "parse"
  | "validation"
  | "budget"

/**
 * Classifies a failure from its HTTP status, without keeping the provider body.
 * The body is inspected only for the quota markers Fireworks uses, never stored
 * or printed.
 */
export function classifyStatus(status: number, bodyText?: string): ErrorKind {
  if (status === 401 || status === 403) return "auth"
  if (status === 402) return "quota"
  if (status === 429) return "rate-limit"
  if (bodyText !== undefined && /quota|insufficient_quota|billing/i.test(bodyText)) return "quota"
  return "http"
}

export function isStopKind(kind: ErrorKind): boolean {
  return kind === "auth" || kind === "quota" || kind === "rate-limit"
}
