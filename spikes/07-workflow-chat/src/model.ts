import { AiError, LanguageModel, Response } from 'effect/ai'
import { Effect, Layer, Option, Queue, Ref, Stream } from 'effect'
import { existsSync } from 'node:fs'
import { event } from './events.js'
import {
  followUpAnswer,
  followUpPrompt,
  lastUserText,
  meetingChunks,
  meetingPrompt,
  seedAnswer,
  seedPrompt,
  sideAnswer,
  sidePrompt,
  view,
  type MessageView
} from './fixture.js'

const usage = { inputTokens: { total: 7 }, outputTokens: { total: 4 } }

export interface ModelCall {
  readonly call: number
  readonly kind: 'generate' | 'stream'
  readonly prompt: string | undefined
  readonly input: ReadonlyArray<MessageView>
  readonly process: string
}

export interface Control {
  readonly releasePath: string
  readonly calls: Ref.Ref<ReadonlyArray<ModelCall>>
  readonly cancelled: Ref.Ref<number>
}

export const makeControl = (releasePath: string): Control => ({
  releasePath,
  calls: Ref.makeUnsafe<ReadonlyArray<ModelCall>>([]),
  cancelled: Ref.makeUnsafe(0)
})

interface Script {
  readonly chunks: ReadonlyArray<string>
  readonly blockAfter?: string | undefined
  readonly error?: string | undefined
}

const scriptFor = (prompt: Parameters<typeof view>[0]): Script => {
  switch (lastUserText(prompt)) {
    case seedPrompt:
      return { chunks: [seedAnswer] }
    case meetingPrompt:
      return { chunks: meetingChunks, blockAfter: meetingChunks[0] }
    case sidePrompt:
      return { chunks: [sideAnswer] }
    case followUpPrompt:
      return { chunks: [followUpAnswer] }
    default:
      return { chunks: [], error: `unexpected prompt: ${String(lastUserText(prompt))}` }
  }
}

const waitForRelease = (path: string) =>
  Effect.gen(function*() {
    while (!existsSync(path)) {
      yield* Effect.sleep('10 millis')
    }
  }).pipe(
    Effect.timeoutOption('10 seconds'),
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.die(new Error('release timeout')),
        onSome: () => Effect.void
      })
    )
  )

const record = (control: Control, kind: 'generate' | 'stream', prompt: Parameters<typeof view>[0]) =>
  Effect.gen(function*() {
    const calls = yield* Ref.get(control.calls)
    const call = calls.length + 1
    const input = view(prompt)
    yield* Ref.set(control.calls, [
      ...calls,
      {
        call,
        kind,
        prompt: lastUserText(prompt),
        input,
        process: process.env.SPIKE_PROCESS ?? 'unknown'
      }
    ])
    event('model.call', { call, kind, prompt: lastUserText(prompt), input })
    return call
  })

// A scripted provider. It reads the last user message, not the call order, so a
// leaked branch or a wrong history changes the answer or fails the run.
export const makeLayer = (control: Control): Layer.Layer<LanguageModel.LanguageModel> =>
  Layer.effect(
    LanguageModel.LanguageModel,
    LanguageModel.make({
      generateText: (options) =>
        Effect.gen(function*() {
          const call = yield* record(control, 'generate', options.prompt)
          const script = scriptFor(options.prompt)
          if (script.error !== undefined) return yield* Effect.die(new Error(script.error))
          if (script.blockAfter !== undefined)
            return yield* Effect.die(new Error('blocked prompt used generateText'))
          return [
            { type: 'text' as const, text: script.chunks.join('') },
            { type: 'finish' as const, reason: 'stop' as const, usage }
          ]
        }),
      streamText: (options) => {
        const prompt = options.prompt
        let call = 0
        return Stream.callback<Response.StreamPartEncoded, AiError.AiError>(
          (queue) =>
            Effect.gen(function*() {
              call = yield* record(control, 'stream', prompt)
              const script = scriptFor(prompt)
              if (script.error !== undefined) return yield* Effect.die(new Error(script.error))
              const id = `answer-${call}`
              Queue.offerUnsafe(queue, { type: 'text-start', id })
              for (const chunk of script.chunks) {
                Queue.offerUnsafe(queue, { type: 'text-delta', id, delta: chunk })
                if (script.blockAfter === chunk) {
                  event('blocked', { call, prefix: chunk })
                  yield* waitForRelease(control.releasePath)
                }
              }
              Queue.offerUnsafe(queue, { type: 'text-end', id })
              Queue.offerUnsafe(queue, { type: 'finish', reason: 'stop', usage })
              Queue.endUnsafe(queue)
            }).pipe(
              Effect.onInterrupt(() =>
                Effect.gen(function*() {
                  yield* Ref.update(control.cancelled, (n) => n + 1)
                  event('provider.cancelled', { call })
                })
              )
            ),
          { bufferSize: 16 }
        )
      }
    })
  )
