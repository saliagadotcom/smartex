import { Effect } from 'effect'
import { SqlClient } from 'effect/sql'
import { books } from './books.js'
import { countBooks, migrate } from './db.js'
import { event } from './events.js'
import { shelve } from './shelve.js'

// Control: one forked fiber walks the list and writes plain SQL. Nothing outside
// the process knows the import exists.
export const start = Effect.gen(function*() {
  yield* migrate
  const sql = yield* SqlClient.SqlClient
  yield* sql`
    INSERT INTO reading_import (id, status, done, total)
    VALUES ('control', 'running', 0, ${books.length})
  `
  event('import', { status: 'running' })
  let done = 0
  for (const book of books) {
    yield* shelve('control', book)
    done += 1
    yield* sql`UPDATE reading_import SET done = ${done} WHERE id = 'control'`
  }
  yield* sql`UPDATE reading_import SET status = 'complete' WHERE id = 'control'`
  event('import', { status: 'complete' })
})

// A fresh process can only make the record honest. It cannot continue the import.
export const resume = Effect.gen(function*() {
  yield* migrate
  const sql = yield* SqlClient.SqlClient
  const rows = yield* sql<{ status: string; done: number; total: number }>`
    SELECT status, done, total FROM reading_import WHERE id = 'control'
  `
  event('observed', { ...rows[0] })
  yield* sql`
    UPDATE reading_import
    SET status = 'interrupted', reason = 'server_restart'
    WHERE id = 'control' AND status = 'running'
  `
  event('swept', { status: 'interrupted' })
})

export const verify = Effect.gen(function*() {
  yield* migrate
  event('verified', { books: yield* countBooks })
})
