import { Effect } from "effect";
import type { LoginRequest } from "@smartex/domain";
import type { AccessClient } from "./client.ts";
import { setupPayload, type SetupDraft } from "./forms.ts";
import type { AccessEvent } from "./state.ts";

/**
 * Read the installation's access state. Any failure leaves the setup decision
 * unconfirmed, so it never becomes `SetupRequired`.
 */
export const readStatus = (client: AccessClient, request: number): Effect.Effect<AccessEvent> =>
  client.status().pipe(
    Effect.map((status): AccessEvent => ({ _tag: "StatusRead", request, status })),
    Effect.catch(() => Effect.succeed<AccessEvent>({ _tag: "StatusFailed", request })),
  );

/**
 * Set the initial password. A conflict, a lost reply or an unreadable response
 * leaves the outcome ambiguous, so read status instead of repeating setup.
 */
export const submitSetup = (
  client: AccessClient,
  request: number,
  draft: SetupDraft,
): Effect.Effect<AccessEvent> =>
  client.setup({ payload: setupPayload(draft) }).pipe(
    Effect.map((signedIn): AccessEvent => ({
      _tag: "SetupSucceeded",
      request,
      displayName: signedIn.displayName,
    })),
    Effect.catchTag("AlreadyInitialized", () => readStatus(client, request)),
    Effect.catchTags({
      SetupProofRejected: () =>
        Effect.succeed<AccessEvent>({ _tag: "SetupRejected", request, reason: "proof" }),
      InvalidSetupInput: () =>
        Effect.succeed<AccessEvent>({ _tag: "SetupRejected", request, reason: "input" }),
      AccessUnavailable: () =>
        readStatus(client, request).pipe(
          Effect.map((event): AccessEvent =>
            event._tag === "StatusRead" && event.status._tag === "SetupRequired"
              ? { _tag: "SetupUnavailable", request }
              : event,
          ),
        ),
    }),
    Effect.catch(() => readStatus(client, request)),
  );

/** Sign in. Every failure keeps the form usable and discloses no account detail. */
export const submitLogin = (
  client: AccessClient,
  request: number,
  payload: LoginRequest,
): Effect.Effect<AccessEvent> =>
  client.login({ payload }).pipe(
    Effect.map((signedIn): AccessEvent => ({
      _tag: "LoginSucceeded",
      request,
      displayName: signedIn.displayName,
    })),
    Effect.catchTags({
      SignInRejected: () => Effect.succeed<AccessEvent>({ _tag: "LoginRejected", request }),
      IncompleteLogin: () => Effect.succeed<AccessEvent>({ _tag: "LoginRejected", request }),
      LoginRequiresSetup: () => Effect.succeed<AccessEvent>({ _tag: "LoginNeedsSetup", request }),
      AccessUnavailable: () => Effect.succeed<AccessEvent>({ _tag: "LoginUnavailable", request }),
    }),
    Effect.catch(() => Effect.succeed<AccessEvent>({ _tag: "LoginFailed", request })),
  );

/**
 * Sign out. A failed call still clears private state, but the result stays
 * distinct from a confirmed server sign-out.
 */
export const endSession = (client: AccessClient, request: number): Effect.Effect<AccessEvent> =>
  client.logout().pipe(
    Effect.map((): AccessEvent => ({ _tag: "SignedOut", request, confirmed: true })),
    Effect.catch(() =>
      Effect.succeed<AccessEvent>({ _tag: "SignedOut", request, confirmed: false }),
    ),
  );
