import { expect, test } from "vitest";
import { start } from "../../apps/server/src/index.ts";

test("a new server on the same database sees only accepted exchanges", async () => {
  const port = Number(process.env.DB_PORT);
  const api = await start(port, 0);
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
  const reopened = await start(port, 0);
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
