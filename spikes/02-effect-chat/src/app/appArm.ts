import { Chat, LanguageModel } from 'effect/ai'
import { Effect, Layer, Ref, Stream } from 'effect'
import { Arm } from './arm.js'
import { Store } from './store.js'
import { seedPrompt, view, type TurnStatus } from '../fixture.js'

const rebuild = (messages: ReadonlyArray<{ readonly role: string; readonly text: string }>) =>
  messages.length === 0
    ? Chat.empty
    : Chat.fromPrompt(messages.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.text })))

// App arm: plain SQL rows own the transcript, status and attempt count. Chat is
// rebuilt from those rows on every open and only holds the in-memory history.
export const layer: Layer.Layer<Arm, never, Store | LanguageModel.LanguageModel> = Layer.effect(
  Arm,
  Effect.gen(function*() {
    const store = yield* Store
    const model = yield* LanguageModel.LanguageModel

    const generate = (chat: Chat.Chat, prompt: string) =>
      chat
        .generateText({ prompt })
        .pipe(Effect.provideService(LanguageModel.LanguageModel, model), Effect.orDie, Effect.map((r) => ({ text: r.text })))

    const stream = (chat: Chat.Chat, prompt: string) =>
      chat.streamText({ prompt }).pipe(Stream.provideService(LanguageModel.LanguageModel, model))

    return Arm.of({
      name: 'app',
      open: Effect.gen(function*() {
        yield* store.migrate
        yield* store.sweep
        const history = yield* store.loadHistory
        return yield* rebuild(history)
      }),
      seed: (chat) =>
        Effect.gen(function*() {
          const history = yield* store.loadHistory
          if (history.length === 0) {
            yield* store.beginTurn('seed', seedPrompt)
            const response = yield* generate(chat, seedPrompt)
            yield* store.recordAnswer('seed', response.text)
          }
        }),
      beginTurn: store.beginTurn,
      onPart: (turnId, part) =>
        part.type === 'text-start'
          ? store.appendDelta(turnId, '')
          : part.type === 'text-delta'
            ? store.appendDelta(turnId, part.delta)
            : Effect.void,
      recordAnswer: store.recordAnswer,
      endTurn: (turnId, status: TurnStatus) => store.endTurn(turnId, status),
      display: store.display,
      history: (chat) => Ref.get(chat.history).pipe(Effect.map(view)),
      turns: store.loadTurns,
      attempts: store.attempts,
      branch: (chat) =>
        Ref.get(chat.history).pipe(
          Effect.map(view),
          Effect.flatMap((history) => rebuild(history))
        ),
      generate,
      stream
    })
  })
)
