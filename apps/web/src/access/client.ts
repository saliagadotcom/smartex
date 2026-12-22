import type { Effect, Schema } from "effect";
import type { HttpClientError } from "effect/http";
import type {
  AccessStatus,
  AccessUnavailable,
  AlreadyInitialized,
  IncompleteLogin,
  InvalidSetupInput,
  LoginRequest,
  LoginRequiresSetup,
  SetupProofRejected,
  SetupRequest,
  SignedIn,
  SignInRejected,
} from "@smartex/domain";

/** A transport or decoding failure: the request reached no confirmed outcome. */
type TransportFailure = HttpClientError.HttpClientError | Schema.SchemaError;

/**
 * The access operations the screen calls.
 *
 * The integrator passes the generated `HttpApi` client for `AccessApi`; tests
 * and the isolated preview pass a scripted implementation. Each method returns
 * an effect with no services, so the screen can run it directly.
 */
export type AccessClient = {
  readonly status: () => Effect.Effect<AccessStatus, AccessUnavailable | TransportFailure>;
  readonly setup: (request: {
    readonly payload: SetupRequest;
  }) => Effect.Effect<
    SignedIn,
    | InvalidSetupInput
    | SetupProofRejected
    | AlreadyInitialized
    | AccessUnavailable
    | TransportFailure
  >;
  readonly login: (request: {
    readonly payload: LoginRequest;
  }) => Effect.Effect<
    SignedIn,
    IncompleteLogin | SignInRejected | LoginRequiresSetup | AccessUnavailable | TransportFailure
  >;
  readonly logout: () => Effect.Effect<void, TransportFailure>;
};
