import { assert, it } from "@effect/vitest";
import { Deferred, Effect, Fiber, Schema, SchemaIssue } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { expect, test } from "vitest";
import {
  AccessApi,
  AccessUnavailable,
  AlreadyInitialized,
  LoginRequiresSetup,
  SetupProofRejected,
  SignInRejected,
  type AccessStatus,
  type LoginRequest,
} from "@smartex/domain";
import type { AccessClient } from "../../apps/web/src/access/client.ts";
import {
  endSession,
  readStatus,
  submitLogin,
  submitSetup,
} from "../../apps/web/src/access/commands.ts";
import {
  loginFailure,
  loginPayload,
  loginReady,
  loginSubmittable,
  setupFailure,
  setupPayload,
  setupProblem,
  setupReady,
  setupSubmittable,
  termsEndReached,
  type SetupDraft,
} from "../../apps/web/src/access/forms.ts";
import {
  initial,
  routeFor,
  update,
  type AccessModel,
  type AccessView,
} from "../../apps/web/src/access/state.ts";

const password = "synthetic-password";
const signedIn = { _tag: "SignedIn", displayName: "SmartEx" } as const;
const signedOut = { _tag: "SignedOut" } as const;
const setupRequired = { _tag: "SetupRequired" } as const;

/** A typed client whose replies each test replaces. */
const scripted = (overrides: Partial<AccessClient> = {}): AccessClient => ({
  status: () => Effect.succeed(signedOut),
  setup: () => Effect.succeed(signedIn),
  login: () => Effect.succeed(signedIn),
  logout: () => Effect.void,
  ...overrides,
});

const draft = (overrides: Partial<SetupDraft> = {}): SetupDraft => ({
  token: "synthetic-token",
  password,
  confirmation: password,
  ...overrides,
});

const credential: LoginRequest = { password, termsAccepted: true };

const view = (model: AccessModel): AccessView["_tag"] => model.view._tag;

test("the setup form stops at every field boundary", () => {
  expect(setupReady(draft())).toBe(true);
  expect(setupReady(draft({ token: "" }))).toBe(false);
  expect(setupReady(draft({ token: "   " }))).toBe(false);
  expect(setupReady(draft({ password: "" }))).toBe(false);
  expect(setupReady(draft({ confirmation: "" }))).toBe(false);
  expect(setupSubmittable(draft(), true)).toBe(false);
  expect(setupSubmittable(draft({ token: " " }), false)).toBe(false);

  expect(setupProblem(draft())).toBeUndefined();
  expect(setupProblem(draft({ token: "   " }))).toBe("token");
  expect(setupProblem(draft({ token: " token " }))).toBeUndefined();
  expect(setupProblem(draft({ password: "12345678901", confirmation: "12345678901" }))).toBe(
    "length",
  );
  expect(setupProblem(draft({ password: "123456789012", confirmation: "123456789012" }))).toBe(
    undefined,
  );
  expect(setupProblem(draft({ confirmation: "synthetic-passwore" }))).toBe("confirmation");

  expect(
    setupPayload(draft({ token: "  synthetic-token  ", password: "  synthetic-pass  " })),
  ).toEqual({ token: "synthetic-token", password: "  synthetic-pass  " });
});

test("sign-in waits for a password and the agreement", () => {
  expect(loginReady({ password: "", termsAccepted: true })).toBe(false);
  expect(loginReady({ password, termsAccepted: false })).toBe(false);
  expect(loginReady({ password, termsAccepted: true })).toBe(true);
  expect(loginSubmittable({ password, termsAccepted: true }, true)).toBe(false);

  expect(loginPayload({ password: "", termsAccepted: true })).toBeUndefined();
  expect(loginPayload({ password, termsAccepted: false })).toBeUndefined();
  expect(loginPayload({ password, termsAccepted: true })).toEqual(credential);
});

test("the terms action enables at the end of the text or when it fits", () => {
  expect(termsEndReached({ scrollTop: 0, clientHeight: 300, scrollHeight: 300 })).toBe(true);
  expect(termsEndReached({ scrollTop: 0, clientHeight: 300, scrollHeight: 240 })).toBe(true);
  expect(termsEndReached({ scrollTop: 0, clientHeight: 200, scrollHeight: 600 })).toBe(false);
  expect(termsEndReached({ scrollTop: 398, clientHeight: 200, scrollHeight: 600 })).toBe(false);
  expect(termsEndReached({ scrollTop: 399, clientHeight: 200, scrollHeight: 600 })).toBe(true);
  expect(termsEndReached({ scrollTop: 400, clientHeight: 200, scrollHeight: 600 })).toBe(true);
});

