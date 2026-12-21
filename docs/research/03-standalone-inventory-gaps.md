# Which chat behaviors should SmartEx preserve?

**Start with the interval between writing a message and knowing it arrived.** ARTEX can create the conversation before the first send succeeds. A user who retries may get a second thread, while a user who returns to an existing thread may see old text again. Verify those paths before designing how drafts work in SmartEx.

Four reviews compared the [inventory](01-reference-application.md) and [conversation brief](02-conversational-experience.md) with regular chat at ARTEX `521e0121`. The review used source and reducer tests. No live browser or provider was involved. References below use `ARTEX/web/src/app/(main)/chat/` unless noted. The last column proposes SmartEx acceptance cases, not claims about ARTEX.

## The highest risks are lost writing and unintended deletion

| User question | What the source establishes | What to verify or decide |
|---|---|---|
| Did my first message arrive? | `page.tsx:388–417` creates a conversation before posting a message or uploading files. Retrying from the draft can create another. | Simulate a rejected first send, a lost acknowledgement and a failed upload separately. A retry should leave one thread and one copy of the intended message. |
| Why did sent text reappear? | `_state/chat-page.reducer.ts:146` retains initial text and attachment metadata. `page.tsx:1531–1538` passes them into a newly mounted view. | Send an attachment, switch away and return, then reload. Confirmed sends must stay cleared. Use text alone as a control. |
| Can I switch while sending? | `page.tsx:730–750,1531–1538` restores a failed send to a view keyed by conversation. Switching replaces that view. | Reject the send after switching. Restore the draft only in its original conversation and preserve any newer edits. |
| Which conversations am I deleting? | `page.tsx:1214–1221,1266–1278` limits displayed rows but selects the entire filtered list. | With 101 matches and 100 visible, state the count and scope before confirmation. Fail one delete and verify the retry targets only unresolved items. |
| Is this really an empty conversation? | `_state/chat-view.reducer.ts:53,73–85` does not retain a distinct history error. `page.tsx:1529–1547` also has different fallback views depending on link type. | Compare a new thread, loading history, failed history, a stale link and an active thread outside the first 100. Show a recovery action for failures. |

## A partial answer and a partial total can both look complete

| User question | Evidence or gap | Acceptance case |
|---|---|---|
| Is this the entire answer? | `web/src/components/transcript.tsx:687–717` substitutes the summary when fetching the full body fails. | Fail the detail request, show an incomplete state, then retry. Never present a summary as a complete copy. |
| Which side question belonged to yesterday's discussion? | `web/src/components/side-question-workspace.tsx` displays snapshot times. The review flagged ambiguity across dates. | Reopen two answers captured at the same local time on different days. Distinguish their dates and context. |
| What does the token counter cover? | `page.tsx:559–571,685–713` sums loaded activities. Older pages can change the total without a new send. | Load older history without generating an answer. A conversation-wide total should remain stable; otherwise label its window. |
| Which model answered? | `page.tsx:393,411,470–471` passes a selected profile when creating a chat. That alone cannot establish the model that produced a reply. | Compare the requested and effective model using simulated responses. Label unknown provenance explicitly. |
| Which key sends my draft? | `page.tsx:167–169,463,861` consults the saved preference but the normal placeholder always advertises Enter. | Switch to Ctrl+Enter and check both the hint and actual keyboard behavior. |

## Separate new features from unanswered questions

Conversation text search and a dedicated full-answer copy/export action are proposed additions. Decide their priority separately. A blank printout, when users first see translated text, whether assistive technology announces updates, and when partial text becomes visible all need browser evidence. Source inspection cannot settle them.

## Discuss the product rule before choosing a spike

1. Reproduce the first three cases with a controlled browser fixture and record what survives each transition. Distinguish a confirmed failure from an unknown send outcome.
2. Agree on draft retention, selection scope and which history states must be visible. Mark each behavior keep, change, add or defer. Do not preserve defects by default.
3. For the approved send-and-return flow only, specify the Effect Schema states, SQL records, RPC or HttpApi contract and Atom view state. Spike only the unsettled behavior: can a retry recover one message without losing a newer draft? No real model call is needed.
