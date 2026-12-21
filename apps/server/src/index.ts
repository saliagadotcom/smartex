import { createServer } from "node:http";
import { once } from "node:events";
import { Effect, Layer, ManagedRuntime, Stream } from "effect";
import { fireworks, Replies, scripted } from "@smartex/ai";
import { database, history, migrate, save } from "@smartex/database";
import { question } from "@smartex/domain";

export async function start(dbPort: number, port: number, key?: string) {
  const runtime = ManagedRuntime.make(
    Layer.merge(database(dbPort), key ? fireworks(key) : scripted),
  );
  await runtime.runPromise(migrate);
  const server = createServer(async (req, res) => {
    try {
      if (req.url !== "/api/turns") return void res.writeHead(404).end();
      if (req.method === "GET") {
        const turns = await runtime.runPromise(history);
        res
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify({ turns, live: !!key }));
        return;
      }
      if (req.method !== "POST" || req.headers["content-type"] !== "application/json")
        return void res.writeHead(400).end();
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 12002) return void res.writeHead(413).end();
      }
      let text: string;
      try {
        text = question(JSON.parse(body));
      } catch {
        return void res.writeHead(400).end();
      }
      let answer = "";
      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      await runtime.runPromise(
        Effect.gen(function* () {
          const replies = yield* Replies;
          yield* replies.stream(text).pipe(
            Stream.runForEach((delta) =>
              Effect.sync(() => {
                answer += delta;
                res.write(delta);
              }),
            ),
            Effect.timeout("30 seconds"),
          );
          if (!answer.trim()) return yield* Effect.fail("Empty reply");
          yield* save({ question: text, answer });
        }).pipe(Effect.withSpan("conversation.send")),
      );
      res.end();
    } catch {
      console.error("Conversation request failed", req.method);
      if (res.headersSent) res.destroy();
      else res.writeHead(503).end();
    }
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No TCP listener");
  return {
    url: `http://127.0.0.1:${address.port}`,
    async close() {
      server.close();
      server.closeAllConnections();
      await runtime.dispose();
    },
  };
}
