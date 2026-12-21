import { assert, it } from "@effect/vitest";
import { Context, Effect, Exit, Schema } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { HttpApi, HttpApiClient, OpenApi } from "effect/http-api";
import { expect, test } from "vitest";
// The root workspace has no @smartex/domain dependency yet; this is the package's public entry.
import {
  AccessApi,
  AccessStatus,
  AccessUnavailable,
  AlreadyInitialized,
  LoginRequest,
  LoginRequiresSetup,
  SetupProofRejected,
  SetupRequest,
  SignInRejected,
} from "../../packages/domain/src/index.ts";

const parseOptions = Context.getOrUndefined(AccessApi.annotations, HttpApi.ParseOptions);

const decodeSetup = Schema.decodeUnknownSync(SetupRequest, parseOptions);
const decodeLogin = Schema.decodeUnknownSync(LoginRequest, parseOptions);
const decodeStatus = Schema.decodeUnknownSync(AccessStatus, parseOptions);
const decodeFailure = Schema.decodeUnknownSync(SignInRejected, parseOptions);
const setupExit = Schema.decodeUnknownExit(SetupRequest, parseOptions);
const loginExit = Schema.decodeUnknownExit(LoginRequest, parseOptions);
const statusExit = Schema.decodeUnknownExit(AccessStatus, parseOptions);
const failureExit = Schema.decodeUnknownExit(SignInRejected, parseOptions);

const reject = (exit: Exit.Exit<unknown, unknown>) => expect(Exit.isFailure(exit)).toBe(true);

test("the four access operations keep their names, paths and methods", () => {
  const endpoints = AccessApi.groups.access.endpoints;
  expect(Object.keys(endpoints)).toEqual(["status", "setup", "login", "logout"]);
  expect(Object.values(endpoints).map((endpoint) => [endpoint.method, endpoint.path])).toEqual([
    ["GET", "/api/auth/status"],
    ["POST", "/api/auth/setup"],
    ["POST", "/api/auth/login"],
    ["POST", "/api/auth/logout"],
  ]);
});

test("each operation answers with the documented statuses", () => {
  const responses = (path: string, method: "get" | "post") => {
    const operation = OpenApi.fromApi(AccessApi).paths[path]?.[method];
    if (!operation) throw new Error(`Missing ${method} ${path}`);
    return operation.responses as Record<string, { description?: string; content?: unknown }>;
  };

  const read = responses("/api/auth/status", "get");
  expect(Object.keys(read).sort()).toEqual(["200", "503"]);
  expect(read["503"]?.description).toBe("AccessUnavailable");

  const created = responses("/api/auth/setup", "post");
  expect(Object.keys(created).sort()).toEqual(["201", "400", "403", "409", "503"]);
  expect(created["400"]?.description).toBe("InvalidSetupInput");
  expect(created["400"]?.content).toBeUndefined();
  expect(created["403"]?.description).toBe("SetupProofRejected");
  expect(created["409"]?.description).toBe("AlreadyInitialized");

  const signedIn = responses("/api/auth/login", "post");
  expect(Object.keys(signedIn).sort()).toEqual(["200", "400", "401", "409", "503"]);
  expect(signedIn["400"]?.description).toBe("IncompleteLogin");
  expect(signedIn["400"]?.content).toBeUndefined();
  expect(signedIn["401"]?.description).toBe("SignInRejected");
  expect(signedIn["409"]?.description).toBe("LoginRequiresSetup");

  const signedOut = responses("/api/auth/logout", "post");
  expect(Object.keys(signedOut)).toEqual(["204"]);
  expect(signedOut["204"]?.content).toBeUndefined();
});

test("the contract parses bodies exactly and leaves headers open", () => {
  expect(parseOptions).toEqual({ onExcessProperty: "error" });
  expect(Context.getOrUndefined(AccessApi.annotations, HttpApi.HeadersParseOptions)).toEqual({});
});

