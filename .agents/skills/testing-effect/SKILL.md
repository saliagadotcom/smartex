---
name: testing-effect
description: Selects and runs SmartEx tests for Effect 4 behavior. Use when writing or debugging tests for services, typed failures, PostgreSQL, streams or provider Layers.
---

# Test the boundary that can fail

SmartEx uses plain Vitest. The installed Effect examples in `apps/server/node_modules/effect/ai-docs/src/09_testing/` use `@effect/vitest`, which is not installed. Its 4.2.1 release requires Vitest 5; this workspace uses Vitest 4. Keep the current runner unless the task is an upgrade.

- For validation and service behavior, use `tests/unit/` and `just test`. Supply test Layers at the test boundary. Inspect `Effect.runPromiseExit` for expected failures so a defect cannot pass as a domain error. Check the actual error tag.
- For SQL, exercise the real PostgreSQL driver with `just integration`. Follow `tests/integration/restart.test.ts`: close resources in `finally` and read back through a fresh runtime when testing durability.
- For streamed replies, exercise the scripted provider with `just e2e`. Check the intermediate text and completed result separately, then reload to confirm persistence. See `tests/e2e/chat.spec.ts`.

When changing timeouts or cancellation, distinguish a stopped consumer from a stopped producer. Assert the provider finalizer or underlying operation stopped if the change promises cancellation. Check `apps/server/node_modules/effect/src/testing/TestClock.ts` for clock control rather than adding sleeps to assertions.
