import { Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";

/**
 * Server-managed sessions. The browser holds an opaque random token; only its
 * SHA-256 digest reaches PostgreSQL, so a database read cannot be replayed as a
 * cookie. Expiry and revocation are checked on every read, and a session whose
 * installation row is missing or ambiguous grants nothing.
 */

export type SessionOwner = {
  readonly installationId: string;
  readonly ownerId: string;
  readonly displayName: string;
};

const StartSessionInput = Schema.Struct({
  digest: Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/)),
  ownerId: Schema.String.check(Schema.isUUID()),
  ttlSeconds: Schema.Int.check(Schema.isGreaterThan(0)),
});
export type StartSessionInput = typeof StartSessionInput.Type;

const SessionRow = Schema.Struct({
  installationId: Schema.String,
  ownerId: Schema.String,
  displayName: Schema.String,
});

/** Stores one session for the owner. The expiry comes from the database clock. */
export const startSession = Effect.fn("startSession")(function* (raw: StartSessionInput) {
  const input = yield* Schema.decodeUnknownEffect(StartSessionInput)(raw).pipe(Effect.orDie);
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    INSERT INTO sessions (digest, owner_id, expires_at)
    VALUES (
      ${input.digest},
      ${input.ownerId}::uuid,
      now() + (${input.ttlSeconds}::int * interval '1 second')
    )
  `;
});

/** Reads the live owner behind a session digest, or nothing when it grants no access. */
export const sessionOwner = Effect.fn("sessionOwner")(function* (digest: string) {
  const sql = yield* SqlClient.SqlClient;
  const rows = yield* sql<Record<string, unknown>>`
    SELECT
      installation.installation_id AS "installationId",
      owners.id AS "ownerId",
      owners.display_name AS "displayName"
    FROM sessions
    JOIN owners ON owners.id = sessions.owner_id
    JOIN installation ON installation.owner_id = owners.id
    WHERE sessions.digest = ${digest}
      AND sessions.revoked_at IS NULL
      AND sessions.expires_at > now()
  `;
  const [row] = rows;
  if (row === undefined) return Option.none<SessionOwner>();
  return Option.some(yield* Schema.decodeUnknownEffect(SessionRow)(row).pipe(Effect.orDie));
});

/** Revokes a session once; a repeated or unknown digest changes nothing. */
export const revokeSession = Effect.fn("revokeSession")(function* (digest: string) {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    UPDATE sessions
    SET revoked_at = now()
    WHERE digest = ${digest} AND revoked_at IS NULL
  `;
});
