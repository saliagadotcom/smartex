# Conversational experience

**Preserve sent messages and unfinished writing separately.** Reopen the last conversation at its latest turn, mark interrupted answers, and let users revisit side questions without changing the main transcript. Save unsent text locally per conversation. Rebuild the view and reconnect to any ongoing answer when the user returns.

ARTEX restores sent messages from the server and remembers the last conversation in the browser. Ordinary unsent drafts disappear on reload. Saving those drafts is a proposed change for SmartEx.

Scope is the regular chat UI, its reducers and tests, and the `/btw` side-question module. Task chat, triggers, approvals and offensive workflows are excluded. Evidence comes from the clone at `521e0121694664128d6d6bde0832a51fe9b12a84` (`ARTEX/`); paths and line numbers below are from that revision. For stop and restart claims I followed the two server functions the chat page calls, plus the terminal-path code; no task or offensive path was read. I ran the 35 frontend reducer, merge and scroll tests listed below. I did not run the app, the Go suite or a live model.

## Six questions decide what to preserve

| The user asks | What must survive | How a reload proves it | Where ARTEX stands |
| --- | --- | --- | --- |
| Did my message go through? | The human turn, persisted before any model call | It appears once, in order, with no duplicate | Server-first, polled, no optimistic echo |
| I stopped it. What did I keep? | Partial output, the reason, and the ability to send again | The turn ends with a named interruption, not a normal answer | Terminal `result` row names the stop; graceful path only |
| Can I ask this without derailing? | Unchanged main context and a separate answer | Main transcript unchanged, zero tool calls | Separate provider call, no execution, own history |
| Will the side answer still be there? | Q&A, status and the context it used | Reopen, refresh, restart | Postgres rows plus snapshot; running becomes `interrupted` |
| Where do I land when I return? | The same thread, its latest turn, the end of it | Open the app cold | Last conversation in localStorage, latest page, scrolled to bottom |
| What did it choose not to keep? | Nothing the server cannot rebuild | Absence is explainable | Drafts and panel state are client-only |

## How to read the evidence

**Documented** means a local doc or code comment states it. **Tested** means an automated or recorded browser check exists; I name it. **Observed** means I ran it at this revision. **Recommendation** is SmartEx's choice, not ARTEX behavior.

The conversation API reads `running` from process memory (`server/conversations.go:68`, `:330`), so restart behavior needs a separate check. The client merges activities with the same `seq` into one displayed row (`web/src/lib/activity-merge.ts:5-10`). That cannot rule out a repeated submission stored under distinct sequence numbers.

## Did my message go through?

**ARTEX never shows a message the server has not stored.** A new conversation is created lazily on first send, then the message is sent, then the parent switches to the real view (`web/src/app/(main)/chat/page.tsx:388-402`). In an existing conversation, send posts the message and flips the view to running; the human turn arrives through the same one-second poll that pulls the agent's steps (`page.tsx:730-751`, `:586-607`). A historical changelog entry records the reason: optimistic client echo was removed to stop duplicate messages and cross-session stream mixing.

The failure path is symmetric. Send clears the composer and attachments eagerly; a failed post restores both, and the reducer test asserts the exact restored object (`web/src/app/(main)/chat/_state/chat-view.reducer.ts:119-127`; `chat-view.reducer.test.mjs:36`). A failed first history load leaves an empty but usable transcript rather than an error page (`chat-view.reducer.ts:77-79`).

| Behavior | Evidence | Status |
| --- | --- | --- |
| Human turn persisted before the model runs | `server/conversations.go:463-490` | Documented in code |
| No optimistic echo; the poll supplies the turn | `page.tsx:739-744`; `CHANGELOG.md` "Removed optimistic client-side message echo" | Documented |
| Failed send restores text and attachments | `chat-view.reducer.ts:119-127`; test at `chat-view.reducer.test.mjs:36` | Tested, observed |
| A second message while running is refused | UI guard `page.tsx:732`; server 409 at `server/conversations.go:451-456` | Documented in code |

**Recommendation:** keep server-first sending, and make the refusal visible. ARTEX's composer accepts only `/btw` while a turn runs and drops Enter for anything else (`page.tsx:730-733`); the placeholder explains why, but the key itself gives no feedback.

## I stopped it. What did I keep?

**Stop aborts one conversation's run and leaves a terminal record that names the cause.** The button replaces Send while running and posts to `/conversations/{id}/stop` (`page.tsx:753-765`). The server cancels only that session's context (`server/conversations.go:398-415`). The agent's turn then ends through its normal terminal path, which writes a `result` activity whose summary reads like "(run interrupted: The user stopped this conversation turn; stopped during the model output stage, unfinished)" and whose detail includes the interruption cause `chat_stopped_by_user` (`agent/terminalreason.go:64-104`; `agent/capture.go:200-215`; `agent/cancelcause.go:64-66`).

