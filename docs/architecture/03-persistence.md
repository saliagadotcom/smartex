# PostgreSQL remembers delivery and each answer attempt

**Accepted design, not current application behavior.** The [recovery requirements](../strategy/03-v1-scope.md) make delivery and generation separate decisions. A lost confirmation must never force someone to start a second model call.

## Accept once

Use Effect SQL with PostgreSQL, Schema for row boundaries and Effect Migrator for numbered migrations. The [SQL experiment](../../spikes/12-effect-sql/results.md) handled concurrent submissions without an ORM.

The client creates a submission key for each deliberate send. In one short transaction, save the first conversation if needed, its message, the pending turn and the receipt. Scope the key to the owner. Return the stored receipt for the same input and reject a different payload under that key. Sending identical text intentionally uses a fresh key.

## Generate outside the transaction

The conversation groups messages. The message records accepted input. The turn identifies the requested reply. Each generation attempt has its own identity, status, resolved model and usage record. Reserving an attempt does not prove the provider received it.

Commit ordered batches before publishing them to readers. The current writer must still own the attempt when it writes or finalizes. Reject stale updates. Never hold a database transaction open while waiting on a provider or a browser.

## Recover without repeating inference

Closing a tab only detaches a reader. After a worker dies, keep committed text, mark unfinished generation interrupted and wait for an explicit retry. Record that retry as a new attempt. Preserve the earlier attempt and its usage. Local cancellation alone cannot establish remote cancellation or final cost.

## Start with a scoped Effect worker and PostgreSQL

Use a single server for V1. Effect owns the worker lifetime. PostgreSQL decides which attempt can append or finalize. Start with a 25 ms commit window and measure first-text latency separately. Publishing before commit risks losing text the reader has already seen.

The [durability experiments](../research/20-turn-durability.md) showed that Workflow replay can repeat a provider call and Cluster routing alone cannot stop a stale writer. Revisit Workflow for multi-step jobs and Cluster when several servers need to share execution. Keep the same [delivery and streaming guarantees](04-api-and-streaming.md) across runtime changes.
