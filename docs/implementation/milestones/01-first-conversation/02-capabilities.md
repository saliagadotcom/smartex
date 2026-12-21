# 1B · Prove each boundary independently

[M1 review](README.md) · [Prerequisites](../../03-feature-dependencies.md) · [Effect conventions](../../../architecture/02-effect-conventions.md)

## M1.05 · Durable acceptance and history

Own `packages/database/src` and dedicated PostgreSQL tests. Add numbered migrations after `001_turns` without rewriting applied migrations. Test an empty database and a populated simulator upgrade. Preserve existing exchanges and order without inventing historical model or usage facts. Coordinate the cutover with M1.12. No resets or writes against shared data.

Save the first conversation, message, pending turn and owner-scoped receipt in one transaction. Expose ordered history, attempt creation, guarded batch append and terminal updates. Keep model calls outside transactions. Race independent connections for one key and assert one receipt and one set of rows. Change the payload and expect conflict. Change only the key and expect a new message. Test owner isolation, rollback after message insert, migration rerun and stale writes after Stop.

Run `just integration` and `just arch`. Return migration order, upgrade evidence, row counts and the public operations. Reuse [SQL acceptance cases](../../../../spikes/12-effect-sql/results.md), not spike imports.

## M1.06 · Model invocation

Own `packages/ai/src` provider execution, context and usage normalization. Build Effect AI input from instructions, complete exchanges and the current message. Reserve output space. Report omitted exchanges or refuse an oversized request before dispatch. Stream normalized text, finish reason, model attribution and usage through the same boundary for scripted and Fireworks adapters. Keep persistence and HTTP handlers outside the package.

Capture synthetic provider inputs to prove chronological follow-up history, omission of interrupted answers and no duplicate current message. Check partial failure, interruption, rate limit, missing versus zero usage, and an oversized request with zero starts. No automatic replay after dispatch. Use virtual time and offline adapter fixtures. Run `just test` and `just effect-lint`. Deliver the event and failure examples with start counts. See [AI architecture](../../../architecture/06-ai.md).

## M1.07 · HttpApi and typed client

Own `packages/domain/src` API definitions and `apps/web/src/infrastructure/api`. Define setup status, submission, receipt lookup, conversation history, cursor-based SSE and targeted Stop. Expose a generated Effect client against a test Layer. Share the M1.01 identities and M1.03 safe model projection. No SQL, actual provider calls or parallel handwritten wire types.

Round-trip receipt, delta, snapshot and terminal events. Reject malformed inputs, unknown turns, changed submissions and invalid cursors with distinct typed failures. Verify unknown delivery cannot become a refusal and the browser build imports no server code. Run `just test`, `just check` and `just pnpm --filter @smartex/web exec vite build`. Hand off example requests, responses and error mappings. See [API guarantees](../../../architecture/04-api-and-streaming.md).

## M1.08 · Composer and transcript

Own `apps/web/src/features/composer`, `features/transcript` and draft storage under `infrastructure/storage`. Use the real client contract with scripted responses. Freeze the submitted revision, preserve subsequent edits and show pending, accepted, streaming, stopped, failed and unavailable states. Store pending sends and drafts in IndexedDB. Do not retain every inactive transcript or tie generation to the mounted view.

Simulate delayed acceptance, definitive refusal and lost confirmation while typing a newer draft. Reload or close and reopen a tab. Confirm each draft returns to its own conversation. Simulate storage failure and disclose the loss of persistence without clearing current input. Test keyboard submission, focus and accessible status changes. Run `just test` and `just e2e` with the cases mounted through the assigned test surface. Hand off the component states and storage recovery evidence. See the [Atom comparison](../../../../spikes/15-react-atom/results.md).
