# Composer recovery: one intended message, one copy

**Treat a send the browser could not confirm as possibly delivered, and make the draft the source of truth.** Today a lost acknowledgement looks exactly like a rejection: the composer refills with the text, the thread stays empty, and the next Enter either duplicates the message or creates a second conversation. A clearer error message does not help, because the client cannot tell the two cases apart. Every send carries a client message id, the server dedupes on it, and the draft is cleared only when the commit names the revision it started from. That one rule removes the duplicate, the empty thread, the replayed attachment and the overwritten draft at the same time.

Scope is the standalone regular chat composer at ARTEX `521e0121694664128d6d6bde0832a51fe9b12a84`: drafting, attaching, sending, failing, switching away, returning. The rail belongs to R15, transcript reading to R17, `/btw` and the side panel to R18; this spec states only the contract each of them has with the composer. Paths are relative to `ARTEX/web/src/app/(main)/chat/` unless noted. No application change is proposed here.

## The decision

**Keep the draft, not a copy of it.** ARTEX clears the composer at send and restores a snapshot on failure (`_state/chat-view.reducer.ts:119-127`). A snapshot restored into a component cannot know whether the message arrived, and it cannot know whether the user has written something newer. Replace both with a per-conversation draft document plus an immutable send attempt that holds a client message id and the draft revision it froze. A late failure then has nothing to restore, because nothing was removed; a late success clears the draft only if its revision is unchanged.

Four consequences follow, and each is a product decision, not an implementation detail:

| Consequence | Why it is forced |
|---|---|
| A send needs a client-generated id | A retry after a lost acknowledgement is only safe if the server can recognise it as the same message. ARTEX sends `{message, attachments}` with no id (`lib/api.ts:1490-1491`) and the server inserts unconditionally (`server/conversations.go:470`). |
| "Failed" splits into "refused" and "unconfirmed" | The catch is identical for a 4xx and a dropped connection (`page.tsx:741-744`); nothing in the chat page reads the status. Only one of the two is safe to invite a retry for. |
| The composer stays filled until the server accepts | Clearing first and restoring later is what makes a stale snapshot able to overwrite newer text. |
| Attachments live in the draft, not in a handoff | The draft-upload path passes text and attachments through a parent map that is never cleared (`_state/chat-page.reducer.ts:49-53`, `page.tsx:1537`), so a sent attachment returns on every remount. |

## How to read the evidence

**Observed** means I ran it in a browser against the real chat page. **Inferred** means I read the code and did not execute the path. **Proposed** is SmartEx's design, not ARTEX behaviour. Each keep/change/add/defer call is a judgment for the rewrite.

The observations come from an isolated copy of `ARTEX/web` at the same revision, served by `next dev` with the repository's own mock API (`NEXT_PUBLIC_MOCK=1`, `lib/mock/handler.ts`), driven by headless Chrome over CDP. The mock was instrumented in that copy only: every call logged with method and path, and three failure modes injected: reject the request before it is stored; store it and then drop the response; hold the response while the user navigates. Nothing in the repository was modified. Each run started from cleared storage, and the mock's conversation and message state was persisted to `sessionStorage` so a page reload behaved like a server restart rather than a fixture reset. Request counts below are calls into that mock.

## What the composer does today

**One component draws both the draft and the open thread, and it owns the only copy of what the user typed.** `Composer` (`page.tsx:132-262`) is shared by `DraftChat` and `ChatView`. Its text is a prop from a reducer (`_state/draft-chat.reducer.ts:13-18`, `_state/chat-view.reducer.ts:21-25`); no storage key exists for either. The send key comes from localStorage through its own subscription (`lib/chat-send-mode.ts:48-50`, wired at `page.tsx:166-172`), and the placeholder is a fixed string passed by each caller (`page.tsx:463`, `:858-862`).