test("only a confirmed status read shows setup", () => {
  const checking = update(initial, { _tag: "Checking", request: 1 });
  expect(checking.view).toEqual({ _tag: "Checking" });
  expect(routeFor(checking.view)).toBeUndefined();

  const fresh = update(checking, { _tag: "StatusRead", request: 1, status: setupRequired });
  expect(fresh.view).toEqual({ _tag: "Setup" });
  expect(routeFor(fresh.view)).toBe("setup");

  const returning = update(checking, { _tag: "StatusRead", request: 1, status: signedOut });
  expect(returning.view).toEqual({ _tag: "SignIn" });
  expect(routeFor(returning.view)).toBe("login");

  const entered = update(checking, { _tag: "StatusRead", request: 1, status: signedIn });
  expect(entered.view).toEqual(signedIn);
  expect(routeFor(entered.view)).toBeUndefined();

  const failed = update(checking, { _tag: "StatusFailed", request: 1 });
  expect(failed.view).toEqual({ _tag: "Unavailable" });
  expect(routeFor(failed.view)).toBeUndefined();
});

test("a sign-out result keeps its confirmed and local forms apart", () => {
  const entered: AccessModel = { request: 2, view: signedIn };
  expect(update(entered, { _tag: "SignedOut", request: 3, confirmed: true }).view).toEqual({
    _tag: "SignIn",
    notice: "signedOut",
  });
  expect(update(entered, { _tag: "SignedOut", request: 3, confirmed: false }).view).toEqual({
    _tag: "SignIn",
    notice: "localExit",
  });
});

it.effect("the generated client drives the screen's commands", () => {
  const body: { current: unknown } = { current: { _tag: "SignedOut" } };
  const transport = HttpClient.make((request) =>
    Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        new Response(JSON.stringify(body.current), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      ),
    ),
  );
  return Effect.gen(function* () {
    const generated = yield* HttpApiClient.make(AccessApi, { baseUrl: "http://smartex.test" });
    const client: AccessClient = generated.access;
    assert.deepStrictEqual(yield* readStatus(client, 1), {
      _tag: "StatusRead",
      request: 1,
      status: signedOut,
    });

    body.current = { _tag: "Unknown" };
    assert.deepStrictEqual(yield* readStatus(client, 2), { _tag: "StatusFailed", request: 2 });
  }).pipe(Effect.provideService(HttpClient.HttpClient, transport));
});

it.effect("a late status reply cannot replace a newer retry or sign-in", () =>
  Effect.gen(function* () {
    const first = yield* Deferred.make<AccessStatus>();
    const second = yield* Deferred.make<AccessStatus>();
    const replies = [Deferred.await(first), Deferred.await(second)];
    const client = scripted({ status: () => replies.shift() ?? Effect.never });

    let model = update(initial, { _tag: "Checking", request: 1 });
    const older = yield* Effect.forkChild(readStatus(client, 1));

    yield* Deferred.succeed(second, signedOut);
    model = update(model, { _tag: "Checking", request: 2 });
    model = update(model, yield* readStatus(client, 2));
    assert.strictEqual(view(model), "SignIn");

    model = update(model, { _tag: "AttemptStarted", request: 3 });
    model = update(model, yield* submitLogin(client, 3, credential));
    assert.strictEqual(view(model), "SignedIn");

    yield* Deferred.succeed(first, setupRequired);
    model = update(model, yield* Fiber.join(older));
    assert.strictEqual(view(model), "SignedIn");
    assert.strictEqual(model.request, 3);
    assert.isUndefined(routeFor(model.view));
  }),
);

it.effect("a late status reply cannot restore private content after sign-out", () =>
  Effect.gen(function* () {
    const pending = yield* Deferred.make<AccessStatus>();
    const client = scripted({ status: () => Deferred.await(pending) });

    let model = update(initial, { _tag: "Checking", request: 1 });
    const older = yield* Effect.forkChild(readStatus(client, 1));
    model = update(model, { _tag: "Checking", request: 2 });
    model = update(model, { _tag: "StatusRead", request: 2, status: signedIn });
    assert.strictEqual(view(model), "SignedIn");

    model = update(model, { _tag: "AttemptStarted", request: 3 });
    model = update(model, yield* endSession(client, 3));
    assert.deepStrictEqual(model.view, { _tag: "SignIn", notice: "signedOut" });

    yield* Deferred.succeed(pending, signedIn);
    model = update(model, yield* Fiber.join(older));
    assert.deepStrictEqual(model.view, { _tag: "SignIn", notice: "signedOut" });
  }),
);

it.effect("a setup conflict reads status instead of repeating setup", () =>
  Effect.gen(function* () {
    const calls: string[] = [];
    const client = scripted({
      setup: () => {
        calls.push("setup");
        return Effect.fail(new AlreadyInitialized());
      },
      status: () => {
        calls.push("status");
        return Effect.succeed(signedOut);
      },
    });
    const model = update(initial, { _tag: "Checking", request: 1 });
    const event = yield* submitSetup(client, 2, draft());
    assert.deepStrictEqual(calls, ["setup", "status"]);
    assert.deepStrictEqual(event, { _tag: "StatusRead", request: 2, status: signedOut });
    assert.strictEqual(view(update(model, event)), "SignIn");
  }),
);

