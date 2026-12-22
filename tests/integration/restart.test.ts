import { Redacted } from "effect";
import { expect, test } from "vitest";
import { start } from "../../apps/server/src/index.ts";

test("a new server on the same database sees only accepted exchanges", async () => {
  const port = Number(process.env.DB_PORT);
  const api = await start(port, 0, Redacted.make("synthetic-first"));
  try {
    const send = (text: string) =>
      fetch(`${api.url}/api/turns`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(text),
      });
    expect((await send("  ")).status).toBe(400);
    const response = await send("Tuesday?");
    expect(await response.text()).toBe("Message received. You wrote: Tuesday?");
  } finally {
    await api.close();
  }
  const reopened = await start(port, 0, Redacted.make("synthetic-second"));
  try {
    const response = await fetch(`${reopened.url}/api/turns`);
    expect(await response.json()).toEqual({
      live: false,
      turns: [{ question: "Tuesday?", answer: "Message received. You wrote: Tuesday?" }],
    });
  } finally {
    await reopened.close();
  }
}, 15000);

test("a new operator token after restart cannot reopen setup", async () => {
  const port = Number(process.env.DB_PORT);
  const post = (url: string, operation: string, body: unknown) =>
    fetch(`${url}/api/auth/${operation}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: url },
      body: JSON.stringify(body),
    });
  const password = "synthetic initial password";
  const first = await start(port, 0, Redacted.make("synthetic-first"));
  try {
    expect(first.fresh).toBe(true);
    const created = await post(first.url, "setup", { token: "synthetic-first", password });
    expect(created.status).toBe(201);
    const directory = await fetch(`${first.url}/api/companies`, {
      headers: { Cookie: created.headers.get("set-cookie")!.split(";")[0]! },
    });
    expect(directory.status).toBe(200);
    expect(await directory.json()).toEqual([]);
  } finally {
    await first.close();
  }
  const second = await start(port, 0, Redacted.make("synthetic-second"));
  try {
    expect(second.fresh).toBe(false);
    expect(await (await fetch(`${second.url}/api/auth/status`)).json()).toEqual({
      _tag: "SignedOut",
    });
    const conflict = await post(second.url, "setup", {
      token: "synthetic-second",
      password: "different synthetic password",
    });
    expect(conflict.status).toBe(409);
    const login = await post(second.url, "login", { password, termsAccepted: true });
    expect(login.status).toBe(200);
  } finally {
    await second.close();
  }
}, 15000);
