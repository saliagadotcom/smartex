import { Chat, LanguageModel } from 'effect/ai'
import { Effect, Layer, Ref, Stream } from 'effect'
import { Arm } from './arm.js'
import { chatId, seedPrompt, view, type DisplayView, type TurnStatus } from '../fixture.js'

// Chat arm: Chat.Persisted owns the transcript. The only extra state is the
// in-process display used to attach readers; nothing here survives a restart.
export const layer: Layer.Layer<Arm, never, Chat.Persistence | LanguageModel.LanguageModel> = Layer.effect(
  Arm,
  Effect.gen(function*() {
    const persistence = yield* Chat.Persistence
    const model = yield* LanguageModel.LanguageModel
    const displays = yield* Ref.make<Record<string, DisplayView>>({})

    const generate = (chat: Chat.Chat, prompt: string) =>
      chat
        .generateText({ prompt })
        .pipe(Effect.provideService(LanguageModel.LanguageModel, model), Effect.orDie, Effect.map((r) => ({ text: r.text })))

    const stream = (chat: Chat.Chat, prompt: string) =>
      chat.streamText({ prompt }).pipe(Stream.provideService(LanguageModel.LanguageModel, model))

    const update = (turnId: string, f: (current: DisplayView) => DisplayView) =>
      Ref.update(displays, (all) => ({ ...all, [turnId]: f(all[turnId] ?? { text: '', status: 'idle' }) }))

    return Arm.of({
      name: 'chat',
      open: persistence.getOrCreate(chatId).pipe(Effect.orDie),
      seed: (chat) =>
        Effect.gen(function*() {
          const history = yield* Ref.get(chat.history)
          if (history.content.length === 0) {
            yield* generate(chat, seedPrompt)
          }
        }),
      beginTurn: (turnId) => update(turnId, () => ({ text: '', status: 'streaming' })),
      onPart: (turnId, part) =>
        part.type === 'text-delta' ? update(turnId, (d) => ({ ...d, text: d.text + part.delta })) : Effect.void,
      recordAnswer: () => Effect.void,
      endTurn: (turnId, status: TurnStatus) => update(turnId, (d) => ({ ...d, status })),
      display: (turnId) =>
        Ref.get(displays).pipe(Effect.map((all) => all[turnId] ?? { text: '', status: 'idle' as const })),
      history: (chat) => Ref.get(chat.history).pipe(Effect.map(view)),
      turns: Effect.succeed([]),
      attempts: Effect.succeed(0),
      branch: (chat) =>
        chat.exportJson.pipe(
          Effect.orDie,
          Effect.flatMap((json) => Chat.fromJson(json)),
          Effect.orDie
        ),
      generate,
      stream
    })
  })
)