That row is the whole design. The partial answer stays, the reason stays, and the next message is allowed. The view learns the turn ended from the next poll, not from the stop response (`page.tsx:752-753`). Side answers use the same idea with their own vocabulary: a stopped answer keeps its partial text and its usage, and the status becomes `cancelled` (`server/side_questions_test.go:277-282`).

| What survives a stop | Where it lives | Status |
| --- | --- | --- |
| Already-produced activities | Conversation activity rows | Documented in the abort cause text |
| A named reason on the turn | Terminal `result` summary and detail | Documented in code; not covered by a chat test |
| The next message | Busy flag cleared when the run unwinds | Documented in code |
| Partial side answer and usage | `side_question_requests` | Tested (`TestSideHTTPBusyIsolationClearAndReconnect`) |

**Recommendation:** render the interruption as its own state. ARTEX writes it into a `result` row, which the transcript renders like any other assistant answer (`transcript.tsx:112-115`). A reader skimming after a reload can mistake the parenthetical for prose. A chip or divider would carry the same fact without relying on reading a sentence.

## Can I ask a side question without derailing the main thread?

**Yes, and the separation is structural rather than polite.** `/btw question` in the main composer opens a panel and submits; an empty `/btw`, or the header's "Side question" button, opens the history (`sidequestion/README.md`; `web/src/lib/side-questions.ts:56-58`; `page.tsx:730-731`). The side answer is produced from an immutable snapshot of the main agent's structured messages, system prompt, tool definitions and generation parameters, deep-copied at submission (`sidequestion/README.md`, "Implementation Boundaries"). The answer is one provider call, preceded by summaries or one bounded overflow retry when the context needs them. It creates no agent session, does not enter the tool executor, the main transcript, the activity stream or the task graph, and any tool call the model returns has no execution path.

The proof is behavioral, not just architectural. A test feeds the service a `run_shell` tool call and asserts that the answer says it cannot execute tools, that the provider was called once, and that the input request was not mutated (`sidequestion/sidequestion_test.go:127-164`). The real-model record shows the same: asked to create a file via Bash, the side answer refused and the file was not created, while the main transcript's SHA-256 stayed unchanged (`sidequestion/VALIDATION.md`, "Real Model Conversations").

| Limit | Value | Evidence |
| --- | --- | --- |
| Running requests per parent | 1 | `server/side_questions.go:383-393`; tested busy 409 |
| Running requests per process | 4 | `server/side_questions.go:386-393`; 429 tested |
| Timeout per request | 120 s | `server/side_questions.go:413` |
| Question length | 1 to 4000 characters | `server/side_questions.go:352-355`; `side-question-workspace.tsx:193` |
| Replayed exchanges | 20 verbatim, then a rolling summary | `sidequestion/CONTEXT_BUDGET.md`; `context_test.go:32` |
| History page | 20 entries, newest first | `server/side_questions.go:321-322`; `db/side_questions.go:124-125` |
| Idempotency | Same request ID and question returns the existing row with 200 | `server/side_questions.go:362-373`; tested |

The panel is a resizable 38% sidebar on desktop, minimum 280px, maximum 65%, and a drawer at 85svh on mobile (`side-question-workspace.tsx:270-295`). Each exchange shows its status, model, and the time of the snapshot it used; the panel header shows when the current snapshot was captured, or "Ask anytime after the main agent's first run" when there is none (`side-question-workspace.tsx:79-85`, `:114-123`, `:146-156`). The send button stays disabled until a snapshot is available (`:223`).

**Recommendation:** copy the separation, not every detail. Keeping tool definitions "only for compatibility with existing structured tool context" (`sidequestion/README.md`) is a cost SmartEx should pay only if it has the same structured context to preserve. Sending no tools is simpler and makes the guarantee easier to test.

## Will the side answer still be there when I come back?

**Yes. Closing the panel, refreshing or losing the event stream does not cancel the request; the server owns it.** Side Q&A is stored per parent resource in `side_question_sessions` and `side_question_requests`, with a unique partial index allowing one `running` request per session (`db/schema.sql:1377-1413`). The browser merges updates by request ID and sequence number, so a late callback cannot overwrite newer text, and an epoch counter discards callbacks from a previous parent or a cleared history (`web/src/hooks/use-side-questions.ts:19-27`, `:82-119`). Every reconnect starts with a cumulative snapshot rather than a text fragment (`sidequestion/README.md`; tested with `Last-Event-ID` at `server/side_questions_test.go:253-275`).

