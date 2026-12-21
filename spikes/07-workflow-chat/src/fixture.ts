import type { Prompt } from 'effect/ai'
import { Schema } from 'effect'

// One standalone synthetic book club. The driver and the workflow share these
// strings, so a canned reply cannot hide a wrong prompt.
export const mainChat = 'bookclub-1'
export const sideChat = 'bookclub-1-side'
export const seedPrompt = 'Which book?'
export const seedAnswer = 'The Glass Orchard.'
export const meetingPrompt = 'When is the club meeting?'
export const meetingChunks = ['Tuesday', ' at ', 'seven.'] as const
export const meetingAnswer = meetingChunks.join('')
export const sidePrompt = 'What is the title?'
export const sideAnswer = 'Side: The Glass Orchard.'
export const followUpPrompt = 'Still there?'
export const followUpAnswer = 'Yes.'

// Status is application-owned. Workflow has no turn status.
export const TurnStatusSchema = Schema.Literals([
  'streaming',
  'complete',
  'stopped',
  'interrupted',
  'failed'
])
export type TurnStatus = typeof TurnStatusSchema.Type

export const MessageSchema = Schema.Struct({ role: Schema.String, text: Schema.String })
export interface MessageView {
  readonly role: string
  readonly text: string
}

export const TurnSchema = Schema.Struct({
  id: Schema.String,
  chatId: Schema.String,
  prompt: Schema.String,
  status: TurnStatusSchema,
  providerAttempts: Schema.Number,
  executionId: Schema.String
})
export interface TurnView {
  readonly id: string
  readonly chatId: string
  readonly prompt: string
  readonly status: TurnStatus
  readonly providerAttempts: number
  readonly executionId: string
}

export const StoredMessageSchema = Schema.Struct({
  turnId: Schema.String,
  role: Schema.String,
  text: Schema.String
})
export interface StoredMessageView {
  readonly turnId: string
  readonly role: string
  readonly text: string
}

export const DisplaySchema = Schema.Struct({ text: Schema.String, status: TurnStatusSchema })
export interface DisplayView {
  readonly text: string
  readonly status: TurnStatus
}

const textOf = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part: { readonly type: string; readonly text?: string }) =>
      part.type === 'text' ? part.text ?? '' : ''
    )
    .join('')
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

export const toPrompt = (messages: ReadonlyArray<MessageView>) =>
  messages.map((message) => ({
    role: message.role as 'user' | 'assistant',
    content: message.text
  }))