| Element | Behaviour at this revision | Evidence |
|---|---|---|
| Send key | Enter sends; Ctrl/Cmd+Enter if the preference says so; IME composing never sends | `lib/chat-send-mode.ts:61-66` |
| Hint | Always "Enter to send", in both modes, in both views | `page.tsx:463`, `:861` |
| Draft send | Create conversation, post message, hand off to the real view | `page.tsx:388-400` |
| Draft attach | Create conversation, upload into `conv-<id>`, hand off text and attachments | `page.tsx:407-417` |
| Thread send | Clear composer, post, mark running; on error restore the snapshot | `page.tsx:730-748`, `_state/chat-view.reducer.ts:119-127` |
| While a turn runs | Textarea stays editable, Send becomes Stop, Enter on plain text returns silently | `page.tsx:233`, `:242-248`, `:734` |
| While sending | Textarea and Send are disabled | `page.tsx:856`, `:252` |

Two facts about the landing state matter before any failure. The draft textarea is **disabled until an agent is chosen** (`page.tsx:462`, `:233`), and the picker keeps only non-builtin agents plus built-ins whose role is `assistant` (`page.tsx:1239`), so a built-in Main agent with role `mainagent` is never offered. Observed with the fixture: the picker showed two options, neither of them Main agent, and on a fresh `/chat` the composer reported `disabled: true` with the normal placeholder until I picked "Finding retest". So the first message of a new thread is blocked on a choice the user may not expect to make before typing.

## Six failure paths, counted

Every path below starts with one intended message. "Composer" is the value read from the live textarea after the failure settled; "Posts" counts `POST` calls the mock received.

| Path | Posts | Composer afterwards | Thread afterwards | Verdict |
|---|---|---|---|---|
| Draft, create rejected | 1 `POST /conversations` | Text intact | None created | Safe |
| Draft, create accepted, response lost, then retry | 2 `POST /conversations` | Text intact | **Two threads**: `#4` empty, `#5` with the message | Duplicate thread |
| Draft, create accepted, first message rejected, then retry | 2 creates + 2 message posts | Text intact | **Two threads**: `#4` empty, `#5` with the message | Duplicate thread |
| Thread, message rejected | 1 post | Text restored | Unchanged | Correct, but see below |
| Thread, message stored, response lost, then retry | 2 posts | Text restored after the first | **Two copies** stored; one visible until a reload | Duplicate message |
| Thread, send rejected after switching away | 1 post | **Empty** on return | Unchanged | Draft lost |

The two duplicate rows are the same bug seen from different sides. In the draft paths the conversation is created before the message is posted (`page.tsx:393-395`), so a failure after creation leaves an empty, titleless "New conversation" in the rail and the retry creates another. In the thread path the server stores the human turn before it answers (`server/conversations.go:470`, then `:488` returns 202), so a lost response means the message exists while the client believes it did not.

The lost-acknowledgement row also shows why the thread stays empty: `running` is set only after the post resolves (`page.tsx:740`), and the poll runs only while `running` is true (`page.tsx:586-596`). A stored but unacknowledged turn is invisible until a reload, which is the worst possible signal: nothing happened, so of course the user retries.

## The priority: a sent attachment must not come back

**Observed.** In a fresh draft I picked an agent, typed `attach once`, attached `fixture-d.txt`, and sent from the view the handoff produced. The composer cleared and the request carried both parts:

```
POST /conversations/4/messages
{"message":"attach once","attachments":[{"name":"fixture-d.txt","path":"uploads/fixture-d.txt","size":22}]}
```

I then switched to another conversation and back. The composer came back with `attach once` and the chip `uploads/fixture-d.txt`. Pressing Enter again posted a byte-identical body. The run made 27 mock calls in total, 4 of them `POST`, and the last two message posts were identical.

