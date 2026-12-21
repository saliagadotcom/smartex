---
name: testing-effect
description: Selects and runs SmartEx tests for Effect 4 behavior. Use when writing or debugging tests for services, typed failures, PostgreSQL, streams or provider Layers.
---

# Test the boundary that can fail

Use plain Vitest for pure assertions and existing HTTP integration tests. For Effect programs, return the program from `it.effect` in `@effect/vitest`. Keep the test runtime in charge of the clock and scope. See `tests/unit/replies.test.ts` and the installed examples in `node_modules/effect/ai-docs/src/09_testing/`.

- For validation and service behavior, use `tests/unit/` and `just test`. Supply test Layers at the test boundary. Use `yield* Effect.exit(operation)` inside `it.effect` and check the expected failure tag or interruption cause. A defect must fail the test.
- For SQL, exercise the real PostgreSQL driver with `just integration`. Follow `tests/integration/restart.test.ts`: close resources in `finally` and read back through a fresh runtime when testing durability.
- For streamed replies, exercise the scripted provider with `just e2e`. Check the intermediate text and completed result separately, then reload to confirm persistence. See `tests/e2e/chat.spec.ts`.

`it.effect` uses virtual time. Fork a sleeping stream with `Effect.forkChild`, advance `TestClock.adjust` from the parent, then join or interrupt the child. Awaiting the sleep first stalls the test. An interrupted consumer does not prove remote cancellation: check the producer finalizer when the change promises it.
