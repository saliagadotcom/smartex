import { Context, Effect, Layer, Schema } from 'effect'
import { SqlClient } from 'effect/sql'
import {
  DisplaySchema,
  mainChat,
  MessageSchema,
  StoredMessageSchema,
  TurnSchema,
  type DisplayView,
  type MessageView,
  type StoredMessageView,
  type TurnStatus,
  type TurnView
} from './fixture.js'

const decodeMessage = Schema.decodeUnknownSync(MessageSchema)
const decodeTurn = Schema.decodeUnknownSync(TurnSchema)
const decodeDisplay = Schema.decodeUnknownSync(DisplaySchema)
const decodeStoredMessage = Schema.decodeUnknownSync(StoredMessageSchema)

export interface StoreService {
  readonly migrate: Effect.Effect<void>
  readonly sweep: Effect.Effect<void>
  readonly seed: (prompt: string, answer: string) => Effect.Effect<void>
  readonly branch: (sourceChatId: string, targetChatId: string) => Effect.Effect<void>
  readonly beginTurn: (
    chatId: string,
    turnId: string,
    prompt: string,
    executionId: string
  ) => Effect.Effect<void>
  readonly beginAnswer: (chatId: string, turnId: string) => Effect.Effect<void>
  readonly resetAssistant: (chatId: string, turnId: string) => Effect.Effect<void>
  readonly appendDelta: (chatId: string, turnId: string, delta: string) => Effect.Effect<void>
  readonly recordAnswer: (chatId: string, turnId: string, text: string) => Effect.Effect<void>
  readonly endTurn: (chatId: string, turnId: string, status: TurnStatus) => Effect.Effect<void>
  readonly requestStop: (chatId: string, turnId: string) => Effect.Effect<void>
  readonly waitForStop: (chatId: string, turnId: string) => Effect.Effect<void>
  readonly display: (chatId: string, turnId: string) => Effect.Effect<DisplayView>
  readonly history: (chatId: string) => Effect.Effect<ReadonlyArray<MessageView>>
  readonly context: (
    chatId: string,
    currentTurnId: string
  ) => Effect.Effect<ReadonlyArray<MessageView>>
  readonly loadTurns: (chatId: string) => Effect.Effect<ReadonlyArray<TurnView>>
  readonly loadMessages: (chatId: string) => Effect.Effect<ReadonlyArray<StoredMessageView>>
  readonly attempts: (chatId: string) => Effect.Effect<number>
}

