import { OpenAiClient, OpenAiLanguageModel } from "@effect/ai-openai-compat";
import { Context, Effect, Layer, Redacted, Stream } from "effect";
import { LanguageModel } from "effect/ai";
import { FetchHttpClient } from "effect/http";

export class Replies extends Context.Service<
  Replies,
  { stream: (prompt: string) => Stream.Stream<string, unknown> }
>()("@smartex/ai/Replies") {}

export const scripted = Layer.succeed(Replies, {
  stream: (prompt) =>
    Stream.fromIterable(["Message received. ", `You wrote: ${prompt}`]).pipe(
      Stream.tap(() => Effect.sleep("250 millis")),
    ),
});

export function fireworks(key: string) {
  let requests = 0;
  const boundedFetch: typeof fetch = async (input, init) => {
    if (++requests > 3) throw new Error("Live request limit reached");
    console.info("Fireworks request", requests);
    return fetch(input, { ...init, redirect: "error" });
  };
  return Layer.succeed(Replies, {
    stream: (prompt) =>
      LanguageModel.streamText({ prompt }).pipe(
        Stream.tap((part) =>
          Effect.sync(() => {
            if (part.type === "finish")
              console.info(
                "Fireworks tokens (input/output)",
                part.usage.inputTokens.total,
                part.usage.outputTokens.total,
              );
          }),
        ),
        Stream.map((part) => (part.type === "text-delta" ? part.delta : "")),
        Stream.provide(
          OpenAiLanguageModel.model(
            "accounts/fireworks/routers/deepseek-v4p1-flash-1017-ultrafast",
            { max_output_tokens: 128, reasoning_effort: "none" },
          ),
        ),
        Stream.provide(
          OpenAiClient.layer({
            apiUrl: "https://api.fireworks.ai/inference/v1",
            apiKey: Redacted.make(key),
          }).pipe(Layer.provide(FetchHttpClient.layer)),
        ),
        Stream.provideService(FetchHttpClient.Fetch, boundedFetch),
      ),
  });
}