The mechanism is one line of state. `conversationStarted` stores the handoff under the new conversation id (`_state/chat-page.reducer.ts:128-148`), `ChatView` reads it on every mount as its reducer's initial value (`page.tsx:1537`, `_state/chat-view.reducer.ts:51-57`), and nothing deletes the entry; its own comment says ids never repeat so leftovers are harmless (`_state/chat-page.reducer.ts:49-53`). A reducer probe confirms the entry survives `list/loaded`, a second `conversationStarted`, a filter change, a group toggle and a delete, and that `initChatViewState` returns the same text and attachments after a successful send.

| Transition | Plain text | Sent attachment handoff | Evidence |
|---|---|---|---|
| Switch away and back | Lost | Replayed | Observed |
| Reload | Lost | Lost | Observed |
| Send again after return | none | Same body posted twice | Observed |
| Leftover entry cleared by any action | No | No | Reducer probe |

The asymmetry is the product problem. The one draft that survives a remount is the one that must not, and it survives as a *sendable* draft: the attachment is already on disk, so the second send is not a no-op, it is a second message with a second copy of the file. Plain text, which the user would actually want back, is the thing that disappears.

## Rejecting an in-flight send after switching away loses the draft

**Observed.** With the response held and set to fail, I sent `message foxtrot` in conversation 1 and switched to conversation 3 before the answer arrived. The failure surfaced as a toast over conversation 3, conversation 3's composer stayed empty, and returning to conversation 1 showed an empty composer. The text was gone.

The reducer dispatch in `send()`'s catch (`page.tsx:744`) targets a component that has unmounted, because `ChatView` is keyed by conversation id (`page.tsx:1532-1533`). React drops that update. Nothing else holds the text.

I also tried the other order: switch away and back *before* the failure lands. The remounted view starts empty, the late rejection dispatches into the old instance, and the text is still gone. So both orders lose it, and the toast is the only trace.

This is the case that decides the architecture. A per-component snapshot cannot be correct here, because the component's lifetime is shorter than the request's. The draft has to outlive the view.

## Newer edits are not overwritten today, but the mechanism is one change away from it

**Observed.** The textarea is disabled while a send is in flight (`page.tsx:856`, `:233`), so a user cannot type a newer draft during the window in which a failure would restore the old one. That is the only thing preventing the overwrite.

**Inferred.** At the reducer, `messageSendFailed` replaces the whole composer with the snapshot captured at send time (`_state/chat-view.reducer.ts:126-127`). The probe shows `newer edit` becoming `hello` when a failure arrives after an edit. Any future change that stops blocking input during a send, such as an offline queue, a background retry, or a slower acknowledgement with an optimistic echo, turns this into a live bug. The stale handoff is the same hazard in its already-visible form: after a remount, the text I typed and did not send (`typed but not sent`) was replaced by the older handoff (`attach once`).

So the rule "clear only on commit, and only at the revision you froze" stays correct if the composer ever stops being disabled, which is why it is worth adopting before that happens.

## Reload and remount give different answers, and neither is the server's

**Observed.** After the handoff conversation was reloaded, the composer was empty and no attachment chip was present. Switching back without a reload restored both. Two different user gestures produce two different answers about the same message, and neither answer is "the message was sent".

| Return path | Draft text | Attachment | Attempt state |
|---|---|---|---|
| Switch back (remount) | Replayed stale handoff | Replayed | None |
| Reload | Gone | Gone | None |
| Return after a rejected send | Gone | Gone | Toast already dismissed |

**Proposed.** All three should read the same draft record, and all three should show the same attempt state. The draft is what the user wrote; the attempt is what happened to one send of it. Neither should depend on which component happens to be mounted.

## The hint does not match the key

**Observed.** With `artex_chat_send_mode=ctrl-enter`, the placeholder still reads "Type a message, @ to reference records, Enter to send". Plain Enter inserted a newline and posted nothing (`first\nsecond`, 0 posts); Ctrl+Enter posted. The behaviour follows the preference (`lib/chat-send-mode.ts:61-66`); the hint does not (`page.tsx:463`, `:861`).

