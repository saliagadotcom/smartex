import { Context, Effect, Layer, Schema } from 'effect'
import { SqlClient } from 'effect/sql'
import {
  chatId,
  DisplaySchema,
  MessageSchema,
  TurnSchema,
  type DisplayView,
  type MessageView,
  type TurnStatus,
  type TurnView
} from '../fixture.js'

const decodeMessage = Schema.decodeUnknownSync(MessageSchema)
const decodeTurn = Schema.decodeUnknownSync(TurnSchema)
const decodeDisplay = Schema.decodeUnknownSync(DisplaySchema)

export interface StoreService {
  readonly migrate: Effect.Effect<void>
  readonly sweep: Effect.Effect<void>
  readonly loadHistory: Effect.Effect<ReadonlyArray<MessageView>>
  readonly loadTurns: Effect.Effect<ReadonlyArray<TurnView>>
  readonly beginTurn: (turnId: string, prompt: string) => Effect.Effect<void>
  readonly appendDelta: (turnId: string, delta: string) => Effect.Effect<void>
  readonly recordAnswer: (turnId: string, text: string) => Effect.Effect<void>
  readonly endTurn: (turnId: string, status: TurnStatus) => Effect.Effect<void>
  readonly display: (turnId: string) => Effect.Effect<DisplayView>
  readonly attempts: Effect.Effect<number>
}

// Application-owned transcript. `turn.status` and `turn.provider_attempts` are
// the records Chat does not keep.
export class Store extends Context.Service<Store, StoreService>()('spike02/Store') {
  static readonly layer: Layer.Layer<Store, never, SqlClient.SqlClient> = Layer.effect(
    Store,
    Effect.gen(function*() {
      const sql = (yield* SqlClient.SqlClient).withoutTransforms()

      const migrate = Effect.gen(function*() {
        yield* sql`
          CREATE TABLE IF NOT EXISTS turn (
            id TEXT PRIMARY KEY,
            chat_id TEXT NOT NULL,
            prompt TEXT NOT NULL,
            status TEXT NOT NULL,
            provider_attempts INTEGER NOT NULL DEFAULT 0,
            seq INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
          )
        `
        yield* sql`
          CREATE TABLE IF NOT EXISTS message (
            turn_id TEXT NOT NULL,
            seq INTEGER NOT NULL,
            role TEXT NOT NULL,
            text TEXT NOT NULL,
            PRIMARY KEY (turn_id, seq)
          )
        `
        yield* sql`CREATE INDEX IF NOT EXISTS turn_chat_seq ON turn (chat_id, seq)`
      }).pipe(Effect.orDie)

      const sweep = sql`
        UPDATE turn
        SET status = 'interrupted', updated_at = ${Date.now()}
        WHERE chat_id = ${chatId} AND status = 'streaming'
      `.pipe(Effect.asVoid, Effect.orDie)

      const loadHistory = sql<{ role: string; text: string }>`
        SELECT m.role, m.text
        FROM message m
        JOIN turn t ON t.id = m.turn_id
        WHERE t.chat_id = ${chatId}
        ORDER BY t.seq, m.seq
      `.pipe(
        Effect.map((rows) => rows.map((row) => decodeMessage({ role: row.role, text: row.text }))),
        Effect.orDie
      )

      const loadTurns = sql<{ id: string; prompt: string; status: string; providerAttempts: number }>`
        SELECT id, prompt, status, provider_attempts AS providerAttempts
        FROM turn
        WHERE chat_id = ${chatId}
        ORDER BY seq
      `.pipe(
        Effect.map((rows) =>
          rows.map((row) =>
            decodeTurn({
              id: row.id,
              prompt: row.prompt,
              status: row.status,
              providerAttempts: Number(row.providerAttempts)
            })
          )
        ),
        Effect.orDie
      )

      const beginTurn = (turnId: string, prompt: string) =>
        Effect.gen(function*() {
          const rows = yield* sql<{ next: number }>`
            SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM turn WHERE chat_id = ${chatId}
          `
          const next = Number(rows[0]?.next ?? 1)
          const now = Date.now()
          yield* sql`
            INSERT INTO turn (id, chat_id, prompt, status, provider_attempts, seq, created_at, updated_at)
            VALUES (${turnId}, ${chatId}, ${prompt}, 'streaming', 1, ${next}, ${now}, ${now})
          `
          yield* sql`
            INSERT INTO message (turn_id, seq, role, text)
            VALUES (${turnId}, 0, 'user', ${prompt})
          `
        }).pipe(Effect.orDie)

      const appendDelta = (turnId: string, delta: string) =>
        sql`
          INSERT INTO message (turn_id, seq, role, text)
          VALUES (${turnId}, 1, 'assistant', ${delta})
          ON CONFLICT(turn_id, seq) DO UPDATE SET text = message.text || excluded.text
        `.pipe(Effect.asVoid, Effect.orDie)

      const endTurn = (turnId: string, status: TurnStatus) =>
        sql`
          UPDATE turn SET status = ${status}, updated_at = ${Date.now()} WHERE id = ${turnId}
        `.pipe(Effect.asVoid, Effect.orDie)

      const recordAnswer = (turnId: string, text: string) =>
        sql`
          INSERT INTO message (turn_id, seq, role, text)
          VALUES (${turnId}, 1, 'assistant', ${text})
          ON CONFLICT(turn_id, seq) DO UPDATE SET text = excluded.text
        `.pipe(Effect.asVoid, Effect.orDie, Effect.andThen(endTurn(turnId, 'complete')))

      const display = (turnId: string) =>
        sql<{ text: string; status: string }>`
          SELECT
            COALESCE((SELECT text FROM message WHERE turn_id = ${turnId} AND role = 'assistant' ORDER BY seq DESC LIMIT 1), '') AS text,
            COALESCE((SELECT status FROM turn WHERE id = ${turnId}), 'idle') AS status
        `.pipe(
          Effect.map((rows) => decodeDisplay({ text: rows[0]?.text ?? '', status: rows[0]?.status ?? 'idle' })),
          Effect.orDie
        )

      const attempts = sql<{ n: number }>`
        SELECT COALESCE(SUM(provider_attempts), 0) AS n FROM turn WHERE chat_id = ${chatId}
      `.pipe(
        Effect.map((rows) => Number(rows[0]?.n ?? 0)),
        Effect.orDie
      )

      return Store.of({
        migrate,
        sweep,
        loadHistory,
        loadTurns,
        beginTurn,
        appendDelta,
        recordAnswer,
        endTurn,
        display,
        attempts
      })
    })
  )
}
