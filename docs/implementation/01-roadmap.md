# Ship one usable conversation journey at a time

**Start with [M1: first conversation](milestones/01-first-conversation/README.md).** The [simulator](../development/01-getting-started.md) already streams a scripted reply and reloads completed exchanges. It has a shared transcript. M1 adds personal setup, independent conversations, durable acceptance and a server-owned reply. These are plans, not shipped capabilities.

| Milestone | Demonstration required to move on |
| --- | --- |
| M1 · First conversation | Correct an invalid provider setup, send a message, see delivery before the first delta, stop a selected answer, then finish another and reload its history. |
| M2 · Reliable conversations | Lose a receipt, switch chats, edit a newer draft, reconnect and recover after a worker crash. Show distinct Retry and Regenerate outcomes. |
| M3 · Workspace | Rename, pin, search beyond page one and open the right conversation in another tab. Distinguish unavailable history from an empty list. |
| M4 · Side questions | Ask `/btw`, inspect the frozen context, reopen and stop side work without changing the main reply or its next model input. |
| M5 · Models and spending | Pin a model, change the default, explain earlier answers and reconcile main, side and retry usage. Race two calls for the last available budget. |
| M6 · Personalization | Change instructions, language, appearance and send shortcut mid-draft. The next request uses the intended preferences and the draft survives. |
| M7 · Data ownership | Export selected history and preferences, apply retention, preview deletion counts and recover a partial failure without altering unrelated conversations. |
| M8 · Release readiness | Meet the [V1 release checks](../strategy/03-v1-scope.md#release-requires-evidence-from-daily-use), including 14 days of use, setup under five minutes, a second adapter and keyboard and screen-reader checks on desktop and mobile. |

## M2 extends the same conversation

1. Start from M1's receipt. Drop the first confirmation after commit, switch chats and type a newer draft. Resolve the old send by key. Expect one conversation, one message and the newer draft intact. Repeat the attachment case in the composer fixture without expanding V1 file support.
2. Detach twice, compact earlier events and resume from a snapshot. Kill the worker after visible text. Reopen with exactly the committed prefix, an interrupted status and no additional provider start.
3. Race Stop with completion in both orders. Retry an interrupted turn as a separate attempt and regenerate a completed answer as a new turn. Confirm the previous text and usage remain attributable. Repeat with a database outage and a provider failure after partial text.

Use the [failure experiments](../../spikes/18-durability/failures.md) as controls. M1 must already commit before display and avoid silent retries. M2 expands the recovery interactions and fault coverage. M5 adds controls over usage captured from M1 onward.

Review each demonstration before specifying the next milestone. Record what failed or took too many steps. Keep later milestones at outcome level until that feedback arrives. Follow the [delivery process](02-delivery-process.md), [dependency map](03-feature-dependencies.md) and [definition of done](04-definition-of-done.md).