test("setup trims the token and enforces the password length", () => {
  expect(decodeSetup({ token: "  synthetic-token  ", password: "synthetic-password" })).toEqual({
    token: "synthetic-token",
    password: "synthetic-password",
  });
  expect(decodeSetup({ token: "token", password: "  synthetic-pass  " }).password).toBe(
    "  synthetic-pass  ",
  );
  reject(setupExit({ token: "   ", password: "synthetic-password" }));
  reject(setupExit({ token: "", password: "synthetic-password" }));
  reject(setupExit({ token: "token", password: "12345678901" }));
  expect(decodeSetup({ token: "token", password: "123456789012" }).password).toBe("123456789012");
  reject(setupExit({ token: "token" }));
  reject(
    setupExit({
      token: "token",
      password: "synthetic-password",
      confirmation: "synthetic-password",
    }),
  );
});

test("sign-in requires a password and an acknowledgement", () => {
  expect(decodeLogin({ password: "synthetic-password", termsAccepted: true })).toEqual({
    password: "synthetic-password",
    termsAccepted: true,
  });
  reject(loginExit({ password: "", termsAccepted: true }));
  reject(loginExit({ password: "synthetic-password", termsAccepted: false }));
  reject(loginExit({ password: "synthetic-password" }));
  reject(loginExit({ password: "synthetic-password", termsAccepted: true, remember: true }));
});

test("status bodies decode to the documented outcomes", () => {
  expect(decodeStatus({ _tag: "SetupRequired" })).toEqual({ _tag: "SetupRequired" });
  expect(decodeStatus({ _tag: "SignedOut" })).toEqual({ _tag: "SignedOut" });
  expect(decodeStatus({ _tag: "SignedIn", displayName: "Owner" })).toEqual({
    _tag: "SignedIn",
    displayName: "Owner",
  });
});

test("an unknown or contradictory status body never reads as setup required", () => {
  const bodies = [
    {},
    { status: "SetupRequired" },
    { _tag: "Unknown" },
    { _tag: "SignedIn" },
    { _tag: "SignedIn", displayName: "" },
    { _tag: "SignedOut", displayName: "Owner" },
    { _tag: "SetupRequired", displayName: "Owner" },
    { _tag: "signedin", displayName: "Owner" },
    null,
    [],
    "SetupRequired",
    200,
  ];
  for (const body of bodies) reject(statusExit(body));
});

test("expected failures carry a tag and nothing else", () => {
  expect(Schema.encodeSync(SetupProofRejected)(new SetupProofRejected())).toEqual({
    _tag: "SetupProofRejected",
  });
  expect(Schema.encodeSync(AlreadyInitialized)(new AlreadyInitialized())).toEqual({
    _tag: "AlreadyInitialized",
  });
  expect(Schema.encodeSync(SignInRejected)(new SignInRejected())).toEqual({
    _tag: "SignInRejected",
  });
  expect(Schema.encodeSync(LoginRequiresSetup)(new LoginRequiresSetup())).toEqual({
    _tag: "LoginRequiresSetup",
  });
  expect(Schema.encodeSync(AccessUnavailable)(new AccessUnavailable())).toEqual({
    _tag: "AccessUnavailable",
  });

  expect(decodeFailure({ _tag: "SignInRejected" })).toBeInstanceOf(SignInRejected);
  reject(failureExit({ _tag: "SignInRejected", message: "no such account" }));
  reject(failureExit({ _tag: "AccessUnavailable" }));
});

const baseUrl = "http://smartex.test";

const respond = (status: number, body?: unknown) =>
  HttpClient.make((request) =>
    Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        new Response(body === undefined ? null : JSON.stringify(body), {
          status,
          headers: body === undefined ? {} : { "content-type": "application/json" },
        }),
      ),
    ),
  );

const client = (status: number, body?: unknown) =>
  HttpApiClient.make(AccessApi, { baseUrl }).pipe(
    Effect.provideService(HttpClient.HttpClient, respond(status, body)),
  );

it.effect("the client decodes each status outcome", () =>
  Effect.gen(function* () {
    const signedIn = yield* client(200, { _tag: "SignedIn", displayName: "Owner" });
    assert.deepStrictEqual(yield* signedIn.access.status(), {
      _tag: "SignedIn",
      displayName: "Owner",
    });
    const setupRequired = yield* client(200, { _tag: "SetupRequired" });
    assert.deepStrictEqual(yield* setupRequired.access.status(), { _tag: "SetupRequired" });
    const signedOut = yield* client(200, { _tag: "SignedOut" });
    assert.deepStrictEqual(yield* signedOut.access.status(), { _tag: "SignedOut" });
  }),
);

