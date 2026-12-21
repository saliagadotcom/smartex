# SmartEx V1 scope

**V1 earns daily use when one person can start, interrupt, recover and manage a conversation without losing work or guessing what another click will do.** The [strategy](01-product-strategy.md) explains the audience. The [capability map](02-product-capabilities.md) records the evidence and design options behind this scope.

## Deliver one usable journey at a time

Each row is a V1 requirement in delivery order. Include the storage, domain behavior, API, interface, tests and diagnostics each journey needs. Test keyboard and narrow-screen use as each slice lands. The last slice checks the whole experience.

| Slice | What the owner can do | What must pass |
|---|---|---|
| 01 · Setup | Start a personal installation and configure a provider. | Reach a usable model without creating a team. Correct invalid configuration without reinstalling. Explain what data leaves the installation. |
| 02 · Conversation | Write, send, read a streaming reply and stop it. | Show delivery separately from generation. Stop the selected answer, retain its text and report whether cancellation reached the provider. |
| 03 · Recovery | Leave, reload and reopen work after a failure. | Pass the recovery cases below. Restore committed history after a service restart. Distinguish an unavailable transcript from an empty one. |
| 04 · Discovery | Rename, pin, find and reopen conversations. | Find a title outside the first page through search or recents. Open a direct link in another tab. Identify the active conversation and the exact scope of any selection. |
| 05 · Side questions | Ask `/btw` about the current discussion. | Show which main conversation context was used. Reopen side history. Closing, stopping or clearing side work must leave the main turn alone. Verify the next main request excludes side exchanges. |
| 06 · Models and spending | Choose a model, inspect usage and set a spending limit. | Show requested and actual models when known. Explain unavailable features and fallback. Count retries and background calls. Reload and scroll without changing totals. Test a request at the configured limit. |
| 07 · Personalization | Manage instructions, language, send shortcut and light, dark or system theme. | Edit and remove personal instructions. Verify the next request reflects the change. Switch language mid-draft and keep both the text and the correct shortcut hint. |
| 08 · Data control | Export personal data, set retention and delete selected history. | Inspect the export for the selected conversations, side history and preferences. Confirm the affected count before deletion. Verify unrelated history survives and failed items remain identifiable. |
| 09 · Release quality | Complete the same core journeys on desktop and mobile. | Use the command palette and keyboard alone. Check focus recovery, screen-reader announcements, reduced motion, readable code, long histories and slow connections. |

## A lost confirmation is the first recovery test

Send a first message, drop the confirmation after acceptance, switch conversations and write a newer draft in the original conversation before delivery resolves. Return and retry the original attempt. Verify **one conversation, one accepted message and the newer draft intact**. Repeat with an attachment in the [composer experiment](../research/05-composer-recovery.md) to expose stale file state.

| Change one condition | Expected result |
|---|---|
| The server definitely refused the first send. | Keep the text editable, explain how to fix it and leave no empty conversation. |
| The owner deliberately sends identical text again. | Accept a second message. Text equality cannot identify a retry. |
| The owner refreshes before sending. | Restore the unsent draft to the right conversation on that device. |
| The tab closes during generation. | Reopening shows the current state. Leaving never acts as Stop. |
| The service dies after a partial answer. | Preserve committed text. Distinguish interruption from completion and disclose any further model attempt. |
| Only a preview loads. | Label the missing content. Retry retrieval without generating another answer. Never present a partial copy as complete. |

## Release requires evidence from daily use

- [ ] Use SmartEx daily for 14 consecutive days. Record when we leave for another tool and why.
- [ ] Time a clean install with documented prerequisites already available. Reach a configured, usable conversation in under five minutes.
- [ ] Automate the critical journeys above end to end. Resolve every known silent data-loss case before release.
- [ ] Complete core journeys on desktop and mobile, including keyboard-only operation. Listen to actual screen-reader output.
- [ ] Have a reader identify the answering model, usage coverage and estimated cost after a retry and a side question. They must be able to spot missing information.
- [ ] Exercise a second provider adapter without rewriting application logic. Explain which requirement each major dependency serves.

## What waits beyond V1?

Defer organizations, shared workspaces, roles, real-time collaboration, automatic long-term memory, public plugins and a marketplace. Local inference, general conversation branching and full-text search can wait until we have evidence that the initial choices block real use. A managed cloud service and distributed deployment are outside the first release.

## Which defaults still need a decision?

The guarantees above stand regardless of these choices. Test the [three proposed defaults](02-product-capabilities.md#the-first-release-discussion-starts-with-recovery) before finalizing their feature specs.

1. **Interrupted generation:** Start with explicit retry. Is unattended completion worth another potentially paid attempt?
2. **Side follow-ups:** Start with the original context and an explicit refresh. After the main thread changes, which version does the reader expect?
3. **Usage headline:** Start with a combined total and separate main and side figures when known. Can the reader tell what the main answer alone consumed?
