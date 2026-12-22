import { Cause, Effect, Exit, Option } from "effect";
import { SqlClient } from "effect/sql";
import { expect, test } from "vitest";
import {
  database,
  history,
  initialOwner,
  initialize,
  installation,
  InstallationInconsistent,
  migrate,
  save,
} from "@smartex/database";

const port = Number(process.env.DB_PORT);
if (!Number.isInteger(port) || port <= 0)
  throw new Error("DB_PORT is missing; run just integration installation.test.ts");

const HASH_A =
  "$argon2id$v=19$m=19456,t=2,p=1$c3ludGhldGljLXNhbHQtYQ$aGFzaC1hLWhhc2gtYS1oYXNoLWEtaGFzaC1h";
const HASH_B =
  "$argon2id$v=19$m=19456,t=2,p=1$c3ludGhldGljLXNhbHQtYg$aGFzaC1iLWhhc2gtYi1oYXNoLWItaGFzaC1i";

const run = <A, E>(name: string, effect: Effect.Effect<A, E, SqlClient.SqlClient>) =>
  Effect.runPromise(effect.pipe(Effect.provide(database(port, name))));

const withClient = <A, E>(name: string, use: (sql: SqlClient.SqlClient) => Effect.Effect<A, E>) =>
  run(
    name,
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      return yield* use(sql);
    }),
  );

