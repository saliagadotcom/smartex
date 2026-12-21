import { isDeepStrictEqual } from "node:util"

// Only the prompt goes to a future provider. The answer key stays local.
export const fixtures = [
  {
    id: "invoice",
    prompt: "A club buys three books at 125 cents each and gets 25 cents off the order. Return only JSON with numeric quantity and totalCents.",
    expected: { quantity: 3, totalCents: 350 }
  },
  {
    id: "correction",
    prompt: "The club meets Tuesday at 19:00. Update: moved to Friday at the same time. Return only JSON with the current day (full English name) and time (HH:MM).",
    expected: { day: "Friday", time: "19:00" }
  },
  {
    id: "missing",
    prompt: "The reading room opens at 09:00 and closes at 17:00. Use only this notice. Return only JSON with address, using null when unknown.",
    expected: { address: null }
  },
  {
    id: "feedback",
    prompt: "Classify: I love the book, but the text is too small. Return only JSON with topic (readability, price, delivery) and sentiment (positive, negative, mixed).",
    expected: { topic: "readability", sentiment: "mixed" }
  },
  {
    id: "notice",
    prompt: "The club will meet on 2027-01-06. The venue is Cedar Hall. Summarize as JSON with only date (YYYY-MM-DD) and venue (exact name).",
    expected: { date: "2027-01-06", venue: "Cedar Hall" }
  }
] as const

export function score(fixture: typeof fixtures[number], text: string) {
  let answer: unknown
  try {
    answer = JSON.parse(text)
  } catch {
    return { parsed: false, correct: false }
  }
  return { parsed: true, correct: isDeepStrictEqual(answer, fixture.expected) }
}
