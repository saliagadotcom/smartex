import { Effect, Layer, Schema } from 'effect'
import { ClusterSchema, Entity, SingleRunner } from 'effect/cluster'
import { Rpc } from 'effect/rpc'
import * as Digest from 'effect/crypto/Digest'
import { SqliteClient } from '@effect/sql-sqlite-node'
import { Book, books, shelfId } from './books.js'
import { countBooks, migrate } from './db.js'
import { event } from './events.js'
import { shelve } from './shelve.js'

const shelveRpc = (persisted: boolean) =>
  Rpc.make('Shelve', {
    payload: { book: Book },
    success: Schema.Void,
    primaryKey: ({ book }) => `shelve:${book.id}`
  }).annotate(ClusterSchema.Persisted, persisted)

const Shelf = Entity.make('spike05/Shelf', [shelveRpc(true)])
const ShelfEphemeral = Entity.make('spike05/ShelfEphemeral', [shelveRpc(false)])

const ShelfLive = Shelf.toLayer({
  Shelve: ({ payload }) => shelve('cluster', payload.book).pipe(Effect.orDie)
})

const ShelfEphemeralLive = ShelfEphemeral.toLayer({
  Shelve: ({ payload }) => shelve('cluster-ephemeral', payload.book).pipe(Effect.orDie)
})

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

const clusterLayer = SingleRunner.layer({ runnerStorage: 'memory', shardingConfig })

export const makeLayer = (filename: string) =>
  ShelfLive.pipe(
    Layer.provideMerge(clusterLayer),
    Layer.provideMerge(SqliteClient.layer({ filename, busyTimeout: '1 second' })),
    Layer.provide(Digest.layerWebCrypto)
  )

export const makeEphemeralLayer = (filename: string) =>
  ShelfEphemeralLive.pipe(
    Layer.provideMerge(clusterLayer),
    Layer.provideMerge(SqliteClient.layer({ filename, busyTimeout: '1 second' })),
    Layer.provide(Digest.layerWebCrypto)
  )

// All six messages are accepted before the first one finishes, so the mailbox
// holds work the process has not done yet.
export const start = Effect.gen(function*() {
  yield* migrate
  const make = yield* Shelf.client
  const shelf = make(shelfId)
  for (const book of books) {
    yield* shelf.Shelve({ book }, { discard: true })
  }
  event('queued', { count: books.length })
  yield* Effect.never
})

export const startEphemeral = Effect.gen(function*() {
  yield* migrate
  const make = yield* ShelfEphemeral.client
  const shelf = make(shelfId)
  for (const book of books) {
    yield* shelf.Shelve({ book }, { discard: true })
  }
  event('queued', { count: books.length })
  yield* Effect.never
})

// No sends. A new process boots the same SQL-backed mailbox and must finish the
// queue by itself.
export const resume = Effect.gen(function*() {
  yield* migrate
  for (let i = 0; i < 50; i++) {
    const n = yield* countBooks
    if (n === books.length) {
      event('recovered', { books: n })
      return
    }
    yield* Effect.sleep('100 millis')
  }
  event('not-recovered', { books: yield* countBooks })
})

export const verify = Effect.gen(function*() {
  yield* migrate
  yield* Effect.sleep('1500 millis')
  event('verified', { books: yield* countBooks })
})