const newName = (label: string) =>
  `installation_${label}_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;

/** A fresh database per scenario, removed even when the scenario fails. */
const withDatabase = async <T>(label: string, use: (name: string) => Promise<T>) => {
  const name = newName(label);
  await withClient("smartex", (sql) => sql`CREATE DATABASE ${sql(name)}`);
  try {
    return await use(name);
  } finally {
    await withClient("smartex", (sql) => sql`DROP DATABASE IF EXISTS ${sql(name)} WITH (FORCE)`);
  }
};

const counts = (name: string) =>
  withClient(name, (sql) =>
    sql<{ owners: number; installations: number }>`
      SELECT
        (SELECT count(*)::int FROM owners) AS owners,
        (SELECT count(*)::int FROM installation) AS installations
    `.pipe(Effect.map((rows) => rows[0]!)),
  );

const tagOf = (error: unknown) => (error as { _tag?: string })._tag;

const failureOf = <A>(exit: Exit.Exit<A, unknown>) => {
  if (Exit.isSuccess(exit)) throw new Error("Expected a failure");
  return Cause.squash(exit.cause);
};

const valueOf = <A>(exit: Exit.Exit<A, unknown>) => {
  if (Exit.isFailure(exit))
    throw new Error(`Expected a success: ${String(Cause.squash(exit.cause))}`);
  return exit.value;
};

test("fresh migrations create empty setup storage and repeat safely", async () => {
  await withDatabase("migrate", async (name) => {
    expect(await run(name, migrate)).toEqual([
      [1, "turns"],
      [2, "installation"],
      [3, "sessions"],
      [4, "companies"],
    ]);
    expect(await run(name, installation)).toEqual({ _tag: "Fresh" });
    expect(await run(name, initialOwner)).toEqual(Option.none());

    await run(name, save({ question: "Synthetic?", answer: "Synthetic." }));
    expect(await run(name, migrate)).toEqual([]);
    expect(await run(name, history)).toEqual([{ question: "Synthetic?", answer: "Synthetic." }]);
    expect(await run(name, installation)).toEqual({ _tag: "Fresh" });
  });
}, 30000);

test("only an already hashed password is stored", async () => {
  await withDatabase("hash", async (name) => {
    await run(name, migrate);

    const rejected = await Effect.runPromise(
      Effect.exit(
        initialize({ displayName: "Owner", passwordHash: "synthetic-plaintext-password" }).pipe(
          Effect.provide(database(port, name)),
        ),
      ),
    );
    expect(Exit.isFailure(rejected)).toBe(true);
    expect(tagOf(failureOf(rejected))).not.toBe("AlreadyInitialized");
    expect(await run(name, installation)).toEqual({ _tag: "Fresh" });
    expect(await counts(name)).toEqual({ owners: 0, installations: 0 });

    const created = await run(name, initialize({ displayName: "  Owner  ", passwordHash: HASH_A }));
    expect(created.owner.displayName).toBe("Owner");
    const credential = await run(name, initialOwner);
    expect(Option.isSome(credential)).toBe(true);
    if (Option.isSome(credential)) {
      expect(credential.value.passwordHash).toBe(HASH_A);
      expect(credential.value.displayName).toBe("Owner");
    }
  });
}, 30000);

test("concurrent submissions leave exactly one installation and owner", async () => {
  for (let round = 0; round < 5; round++) {
    await withDatabase(`race${round}`, async (name) => {
      await run(name, migrate);
      // Both transactions reach the installation insert before either commits.
      await withClient(name, (sql) =>
        Effect.gen(function* () {
          yield* sql`
            CREATE FUNCTION slow_installation() RETURNS trigger LANGUAGE plpgsql AS $$
              BEGIN
                PERFORM pg_sleep(0.15);
                RETURN NEW;
              END
            $$
          `;
          yield* sql`CREATE TRIGGER slow_installation BEFORE INSERT ON installation FOR EACH ROW EXECUTE FUNCTION slow_installation()`;
        }),
      );

      const outcomes = await Effect.runPromise(
        Effect.all(
          [
            Effect.exit(
              initialize({ displayName: "First owner", passwordHash: HASH_A }).pipe(
                Effect.provide(database(port, name)),
              ),
            ),
            Effect.exit(
              initialize({ displayName: "Second owner", passwordHash: HASH_B }).pipe(
                Effect.provide(database(port, name)),
              ),
            ),
          ],
          { concurrency: 2 },
        ),
      );
      const successes = outcomes.filter(Exit.isSuccess);
      const failures = outcomes.filter(Exit.isFailure);
      expect(successes).toHaveLength(1);
      expect(failures).toHaveLength(1);
      expect(tagOf(failureOf(failures[0]!))).toBe("AlreadyInitialized");

      const winner = valueOf(successes[0]!);
      const state = await run(name, installation);
      expect(state).toEqual(winner);
      expect(await counts(name)).toEqual({ owners: 1, installations: 1 });

      const later = await Effect.runPromise(
        Effect.exit(
          initialize({ displayName: "Later owner", passwordHash: HASH_A }).pipe(
            Effect.provide(database(port, name)),
          ),
        ),
      );
      expect(tagOf(failureOf(later))).toBe("AlreadyInitialized");
      expect(await run(name, installation)).toEqual(winner);
      expect(await counts(name)).toEqual({ owners: 1, installations: 1 });
    });
  }
}, 60000);

test("a failure between the owner and installation writes leaves no partial setup", async () => {
  await withDatabase("rollback", async (name) => {
    await run(name, migrate);
    await withClient(name, (sql) =>
      Effect.gen(function* () {
        yield* sql`
          CREATE FUNCTION installation_failure() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
              IF NOT EXISTS (SELECT 1 FROM owners) THEN
                RAISE EXCEPTION 'owner was not written before installation';
              END IF;
              RAISE EXCEPTION 'synthetic failure between writes';
            END
          $$
        `;
        yield* sql`CREATE TRIGGER installation_failure BEFORE INSERT ON installation FOR EACH ROW EXECUTE FUNCTION installation_failure()`;
      }),
    );

    const failed = await Effect.runPromise(
      Effect.exit(
        initialize({ displayName: "Interrupted owner", passwordHash: HASH_A }).pipe(
          Effect.provide(database(port, name)),
        ),
      ),
    );
    expect(Exit.isFailure(failed)).toBe(true);
    const error = failureOf(failed);
    expect(tagOf(error)).toBe("SqlError");
    // The trigger only raises this branch after the owner insert was visible.
    expect(
      (error as { reason?: { cause?: { message?: string } } }).reason?.cause?.message,
    ).toContain("synthetic failure between writes");

    // A new connection proves neither write survived.
    expect(await counts(name)).toEqual({ owners: 0, installations: 0 });
    expect(await run(name, installation)).toEqual({ _tag: "Fresh" });

    await withClient(name, (sql) =>
      Effect.gen(function* () {
        yield* sql`DROP TRIGGER installation_failure ON installation`;
        yield* sql`DROP FUNCTION installation_failure()`;
      }),
    );
    const created = await run(
      name,
      initialize({ displayName: "Recovered owner", passwordHash: HASH_A }),
    );
    expect(created.owner.displayName).toBe("Recovered owner");
    expect(await counts(name)).toEqual({ owners: 1, installations: 1 });
  });
}, 30000);

test("inconsistent records fail closed instead of reporting a fresh installation", async () => {
  await withDatabase("inconsistent", async (name) => {
    await run(name, migrate);
    await withClient(
      name,
      (sql) =>
        sql`INSERT INTO owners (display_name, password_hash) VALUES ('Orphan owner', ${HASH_A})`,
    );

    const orphan = await Effect.runPromise(
      Effect.exit(installation.pipe(Effect.provide(database(port, name)))),
    );
    expect(Exit.isFailure(orphan)).toBe(true);
    const error = failureOf(orphan);
    expect(error).toBeInstanceOf(InstallationInconsistent);
    expect((error as { reason?: string }).reason).toBe("ownerWithoutInstallation");
    const attemptedSetup = await run(
      name,
      Effect.exit(initialize({ displayName: "New owner", passwordHash: HASH_B })),
    );
    expect(failureOf(attemptedSetup)).toBeInstanceOf(InstallationInconsistent);
    expect(
      Exit.isFailure(
        await Effect.runPromise(
          Effect.exit(initialOwner.pipe(Effect.provide(database(port, name)))),
        ),
      ),
    ).toBe(true);

    await withClient(name, (sql) =>
      Effect.gen(function* () {
        yield* sql`INSERT INTO installation (owner_id) SELECT id FROM owners LIMIT 1`;
        yield* sql`INSERT INTO owners (display_name, password_hash) VALUES ('Second owner', ${HASH_B})`;
      }),
    );
    const duplicate = await Effect.runPromise(
      Effect.exit(installation.pipe(Effect.provide(database(port, name)))),
    );
    expect(Exit.isFailure(duplicate)).toBe(true);
    expect((failureOf(duplicate) as { reason?: string }).reason).toBe("duplicateRecords");
  });
}, 30000);

test("a database without the installation schema is unavailable, not fresh", async () => {
  await withDatabase("schema", async (name) => {
    const missing = await Effect.runPromise(
      Effect.exit(installation.pipe(Effect.provide(database(port, name)))),
    );
    expect(Exit.isFailure(missing)).toBe(true);
    expect(tagOf(failureOf(missing))).toBe("SqlError");
  });
}, 30000);

test("a committed setup survives a lost reply and a restart without reopening setup", async () => {
  await withDatabase("lost", async (name) => {
    await run(name, migrate);
    const created = await run(name, initialize({ displayName: "Owner", passwordHash: HASH_A }));

    // The success reply is discarded; a new client stands in for a restarted server.
    expect(await run(name, installation)).toEqual(created);
    expect(await run(name, migrate)).toEqual([]);
    expect(await run(name, installation)).toEqual(created);

    const later = await Effect.runPromise(
      Effect.exit(
        initialize({ displayName: "Other owner", passwordHash: HASH_B }).pipe(
          Effect.provide(database(port, name)),
        ),
      ),
    );
    expect(tagOf(failureOf(later))).toBe("AlreadyInitialized");
    expect(await run(name, installation)).toEqual(created);
  });
}, 30000);

test("a synthetic backup restores the same owner and installation identifiers", async () => {
  await withDatabase("source", async (source) => {
    await run(source, migrate);
    const created = await run(source, initialize({ displayName: "Owner", passwordHash: HASH_A }));
    const backup = await withClient(source, (sql) =>
      Effect.all({
        owners: sql<{ id: string; displayName: string; passwordHash: string; createdAt: string }>`
          SELECT id, display_name AS "displayName", password_hash AS "passwordHash", created_at::text AS "createdAt"
          FROM owners
        `,
        installations: sql<{
          installationId: string;
          ownerId: string;
          completedAt: string;
        }>`
          SELECT installation_id AS "installationId", owner_id AS "ownerId", completed_at::text AS "completedAt"
          FROM installation
        `,
      }),
    );
    expect(backup.owners).toHaveLength(1);
    expect(backup.installations).toHaveLength(1);

    await withDatabase("restore", async (restored) => {
      expect(await run(restored, migrate)).toEqual([
        [1, "turns"],
        [2, "installation"],
        [3, "sessions"],
        [4, "companies"],
      ]);
      await withClient(restored, (sql) =>
        Effect.gen(function* () {
          for (const owner of backup.owners)
            yield* sql`
              INSERT INTO owners (id, display_name, password_hash, created_at)
              VALUES (${owner.id}::uuid, ${owner.displayName}, ${owner.passwordHash}, ${owner.createdAt}::timestamptz)
            `;
          for (const row of backup.installations)
            yield* sql`
              INSERT INTO installation (installation_id, owner_id, completed_at)
              VALUES (${row.installationId}::uuid, ${row.ownerId}::uuid, ${row.completedAt}::timestamptz)
            `;
        }),
      );

      expect(await run(restored, installation)).toEqual(created);
      const later = await Effect.runPromise(
        Effect.exit(
          initialize({ displayName: "Other owner", passwordHash: HASH_B }).pipe(
            Effect.provide(database(port, restored)),
          ),
        ),
      );
      expect(tagOf(failureOf(later))).toBe("AlreadyInitialized");
      expect(await run(restored, installation)).toEqual(created);
      expect(await run(source, installation)).toEqual(created);
    });
  });
}, 30000);
