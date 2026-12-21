import type { Prompt } from 'effect/ai'
import { Schema } from 'effect'

// One standalone synthetic book club. The driver and both arms share these
// strings, so a canned reply cannot hide a wrong prompt.
export const chatId = 'bookclub-1'
export const seedPrompt = 'Which book?'
export const seedAnswer = 'The Glass Orchard.'
export const meetingPrompt = 'When is the club meeting?'
export const meetingChunks = ['Tuesday', ' at ', 'seven.'] as const
export const meetingAnswer = meetingChunks.join('')
export const sidePrompt = 'What is the title?'
export const sideAnswer = 'Side: The Glass Orchard.'
export const followUpPrompt = 'Still there?'
export const followUpAnswer = 'Yes.'

// Schemas for the values that cross the SQLite boundary. The app arm decodes
// every row it reads, so a malformed status or missing field fails at the edge.
export const TurnStatusSchema = Schema.Literals(['idle', 'streaming', 'complete', 'stopped', 'interrupted', 'failed'])
export type TurnStatus = typeof TurnStatusSchema.Type

export const MessageSchema = Schema.Struct({ role: Schema.String, text: Schema.String })
export interface MessageView {
  readonly role: string
  readonly text: string
}

export const TurnSchema = Schema.Struct({
  id: Schema.String,
  prompt: Schema.String,
  status: TurnStatusSchema,
  providerAttempts: Schema.Number
})
export interface TurnView {
  readonly id: string
  readonly prompt: string
  readonly status: TurnStatus
  readonly providerAttempts: number
}

export const DisplaySchema = Schema.Struct({ text: Schema.String, status: TurnStatusSchema })
export interface DisplayView {
  readonly text: string
  readonly status: TurnStatus
}

const textOf = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((part: { readonly type: string; readonly text?: string }) => (part.type === 'text' ? part.text ?? '' : '')).join('')
}

export const view = (prompt: Prompt.Prompt): ReadonlyArray<MessageView> =>
  prompt.content.map((message) => ({ role: message.role, text: textOf(message.content) }))

export const lastUserText = (prompt: Prompt.Prompt): string | undefined => {
  for (let i = prompt.content.length - 1; i >= 0; i--) {
    const message = prompt.content[i]
    if (message.role === 'user') return textOf(message.content)
  }
  return undefined
}

export const raw = (messages: ReadonlyArray<MessageView>): ReadonlyArray<{ role: string; content: string }> =>
  messages.map((message) => ({ role: message.role, content: message.text }))
