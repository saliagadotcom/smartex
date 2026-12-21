# 1C · Connect the real browser, worker and database

[M1 review](README.md) · [Prerequisites](../../03-feature-dependencies.md) · [Persistence](../../../architecture/03-persistence.md) · [API](../../../architecture/04-api-and-streaming.md)

## M1.09 · Server-owned turn execution

Own the conversation worker and feature service in `apps/server/src`. Claim accepted work once, record each attempt and run it in the server scope. Start with 25 ms commit batches. Flush the last short batch. Serialize completion and Stop, reject late writes and retain committed partial text. After restart, reconcile abandoned work conservatively. Never infer a safe retry from missing usage or a lost response. No Workflow or Cluster runtime in M1.

Use virtual time for flush and interrupt cases. With PostgreSQL, race duplicate starts, stop one of two replies, fail after partial text and restart. Assert one start per claimed attempt, no stale append and no running turn abandoned indefinitely. Check terminal usage and model attribution. Run `just test` and `just integration`. Return event order, persisted states and independent scripted start counts. See [durability findings](../../../research/20-turn-durability.md).

## M1.10 · Committed event delivery

Own conversation HttpApi handlers and subscriber cleanup in `apps/server/src`. Bind the M1.07 contract to acceptance and the worker. A receipt must return before a blocked provider emits. Resume from the last contiguous sequence and separate snapshot replacement from delta append. Stop targets the selected attempt. Do not hold a database transaction open while waiting for readers.

Use two real HTTP readers. Disconnect one, reconnect three times and compare the reconstructed Unicode text to stored history. Bound slow-reader buffering. Test a gap, invalid cursor, unknown turn and terminal replay. Expect a single start, no duplicate text and zero subscriptions after close. Verify the other reader continues after detach. Run `just integration` and `just effect-lint`. Supply wire examples and cleanup counts. See the [SSE probes](../../../../spikes/14-http-api-streaming/results.md).

## M1.11 · Provider setup journey

Own `apps/web/src/features/setup`, server setup handlers and setup guidance. Show a usable scripted option and the configured remote provider, model, readiness, data sent and possible charges. Keep credentials server-side. Let the owner fix configuration and recheck without reinstalling. A configuration check must not dispatch a paid prompt. Distinguish configured from verified by a successful response. Defer multi-provider administration.

Exercise missing, invalid and corrected synthetic configuration, an unavailable model and a failed status request. Confirm the selected provider survives reload, the UI explains the next action and neither the response nor browser storage contains a credential. Run `just test` and `just e2e` with synthetic configuration. Hand off setup instructions, relevant screenshots and a zero-start check. See [provider boundaries](../../../architecture/06-ai.md).

## M1.12 · Integrated conversation

The coordinator owns app entry points, final route wiring, shared exports and harness adjustments. Compose the real Layers and client, replace simulator-only wiring and keep the scripted provider as the default. Transfer a new chat's draft to its durable ID without affecting other new drafts. Preserve historical data and the existing smoke selector. Coordinate changes to public contracts before cutover. Remove temporary test views from the product.

Run the [four review cases](README.md#show-this-at-the-milestone-review) in the integrated app. Check direct URLs, back navigation, exact follow-up history and no additional calls from reading. Run `just arch`, `just verify` and `just pnpm --filter @smartex/web exec vite build`. Report the integrated SHA, inspected desktop and mobile states, initial bundle delta versus the simulator and remaining gaps. No paid test in this task.