it.effect("the client rejects unknown or contradictory bodies", () =>
  Effect.gen(function* () {
    const bodies = [
      {},
      { status: "SetupRequired" },
      { _tag: "Unknown" },
      { _tag: "SetupRequired", displayName: "Owner" },
      { _tag: "SignedIn" },
    ];
    for (const body of bodies) {
      const access = yield* client(200, body);
      const exit = yield* Effect.exit(access.access.status());
      assert.isTrue(Exit.isFailure(exit));
    }
  }),
);

it.effect("a failure body carrying a diagnostic is not an expected failure", () =>
  Effect.gen(function* () {
    const access = yield* client(503, { _tag: "AccessUnavailable", message: "database down" });
    const leaked = access.access.status();
    const exit = yield* Effect.exit(leaked);
    assert.isTrue(Exit.isFailure(exit));
    const error = yield* leaked.pipe(
      Effect.flip,
      Effect.orElseSucceed(() => ({ _tag: "none" })),
    );
    assert.notStrictEqual(error._tag, "AccessUnavailable");
  }),
);

it.effect("the client maps setup, sign-in and sign-out to their statuses", () =>
  Effect.gen(function* () {
    const payload = { token: "synthetic-token", password: "synthetic-password" };
    const credential = { password: "synthetic-password", termsAccepted: true } as const;
    const created = { _tag: "SignedIn", displayName: "Owner" };

    const setupClient = yield* client(201, created);
    assert.deepStrictEqual(yield* setupClient.access.setup({ payload }), created);

    const loginClient = yield* client(200, created);
    assert.deepStrictEqual(yield* loginClient.access.login({ payload: credential }), created);

    const logoutClient = yield* client(204);
    assert.isUndefined(yield* logoutClient.access.logout());

    const initializedClient = yield* client(409, { _tag: "AlreadyInitialized" });
    const already = yield* Effect.flip(initializedClient.access.setup({ payload }));
    assert.strictEqual(already._tag, "AlreadyInitialized");

    const invalidClient = yield* client(400);
    const invalid = yield* Effect.flip(invalidClient.access.setup({ payload }));
    assert.strictEqual(invalid._tag, "InvalidSetupInput");

    const rejectedClient = yield* client(401, { _tag: "SignInRejected" });
    const rejected = yield* Effect.flip(rejectedClient.access.login({ payload: credential }));
    assert.strictEqual(rejected._tag, "SignInRejected");

    const requiresSetupClient = yield* client(409, { _tag: "LoginRequiresSetup" });
    const requiresSetup = yield* Effect.flip(
      requiresSetupClient.access.login({ payload: credential }),
    );
    assert.strictEqual(requiresSetup._tag, "LoginRequiresSetup");

    const incompleteClient = yield* client(400);
    const incomplete = yield* Effect.flip(incompleteClient.access.login({ payload: credential }));
    assert.strictEqual(incomplete._tag, "IncompleteLogin");

    const unavailableClient = yield* client(503, { _tag: "AccessUnavailable" });
    const unavailable = yield* Effect.flip(unavailableClient.access.status());
    assert.strictEqual(unavailable._tag, "AccessUnavailable");
  }),
);

it.effect("the client refuses to send a contradictory payload", () =>
  Effect.gen(function* () {
    const access = yield* client(201, { _tag: "SignedIn", displayName: "Owner" });
    const withConfirmation = {
      token: "token",
      password: "synthetic-password",
      confirmation: "synthetic-password",
    };
    const extra = yield* Effect.exit(
      access.access.setup({ payload: withConfirmation as SetupRequest }),
    );
    assert.isTrue(Exit.isFailure(extra));

    const untrimmed = yield* Effect.exit(
      access.access.setup({ payload: { token: " token ", password: "synthetic-password" } }),
    );
    assert.isTrue(Exit.isFailure(untrimmed));

    const short = yield* Effect.exit(
      access.access.setup({ payload: { token: "token", password: "12345678901" } }),
    );
    assert.isTrue(Exit.isFailure(short));

    const declined = { password: "synthetic-password", termsAccepted: false };
    const unacknowledged = yield* Effect.exit(
      access.access.login({ payload: declined as LoginRequest }),
    );
    assert.isTrue(Exit.isFailure(unacknowledged));
  }),
);
