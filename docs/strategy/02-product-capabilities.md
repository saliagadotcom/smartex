# SmartEx product capabilities

**A person should be able to leave a conversation halfway through writing, sending or reading, then return knowing what happened and what to do next.** They should never have to send a message again just to find out whether it arrived.

The [product strategy](01-product-strategy.md) explains who we’re building for. This map applies the [product principles](04-product-principles.md) to standalone chat from the [ARTEX inventory](../research/01-reference-application.md). The [V1 scope](03-v1-scope.md) sets release requirements. The browser studies used the reference UI with synthetic data. The [runtime experiments](../research/spikes/README.md) used scripted answers. Neither establishes what SmartEx ships today.

## Five questions test the product

| A reader asks | What they should be able to establish |
|---|---|
| I pressed Send and lost the connection. Did it arrive? | Which message is pending, whether it was accepted and how to retry without duplicating it. |
| I came back to half an answer. Is that all of it? | Whether the answer is still arriving, stopped, interrupted or only partly loaded. |
| Can I ask about this paragraph without changing the discussion? | Which conversation context the side answer used and where to find it again. |
| Which model answered, and what did I use? | The actual model when known, which calls the total covers and whether a price is an estimate. |
| Can I get back to the right conversation on a smaller screen? | Which thread is open, where their draft went and which threads an action affects. |

## A message can arrive even when confirmation does not

Keep the [composer’s](../research/05-composer-recovery.md) send shortcut, removable attachments and ability to start writing before naming a conversation. Treat the draft, the message awaiting confirmation and the next edit as distinct pieces of work. In the browser study, switching away after an attachment send could bring back the sent text and file. Retrying after a lost confirmation could create another thread in the mock.

| Situation | Proposed behavior |
|---|---|
| First send or upload fails | Keep the text and identify which files still need attention. Do not leave an empty thread in the list. |
| The server refuses the message | Explain what the user can change. Keep their work editable in that conversation. |
| The response never arrives | Show “Checking delivery” and look for the original send. Retrying the same attempt must produce at most one thread and one message. |
| Confirmation arrives after another edit | Clear only the version that was sent. Keep the newer draft even if the reader switched threads. |
| The user intentionally repeats the same text | Treat a fresh send as a new message. Matching text alone cannot identify a retry. |

## Leaving, stopping and losing an answer mean different things

Closing the tab ends the reader's connection. **Stop** ends the answer they selected. Preserve the partial text and label the reason. If the service restarts, the reader should see either a clearly interrupted answer or a single completed recovery. Both automatic recovery experiments made a second model call. We have no evidence that either provider attempt was billed.

Keep the [transcript](../research/06-transcript-presentation.md) anchored when older messages load. Distinguish loading, empty and unavailable history. When a full answer fails to load, label the preview and offer Retry. A copy or print action must fetch the full text or say what is missing. In the browser fixture, a failed fetch reduced a 1,570-character copy to 166 characters without warning.

## A side question should stay separate and explain its context

Keep [side questions](../research/07-side-conversations.md) as a conversation-specific Q&A history. Show the context date and time, including across days. If no context is available, explain why and apply the same rule to Enter and the Send button. Closing the panel preserves an ongoing answer; stopping it leaves the main answer alone. Clearing side history leaves the main conversation intact.

Defer general-purpose branching. First test a follow-up after the main conversation has changed: can the reader predict which version the answer will use?

## Model choice and usage must remain intelligible after the fact

Keep the [model picker](../research/10-model-choices.md) scoped to the conversation. Show a fixed choice as read-only and explain why. If the model list fails to load, preserve the current selection. Each answer should identify the model that produced it when known. A current preference cannot establish who answered yesterday.

The [usage study](../research/11-usage-economics.md) saw input tokens rise from 2,400 to 7,400 just by scrolling. A conversation total should stay stable as older pages load. Show main and side usage separately, count cached input once, and distinguish incomplete data from zero. Label any calculated price as an estimate. Do not infer a bill from a retry count.

## Finding a conversation and acting on it share one rule: show the scope

Keep pins, rename, grouping, shortcuts and direct links. Add recent conversations and title matches to [search](../research/12-search-discovery.md). Results should be links that open in another tab. Escape returns focus to the previous control. Defer full-text indexing until we know which searches titles cannot satisfy.

An [open conversation](../research/04-conversation-lifecycle.md) should remain identifiable even outside the first page. A slow or deleted link should never invite typing into a temporary blank draft. In the reference fixture, selecting all with 100 rows visible selected 101. Default to the visible set, offer all matches explicitly, and show the exact count before deletion. After a partial failure, offer to retry only unresolved items.

## Personalization should preserve the work in progress

| Scope | Proposed behavior | Evidence |
|---|---|---|
| Person | Remember language and send shortcut. Change language without losing a draft. Keep the shortcut hint accurate. | [Personalization](../research/13-personalization.md) |
| Device | Follow the system theme unless overridden. Collapse global navigation before squeezing the transcript. Close mobile navigation after the reader chooses a destination. | [Application shell](../research/15-application-shell.md) |
| Conversation | Restore the draft, model selection and side history to their own thread. Keep unsent drafts local for now. | [Composer recovery](../research/05-composer-recovery.md) |

Keep keyboard access, visible focus and composition-aware typing. Add a shortcut past navigation, semantic headings, named controls and a quiet announcement when an answer starts or ends. Respect reduced motion. The [accessibility study](../research/14-localization-accessibility.md) measured 50 tab stops before the composer. Actual screen-reader announcements still need a listening test. Leave font and preset galleries out of the initial design.

## The first release discussion starts with recovery

The highest-value first demonstration is a send whose confirmation goes missing. Attach a file, send, switch conversations, write a newer draft, then return and retry. Verify one thread, one accepted message, the original attachment and the newer draft. Repeat with a definite refusal and an intentional second send of identical text. The three outcomes must differ.

| Decision still open | Starting recommendation | What would change it |
|---|---|---|
| Should an interrupted answer restart automatically? | Preserve the partial and let the reader retry. | A requirement to finish unattended, with an agreed limit on additional attempts. |
| Which context should a side follow-up use? | Keep the original context until the reader explicitly refreshes it. | Readers consistently expect the latest main-thread changes in a two-question test. |
| Should the headline include side answers? | Show a combined total with a main/side breakdown when both are known. | Readers mistake the combined figure for the main answer alone. |

These choices belong in the release discussion. Full-stack Effect is the implementation direction; the user-visible outcomes above are the tests for it.
