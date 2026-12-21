import { Effect } from 'effect'
import { SqlClient } from 'effect/sql'
import { SqliteMigrator } from '@effect/sql-sqlite-node'

const migrations = SqliteMigrator.fromRecord({
  '1_reading_list': Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    yield* sql`
      CREATE TABLE IF NOT EXISTS reading_list (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        author TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'shelved',
        rating INTEGER
      )
    `
  }),
  // One row per handler invocation, so redelivery and replay are visible in SQL.
  '2_reading_attempt': Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    yield* sql`
      CREATE TABLE IF NOT EXISTS reading_attempt (
        arm TEXT NOT NULL,
        book_id TEXT NOT NULL,
        at INTEGER NOT NULL
      )
    `
  }),
  '3_reading_import': Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    yield* sql`
      CREATE TABLE IF NOT EXISTS reading_import (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        done INTEGER NOT NULL,
        total INTEGER NOT NULL,
        reason TEXT
      )
    `
  })
})

export const migrate = SqliteMigrator.run({ loader: migrations, table: 'reading_migrations' })

export const countBooks = Effect.gen(function*() {
  const sql = yield* SqlClient.SqlClient
  const rows = yield* sql<{ n: number }>`SELECT count(*) AS n FROM reading_list`
  return Number(rows[0].n)
})
