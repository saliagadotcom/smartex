# M1 · First conversation

**A person can configure a provider, send a question, stop one answer and reload another without losing work.** Prove this first with scripted replies, then separately against Fireworks with permission. The [existing simulator](../../../development/01-getting-started.md) is the starting point. Keep it usable until the integrated path replaces it.

| Work | Task specifications | Review evidence |
| --- | --- | --- |
| 1A | [M1.01–04 · Foundations](01-foundations.md) | Domain examples, navigable shell, safe provider status and redacted diagnostics |
| 1B | [M1.05–08 · Capabilities](02-capabilities.md) | Durable receipts, captured synthetic model inputs, typed client and recoverable drafts |
| 1C | [M1.09–12 · Integration](03-integration.md) | One browser journey through the actual server, database and scripted adapter |
| 1D | [M1.13–16 · Verification](04-verification.md) | Restart and browser tests, independent review and separately approved live evidence |

Use the [dependency table](../../03-feature-dependencies.md) for prerequisites. Each task owns the named paths and its own focused tests under `tests/`. The coordinator assigns shared edits under the [delivery rules](../../02-delivery-process.md). Every change follows the [definition of done](../../04-definition-of-done.md), including `just verify` beyond the focused commands below.

## Show this at the milestone review

1. Start without a key. Explain the simulator and which data would leave the installation with a remote provider. Show a configuration error, correct it and reach a usable model without reinstalling.
2. Submit “When is the review?” once. Observe pending delivery, an accepted receipt and a partial answer. Stop it. Reload and show the committed partial, the selected model and the cancellation information available.
3. Start another conversation. Finish an answer and follow up. Open its URL in a second tab. Confirm exact text, order and no extra inference. Return to the first conversation and confirm separation.
4. Drop an acknowledgement after acceptance. Type a newer draft. Recover the original receipt without duplicating the message or reverting the draft. Inspect the provider-start count and the persisted receipt.

No full workspace sidebar, side questions, paid fallback, advanced model picker, spending dashboard or automatic generation recovery in M1. Preserve the IDs, usage and status needed later. [M2](../../01-roadmap.md#m2-extends-the-same-conversation) adds the full interruption and replay journey.
