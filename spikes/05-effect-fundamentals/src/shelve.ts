import { Effect } from 'effect'
import { SqlClient } from 'effect/sql'
import type { Book } from './books.js'
import { event } from './events.js'

// Deliberately not idempotent: the attempt row is written before the book row,
// so a kill between them leaves evidence that the step started and did not finish.
export const shelve = (arm: string, book: Book) =>
  Effect.gen(function*() {
    const sql = yield* SqlClient.SqlClient
    yield* sql`INSERT INTO reading_attempt (arm, book_id, at) VALUES (${arm}, ${book.id}, ${Date.now()})`
    event('attempt', { arm, book: book.id })
    yield* Effect.sleep('300 millis')
    yield* sql`
      INSERT OR IGNORE INTO reading_list (id, title, author, status)
      VALUES (${book.id}, ${book.title}, ${book.author}, 'shelved')
    `
    event('shelved', { arm, book: book.id })
  })
