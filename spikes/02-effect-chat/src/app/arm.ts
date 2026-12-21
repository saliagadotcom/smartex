import { Context, type Effect, type Stream } from 'effect'
import { type AiError, type Chat, type Response } from 'effect/ai'
import type { DisplayView, MessageView, TurnStatus, TurnView } from '../fixture.js'

// Everything the shared A-E cases need from a runtime arm. The chat arm answers
// from Chat's own persistence; the app arm answers from application rows.
export interface ArmService {
  readonly name: 'chat' | 'app'
  readonly open: Effect.Effect<Chat.Chat>
  readonly seed: (chat: Chat.Chat) => Effect.Effect<void>
  readonly beginTurn: (turnId: string, prompt: string) => Effect.Effect<void>
  readonly onPart: (turnId: string, part: Response.StreamPart<{}>) => Effect.Effect<void>
  readonly recordAnswer: (turnId: string, text: string) => Effect.Effect<void>
  readonly endTurn: (turnId: string, status: TurnStatus) => Effect.Effect<void>
  readonly display: (turnId: string) => Effect.Effect<DisplayView>
  readonly history: (chat: Chat.Chat) => Effect.Effect<ReadonlyArray<MessageView>>
  readonly turns: Effect.Effect<ReadonlyArray<TurnView>>
  readonly attempts: Effect.Effect<number>
  readonly branch: (chat: Chat.Chat) => Effect.Effect<Chat.Chat>
  readonly generate: (chat: Chat.Chat, prompt: string) => Effect.Effect<{ readonly text: string }>
  readonly stream: (chat: Chat.Chat, prompt: string) => Stream.Stream<Response.StreamPart<{}>, AiError.AiError>
}

export class Arm extends Context.Service<Arm, ArmService>()('spike02/Arm') {}