**Observed.** While a turn runs, the placeholder switches to "Agent is replying; type /btw to ask a side question…", the textarea stays editable, and the Send button is replaced by Stop (`page.tsx:233`, `:242-248`). Typing `plain while running` and pressing Enter did nothing: no post, no toast, and the text stayed in the composer. Only after typing `/btw` did a "Send side question" button appear (`page.tsx:237-241`).

The second case is the one that will confuse people. The composer invites input, accepts it, and silently discards the send. The hint explains the side-question path but not that Enter is inert for anything else.

## Keep, change, add, defer

| Call | Item | Reason |
|---|---|---|
| Keep | Lazy conversation creation on first send | It is the right default; only its idempotency is missing (`page.tsx:388-400`) |
| Keep | Send-key preference with the IME guard | Well specified; I checked the guard by reading (`lib/chat-send-mode.ts:61-66`) |
| Keep | Attachment chips with per-file remove | Correct affordance, keeps the path visible (`page.tsx:175-199`) |
| Keep | Stop button replacing Send during a run | Right priority; the turn owns the button (`page.tsx:242-248`) |
| Keep | Server refusal while a turn runs | 409 is the correct guard (`server/conversations.go:449-455`) |
| Change | Clear the composer after the server accepts, not before | Replaces `messageSendStarted`/`messageSendFailed` (`_state/chat-view.reducer.ts:119-127`) |
| Change | Delete the handoff map; carry attachments in the draft | Removes the replay (`_state/chat-page.reducer.ts:49-53`, `page.tsx:1537`) |
| Change | Upload a draft attachment to staging, not into a new conversation | A failed upload must not leave an empty thread (`page.tsx:407-417`) |
| Change | Split "failed" into refused and unconfirmed | Different copy, different next action (`page.tsx:741-744`) |
| Change | Derive the placeholder from send mode and run state | One source for hint and binding (`page.tsx:463`, `:861`) |
| Change | Give Enter a visible answer while a turn runs | Silent refusal reads as a broken key (`page.tsx:734`) |
| Change | Let the draft accept text before an agent is chosen | The agent is only needed at send (`page.tsx:462`) |
| Add | Per-conversation draft record, local and server | Text survives switching and reload |
| Add | Client message id on every send, with a reconcile read | The only way a retry is safe |
| Add | An "unconfirmed" attempt state with Check and Retry | The user needs to know which of the two failures happened |
| Defer | Offline queue and background send | Needs a service worker; not required to fix the observed defects |
| Defer | Multi-tab draft merging | Last-writer-wins by revision is enough for v1 |
| Defer | Draft history or undo | No question behind it yet |
| Defer | Rail-level failure badges | R15 owns the rail; this spec only exposes the state |

## The intended-message state machine

Two records, not one. The **draft** is what the user wrote. The **attempt** is one send of it, frozen at a revision.

| From | Event | To | Draft | Attempt |
|---|---|---|---|---|
| editing | send | sending | Frozen at revision R, still shown | `{clientId, revision: R, text, attachmentIds}` |
| sending | 201/202 with a message id | sent | Cleared only if revision is still R | Confirmed |
| sending | 4xx refusal | editing | Unchanged at R | Refused, with the server's reason |
| sending | timeout, abort, or 5xx without a body | unconfirmed | Unchanged at R | Unconfirmed, holding `clientId` |
| unconfirmed | check finds the message | sent | Cleared only if revision is still R | Confirmed |
| unconfirmed | check finds nothing | editing | Unchanged at R | Refused |
| unconfirmed | retry with the same `clientId` | sending | Unchanged | Resent under the same id |
| sending or unconfirmed | user edits | editing | Revision R+1 | Kept; the attempt now refers to R |
| editing | switch conversation | editing | Persisted per conversation | Persisted per conversation |
| any | reload | same state | Restored | Restored |
| editing | user clears | idle | Empty | None |

Three invariants carry the whole design:

