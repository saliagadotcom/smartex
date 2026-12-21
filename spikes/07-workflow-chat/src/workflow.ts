import { Chat, LanguageModel, type Response } from 'effect/ai'
import { Effect, Layer, Ref, Schedule, Schema, Stream } from 'effect'
import { ClusterWorkflowEngine, SingleRunner } from 'effect/cluster'
import * as Digest from 'effect/crypto/Digest'
import { SqliteClient } from '@effect/sql-sqlite-node'
import { Activity, Workflow } from 'effect/workflow'
import { toPrompt } from './fixture.js'
import { Store } from './store.js'

const shardingConfig = {
  shardsPerGroup: 1,
  entityMailboxCapacity: 8,
  maxResidentEntities: 1_000,
  entityMessagePollInterval: '10 millis',
  entityReplyPollInterval: '10 millis',
  refreshAssignmentsInterval: '20 millis',
  shardLockRefreshInterval: '100 millis',
  shardLockExpiration: '1 second',
  entityTerminationTimeout: '100 millis',
  entityRegistrationTimeout: '2 seconds'
} as const

export const AnswerTurn = Workflow.make('spike07/AnswerTurn', {
  payload: {
    chatId: Schema.String,
    turnId: Schema.String,
    prompt: Schema.String
  },
  success: Schema.String,
  idempotencyKey: ({ chatId, turnId }) => `${chatId}:${turnId}`
})

// A completed answer activity is memoized by the workflow engine. An activity
// interrupted by a process kill is re-run on replay, which means a second model
// call. The commit activity is separate so a replay that skips the answer can
// still finish the visible turn from the stored result.
const AnswerTurnLive = AnswerTurn.toLayer(
  Effect.fn('answerTurn')(function*({ chatId, turnId, prompt }) {
    const store = yield* Store
    const model = yield* LanguageModel.LanguageModel

    const answer = Activity.make({
      name: 'answer',
      success: Schema.String,
      // A chat Stop must not spend the default ten interrupt retries on the
      // provider. A process kill is not an interrupt and still replays once.
      interruptRetryPolicy: Schedule.recurs(0),
      execute: Effect.gen(function*() {
        yield* store.beginAnswer(chatId, turnId)
        const history = yield* store.context(chatId, turnId)
        const chat =
          history.length === 0 ? yield* Chat.empty : yield* Chat.fromPrompt(toPrompt(history))
        let text = ''
        const stopped = yield* Ref.make(false)
        yield* chat.streamText({ prompt }).pipe(
          Stream.provideService(LanguageModel.LanguageModel, model),
          Stream.interruptWhen(
            store.waitForStop(chatId, turnId).pipe(Effect.tap(() => Ref.set(stopped, true)))
          ),
          Stream.runForEach((part: Response.StreamPart<{}>) =>
            Effect.gen(function*() {
              if (part.type === 'text-start') {
                text = ''
                yield* store.resetAssistant(chatId, turnId)
              } else if (part.type === 'text-delta') {
                text += part.delta
                yield* store.appendDelta(chatId, turnId, part.delta)
              }
            })
          ),
          Effect.orDie
        )
        // A cooperative stop ends the stream normally; turn it into an
        // interrupt so the commit activity never marks the turn complete.
        if (yield* Ref.get(stopped)) return yield* Effect.interrupt
        return text
      }).pipe(
        // The label is application-owned. Workflow has no stopped status.
        Effect.onInterrupt(() => store.endTurn(chatId, turnId, 'stopped').pipe(Effect.orDie))
      )
    })

    const text = yield* answer
    yield* Activity.make({
      name: 'commit',
      execute: store.recordAnswer(chatId, turnId, text)
    })
    return text
  })
)

export const makeLayer = (
  filename: string,
  model: Layer.Layer<LanguageModel.LanguageModel>
) =>
  AnswerTurnLive.pipe(
    Layer.provideMerge(Store.layer),
    Layer.provideMerge(model),
    Layer.provideMerge(ClusterWorkflowEngine.layer),
    Layer.provideMerge(SingleRunner.layer({ runnerStorage: 'memory', shardingConfig })),
    Layer.provideMerge(SqliteClient.layer({ filename, busyTimeout: '1 second' })),
    Layer.provide(Digest.layerWebCrypto)
  )
