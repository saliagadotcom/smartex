import { PgClient } from "@effect/sql-pg";
import { Effect, Redacted } from "effect";
import { Migrator, SqlClient } from "effect/sql";
import type { Turn } from "@smartex/domain";

export const database = (port: number) =>
  PgClient.layer({
    host: "127.0.0.1",
    port,
    username: "smartex",
    database: "smartex",
    password: Redacted.make("local-only"),
  });

export const migrate = Migrator.make({})({
  loader: Migrator.fromRecord({
    "001_turns": Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`CREATE TABLE turns (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, question text NOT NULL, answer text NOT NULL)`;
    }),
  }),
});

export const history = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  return yield* sql<Turn>`SELECT question, answer FROM turns ORDER BY id`;
});

export const save = Effect.fn("save")(function* (turn: Turn) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`INSERT INTO turns (question, answer) VALUES (${turn.question}, ${turn.answer})`;
});
