import { Context, Duration, Effect, Layer, Option } from "effect";
import { HttpEffect, HttpServerRequest, HttpServerResponse } from "effect/http";
import { digestOf, sessionCookieName, sessionLifetimeSeconds } from "./session.ts";

/**
 * How the session cookie may be sent. Secure is the default; only an explicit
 * loopback development composition may drop it, and only for loopback hosts.
 */
export class SessionCookies extends Context.Service<
  SessionCookies,
  { readonly allowInsecureLoopback: boolean }
>()("@smartex/server/access/SessionCookies") {}

export const secureSessionCookies = Layer.succeed(SessionCookies, { allowInsecureLoopback: false });

export const loopbackDevelopmentCookies = Layer.succeed(SessionCookies, {
  allowInsecureLoopback: true,
});

const loopback = (hostname: string) =>
  hostname === "127.0.0.1" ||
  hostname === "localhost" ||
  hostname === "::1" ||
  hostname === "[::1]";

const setCookie = (value: string, maxAgeSeconds: number) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const policy = yield* SessionCookies;
    const hostname = Option.match(HttpServerRequest.toURL(request), {
      onNone: () => "",
      onSome: (url) => url.hostname,
    });
    const cookie = {
      httpOnly: true,
      sameSite: "strict" as const,
      path: "/",
      secure: !(policy.allowInsecureLoopback && loopback(hostname)),
      maxAge: Duration.seconds(maxAgeSeconds),
    };
    yield* HttpEffect.appendPreResponseHandler((_request, response) =>
      Effect.orDie(HttpServerResponse.setCookie(response, sessionCookieName, value, cookie)),
    );
  });

/** Sends the opaque token to the browser and nothing to scripts or URLs. */
export const setSessionCookie = (token: string) => setCookie(token, sessionLifetimeSeconds);

/** Expires the browser copy. The server session is revoked separately. */
export const clearSessionCookie = setCookie("", 0);

/** The stored digest for the request's cookie, when it carries one. */
export const requestSessionDigest = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const token = request.cookies[sessionCookieName];
  return token === undefined ? undefined : digestOf(token);
});

/** Access state is never cacheable, on success or on a failure response. */
export const noStore = HttpEffect.appendPreResponseHandler((_request, response) =>
  Effect.succeed(HttpServerResponse.setHeader(response, "cache-control", "no-store")),
);
