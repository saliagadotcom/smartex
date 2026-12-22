import { Effect } from "effect";
import { hash, verify } from "@node-rs/argon2";

/**
 * Argon2id with the library defaults (19 MiB, two passes, one lane), the same
 * parameters the owners.password_hash check expects. The database package never
 * sees a plaintext password.
 */

export const hashPassword = (password: string) =>
  Effect.tryPromise(() => hash(password)).pipe(Effect.orDie);

/** A malformed stored hash grants nothing; it is a rejection, not a crash. */
export const passwordMatches = (passwordHash: string, password: string) =>
  Effect.tryPromise(() => verify(passwordHash, password)).pipe(
    Effect.catch(() => Effect.succeed(false)),
  );