it.effect("a lost setup reply reads status and never repeats setup", () =>
  Effect.gen(function* () {
    const calls: string[] = [];
    const lost = new Schema.SchemaError(new SchemaIssue.InvalidValue());
    const client = scripted({
      setup: () => {
        calls.push("setup");
        return Effect.fail(lost);
      },
      status: () => {
        calls.push("status");
        return Effect.succeed(setupRequired);
      },
    });
    const event = yield* submitSetup(client, 2, draft());
    assert.deepStrictEqual(calls, ["setup", "status"]);
    assert.strictEqual(event._tag, "StatusRead");
  }),
);

it.effect("setup failures keep the form and report an inline problem", () =>
  Effect.gen(function* () {
    const rejected = scripted({ setup: () => Effect.fail(new SetupProofRejected()) });
    const rejection = yield* submitSetup(rejected, 1, draft());
    assert.deepStrictEqual(rejection, { _tag: "SetupRejected", request: 1, reason: "proof" });
    assert.strictEqual(setupFailure(rejection), "proof");
    assert.strictEqual(view(update({ request: 1, view: { _tag: "Setup" } }, rejection)), "Setup");

    const unavailable = scripted({
      setup: () => Effect.fail(new AccessUnavailable()),
      status: () => Effect.succeed(setupRequired),
    });
    const outage = yield* submitSetup(unavailable, 1, draft());
    assert.deepStrictEqual(outage, { _tag: "SetupUnavailable", request: 1 });
    assert.strictEqual(setupFailure(outage), "unavailable");
  }),
);

it.effect("setup can commit before session creation fails, so recheck before retrying", () =>
  Effect.gen(function* () {
    const client = scripted({ setup: () => Effect.fail(new AccessUnavailable()) });
    const outcome = yield* submitSetup(client, 1, draft());
    assert.deepStrictEqual(outcome, { _tag: "StatusRead", request: 1, status: signedOut });
  }),
);

it.effect("sign-in rejection keeps the form and setup-required switches to setup", () =>
  Effect.gen(function* () {
    const rejected = scripted({ login: () => Effect.fail(new SignInRejected()) });
    const rejection = yield* submitLogin(rejected, 1, credential);
    assert.deepStrictEqual(rejection, { _tag: "LoginRejected", request: 1 });
    assert.strictEqual(loginFailure(rejection), "rejected");
    assert.strictEqual(view(update({ request: 1, view: { _tag: "SignIn" } }, rejection)), "SignIn");

    const unavailable = scripted({ login: () => Effect.fail(new AccessUnavailable()) });
    assert.strictEqual(loginFailure(yield* submitLogin(unavailable, 1, credential)), "unavailable");

    const malformed = scripted({
      login: () => Effect.fail(new Schema.SchemaError(new SchemaIssue.InvalidValue())),
    });
    assert.strictEqual(loginFailure(yield* submitLogin(malformed, 1, credential)), "failed");

    const needsSetup = scripted({ login: () => Effect.fail(new LoginRequiresSetup()) });
    const event = yield* submitLogin(needsSetup, 1, credential);
    assert.deepStrictEqual(event, { _tag: "LoginNeedsSetup", request: 1 });
    assert.strictEqual(view(update({ request: 1, view: { _tag: "SignIn" } }, event)), "Setup");
  }),
);

it.effect("an unconfirmed or unreadable status never becomes setup", () =>
  Effect.gen(function* () {
    const unavailable = scripted({ status: () => Effect.fail(new AccessUnavailable()) });
    assert.deepStrictEqual(yield* readStatus(unavailable, 1), {
      _tag: "StatusFailed",
      request: 1,
    });

    const malformed = scripted({
      status: () => Effect.fail(new Schema.SchemaError(new SchemaIssue.InvalidValue())),
    });
    const event = yield* readStatus(malformed, 1);
    assert.deepStrictEqual(event, { _tag: "StatusFailed", request: 1 });
    assert.strictEqual(view(update(initial, event)), "Unavailable");
  }),
);

it.effect("a failed sign-out clears private state and stays local", () =>
  Effect.gen(function* () {
    const client = scripted({
      logout: () => Effect.fail(new Schema.SchemaError(new SchemaIssue.InvalidValue())),
    });
    const event = yield* endSession(client, 4);
    assert.deepStrictEqual(event, { _tag: "SignedOut", request: 4, confirmed: false });
    assert.deepStrictEqual(update({ request: 4, view: signedIn }, event).view, {
      _tag: "SignIn",
      notice: "localExit",
    });
  }),
);