1. A send never removes text. Only a confirmed commit clears, and only when the draft still sits at the revision the attempt froze.
2. A retry reuses its `clientId`. The server returns the existing message instead of starting a second turn.
3. An attempt outlives the component. It is keyed by conversation, so a rejection that lands after a switch updates that conversation and nothing else.

## User-visible acceptance cases

Each case is stated as what the user sees, not as what the code does. They are the test list for the rewrite.

| # | Case | Passes when |
|---|---|---|
| 1 | First send refused | One thread exists, one copy of the message, text and attachment back in the composer, one error naming the reason, Retry offered |
| 2 | First send unconfirmed | No second thread; the thread shows the message once with a "not confirmed" marker until a check resolves it |
| 3 | First send unconfirmed, then reload | Exactly one thread with exactly one copy; no empty thread in the rail |
| 4 | Thread send unconfirmed | The sent text does **not** return to the composer; the message appears once, marked until checked |
| 5 | Thread send refused | Text and attachments still in the composer; no message added; one error; Retry resends the same draft |
| 6 | Draft attachment upload fails | No conversation appears; the chip shows failed with Retry; text intact |
| 7 | Thread attachment upload fails | Text intact; no chip added; one error |
| 8 | An attachment was already sent | The composer is empty after switching back; sending that file again requires picking it again |
| 9 | Switch away during a send, rejection lands elsewhere | The original conversation still holds the draft; no other composer changes; the failure is visible there |
| 10 | Return before the rejection lands | Same as 9 |
| 11 | Edit while an attempt is unconfirmed | The new text stays; resolving the attempt never replaces it |
| 12 | Reload with an unsent draft | Text and chips restored, in the same conversation |
| 13 | Ctrl+Enter mode | Hint says Ctrl+Enter; Enter inserts a newline; Ctrl/Cmd+Enter sends |
| 14 | Plain text while a turn runs | The hint or an inline note says Enter is unavailable, and the refusal is visible |
| 15 | Double Enter or double click | One message; the button disables and the id dedupes |

## Effect-only design: how one message survives a retry

The stack is the pinned `effect@4.2.1` set from [the Effect brief](08-effect-ecosystem.md). The invariant above maps onto one choice per layer, and each choice exists to stop one of the observed defects.

| Layer | Choice | What it prevents |
|---|---|---|
| Schema (`effect/Schema`, stable) | `Draft { revision: Int, text, attachments: Array(AttachmentRef) }`, `ClientMessageId` as a branded string, `SendAttempt` as a tagged union of `Sending`, `Confirmed`, `Refused`, `Unconfirmed` | A refusal and an unknown outcome stop being the same `Error` string; the revision becomes a value that can be compared |
| SQL (`effect/sql`) | Once a conversation exists, enforce `UNIQUE (conversation_id, client_message_id)` on messages. For the first send, reserve a stable draft ID scoped to its owner and atomically create the conversation and first message. Return the original conversation on retry. | A message constraint alone cannot prevent two different conversations. The draft ID must survive a lost first response. |
| SQL, the clearing rule | `UPDATE chat_draft SET text='', attachments='[]', revision=revision+1 WHERE conversation_id=$1 AND revision=$2` | The overwritten newer draft: a commit that started at R cannot clear a draft that has moved to R+1 |
| Atom (`effect/reactivity/Atom` + `@effect/atom-react@4.2.1`, both unstable) | One atom per conversation via `Atom.family`, holding `{draft, attempt}`; `Atom.kvs` with the `Draft` schema for the local copy; `useAtomValue` in the composer | The lost draft on switch, the replay on remount, and the stale snapshot: state is keyed by conversation, not by component lifetime |
| HttpApi (`effect/http`) | `POST /conversations/:id/messages` taking `{clientMessageId, baseRevision, text, attachmentIds}`, answering `201 {messageId, seq}`, `200 {messageId, seq, duplicate: true}`, or `409 {reason}`; plus `GET .../messages/by-client-id/:id` for the check | The unconfirmed state: a retry and a check both have a contract, and a duplicate id returns the first message instead of starting a second turn |

