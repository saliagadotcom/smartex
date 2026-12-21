import { assert, it } from "@effect/vitest";
import { Replies, scripted } from "@smartex/ai";
import { Cause, Effect, Exit, Fiber, Stream } from "effect";
import { TestClock } from "effect/testing";

it.effect("interrupting a scripted reply after its first chunk stops further delivery", () =>
  Effect.gen(function* () {
    const replies = yield* Replies;
    const chunks: string[] = [];
    const fiber = yield* Effect.forkChild(
      replies.stream("Tuesday?").pipe(
        Stream.runForEach((chunk) =>
          Effect.sync(() => {
            chunks.push(chunk);
          }),
        ),
      ),
    );
    yield* TestClock.adjust(250);
    assert.deepStrictEqual(chunks, ["Message received. "]);
    yield* Fiber.interrupt(fiber);
    const exit = yield* Fiber.await(fiber);
    assert.isTrue(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause));
    yield* TestClock.adjust(250);
    assert.deepStrictEqual(chunks, ["Message received. "]);
  }).pipe(Effect.provide(scripted)),
);
