import { PgClient } from "@effect/sql-pg";
import { Effect, Redacted } from "effect";
import { Migrator, SqlClient } from "effect/sql";
import type { Turn } from "@smartex/domain";

export * from "./installation.ts";
export * from "./session.ts";
export * from "./companies.ts";

export const database = (port: number, name = "smartex") =>
  PgClient.layer({
    host: "127.0.0.1",
    port,
    username: "smartex",
    database: name,
    password: Redacted.make("local-only"),
  });

export const migrate = Migrator.make({})({
  loader: Migrator.fromRecord({
    "001_turns": Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`CREATE TABLE turns (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY, question text NOT NULL, answer text NOT NULL)`;
    }),
    "002_installation": Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        CREATE TABLE owners (
          id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          display_name text NOT NULL,
          password_hash text NOT NULL,
          created_at timestamptz NOT NULL DEFAULT now(),
          CONSTRAINT owners_display_name CHECK (
            display_name = btrim(display_name) AND char_length(display_name) BETWEEN 1 AND 80
          ),
          CONSTRAINT owners_password_hash CHECK (
            password_hash ~ '^[$]argon2id[$]v=[0-9]+[$]m=[0-9]+,t=[0-9]+,p=[0-9]+[$][A-Za-z0-9+/]+={0,2}[$][A-Za-z0-9+/]+={0,2}$'
          )
        )
      `;
      yield* sql`
        CREATE TABLE installation (
          installation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          owner_id uuid NOT NULL UNIQUE REFERENCES owners (id) ON DELETE RESTRICT,
          completed_at timestamptz NOT NULL DEFAULT now(),
          singleton boolean NOT NULL DEFAULT true,
          CONSTRAINT installation_singleton CHECK (singleton),
          CONSTRAINT installation_singleton_unique UNIQUE (singleton)
        )
      `;
    }),
    "003_sessions": Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        CREATE TABLE sessions (
          digest text PRIMARY KEY,
          owner_id uuid NOT NULL REFERENCES owners (id) ON DELETE CASCADE,
          created_at timestamptz NOT NULL DEFAULT now(),
          expires_at timestamptz NOT NULL,
          revoked_at timestamptz,
          CONSTRAINT sessions_digest CHECK (digest ~ '^[0-9a-f]{64}$'),
          CONSTRAINT sessions_expires_after_creation CHECK (expires_at > created_at)
        )
      `;
    }),
    "004_companies": Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      yield* sql`
        CREATE TABLE companies (
          id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
          name text NOT NULL CHECK (name = btrim(name) AND name <> ''),
          name_key bytea NOT NULL UNIQUE
        )
      `;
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
