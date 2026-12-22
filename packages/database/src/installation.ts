import { AlreadyInitialized } from "@smartex/domain";
import { Effect, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";

/**
 * Initial-owner storage for the fixed account. The server hashes the password
 * before calling `initialize`; this package never sees or stores plaintext.
 * The owners.password_hash check accepts Argon2id PHC strings, so the access
 * service must hash with Argon2id rather than pass a plaintext or a bare digest.
 */

export type InconsistentReason =
  | "ownerWithoutInstallation"
  | "installationWithoutOwner"
  | "duplicateRecords";

/** Durable state never guessed from an empty table or a failed request. */
export type InstallationState =
  | { readonly _tag: "Fresh" }
  | {
      readonly _tag: "Initialized";
      readonly installationId: string;
      readonly owner: { readonly id: string; readonly displayName: string };
    };

export type InitializedInstallation = Extract<InstallationState, { _tag: "Initialized" }>;

/** The stored credential is for the access service; never serialize it. */
export type OwnerCredential = {
  readonly installationId: string;
  readonly ownerId: string;
  readonly displayName: string;
  readonly passwordHash: string;
};

export class InstallationInconsistent extends Schema.TaggedError<InstallationInconsistent>()(
  "InstallationInconsistent",
  {
    reason: Schema.Literals([
      "ownerWithoutInstallation",
      "installationWithoutOwner",
      "duplicateRecords",
    ]),
  },
) {}

const InitializeInput = Schema.Struct({
  displayName: Schema.Trim.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
  passwordHash: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(512)),
});
export type InitializeInput = typeof InitializeInput.Type;

const StateRow = Schema.Struct({
  ownerCount: Schema.Int,
  installationCount: Schema.Int,
  installationId: Schema.NullOr(Schema.String),
  ownerId: Schema.NullOr(Schema.String),
  displayName: Schema.NullOr(Schema.String),
  passwordHash: Schema.NullOr(Schema.String),
});

const OwnerRow = Schema.Struct({
  id: Schema.String,
  displayName: Schema.String,
});

const InstallationRow = Schema.Struct({
  installationId: Schema.String,
  ownerId: Schema.String,
});

type FullState =
  | { readonly _tag: "Fresh" }
  | {
      readonly _tag: "Initialized";
      readonly installationId: string;
      readonly owner: {
        readonly id: string;
        readonly displayName: string;
        readonly passwordHash: string;
      };
    }
  | { readonly _tag: "Inconsistent"; readonly reason: InconsistentReason };

const classify = (row: typeof StateRow.Type): FullState => {
  if (row.ownerCount === 0 && row.installationCount === 0) return { _tag: "Fresh" };
  if (row.ownerCount > 1 || row.installationCount > 1)
    return { _tag: "Inconsistent", reason: "duplicateRecords" };
  if (row.installationCount === 0)
    return { _tag: "Inconsistent", reason: "ownerWithoutInstallation" };
  if (
    row.ownerCount !== 1 ||
    row.installationId === null ||
    row.ownerId === null ||
    row.displayName === null ||
    row.passwordHash === null
  )
    return { _tag: "Inconsistent", reason: "installationWithoutOwner" };
  return {
    _tag: "Initialized",
    installationId: row.installationId,
    owner: { id: row.ownerId, displayName: row.displayName, passwordHash: row.passwordHash },
  };
};

/**
 * One statement sees one snapshot, so a commit between the owner and
 * installation writes cannot be mistaken for an inconsistent installation.
 */
const readState = Effect.fnUntraced(function* () {
  const sql = yield* SqlClient.SqlClient;
  const [row] = yield* sql<Record<string, unknown>>`
    SELECT
      (SELECT count(*)::int FROM owners) AS "ownerCount",
      (SELECT count(*)::int FROM installation) AS "installationCount",
      installation.installation_id AS "installationId",
      owners.id AS "ownerId",
      owners.display_name AS "displayName",
      owners.password_hash AS "passwordHash"
    FROM (VALUES (1)) AS anchor (n)
    LEFT JOIN installation ON true
    LEFT JOIN owners ON owners.id = installation.owner_id
  `;
  return classify(yield* Schema.decodeUnknownEffect(StateRow)(row).pipe(Effect.orDie));
});

const inconsistent = (state: Extract<FullState, { _tag: "Inconsistent" }>) =>
  new InstallationInconsistent({ reason: state.reason });

export const installation = Effect.gen(function* () {
  const state = yield* readState();
  if (state._tag === "Inconsistent") return yield* inconsistent(state);
  if (state._tag === "Fresh") return state;
  return {
    _tag: "Initialized" as const,
    installationId: state.installationId,
    owner: { id: state.owner.id, displayName: state.owner.displayName },
  };
});

export const initialOwner = Effect.gen(function* () {
  const state = yield* readState();
  if (state._tag === "Inconsistent") return yield* inconsistent(state);
  if (state._tag === "Fresh") return Option.none<OwnerCredential>();
  return Option.some<OwnerCredential>({
    installationId: state.installationId,
    ownerId: state.owner.id,
    displayName: state.owner.displayName,
    passwordHash: state.owner.passwordHash,
  });
});

/**
 * Writes the owner, the singleton installation and the setup completion in one
 * transaction. The installation's unique singleton is the guard: a concurrent
 * or later submission conflicts, and its owner insert rolls back with it.
 */
export const initialize = Effect.fn("initialize")(function* (raw: InitializeInput) {
  const input = yield* Schema.decodeUnknownEffect(InitializeInput)(raw).pipe(Effect.orDie);
  const sql = yield* SqlClient.SqlClient;
  return yield* sql.withTransaction(
    Effect.gen(function* () {
      const current = yield* installation;
      if (current._tag === "Initialized") return yield* new AlreadyInitialized();
      const [ownerRow] = yield* sql<Record<string, unknown>>`
        INSERT INTO owners (display_name, password_hash)
        VALUES (${input.displayName}, ${input.passwordHash})
        RETURNING id, display_name AS "displayName"
      `;
      const owner = yield* Schema.decodeUnknownEffect(OwnerRow)(ownerRow).pipe(Effect.orDie);
      const [installationRow] = yield* sql<Record<string, unknown>>`
        INSERT INTO installation (owner_id)
        VALUES (${owner.id})
        ON CONFLICT (singleton) DO NOTHING
        RETURNING installation_id AS "installationId", owner_id AS "ownerId"
      `;
      if (installationRow === undefined) return yield* new AlreadyInitialized();
      const created = yield* Schema.decodeUnknownEffect(InstallationRow)(installationRow).pipe(
        Effect.orDie,
      );
      return {
        _tag: "Initialized" as const,
        installationId: created.installationId,
        owner: { id: owner.id, displayName: owner.displayName },
      };
    }),
  );
});
