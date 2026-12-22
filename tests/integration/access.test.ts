import { createHash } from "node:crypto";
import { database, migrate } from "@smartex/database";
import { ApplicationApi } from "@smartex/domain";
import { Effect, Layer, Redacted, Ref } from "effect";
import { Cookies, FetchHttpClient, HttpClient } from "effect/http";
import { HttpApiClient } from "effect/http-api";
import { SqlClient } from "effect/sql";
import { expect, test } from "vitest";
import {
  loopbackDevelopmentCookies,
  secureSessionCookies,
  type SessionCookies,
  startAccessServer,
} from "../../apps/server/src/access/index.ts";

const port = Number(process.env.DB_PORT);
if (!Number.isInteger(port) || port <= 0)
  throw new Error("DB_PORT is missing; run just integration access.test.ts");

const TOKEN_A = "synthetic-setup-token-a";
const TOKEN_B = "synthetic-setup-token-b";
const PASSWORD_A = "synthetic-password-a";
const PASSWORD_B = "synthetic-password-b";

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
  `access_${label}_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;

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
    sql<{ owners: number; installations: number; sessions: number }>`
      SELECT
        (SELECT count(*)::int FROM owners) AS owners,
        (SELECT count(*)::int FROM installation) AS installations,
        (SELECT count(*)::int FROM sessions) AS sessions
    `.pipe(Effect.map((rows) => rows[0]!)),
  );

const sessionRows = (name: string) =>
  withClient(
    name,
    (sql) =>
      sql<{ digest: string; revokedAt: string | null }>`
      SELECT digest, revoked_at::text AS "revokedAt"
      FROM sessions ORDER BY created_at
    `,
  );

const ownerRow = (name: string) =>
  withClient(name, (sql) =>
    sql<{ id: string; displayName: string; passwordHash: string }>`
      SELECT id, display_name AS "displayName", password_hash AS "passwordHash" FROM owners
    `.pipe(Effect.map((rows) => rows[0]!)),
  );

/** A real HTTP server on an ephemeral loopback port over one disposable database. */
const serve = (name: string, setupToken: string, cookies: Layer.Layer<SessionCookies>) =>
  startAccessServer({
    dbPort: port,
    databaseName: name,
    setupToken: Redacted.make(setupToken),
    cookies,
  });

/** The generated client for the shared contract, with a real cookie jar. */
const generatedClient = async (url: string) => {
  const jar = await Effect.runPromise(Ref.make<ReadonlyArray<Cookies.Cookie>>([]));
  const client = await Effect.runPromise(
    HttpApiClient.make(ApplicationApi, {
      baseUrl: url,
      transformClient: (client) => HttpClient.withCookiesRef(client, jar),
    }).pipe(Effect.provide(FetchHttpClient.layer)),
  );
  return { client, jar };
};

/** A browser stand-in: it keeps cookies and sends only the ones it was given. */
class Browser {
  readonly url: string;
  readonly cookies = new Map<string, string>();
  constructor(url: string) {
    this.url = url;
  }

  cookie(name: string) {
    return this.cookies.get(name);
  }

  setCookie(name: string, value: string) {
    this.cookies.set(name, value);
  }

  async request(
    path: string,
    init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
  ) {
    const headers: Record<string, string> = { ...init.headers };
    if (init.body !== undefined) headers["content-type"] = "application/json";
    if (this.cookies.size > 0)
      headers.cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await fetch(`${this.url}${path}`, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    for (const header of response.headers.getSetCookie()) {
      const [pair = ""] = header.split(";");
      const separator = pair.indexOf("=");
      const name = pair.slice(0, separator).trim();
      const value = pair.slice(separator + 1).trim();
      if (value === "" || /;\s*max-age=0\b/i.test(header)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }
}

const setupBody = (token: string, password: string) => ({ token, password });

test("the owner directory survives a restart and deletes only the chosen company", async () => {
  await withDatabase("directory", async (name) => {
    await run(name, migrate);
    const first = await serve(name, TOKEN_A, loopbackDevelopmentCookies);
    try {
      const { client } = await generatedClient(first.url);
      await expect(Effect.runPromise(client.companies.list())).rejects.toMatchObject({
        _tag: "SignInRequired",
      });
      await Effect.runPromise(client.access.setup({ payload: setupBody(TOKEN_A, PASSWORD_A) }));
      expect(await Effect.runPromise(client.companies.list())).toEqual([]);
      for (const label of ["Zephyr  Studio", "Aurora"]) {
        const created = await Effect.runPromise(
          client.companies.create({ payload: { name: label } }),
        );
        expect(created).toEqual({ id: expect.any(Number), name: label });
      }
    } finally {
      await first.close();
    }
    const second = await serve(name, TOKEN_B, loopbackDevelopmentCookies);
    try {
      const { client } = await generatedClient(second.url);
      await Effect.runPromise(
        client.access.login({ payload: { password: PASSWORD_A, termsAccepted: true } }),
      );
      const rows = await Effect.runPromise(client.companies.list());
      expect(rows.map((row) => row.name)).toEqual(["Aurora", "Zephyr  Studio"]);
      const params = { id: rows[1]!.id };
      await Effect.runPromise(client.companies.remove({ params }));
      await expect(Effect.runPromise(client.companies.remove({ params }))).rejects.toMatchObject({
        _tag: "CompanyNotFound",
      });
      expect(await Effect.runPromise(client.companies.list())).toEqual([rows[0]]);
      await Effect.runPromise(client.access.logout());
      await expect(
        Effect.runPromise(client.companies.remove({ params: { id: rows[0]!.id } })),
      ).rejects.toMatchObject({ _tag: "SignInRequired" });
    } finally {
      await second.close();
    }
  });
}, 30000);

test("company names are validated and normalized duplicates race to one committed row", async () => {
  await withDatabase("company", async (name) => {
    await run(name, migrate);
    const api = await serve(name, TOKEN_A, loopbackDevelopmentCookies);
    try {
      const owner = new Browser(api.url);
      const create = (body: unknown) => owner.request("/api/companies", { body });
      expect((await create({ name: "Example" })).status).toBe(401);
      await owner.request("/api/auth/setup", { body: setupBody(TOKEN_A, PASSWORD_A) });
      for (const body of [{ name: " \t " }, { name: "a\0b" }, { name: "Example", id: 4 }, {}]) {
        expect((await create(body)).status).toBe(400);
      }
      for (const id of ["0", "-1", "1.5", "2147483648", "missing"]) {
        expect((await owner.request(`/api/companies/${id}`, { method: "DELETE" })).status).toBe(
          400,
        );
      }
      const attempts = await Promise.all([
        create({ name: "  North   Wind " }),
        create({ name: "north\tWIND" }),
      ]);
      expect(attempts.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await attempts.find((r) => r.status === 409)!.json()).toEqual({
        _tag: "CompanyNameConflict",
      });
      const winner = await attempts.find((r) => r.status === 201)!.json();
      expect(["North   Wind", "north\tWIND"]).toContain(winner.name);
      expect(await withClient(name, (sql) => sql`SELECT id, name FROM companies`)).toEqual([
        winner,
      ]);
      const wrongOrigin = await owner.request(`/api/companies/${winner.id}`, {
        method: "DELETE",
        headers: { origin: "https://other.example" },
      });
      expect(wrongOrigin.status).toBe(503);
      const directory = await owner.request("/api/companies");
      expect(directory.headers.get("cache-control")).toBe("no-store");
      expect(await directory.json()).toEqual([winner]);
      // The reference does not impose a name length limit. Use a non-repetitive
      // value large enough to exceed a PostgreSQL B-tree entry even after compression.
      const longName = Array.from({ length: 150 }, () => crypto.randomUUID()).join(" ");
      expect((await create({ name: longName })).status).toBe(201);
      expect((await create({ name: longName.toUpperCase() })).status).toBe(409);
      await withClient(name, (sql) => sql`ALTER TABLE companies RENAME TO unavailable_companies`);
      const failure = await owner.request("/api/companies");
      expect(failure.status).toBe(503);
      expect(await failure.json()).toEqual({ _tag: "AccessUnavailable" });
    } finally {
      await api.close();
    }
  });
}, 30000);

test("fresh migrations add session storage and repeat safely", async () => {
  await withDatabase("migrate", async (name) => {
    expect(await run(name, migrate)).toEqual([
      [1, "turns"],
      [2, "installation"],
      [3, "sessions"],
      [4, "companies"],
    ]);
    expect(await run(name, migrate)).toEqual([]);
    expect(await counts(name)).toEqual({ owners: 0, installations: 0, sessions: 0 });
  });
}, 30000);

test("a missing schema is unavailable, never setup required", async () => {
  await withDatabase("schema", async (name) => {
    const api = await serve(name, TOKEN_A, loopbackDevelopmentCookies);
    try {
      const response = await new Browser(api.url).request("/api/auth/status");
      expect(response.status).toBe(503);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect((await response.json())._tag).toBe("AccessUnavailable");
      await run(name, migrate);
      const recovered = await new Browser(api.url).request("/api/auth/status");
      expect(await recovered.json()).toEqual({ _tag: "SetupRequired" });
    } finally {
      await api.close();
    }
  });
}, 30000);

test("the generated client completes setup, sign-out and sign-in", async () => {
  await withDatabase("client", async (name) => {
    await run(name, migrate);
    const api = await serve(name, TOKEN_A, loopbackDevelopmentCookies);
    try {
      const { client, jar } = await generatedClient(api.url);
      expect(await Effect.runPromise(client.access.status())).toEqual({ _tag: "SetupRequired" });

      const created = await Effect.runPromise(
        client.access.setup({ payload: setupBody(TOKEN_A, PASSWORD_A) }),
      );
      expect(created).toEqual({ _tag: "SignedIn", displayName: "SmartEx" });

      const cookies = await Effect.runPromise(Ref.get(jar));
      expect(cookies).toHaveLength(1);
      const token = cookies[0]!.value;
      expect(cookies[0]!.name).toBe("smartex_session");
      expect(cookies[0]!.options?.httpOnly).toBe(true);
      expect(cookies[0]!.options?.sameSite).toBe("strict");
      expect(cookies[0]!.options?.path).toBe("/");
      expect(cookies[0]!.options?.secure).toBeFalsy();

      const [session] = await sessionRows(name);
      expect(session!.digest).toBe(createHash("sha256").update(token).digest("hex"));
      expect(session!.digest).not.toBe(token);
      expect(session!.revokedAt).toBeNull();

      const owner = await ownerRow(name);
      expect(owner.displayName).toBe("SmartEx");
      expect(owner.passwordHash).toMatch(/^[$]argon2id[$]/);
      expect(owner.passwordHash).not.toContain(PASSWORD_A);

      expect(await Effect.runPromise(client.access.status())).toEqual({
        _tag: "SignedIn",
        displayName: "SmartEx",
      });

      await Effect.runPromise(client.access.logout());
      expect(await Effect.runPromise(client.access.status())).toEqual({ _tag: "SignedOut" });

      const rejected = await Effect.runPromise(
        Effect.flip(
          client.access.login({
            payload: { password: "wrong-synthetic-password", termsAccepted: true },
          }),
        ),
      );
      expect(rejected._tag).toBe("SignInRejected");

      const signedIn = await Effect.runPromise(
        client.access.login({ payload: { password: PASSWORD_A, termsAccepted: true } }),
      );
      expect(signedIn).toEqual({ _tag: "SignedIn", displayName: "SmartEx" });
      expect(await Effect.runPromise(client.access.status())).toEqual({
        _tag: "SignedIn",
        displayName: "SmartEx",
      });
    } finally {
      await api.close();
    }
  });
}, 60000);

test("session cookies are opaque, strict and Secure outside loopback", async () => {
  await withDatabase("cookies", async (name) => {
    await run(name, migrate);
    const development = await serve(name, TOKEN_A, loopbackDevelopmentCookies);
    let token = "";
    try {
      const browser = new Browser(development.url);
      const status = await browser.request("/api/auth/status");
      expect(status.status).toBe(200);
      expect(status.headers.get("cache-control")).toBe("no-store");
      expect(await status.json()).toEqual({ _tag: "SetupRequired" });

      const setup = await browser.request("/api/auth/setup", {
        body: setupBody(`  ${TOKEN_A}  `, PASSWORD_A),
      });
      expect(setup.status).toBe(201);
      expect(setup.headers.get("cache-control")).toBe("no-store");
      const header = setup.headers
        .getSetCookie()
        .find((value) => value.startsWith("smartex_session="));
      expect(header).toBeDefined();
      expect(header).toContain("HttpOnly");
      expect(header).toContain("SameSite=Strict");
      expect(header).toContain("Path=/");
      expect(header).toContain("Max-Age=43200");
      expect(header).not.toContain("Secure");
      token = browser.cookie("smartex_session")!;
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(await setup.text()).not.toContain(token);
    } finally {
      await development.close();
    }

    const strict = await serve(name, TOKEN_A, secureSessionCookies);
    try {
      const browser = new Browser(strict.url);
      expect((await browser.request("/api/auth/status")).status).toBe(200);
      const login = await browser.request("/api/auth/login", {
        body: { password: PASSWORD_A, termsAccepted: true },
      });
      expect(login.status).toBe(200);
      const header = login.headers
        .getSetCookie()
        .find((value) => value.startsWith("smartex_session="));
      expect(header).toContain("Secure");
      // The test sends the cookie by hand; a browser withholds Secure over http.
      expect(await (await browser.request("/api/auth/status")).json()).toEqual({
        _tag: "SignedIn",
        displayName: "SmartEx",
      });
    } finally {
      await strict.close();
    }

    const rows = await sessionRows(name);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) {
      expect(row.digest).toMatch(/^[0-9a-f]{64}$/);
      expect(row.digest).not.toBe(token);
    }
  });
}, 60000);

test("two servers coordinate simultaneous setup on one database", async () => {
  await withDatabase("race", async (name) => {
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
    const first = await serve(name, TOKEN_A, loopbackDevelopmentCookies);
    const second = await serve(name, TOKEN_B, loopbackDevelopmentCookies);
    try {
      const foreign = await new Browser(second.url).request("/api/auth/setup", {
        body: setupBody(TOKEN_A, PASSWORD_B),
      });
      expect(foreign.status).toBe(403);
      expect(await counts(name)).toEqual({ owners: 0, installations: 0, sessions: 0 });

      const left = new Browser(first.url);
      const right = new Browser(second.url);
      const [a, b] = await Promise.all([
        left.request("/api/auth/setup", { body: setupBody(TOKEN_A, PASSWORD_A) }),
        right.request("/api/auth/setup", { body: setupBody(TOKEN_B, PASSWORD_B) }),
      ]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      const loser = a.status === 409 ? a : b;
      expect(await loser.json()).toEqual({ _tag: "AlreadyInitialized" });
      const winner = a.status === 201 ? left : right;
      const winnerPassword = a.status === 201 ? PASSWORD_A : PASSWORD_B;
      expect(await (await winner.request("/api/auth/status")).json()).toEqual({
        _tag: "SignedIn",
        displayName: "SmartEx",
      });

      expect(await counts(name)).toEqual({ owners: 1, installations: 1, sessions: 1 });
      const owner = await ownerRow(name);

      const later = await new Browser(first.url).request("/api/auth/setup", {
        body: setupBody(TOKEN_A, "synthetic-replacement-password"),
      });
      expect(later.status).toBe(409);
      expect((await ownerRow(name)).id).toBe(owner.id);
      expect(await counts(name)).toEqual({ owners: 1, installations: 1, sessions: 1 });

      const other = a.status === 201 ? right : left;
      const login = await other.request("/api/auth/login", {
        body: { password: winnerPassword, termsAccepted: true },
      });
      expect(login.status).toBe(200);
      expect(await login.json()).toEqual({ _tag: "SignedIn", displayName: "SmartEx" });
      expect(await counts(name)).toEqual({ owners: 1, installations: 1, sessions: 2 });
    } finally {
      await first.close();
      await second.close();
    }
  });
}, 60000);

test("a lost setup reply leaves setup closed and sign-in recovers", async () => {
  await withDatabase("lost", async (name) => {
    await run(name, migrate);
    const api = await serve(name, TOKEN_A, loopbackDevelopmentCookies);
    try {
      const committed = await new Browser(api.url).request("/api/auth/setup", {
        body: setupBody(TOKEN_A, PASSWORD_A),
      });
      expect(committed.status).toBe(201);

      // The reply is discarded: a fresh browser holds no session cookie.
      const fresh = new Browser(api.url);
      expect(await (await fresh.request("/api/auth/status")).json()).toEqual({
        _tag: "SignedOut",
      });
      const repeated = await fresh.request("/api/auth/setup", {
        body: setupBody(TOKEN_A, PASSWORD_A),
      });
      expect(repeated.status).toBe(409);
      expect(await repeated.json()).toEqual({ _tag: "AlreadyInitialized" });

      const login = await fresh.request("/api/auth/login", {
        body: { password: PASSWORD_A, termsAccepted: true },
      });
      expect(login.status).toBe(200);
      expect(await (await fresh.request("/api/auth/status")).json()).toEqual({
        _tag: "SignedIn",
        displayName: "SmartEx",
      });
      expect(await counts(name)).toEqual({ owners: 1, installations: 1, sessions: 2 });
    } finally {
      await api.close();
    }
  });
}, 60000);

test("setup committed without a session recovers through sign-in", async () => {
  await withDatabase("sessionfailure", async (name) => {
    await run(name, migrate);
    await withClient(name, (sql) =>
      Effect.gen(function* () {
        yield* sql`
          CREATE FUNCTION reject_session() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
              RAISE EXCEPTION 'synthetic session failure';
            END
          $$
        `;
        yield* sql`CREATE TRIGGER reject_session BEFORE INSERT ON sessions FOR EACH ROW EXECUTE FUNCTION reject_session()`;
      }),
    );
    const api = await serve(name, TOKEN_A, loopbackDevelopmentCookies);
    try {
      const browser = new Browser(api.url);
      const setup = await browser.request("/api/auth/setup", {
        body: setupBody(TOKEN_A, PASSWORD_A),
      });
      expect(setup.status).toBe(503);
      expect(browser.cookie("smartex_session")).toBeUndefined();
      // The installation committed; only the session write failed.
      expect(await counts(name)).toEqual({ owners: 1, installations: 1, sessions: 0 });
      expect(await (await browser.request("/api/auth/status")).json()).toEqual({
        _tag: "SignedOut",
      });
    } finally {
      await api.close();
    }

    await withClient(name, (sql) =>
      Effect.gen(function* () {
        yield* sql`DROP TRIGGER reject_session ON sessions`;
        yield* sql`DROP FUNCTION reject_session()`;
      }),
    );
    const recovered = await serve(name, TOKEN_A, loopbackDevelopmentCookies);
    try {
      const browser = new Browser(recovered.url);
      const login = await browser.request("/api/auth/login", {
        body: { password: PASSWORD_A, termsAccepted: true },
      });
      expect(login.status).toBe(200);
      expect(await (await browser.request("/api/auth/status")).json()).toEqual({
        _tag: "SignedIn",
        displayName: "SmartEx",
      });
    } finally {
      await recovered.close();
    }
  });
}, 60000);

test("sessions survive a restart and logout revokes them", async () => {
  await withDatabase("restart", async (name) => {
    await run(name, migrate);
    const first = await serve(name, TOKEN_A, loopbackDevelopmentCookies);
    const browser = new Browser(first.url);
    try {
      const setup = await browser.request("/api/auth/setup", {
        body: setupBody(TOKEN_A, PASSWORD_A),
      });
      expect(setup.status).toBe(201);
    } finally {
      await first.close();
    }
    const token = browser.cookie("smartex_session")!;

    const second = await serve(name, TOKEN_A, loopbackDevelopmentCookies);
    try {
      const reopened = new Browser(second.url);
      reopened.setCookie("smartex_session", token);
      expect(await (await reopened.request("/api/auth/status")).json()).toEqual({
        _tag: "SignedIn",
        displayName: "SmartEx",
      });

      const crossOrigin = await reopened.request("/api/auth/logout", {
        method: "POST",
        headers: { origin: "https://example.test" },
      });
      expect(crossOrigin.status).toBe(503);
      expect(await (await reopened.request("/api/auth/status")).json()).toEqual({
        _tag: "SignedIn",
        displayName: "SmartEx",
      });
      expect((await sessionRows(name))[0]!.revokedAt).toBeNull();

      expect((await reopened.request("/api/auth/logout", { method: "POST" })).status).toBe(204);
      expect(await (await reopened.request("/api/auth/status")).json()).toEqual({
        _tag: "SignedOut",
      });
      expect((await reopened.request("/api/auth/logout", { method: "POST" })).status).toBe(204);
      expect(
        (await new Browser(second.url).request("/api/auth/logout", { method: "POST" })).status,
      ).toBe(204);

      const [revoked] = await sessionRows(name);
      expect(revoked!.revokedAt).not.toBeNull();

      const expiredToken = "synthetic-expired-session-token";
      await withClient(
        name,
        (sql) =>
          sql`
          INSERT INTO sessions (digest, owner_id, created_at, expires_at)
          SELECT ${createHash("sha256").update(expiredToken).digest("hex")}, id,
            now() - interval '1 hour', now() - interval '1 second'
          FROM owners
        `,
      );
      const expired = new Browser(second.url);
      expired.setCookie("smartex_session", expiredToken);
      expect(await (await expired.request("/api/auth/status")).json()).toEqual({
        _tag: "SignedOut",
      });
    } finally {
      await second.close();
    }
  });
}, 60000);

test("rejections stay bounded and disclose no account detail", async () => {
  await withDatabase("reject", async (name) => {
    await run(name, migrate);
    const api = await serve(name, TOKEN_A, loopbackDevelopmentCookies);
    try {
      const browser = new Browser(api.url);
      const wrongToken = await browser.request("/api/auth/setup", {
        body: setupBody("wrong-synthetic-token", PASSWORD_A),
      });
      expect(wrongToken.status).toBe(403);
      expect(await wrongToken.text()).not.toContain("SmartEx");
      expect(await counts(name)).toEqual({ owners: 0, installations: 0, sessions: 0 });

      const short = await browser.request("/api/auth/setup", {
        body: setupBody(TOKEN_A, "12345678901"),
      });
      expect(short.status).toBe(400);
      expect(await short.text()).toBe("");

      const extra = await browser.request("/api/auth/setup", {
        body: { ...setupBody(TOKEN_A, PASSWORD_A), confirmation: PASSWORD_A },
      });
      expect(extra.status).toBe(400);

      const crossOrigin = await browser.request("/api/auth/setup", {
        body: setupBody(TOKEN_A, PASSWORD_A),
        headers: { origin: "https://example.test" },
      });
      expect(crossOrigin.status).toBe(503);
      expect(await counts(name)).toEqual({ owners: 0, installations: 0, sessions: 0 });

      const early = await browser.request("/api/auth/login", {
        body: { password: PASSWORD_A, termsAccepted: true },
      });
      expect(early.status).toBe(409);
      expect(await early.json()).toEqual({ _tag: "LoginRequiresSetup" });

      const setup = await browser.request("/api/auth/setup", {
        body: setupBody(TOKEN_A, PASSWORD_A),
      });
      expect(setup.status).toBe(201);
      const created = await setup.text();
      expect(created).not.toContain(PASSWORD_A);
      expect(created).not.toContain("argon2");
      expect(created).not.toContain("token");

      const badLogin = await new Browser(api.url).request("/api/auth/login", {
        body: { password: "wrong-synthetic-password", termsAccepted: true },
      });
      expect(badLogin.status).toBe(401);
      expect(badLogin.headers.get("cache-control")).toBe("no-store");
      const rejectedBody = await badLogin.text();
      expect(rejectedBody).not.toContain("SmartEx");
      expect(rejectedBody).not.toContain("owner");
      expect(rejectedBody).not.toContain("password");

      const unacknowledged = await browser.request("/api/auth/login", {
        body: { password: PASSWORD_A, termsAccepted: false },
      });
      expect(unacknowledged.status).toBe(400);

      const crossLogin = await browser.request("/api/auth/login", {
        body: { password: PASSWORD_A, termsAccepted: true },
        headers: { origin: "https://example.test" },
      });
      expect(crossLogin.status).toBe(503);
      expect((await counts(name)).sessions).toBe(1);
    } finally {
      await api.close();
    }
  });
}, 60000);