// Application-owned transcript. Workflow owns execution, not the visible
// messages, status, attempt count or model context.
export class Store extends Context.Service<Store, StoreService>()('spike07/Store') {
  static readonly layer: Layer.Layer<Store, never, SqlClient.SqlClient> = Layer.effect(
    Store,
    Effect.gen(function*() {
      const sql = (yield* SqlClient.SqlClient).withoutTransforms()

      const migrate = Effect.gen(function*() {
        yield* sql`
          CREATE TABLE IF NOT EXISTS turn (
            chat_id TEXT NOT NULL,
            id TEXT NOT NULL,
            prompt TEXT NOT NULL,
            status TEXT NOT NULL,
            provider_attempts INTEGER NOT NULL DEFAULT 0,
            execution_id TEXT NOT NULL,
            stop_requested INTEGER NOT NULL DEFAULT 0,
            seq INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (chat_id, id)
          )
        `
        yield* sql`
          CREATE TABLE IF NOT EXISTS message (
            chat_id TEXT NOT NULL,
            turn_id TEXT NOT NULL,
            seq INTEGER NOT NULL,
            role TEXT NOT NULL,
            text TEXT NOT NULL,
            PRIMARY KEY (chat_id, turn_id, seq)
          )
        `
        yield* sql`CREATE INDEX IF NOT EXISTS turn_chat_seq ON turn (chat_id, seq)`
      }).pipe(Effect.orDie)

      // Correct only while one process owns the file, as in this spike.
      const sweep = sql`
        UPDATE turn
        SET status = 'interrupted', updated_at = ${Date.now()}
        WHERE status = 'streaming'
      `.pipe(Effect.asVoid, Effect.orDie)

      const seed = (prompt: string, answer: string) =>
        Effect.gen(function*() {
          const rows = yield* sql<{ n: number }>`
            SELECT COUNT(*) AS n FROM turn WHERE chat_id = ${mainChat}
          `
          if (Number(rows[0]?.n ?? 0) > 0) return
          const now = Date.now()
          yield* sql`
            INSERT INTO turn
              (chat_id, id, prompt, status, provider_attempts, execution_id, stop_requested, seq, created_at, updated_at)
            VALUES (${mainChat}, 'seed', ${prompt}, 'complete', 1, 'seed', 0, 1, ${now}, ${now})
          `
          yield* sql`
            INSERT INTO message (chat_id, turn_id, seq, role, text)
            VALUES (${mainChat}, 'seed', 0, 'user', ${prompt})
          `
          yield* sql`
            INSERT INTO message (chat_id, turn_id, seq, role, text)
            VALUES (${mainChat}, 'seed', 1, 'assistant', ${answer})
          `
        }).pipe(Effect.orDie)

      const branch = (sourceChatId: string, targetChatId: string) =>
        Effect.gen(function*() {
          yield* sql`
            INSERT OR IGNORE INTO turn
              (chat_id, id, prompt, status, provider_attempts, execution_id, stop_requested, seq, created_at, updated_at)
            SELECT ${targetChatId}, id, prompt, status, provider_attempts, execution_id, stop_requested, seq, created_at, updated_at
            FROM turn
            WHERE chat_id = ${sourceChatId} AND status = 'complete'
          `
          yield* sql`
            INSERT OR IGNORE INTO message (chat_id, turn_id, seq, role, text)
            SELECT ${targetChatId}, turn_id, seq, role, text
            FROM message
            WHERE chat_id = ${sourceChatId}
              AND turn_id IN (
                SELECT id FROM turn WHERE chat_id = ${sourceChatId} AND status = 'complete'
              )
          `
        }).pipe(Effect.orDie)

      const beginTurn = (chatId: string, turnId: string, prompt: string, executionId: string) =>
        Effect.gen(function*() {
          const rows = yield* sql<{ next: number }>`
            SELECT COALESCE(MAX(seq), 0) + 1 AS next FROM turn WHERE chat_id = ${chatId}
          `
          const next = Number(rows[0]?.next ?? 1)
          const now = Date.now()
          yield* sql`
            INSERT INTO turn
              (chat_id, id, prompt, status, provider_attempts, execution_id, stop_requested, seq, created_at, updated_at)
            VALUES (${chatId}, ${turnId}, ${prompt}, 'streaming', 0, ${executionId}, 0, ${next}, ${now}, ${now})
          `
          yield* sql`
            INSERT INTO message (chat_id, turn_id, seq, role, text)
            VALUES (${chatId}, ${turnId}, 0, 'user', ${prompt})
          `
        }).pipe(Effect.orDie)

      const beginAnswer = (chatId: string, turnId: string) =>
        sql`
          UPDATE turn
          SET status = 'streaming',
              provider_attempts = provider_attempts + 1,
              updated_at = ${Date.now()}
          WHERE chat_id = ${chatId} AND id = ${turnId}
        `.pipe(Effect.asVoid, Effect.orDie)

      const resetAssistant = (chatId: string, turnId: string) =>
        sql`
          INSERT INTO message (chat_id, turn_id, seq, role, text)
          VALUES (${chatId}, ${turnId}, 1, 'assistant', '')
          ON CONFLICT(chat_id, turn_id, seq) DO UPDATE SET text = ''
        `.pipe(Effect.asVoid, Effect.orDie)

      const appendDelta = (chatId: string, turnId: string, delta: string) =>
        sql`
          INSERT INTO message (chat_id, turn_id, seq, role, text)
          VALUES (${chatId}, ${turnId}, 1, 'assistant', ${delta})
          ON CONFLICT(chat_id, turn_id, seq) DO UPDATE SET text = message.text || excluded.text
        `.pipe(Effect.asVoid, Effect.orDie)

      const endTurn = (chatId: string, turnId: string, status: TurnStatus) =>
        sql`
          UPDATE turn SET status = ${status}, updated_at = ${Date.now()}
          WHERE chat_id = ${chatId} AND id = ${turnId}
        `.pipe(Effect.asVoid, Effect.orDie)

      const recordAnswer = (chatId: string, turnId: string, text: string) =>
        sql`
          INSERT INTO message (chat_id, turn_id, seq, role, text)
          VALUES (${chatId}, ${turnId}, 1, 'assistant', ${text})
          ON CONFLICT(chat_id, turn_id, seq) DO UPDATE SET text = excluded.text
        `.pipe(
          Effect.asVoid,
          Effect.andThen(endTurn(chatId, turnId, 'complete')),
          Effect.orDie
        )

      const requestStop = (chatId: string, turnId: string) =>
        sql`
          UPDATE turn SET stop_requested = 1, updated_at = ${Date.now()}
          WHERE chat_id = ${chatId} AND id = ${turnId}
        `.pipe(Effect.asVoid, Effect.orDie)

      // An application-owned cooperative stop. The provider stream races this
      // effect; Workflow.interrupt alone did not cancel the blocked call.
      const waitForStop = (chatId: string, turnId: string) =>
        Effect.gen(function*() {
          while (true) {
            const rows = yield* sql<{ n: number }>`
              SELECT stop_requested AS n FROM turn
              WHERE chat_id = ${chatId} AND id = ${turnId}
            `
            if (Number(rows[0]?.n ?? 0) === 1) return
            yield* Effect.sleep('10 millis')
          }
        }).pipe(Effect.orDie)

      const display = (chatId: string, turnId: string) =>
        sql<{ text: string; status: string }>`
          SELECT
            COALESCE(
              (SELECT text FROM message
               WHERE chat_id = ${chatId} AND turn_id = ${turnId} AND role = 'assistant'
               ORDER BY seq DESC LIMIT 1),
              ''
            ) AS text,
            COALESCE(
              (SELECT status FROM turn WHERE chat_id = ${chatId} AND id = ${turnId}),
              'streaming'
            ) AS status
        `.pipe(
          Effect.map((rows) =>
            decodeDisplay({ text: rows[0]?.text ?? '', status: rows[0]?.status ?? 'streaming' })
          ),
          Effect.orDie
        )

      const history = (chatId: string) =>
        sql<{ role: string; text: string }>`
          SELECT m.role, m.text
          FROM message m
          JOIN turn t ON t.chat_id = m.chat_id AND t.id = m.turn_id
          WHERE t.chat_id = ${chatId}
          ORDER BY t.seq, m.seq
        `.pipe(
          Effect.map((rows) =>
            rows.map((row) => decodeMessage({ role: row.role, text: row.text }))
          ),
          Effect.orDie
        )

      // Model context: prior user messages always, prior assistant messages only
      // from completed turns, and never the current turn (the prompt is added by
      // Chat.streamText). A stopped or interrupted partial stays visible but
      // does not enter the next model input.
      const context = (chatId: string, currentTurnId: string) =>
        sql<{ role: string; text: string }>`
          SELECT m.role, m.text
          FROM message m
          JOIN turn t ON t.chat_id = m.chat_id AND t.id = m.turn_id
          WHERE t.chat_id = ${chatId}
            AND t.id <> ${currentTurnId}
            AND (t.status = 'complete' OR m.role = 'user')
          ORDER BY t.seq, m.seq
        `.pipe(
          Effect.map((rows) =>
            rows.map((row) => decodeMessage({ role: row.role, text: row.text }))
          ),
          Effect.orDie
        )

      const loadTurns = (chatId: string) =>
        sql<{
          id: string
          chatId: string
          prompt: string
          status: string
          providerAttempts: number
          executionId: string
        }>`
          SELECT id, chat_id AS chatId, prompt, status,
                 provider_attempts AS providerAttempts, execution_id AS executionId
          FROM turn
          WHERE chat_id = ${chatId}
          ORDER BY seq
        `.pipe(
          Effect.map((rows) =>
            rows.map((row) =>
              decodeTurn({
                id: row.id,
                chatId: row.chatId,
                prompt: row.prompt,
                status: row.status,
                providerAttempts: Number(row.providerAttempts),
                executionId: row.executionId
              })
            )
          ),
          Effect.orDie
        )

      const loadMessages = (chatId: string) =>
        sql<{ turnId: string; role: string; text: string }>`
          SELECT turn_id AS turnId, role, text
          FROM message
          WHERE chat_id = ${chatId}
          ORDER BY turn_id, seq
        `.pipe(
          Effect.map((rows) =>
            rows.map((row) =>
              decodeStoredMessage({ turnId: row.turnId, role: row.role, text: row.text })
            )
          ),
          Effect.orDie
        )

      const attempts = (chatId: string) =>
        sql<{ n: number }>`
          SELECT COALESCE(SUM(provider_attempts), 0) AS n FROM turn WHERE chat_id = ${chatId}
        `.pipe(
          Effect.map((rows) => Number(rows[0]?.n ?? 0)),
          Effect.orDie
        )

      return Store.of({
        migrate,
        sweep,
        seed,
        branch,
        beginTurn,
        beginAnswer,
        resetAssistant,
        appendDelta,
        recordAnswer,
        endTurn,
        requestStop,
        waitForStop,
        display,
        history,
        context,
        loadTurns,
        loadMessages,
        attempts
      })
    })
  )
}
