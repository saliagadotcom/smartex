import { Effect, Exit, Layer, Option, Schema } from 'effect'
import { ClusterWorkflowEngine, SingleRunner } from 'effect/cluster'
import * as Digest from 'effect/crypto/Digest'
import { SqlClient } from 'effect/sql'
import { SqliteClient } from '@effect/sql-sqlite-node'
import { Activity, DurableDeferred, Workflow } from 'effect/workflow'
import { books, planId } from './books.js'
import { countBooks, migrate } from './db.js'
import { event } from './events.js'
import { shelve } from './shelve.js'

const Rating = DurableDeferred.make('reading-rating', { success: Schema.Int })

const Plan = Workflow.make('spike05/ReadingPlan', {
  payload: { planId: Schema.String },
  success: Schema.Int,
  idempotencyKey: ({ planId }) => planId
})

const PlanLive = Plan.toLayer(
  Effect.fn('readingPlan')(function*() {
    for (const book of books) {
      yield* Activity.make({ name: `shelve-${book.id}`, execute: shelve('workflow', book).pipe(Effect.orDie) })
    }
    const rating = yield* DurableDeferred.await(Rating)
    yield* Activity.make({
      name: 'record-rating',
      execute: Effect.gen(function*() {
        const sql = yield* SqlClient.SqlClient
        yield* sql`UPDATE reading_list SET status = 'read', rating = ${rating}`
        event('rated', { rating })
      }).pipe(Effect.orDie)
    })
    return rating
  })
)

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

export const makeLayer = (filename: string) =>
  PlanLive.pipe(
    Layer.provideMerge(ClusterWorkflowEngine.layer),
    Layer.provideMerge(SingleRunner.layer({ runnerStorage: 'memory', shardingConfig })),
    Layer.provideMerge(SqliteClient.layer({ filename, busyTimeout: '1 second' })),
    Layer.provide(Digest.layerWebCrypto)
  )

const stateOf = (result: Option.Option<Workflow.Result<number, never>>): string =>
  Option.isNone(result) ? 'absent' : result.value._tag === 'Complete' ? 'complete' : 'suspended'

export const start = Effect.gen(function*() {
  yield* migrate
  const executionId = yield* Plan.executionId({ planId })
  event('execution', { executionId })
  yield* Plan.execute({ planId }, { discard: true })
  yield* Effect.never
})

// A new process re-attaches by the same idempotency key, releases the durable
// rating, and waits for the stored execution to finish.
export const resume = Effect.gen(function*() {
  yield* migrate
  const executionId = yield* Plan.executionId({ planId })
  event('execution', { executionId })
  event('poll', { state: stateOf(yield* Plan.poll(executionId)) })
  yield* Plan.execute({ planId }, { discard: true })
  yield* Effect.sleep('1 second')
  const token = DurableDeferred.tokenFromExecutionId(Rating, { workflow: Plan, executionId })
  yield* DurableDeferred.succeed(Rating, { token, value: 4 })
  event('rating-signalled', { rating: 4 })
  for (let i = 0; i < 300; i++) {
    const result = yield* Plan.poll(executionId)
    if (Option.isSome(result) && result.value._tag === 'Complete') {
      if (Exit.isFailure(result.value.exit)) {
        event('complete', { ok: false })
        return yield* Effect.fail('workflow failed')
      }
      event('complete', { ok: true, rating: result.value.exit.value })
      return
    }
    yield* Effect.sleep('100 millis')
  }
  return yield* Effect.fail('workflow did not complete')
})

export const verify = Effect.gen(function*() {
  yield* migrate
  const executionId = yield* Plan.executionId({ planId })
  event('verified', {
    state: stateOf(yield* Plan.poll(executionId)),
    books: yield* countBooks
  })
  yield* Effect.sleep('500 millis')
})