Two notes on the choices. `@effect/atom-react@4.2.1` peers on `effect ^4.2.1` and React 19, published with the rest of the set, and its module is marked unstable, as is `Atom.kvs`; that is acceptable for client state but should be pinned. And the HTTP route is enough: [the Effect brief](08-effect-ecosystem.md) recommends HTTP before RPC, and none of these three calls needs streaming. A typed RPC version would carry the same contract if the app later moves its transport.

`Atom.kvs` is the one piece that replaces a proposed localStorage key rather than an ARTEX mechanism. It takes a schema, a default and a `KeyValueStore` runtime, so a corrupted or outdated draft decodes to empty instead of crashing the composer, which is the failure mode a hand-rolled JSON key has.

## What this spec does not own

- **R15, the rail.** Rows, pinning, rename and the agent filter are out of scope. This spec only requires that a conversation created by a first send is not left empty, and that an attempt state is available for a row to show.
- **R17, reading.** How a "not confirmed" message renders in the transcript is R17's. This spec requires only that the message appears once and that its state is knowable.
- **R18, side questions.** `/btw` continues to be handled before the draft is touched (`page.tsx:733`). The composer's contract is that a command routed to R18 does not create an attempt and does not clear a draft.

## One decision, and the smallest check that remains

**The decision: an unconfirmed send is treated as possibly delivered.** That single stance produces the client id, the third state, the idempotent retry and the reconcile read. Treating the same event as a failure is what produces the current duplicate.

**The smallest remaining check** is a disposable first-send test. Drop the response after commit and retry with the same draft and message IDs. Expect one conversation and one message. Repeat with two simultaneous attempts, then send identical text with a fresh message ID and expect a second message in that conversation. One successful replay alone cannot prove that retries are safe under concurrency.

## Limits of this review

The mock is not the Go server: it has no busy flag, no model, no run, and I added the dedupe-free insert, the failure modes and the reload persistence myself, in the isolated copy only. What the browser runs establish is the client's behaviour: what the composer holds, what it posts, what survives a switch or a reload. The server's behaviour is not established by them. The server claims above come from reading `server/conversations.go` at this revision.

Two behaviours were not exercised: a real 409 while a turn runs (the fixture fakes `running` from the list poll), and any keyboard or screen-reader experience of the new states, which do not exist yet. Enter inserting a newline in Ctrl+Enter mode was verified with a synthetic key event carrying text; real IME composition was not tested here, only its guard by reading `lib/chat-send-mode.ts:63`.

## References

- `ARTEX/web/src/app/(main)/chat/page.tsx`: `Composer`, `DraftChat`, `ChatView`, send, upload, stop, handoff wiring.
- `ARTEX/web/src/app/(main)/chat/_state/chat-view.reducer.ts` and `chat-page.reducer.ts`: composer, requests, `pendingByConv`, `conversationStarted`.
- `ARTEX/web/src/app/(main)/chat/_state/draft-chat.reducer.ts`: the draft form and its two requests.
- `ARTEX/web/src/lib/chat-send-mode.ts`: send-key preference, IME guard, same-tab subscription.
- `ARTEX/web/src/lib/api.ts`: `chatUpload`, `createConversation`, `sendConversationMessage`.
- `ARTEX/web/src/lib/mock/handler.ts`: the mock routes used for the fixture.
- `ARTEX/server/conversations.go`: busy guard, human-turn append, 202 response.
- `ARTEX/db/schema.sql`: `conversations`, `conversation_activities`.
- `ARTEX/web/src/app/(main)/system/settings/page.tsx`: the send-key card.
- [Effect for a standalone chat server](08-effect-ecosystem.md): pinned versions, Schema, SQL, HTTP-first guidance.