Restart is handled explicitly. Leftover `running` requests are marked `interrupted`, keeping the partial answer and usage, and are not replayed (`sidequestion/README.md`, "Persistence and Recovery"). A server test asserts the interrupted row keeps "saved before crash" (`server/side_questions_test.go:395`). A failed or interrupted answer also restores the question into the composer; a cancelled one does not (`use-side-questions.ts:48-58`).

| Event | Result | Status |
| --- | --- | --- |
| Panel closed while answering | Answer completes; reopening shows it | Tested in browser record |
| Page refreshed | Empty `/btw` restores history; running answer reattaches via SSE | Tested in browser record |
| SSE disconnects | Reconnect sends cumulative status | Tested |
| Backend restarts | `running` becomes `interrupted`, partial kept | Tested |
| Clear | Cancels the answer, deletes Q&A, keeps the snapshot | Tested; confirmation dialog at `side-question-workspace.tsx:238-250` |
| Late write after clear | Rejected by cleanup generation | Documented; `TestSideClearLateWritersAndDeletedParent` |

The browser record covers desktop and a 390 × 844 viewport: simultaneous main and side content, follow-ups, stop keeping the partial answer, closing and reopening, refresh with empty `/btw`, clear, and no console errors (`sidequestion/VALIDATION.md`, "Browser Checks").

**Recommendation:** copy the five-state vocabulary (`running`, `completed`, `failed`, `cancelled`, `interrupted`) and the rule that a reconnect starts from the full object. Both remove classes of UI bugs that are hard to find later.

## Where do I land when I return?

**ARTEX restores the thread and the end of it, and nothing else.** A bare `/chat` reads the last open conversation from localStorage and replaces the URL; an explicit `?c=` wins (`page.tsx:1201-1210`). Opening a conversation loads its latest 200 activities first, then scrolls to the bottom, because the final answer is what the user came back for (`page.tsx:77`, `:559-571`, `:678`). Older pages load on scroll-up and preserve the visible row unless the reader has jumped to the end (`scroll-to-bottom-button.tsx:32-45`; `scroll-to-bottom-button.test.mjs:59`). The "scroll to end" button appears only when the reader is away from the bottom, and reduced-motion users get an instant jump (`scroll-to-bottom-button.tsx:11`, `:159-162`).

The merge rules are what make a cold open safe. Live messages that arrived before history win over the history page; a turn seen running stays running; an idle poll returns the same state object; older pages prepend without duplicates (`chat-view.reducer.ts:73-101`; tests at `chat-view.reducer.test.mjs:9`, `:20`, `:26`). The rail polls every two seconds for every row's running state, so a turn started by a trigger or another tab shows as "Running" before it is opened (`page.tsx:1153-1164`; `:579-582`).

| State | Restored after reload? | Evidence |
| --- | --- | --- |
| Open conversation | Yes, via localStorage unless `?c=` is set | `page.tsx:1201-1210` |
| Latest turn, with the view at the end | Yes | `page.tsx:559-571`, `:678` |
| Earlier history | On scroll-up, 200 at a time | `page.tsx:638-657` |
| Running indicator | Yes, from the list poll | `page.tsx:579-582`, `:1153-1164` |
| Composer draft | No | Reducer state only; no storage key |
| Side panel open | No | `useState(false)` in `use-side-questions.ts:30` |
| Scroll offset within the thread | No, lands at the bottom | `resetToBottom` on conversation change |
| Initial text and attachments after a draft upload | No after reload. They may reappear on remount within the same page. | `chat-page.reducer.ts:146`; `page.tsx:1537` |

**Recommendation:** save unsent text per conversation and clear it when the server confirms the send. Check that switching away and returning after a successful send never restores the sent text.

## What should the product deliberately not keep?

**Client state that the server can rebuild should not be persisted; client state that the server cannot rebuild is the product's choice.** ARTEX keeps two keys for the chat page: collapsed agent groups and the last conversation (`page.tsx:80-86`). Selection mode, an in-progress rename, a typed message, the open side panel and the scroll offset all die with the component. That is coherent: none of them is conversation truth, and persisting them invites divergence after another tab or a trigger changes the thread.

The cost is visible in two places. A typed draft exists only in the mounted view, so switching conversations or refreshing loses it. Only the handoff from a draft that uploaded a file is kept, and its entry is never removed, so remounting that conversation replays the original text and attachments (`page.tsx:407-417`, `:1537`; `chat-page.reducer.ts:146`; I confirmed the entry survives a later `conversationStarted` in the reducer). That is a reasonable trade for a product whose unit of value is the transcript, and a poor one for a product whose users write long prompts.

**Recommendation:** keep the short list of persisted client state, and add one item only with a reason: the per-conversation draft. Everything else should be rebuilt.

## How much of this is proven

