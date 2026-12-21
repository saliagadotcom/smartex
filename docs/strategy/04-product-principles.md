# SmartEx product principles

**When convenience conflicts with preserving work, preserve the work.** Use these questions to review a feature against the [strategy](01-product-strategy.md) and turn the answer into a [release test](03-v1-scope.md).

## What could the person lose?

Treat the submitted version and the next edit as separate work. A delayed confirmation may clear only the submitted version. Changing language, navigating away or retrying a failed operation must leave unrelated work alone.

Apply the same rule to destructive actions. If a list shows 100 conversations and another matches off screen, say which set is selected. Show the count before deletion. A partial failure should leave only the unresolved items to retry.

## What does the system actually know?

If confirmation goes missing, say “Checking delivery.” A definite refusal deserves a different message and a way to edit. If an answer is incomplete, distinguish a failed download from interrupted generation. Offer the action that resolves that specific problem.

Apply the same standard to usage. A missing price is unknown, a calculated price is an estimate and a model request alone doesn’t establish a charge. Loading older messages must never change what a conversation cost.

## What does the next action affect?

Make the target visible before the action. Closing a side panel hides it. Stopping a side answer affects that answer alone. Starting another model request may consume more of the owner’s budget. Use distinct labels when the consequences differ.

Show which context and personal instructions travel with a request. Let the owner inspect and change durable memory. Explain provider changes before sending data somewhere unexpected.

## Can a frequent user move quickly without hiding essential information?

Keep the transcript readable and the composer easy to reach. Put shortcuts and secondary details in the command palette or behind named controls. Keep interruptions, missing content and actions that may incur cost visible where the decision happens.

Try the same task with a keyboard, on a narrow screen and with a screen reader. Restore focus after closing a dialog. Announce meaningful state changes without reading every streaming token aloud.

## Which part of the reference deserves to survive?

For each ARTEX feature, name the person, the job, the evidence and one observable test. Choose a disposition before discussing implementation. These examples apply to standalone conversation behavior.

| Disposition | When to use it | Example |
|---|---|---|
| Retain | The behavior already serves the person well. | Ask a side question without changing the main discussion. |
| Redesign | The goal holds, but the interaction causes mistakes. | Make the scope of bulk selection explicit. |
| Replace | Another mechanism better serves the same goal. | Calculate usage from recorded calls instead of visible transcript rows. |
| Defer | The benefit can wait for evidence of demand. | Try title search before investing in full-text indexing. |
| Reject | The behavior violates a product guarantee. | Never silently copy a truncated preview as a complete answer. |

The [browser studies](02-product-capabilities.md) establish what happened with synthetic responses. Reproduce the relevant failure in SmartEx before claiming the new design handles it. A successful runtime experiment alone cannot establish what a reader sees.
