import {
  AccessUnavailable,
  AlreadyInitialized,
  type LoginRequest,
  LoginRequiresSetup,
  type SetupRequest,
  SetupProofRejected,
  SignInRejected,
} from "@smartex/domain";
import {
  initialOwner,
  initialize,
  installation,
  revokeSession,
  sessionOwner,
  startSession,
} from "@smartex/database";
import { Context, Effect, Option, Redacted } from "effect";
import { clearSessionCookie, requestSessionDigest, setSessionCookie } from "./cookies.ts";
import { hashPassword, passwordMatches } from "./password.ts";
import { digestOf, sameSecret, sessionLifetimeSeconds, sessionToken } from "./session.ts";

/**
 * Access decisions for the fixed account. Every read reaches PostgreSQL, so a
 * restart or a second server sees the same installation and sessions.
 */

/** The provisional fixed account name, until branding approval changes it. */
export const displayName = "SmartEx";

/** The setup secret arrives through composition; it is never read from a file or log. */
export class SetupToken extends Context.Service<SetupToken, Redacted.Redacted<string>>()(
  "@smartex/server/access/SetupToken",
) {}

/** Storage failures and inconsistent records both fail closed as unavailable. */
const stateRecovery = {
  SqlError: () => Effect.fail(new AccessUnavailable()),
  InstallationInconsistent: () => Effect.fail(new AccessUnavailable()),
};

const sqlRecovery = {
  SqlError: () => Effect.fail(new AccessUnavailable()),
};

export const status = Effect.gen(function* () {
  const state = yield* installation.pipe(Effect.catchTags(stateRecovery));
  if (state._tag === "Fresh") return { _tag: "SetupRequired" as const };
  const digest = yield* requestSessionDigest;
  if (digest === undefined) return { _tag: "SignedOut" as const };
  const session = yield* sessionOwner(digest).pipe(Effect.catchTags(sqlRecovery));
  if (Option.isNone(session) || session.value.ownerId !== state.owner.id)
    return { _tag: "SignedOut" as const };
  return { _tag: "SignedIn" as const, displayName: session.value.displayName };
});

const startBrowserSession = (ownerId: string) =>
  Effect.gen(function* () {
    const token = sessionToken();
    yield* startSession({
      digest: digestOf(token),
      ownerId,
      ttlSeconds: sessionLifetimeSeconds,
    }).pipe(Effect.catchTags(sqlRecovery));
    yield* setSessionCookie(token);
  });

export const setup = Effect.fn("access.setup")(function* (request: SetupRequest) {
  const expected = yield* SetupToken;
  if (!sameSecret(request.token, Redacted.value(expected))) return yield* new SetupProofRejected();
  const state = yield* installation.pipe(Effect.catchTags(stateRecovery));
  if (state._tag === "Initialized") return yield* new AlreadyInitialized();
  const passwordHash = yield* hashPassword(request.password);
  const created = yield* initialize({ displayName, passwordHash }).pipe(
    Effect.catchTags(stateRecovery),
  );
  // The installation is committed. If the session cannot be stored, the
  // browser is told to read status and sign in instead of repeating setup.
  yield* startBrowserSession(created.owner.id);
  return { _tag: "SignedIn" as const, displayName: created.owner.displayName };
});

export const login = Effect.fn("access.login")(function* (request: LoginRequest) {
  const owner = yield* initialOwner.pipe(Effect.catchTags(stateRecovery));
  if (Option.isNone(owner)) return yield* new LoginRequiresSetup();
  if (!(yield* passwordMatches(owner.value.passwordHash, request.password)))
    return yield* new SignInRejected();
  yield* startBrowserSession(owner.value.ownerId);
  return { _tag: "SignedIn" as const, displayName: owner.value.displayName };
});

/** A failed revocation is an unexpected error, not a confirmed sign-out. */
export const logout = Effect.gen(function* () {
  const digest = yield* requestSessionDigest;
  if (digest !== undefined) yield* revokeSession(digest).pipe(Effect.orDie);
  yield* clearSessionCookie;
});