| Claim | Status at this revision | Evidence |
| --- | --- | --- |
| History and live polls merge without duplicates or reordering | Tested and observed | `activity-merge.test.mjs` (4 tests); 35-test run below |
| A failed send restores text and attachments | Tested and observed | `chat-view.reducer.test.mjs:36` |
| A stopped chat turn carries a named cause | Documented in code, not tested | `terminalreason.go:64-104`; no chat-level assertion found |
| Side answers cannot execute tools or mutate main context | Tested | `sidequestion_test.go:127-164`; real-model record |
| Side Q&A survives restart as `interrupted` | Tested | `server/side_questions_test.go:355-414` |
| Side panel behavior on desktop and mobile | Recorded browser run, not rerun by me | `sidequestion/VALIDATION.md`, 2026-09-10 |
| Draft and panel state are not restored | Code fact, not a test | No storage key; component state only |

I ran the frontend checks with the repo's own loader:

```sh
cd ARTEX/web
node --import ./scripts/register-alias.mjs --test \
  "src/app/(main)/chat/_state/chat-page.reducer.test.mjs" \
  "src/app/(main)/chat/_state/chat-view.reducer.test.mjs" \
  src/lib/reducers/reducers.test.mjs src/lib/reducers/draft.test.mjs \
  src/components/scroll-to-bottom-button.test.mjs src/lib/activity-merge.test.mjs
```

All 35 passed. This proves the reducers and scroll math at this revision, not the rendered UI. The Go suite needs PostgreSQL and model credentials, so the side-question claims above rest on the tests and records I read, not on a run I performed.

## The uncertainty worth one experiment: a killed turn looks finished

**A turn interrupted by a hard process restart may leave a truncated answer with no marker.** The running flag lives only in `s.chatBusy` (`server/conversations.go:68`, `:330`), so after a restart the conversation reads as idle. The terminal row that names an interruption is written when the run returns through `captureRun` (`agent/capture.go:200-215`). A graceful shutdown cancels runs with `AbortShutdown` (`agent/cancelcause.go:72-74`) and waits for them to finish (`server/server.go:452-478`), so it should still produce that row within the drain window. A `SIGKILL`, an OOM kill or a crash produces nothing. I found no startup sweep for conversations comparable to the one side questions run, which marks leftover `running` rows `interrupted` (`db/side_questions.go:265`; `sidequestion/README.md`; `server/side_questions_test.go:395`).

If that holds, a user returning after a crash sees half an answer, no terminal state, and an enabled composer. Nothing distinguishes it from a short answer. That breaks the promise this brief is built on, and it is the one place where ARTEX's "the server is the record" rule has a hole: the server never recorded the ending.

| Step | Action | What to record |
| --- | --- | --- |
| 1 | Start a turn against a slow fixture model that streams a long answer | The turn's conversation ID and first activity seq |
| 2 | Once roughly half the text is persisted, `SIGKILL` the backend | Time of kill; last persisted seq |
| 3 | Restart and reopen the conversation | Whether the last activity is `result`; the API's `running` value; what the transcript shows; whether Send is enabled |
| 4 | Repeat with `SIGTERM` | Whether a terminal row with `AbortShutdown` appears |
| 5 | Query the rows directly | `SELECT kind, seq FROM conversation_activities WHERE conversation_id=$1 ORDER BY seq DESC LIMIT 1` |

Compare the terminal row and the visible status for the same turn in each run. A missing row only after `SIGKILL` would support the abrupt-exit hypothesis. If both rows exist, check that each actually marks the incomplete turn and that the reader can see the reason. A row alone cannot establish how the UI presents it.

That experiment decides whether SmartEx needs a persisted turn status, an `interrupted` sweep, or nothing. It is cheaper than designing around the wrong answer.

## References

- `ARTEX/sidequestion/README.md`: boundaries, persistence, HTTP contract, recovery.
- `ARTEX/sidequestion/VALIDATION.md`: engineering checks, browser checks, real-model runs, 2026-09-10.
- `ARTEX/sidequestion/CONTEXT_BUDGET.md`: replay, summarization, overflow recovery.
- `ARTEX/web/src/app/(main)/chat/page.tsx`: chat page, composer, send, stop, restore, side panel wiring.
- `ARTEX/web/src/app/(main)/chat/_state/chat-view.reducer.ts` and `chat-page.reducer.ts`: transcript, composer, list and selection state.
- `ARTEX/web/src/hooks/use-side-questions.ts` and `web/src/components/side-question-workspace.tsx`: side-question client state and panel.
- `ARTEX/web/src/components/scroll-to-bottom-button.tsx`: sticky scroll and prepend preservation.
- `ARTEX/web/src/lib/activity-merge.ts`: sequence-keyed merge.
- `ARTEX/server/side_questions.go`, `server/conversations.go`, `db/schema.sql`, `agent/terminalreason.go`, `agent/capture.go`: server contract and the stop/terminal path.
