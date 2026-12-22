import { AccessApi, AccessUnavailable } from "@smartex/domain";
import { Effect, Layer, Option } from "effect";
import { HttpServerRequest, HttpServerResponse } from "effect/http";
import { HttpApiBuilder } from "effect/http-api";
import { noStore } from "./cookies.ts";
import * as access from "./service.ts";

/**
 * The composable access routes for the application entrypoint. Wave D merges
 * `accessApi` into its routes and provides `SqlClient`, `SetupToken` and one
 * `SessionCookies` layer; nothing here reads the environment itself.
 */

/**
 * Setup and sign-in have no session cookie yet, so SameSite cannot protect
 * them. A browser sends `Origin` on a cross-origin POST; a request without it
 * comes from a non-browser client, which is allowed. Sign-out is protected by
 * the Strict session cookie itself.
 */
const sameOrigin = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const origin = request.headers.origin;
  if (origin === undefined) return true;
  return Option.match(HttpServerRequest.toURL(request), {
    onNone: () => false,
    onSome: (url) => origin === url.origin,
  });
});

const guarded = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    if (!(yield* sameOrigin)) return yield* new AccessUnavailable();
    return yield* effect;
  });

const respond = <A, E, R>(effect: Effect.Effect<A, E, R>) => Effect.andThen(noStore, effect);

export const AccessHandlers = HttpApiBuilder.group(AccessApi, "access", (handlers) =>
  handlers.handleAll({
    status: () => respond(access.status),
    setup: ({ payload }) => respond(guarded(access.setup(payload))),
    login: ({ payload }) => respond(guarded(access.login(payload))),
    logout: () =>
      respond(
        Effect.gen(function* () {
          // Sign-out has no declared failure, so a cross-origin request is
          // answered without touching the session.
          if (!(yield* sameOrigin)) return HttpServerResponse.empty({ status: 503 });
          yield* access.logout;
        }),
      ),
  }),
);

export const accessApi = HttpApiBuilder.layer(AccessApi).pipe(Layer.provide(AccessHandlers));
