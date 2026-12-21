import { Schema, SchemaAST } from "effect";
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from "effect/http-api";

/**
 * Shared access contract: the four `/api/auth` operations, their payloads,
 * outcomes and expected failures. No database, cookie or provider dependency,
 * so the browser and the server import the same module.
 */

/** Bodies are exact on both sides: an unmodeled field is malformed, not ignored. */
const exact = { onExcessProperty: "error" } satisfies SchemaAST.ParseOptions;

/** The reference length rule, shared by the setup form and the server. */
export const NewPassword = Schema.String.check(Schema.isMinLength(12));
export type NewPassword = typeof NewPassword.Type;

/** Confirmation and the setup token's provenance stay in the browser. */
export const SetupRequest = Schema.Struct({
  token: Schema.Trim.check(Schema.isMinLength(1)),
  password: NewPassword,
});
export type SetupRequest = typeof SetupRequest.Type;

export const LoginRequest = Schema.Struct({
  password: Schema.NonEmptyString,
  termsAccepted: Schema.Literal(true),
});
export type LoginRequest = typeof LoginRequest.Type;

/** A successful read found no initialized installation. Never inferred. */
export const SetupRequired = Schema.TaggedStruct("SetupRequired", {});
export type SetupRequired = typeof SetupRequired.Type;

export const SignedOut = Schema.TaggedStruct("SignedOut", {});
export type SignedOut = typeof SignedOut.Type;

/** Access granted, for setup and sign-in alike, with display identity only. */
export const SignedIn = Schema.TaggedStruct("SignedIn", { displayName: Schema.NonEmptyString });
export type SignedIn = typeof SignedIn.Type;

export const AccessStatus = Schema.Union([SetupRequired, SignedOut, SignedIn]);
export type AccessStatus = typeof AccessStatus.Type;

export class AccessUnavailable extends Schema.TaggedError<AccessUnavailable>()(
  "AccessUnavailable",
  {},
  { httpApiStatus: 503 },
) {}

export class InvalidSetupInput extends Schema.TaggedError<InvalidSetupInput>()(
  "InvalidSetupInput",
  {},
  { httpApiStatus: 400 },
) {}

export class SetupProofRejected extends Schema.TaggedError<SetupProofRejected>()(
  "SetupProofRejected",
  {},
  { httpApiStatus: 403 },
) {}

/** The installation already has its owner; reread status instead of retrying. */
export class AlreadyInitialized extends Schema.TaggedError<AlreadyInitialized>()(
  "AlreadyInitialized",
  {},
  { httpApiStatus: 409 },
) {}

export class IncompleteLogin extends Schema.TaggedError<IncompleteLogin>()(
  "IncompleteLogin",
  {},
  { httpApiStatus: 400 },
) {}

/** The body says nothing about the account. */
export class SignInRejected extends Schema.TaggedError<SignInRejected>()(
  "SignInRejected",
  {},
  { httpApiStatus: 401 },
) {}

export class LoginRequiresSetup extends Schema.TaggedError<LoginRequiresSetup>()(
  "LoginRequiresSetup",
  {},
  { httpApiStatus: 409 },
) {}

/**
 * A request schema rejects an incomplete or contradictory payload before a
 * handler runs, and that rejection is an empty 400. The declared 400 errors
 * therefore carry no body either, so one status always means one thing.
 */
export const AccessApi = HttpApi.make("smartex")
  .add(
    HttpApiGroup.make("access")
      .add(
        HttpApiEndpoint.get("status", "/status", {
          success: AccessStatus,
          error: AccessUnavailable,
        }),
        HttpApiEndpoint.post("setup", "/setup", {
          payload: SetupRequest,
          success: SignedIn.pipe(HttpApiSchema.status(201)),
          error: [
            InvalidSetupInput.pipe(
              HttpApiSchema.asNoContent({ decode: () => new InvalidSetupInput() }),
            ),
            SetupProofRejected,
            AlreadyInitialized,
            AccessUnavailable,
          ],
        }),
        HttpApiEndpoint.post("login", "/login", {
          payload: LoginRequest,
          success: SignedIn,
          error: [
            IncompleteLogin.pipe(
              HttpApiSchema.asNoContent({ decode: () => new IncompleteLogin() }),
            ),
            SignInRejected,
            LoginRequiresSetup,
            AccessUnavailable,
          ],
        }),
        HttpApiEndpoint.post("logout", "/logout", {
          success: HttpApiSchema.NoContent,
        }),
      )
      .prefix("/api/auth"),
  )
  .annotate(HttpApi.ParseOptions, exact)
  .annotate(HttpApi.HeadersParseOptions, {});
