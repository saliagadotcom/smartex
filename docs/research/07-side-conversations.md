# Side questions: separate Q&A, not a branch

**Keep `/btw` as a separate, server-owned Q&A thread and do not branch the main conversation.** A side answer is one answer call from an immutable snapshot of the main agent's context (preceded by bounded summary work when the context needs it), with no tools and no write to the main transcript; the panel shows the model, the snapshot time and the five lifecycle states. The separation is what makes the feature safe and cheap, and it is already the right shape. What is wrong is the provenance the reader gets: two exchanges captured at 2:05 PM on different days render the identical line `Context 2:05:00 PM`, the date lives only in a `title` attribute, the answer time is never shown, and a completed answer's token usage is stored by the server but absent from the panel.

Scope is the standalone regular chat at ARTEX `521e0121694664128d6d6bde0832a51fe9b12a84`: the `/btw` command, the side panel, its hook and API module, and the side-question contract it relies on. Navigation is R15, the main composer is R16, the main transcript is R17 and side questions are R18. Task chat, triggers, approvals and every offensive workflow are excluded; the repository's mock conversations were opened read-only as hosts for the panel, and no task, trigger, tool or offensive path was run. No application change is proposed here.

The browser evidence is 85 checks in Chrome 159 against a private copy of `web/` at that revision, at 1280 × 800, 1440 × 900, 1600 × 900 and 390 × 844, with `NEXT_PUBLIC_MOCK=1` and a synthetic side-question API and SSE stream. The panel, hook, API module and components were the revision's own files; only the demo mock handler was extended (a side-question proxy and a running flag) and two additive fixture routes were added. No ARTEX backend, database, `.env`, live model or shared service was used, and the copy was deleted afterwards. That proves the component's behavior given those responses, not the deployed product.

**Recommendation: keep separate Q&A, fix its provenance, and defer branching.** Branching turns one answer into a second transcript that must be reconciled with the first, and it makes the snapshot a conversation start rather than a citation. The side panel already answers the user's question without touching the main thread, survives closing and refresh because the server owns the request, and names every ending. Spend the next increment on making the citation legible and the states honest, not on a fork.

## How to read the evidence

**Observed** means I ran it in the browser harness today and report what rendered. **Reference** is what the source says at this revision. **Backend claim** is a Go test, README statement or validation record I read but did not execute; the Go suite needs PostgreSQL and model credentials, and this brief excludes both. **Inferred** is reasoning from code or from the observed DOM, not a measurement. **Judgment** is SmartEx's choice, not ARTEX behavior. Decisions use four words: **keep**, **change**, **add**, **defer**.

| Claim | Status | Evidence |
| --- | --- | --- |
| The panel renders the real component, hook and API module | Observed | Private copy of `web/`, mock mode, synthetic fixture |
| Main transcript unchanged while a side answer runs | Observed | Text before and after equal in the running and follow-up cases |
| Closing the panel does not cancel the answer | Observed | Answer completed with the panel unmounted, then reopened |
| Stop keeps the partial and names the state | Observed | `Stopped` badge, partial text, input re-enabled |
| Two dates at the same local time are indistinguishable | Observed | Both rows `Context 2:05:00 PM`; titles `9/10/2026` and `9/11/2026` |
| No snapshot: Send disabled, Enter still posts | Observed | Button disabled; Enter produced the server refusal in an alert |
| One running request per parent, 4 per process, 120 s | Backend claim | `server/side_questions.go:383-396`, `:413` |
| Side answers cannot execute tools | Backend claim | `sidequestion/sidequestion_test.go:127-164`; `sidequestion/README.md:24-27` |
| A cancelled answer keeps its partial text and usage | Backend claim | `server/side_questions_test.go:277-282` |
| A restart marks running answers `interrupted` | Backend claim | `db/side_questions.go:263-266`; `sidequestion/README.md:38` |
| A late writer after clear is rejected | Backend claim | `db/side_questions_test.go:261`; `db/side_questions.go:200-213` |
| Screen-reader output, touch dates, Safari and Firefox | Unverified | Only Chrome, only DOM inspection |

## The separation is structural, and it is the right shape

**A side question never becomes a main turn.** The chat page intercepts `/btw` before the send path (`ARTEX/web/src/app/(main)/chat/page.tsx:733`) and hands the text to the side hook (`ARTEX/web/src/hooks/use-side-questions.ts:184-194`). The hook opens the panel, clears the main composer, and posts the question under the conversation's own resource (`use-side-questions.ts:153-182`; `ARTEX/web/src/lib/side-questions.ts:56-57`). The server answers from a deep-copied snapshot of structured messages, system prompt, tool definitions and generation parameters (`sidequestion/README.md:24-25`), saves that snapshot before starting (`server/side_questions.go:404-408`), and runs one provider call with an independent cancellation context (`:413`). It creates no agent session and writes nothing to the main activity stream (`sidequestion/README.md:24-27`).

The no-tools guarantee is behavioral, not a promise in the prompt. A test feeds the service a `run_shell` tool call and asserts one provider call, a refusal that names the missing capability, and an unmutated input (`sidequestion/sidequestion_test.go:127-164`). The system instruction says the same thing to the model (`sidequestion/request.go:33`).

| Behavior | Evidence | Status | Decision |
| --- | --- | --- | --- |
| `/btw question` submits; empty `/btw` opens history | `page.tsx:730-733`; `use-side-questions.ts:184-194` | Observed both | Keep |
| `/btwx` and `/BTW` are ordinary text | `side-questions.ts:62-64` | Observed both | Keep |
| The panel opens beside a running main turn | `page.tsx:233`, `:237-242`, `:860` | Observed: Live badge and Stop stayed | Keep |
| Main transcript does not change | No side write path | Observed text equality | Keep |
| One answer call (bounded summaries), no tools, no session | `sidequestion/README.md:24-27`; test `:127-164` | Backend claim | Keep |
| Snapshot is taken at submission | `server/side_questions.go:404-408` | Reference | Keep |
| A side answer is not a branch | No fork path | Reference | Keep; defer branching |

**Decision (judgment): keep the separation and make it the product promise.** "Ask without derailing" is the whole feature. The moment a side answer can enter the main transcript, the main thread has two authors and the snapshot stops being a citation. If users later want to keep an answer, offer an explicit action with its own provenance; do not merge silently.

## What the reader sees: a model id, a capture time and a state

**The panel answers "which context and which ending", not "what was in the context".** The header shows the agent label and either the model plus `Context updated <date time>` or the sentence `Ask anytime after the main agent's first run` (`ARTEX/web/src/components/side-question-workspace.tsx:113-124`). Each exchange shows the question, a status badge, the raw model id and `Context <time>`; the full timestamp is only in the `<time title>` (`:145-154`). When the server returns budget metadata, a line names how many earlier exchanges were replayed verbatim and whether earlier Q&A or the main context was summarized (`:155-161`). A failed exchange renders its error verbatim in a destructive alert (`:168-172`), and a running exchange with no text yet shows the preparation phase in a `role="status"` line (`:163-167`).

Observed on a 1280 × 800 desktop with five seeded exchanges:

| What the reader sees | Observed text | What it tells them |
| --- | --- | --- |
| Header model | `gpt-5.2` | The model id, not the profile name; `SideModel.name` exists but is unused |
| Header snapshot | `Context updated 9/11/2026, 2:05:00 PM` | When the latest snapshot was captured |
| Row metadata | `Completed` · `gpt-5.2` · `Context 2:05:00 PM` | The state, the model, and the snapshot time without a date |
| Row title attribute | `9/10/2026, 2:05:00 PM` | The date, reachable only by hover |
| Budget line | `Last 20 Q&A exchanges verbatim · earlier Q&A summarized · uses the main-context digest` | What the model replayed, when the server reports it |
| Failed row | `provider returned 502` in a red alert | The failure, verbatim |
| Footer | `Standalone Q&A · No tool execution` | The isolation rule, in small print |
| Empty state | `Ask a question anytime` / `Answered from the current agent's context while the main task keeps running.` | The promise, with task wording in regular chat |

The gaps are all provenance. The panel never shows the snapshot's messages, system prompt, tool list or which main turn it came from; the capture time is the only handle, and there is no link to a transcript row. The API sends `usage` for every exchange (`sidequestion/request.go:13-29`; `db/schema.sql:1409`) and the frontend type omits it (`ARTEX/web/src/lib/side-questions.ts:9-31`), so cost is invisible. The question's `created_at` is in the payload and never rendered (`:19`; component `:151-153`), so the reader cannot tell when the answer was produced, only when its context was captured.

**Decision (judgment): show the date on every exchange, and separate "context" from "asked".** One row should read `Context 9/10/2026, 2:05 PM · asked 2:07 PM` or the equivalent, with the full timestamp still in `title`. A reader comparing two answers must not need hover, and a touch user has no hover at all. Keep the model id if engineers need it, but show the profile name beside it; the panel is a citation, not a log line.

**Decision (judgment): show the usage the server already stores.** A security team will ask what a side answer cost. The data crosses the API and is dropped by the client type; rendering input, cached and output tokens beside the model is a display change, not a new request.

## Follow-ups replay a bounded history, and each submission takes the newest snapshot

**A follow-up is another independent call with the side conversation's own history, not a continuation of the main turn.** The server loads at most 20 successful exchanges in ascending order and bounds the replay by a token budget; older exchanges become a rolling summary (`sidequestion/CONTEXT_BUDGET.md`; `sidequestion/request.go:36`). The panel shows that scope only when `context.estimated_input_tokens` is present (`side-question-workspace.tsx:155-161`). The input accepts Enter to send and Shift+Enter for a newline, refuses to submit while composing, and caps at 4000 characters (`:186-201`; `:193`).

Observed:

| Case | Result |
| --- | --- |
| Follow-up after a completed answer | Appended sixth exchange, input cleared, earlier five kept, panel stayed at the bottom |
| 23 exchanges on the server | First page rendered 20 with `Load earlier side Q&A`; loading added Q1–Q3 in order and removed the control |
| 4000-character cap | `maxLength` was 4000 |
| Shift+Enter | Inserted a newline; no request |
| Enter while an answer is running | Nothing happened: the draft stayed, no toast, no second request |
| A failed request | `Failed` badge, verbatim error, question restored into the input |
| An interrupted request | `Interrupted` badge, reason shown, question restored |
| A cancelled request | `Stopped` badge, partial kept, input left empty |

**Decision (judgment): keep the bounded replay and one running request per parent; change the silent Enter.** The input stays enabled while an answer runs, and Enter looks like a send but is discarded (`use-side-questions.ts:155`; observed). Either disable the input with the reason or say "one side question at a time" beside it. The failed-versus-cancelled draft rule is right: a failure or interruption should not cost the user their question, and a deliberate Stop should not put it back.

## Stop is a command; closing is not

**Stop cancels one side request and keeps what it produced; closing the panel cancels nothing.** The Stop button replaces Send while `running` and posts to the cancel endpoint (`side-question-workspace.tsx:207-216`; `use-side-questions.ts:222-230`). The server cancels that request's context and writes `cancelled` with the partial answer and usage (`server/side_questions.go:511-526`; backend claim `server/side_questions_test.go:277-282`). Closing only sets `open` false (`use-side-questions.ts:30`); the request is server-owned, and the hook's SSE subscription is keyed by the running request, not by the panel (`:130-151`).

Observed with a synthetic stream:

| Action | What happened |
| --- | --- |
| Stop after a partial | Badge `Stopped`, partial text kept, input re-enabled, fixture recorded `cancelled` |
| Stop while the main chat ran | Main `Live` badge and Stop button stayed (the fixture kept the main conversation running); main composer still advertised `/btw` |
| Close at the partial, wait 6 s, reopen | Badge `Completed`, full answer present, same document (`window` marker survived) |
| Switch conversation mid-answer | Panel closed; new conversation had no side history; the old answer never appeared there |
| Switch back | The completed answer was restored from the server |
| Type an unsent side draft, switch away and back | Draft gone |

The switch result is a remount, not a guard: the chat view is keyed by conversation (`page.tsx:1533`) and `open` is component state (`use-side-questions.ts:30`). The epoch counter and the request-id merge still protect against late callbacks within a mounted panel (`use-side-questions.ts:19-25`, `:65`, `:135`, `:203`), but a conversation change unmounts the panel before those matter.

**Decision (judgment): keep the five states and the stop/close split; change the switch behavior.** A user who switches threads and comes back should find the panel and the draft where they left them. Hold `open` and `draft` in a map keyed by conversation id, and clear an entry only when the conversation is deleted. If the product prefers to close the panel on switch, say so with a visible reason; silently losing a typed question is the one outcome to avoid.

## Clear deletes the Q&A and keeps the snapshot

**Clear is a destructive action with a confirmation that names both halves.** The dialog says it deletes the side Q&A and stops any answer being generated, while the main session and context snapshot are kept (`side-question-workspace.tsx:237-252`). The hook bumps its epoch, deletes, empties the list and reconnects (`use-side-questions.ts:196-220`). The server increments the session's cleanup generation and deletes the request rows (`db/side_questions.go:200-213`); conditional updates then refuse a late writer from the old generation, and the SSE endpoint sends `cleared` when the row is gone (`server/side_questions.go:565-577`).

Observed:

| Check | Result |
| --- | --- |
| Confirmation text | Named the deleted Q&A and the kept snapshot |
| After confirming | Empty state, zero exchanges |
| Header | Still `Context updated 9/11/2026, 2:05:00 PM` |
| Send | Re-enabled with a new draft |
| Main transcript | Byte-identical before and after |
| Late writer | The fixture rejected it after 1.5 s; the panel stayed empty |

The last row is fixture evidence, not ARTEX evidence: the browser never received a late frame, because the synthetic server dropped it. The client-side guard is real (`use-side-questions.ts:200-203`, `:135`, `:148`) and the database guard is tested (`db/side_questions_test.go:261`), but I did not reproduce a late SSE frame in the browser. Treat "clear wins the race" as a backend claim plus a code-read, not as an observed browser outcome.

**Decision (judgment): keep clear, add a count and an export.** "Clear 23 exchanges?" is easier to consent to than "Clear history", and an export or copy action is the only way to keep an answer the user decides matters. Without one, clear is the only exit and it is permanent.

## Two snapshots at the same local time are indistinguishable

**This is the concrete failure the [earlier inventory](03-standalone-inventory-gaps.md) flagged, now proven in the rendered panel.** Two completed exchanges were seeded with `snapshot_at` values of `2026-09-10T18:05:00Z` and `2026-09-11T18:05:00Z` in America/New_York. Both rows rendered `Context 2:05:00 PM`; only the `title` attributes differed (`9/10/2026, 2:05:00 PM` and `9/11/2026, 2:05:00 PM`). On the 390 × 844 drawer the same two rows were still identical, and a touch user cannot hover to recover the date.

The asymmetry is sharp: the model is told the date of every historical side exchange (`sidequestion/request.go:73-79` prefixes it with `[Historical side Q&A, based on context at <RFC3339>]`), while the reader is not. The panel also shows the latest snapshot in the header and the exchange's own snapshot in the row, so two clocks are on screen with one date between them (`side-question-workspace.tsx:113-124`, `:151-153`). Observed with a header captured `9/12/2026, 5:00 AM` and a row `Context 2:05:00 PM`: the header was newer and nothing said so.

**Decision (judgment): change the row to a date-bearing provenance line, and mark a stale snapshot.** Show the date and time of the snapshot each answer used; when the header's latest snapshot is newer than the exchange's, say `context advanced since this answer` rather than leaving the reader to compare two clocks. Keep the full timestamp in `title` for machines and hover, but never make hover the only path to the date.

## Desktop and mobile are two surfaces over the same state

**Desktop is a resizable panel; mobile is a bottom drawer; both render the same `SidePanel`.** The workspace renders the side panel only when `open && enabled && !mobile` (`side-question-workspace.tsx:270-283`) and a drawer at `h-[85svh]` otherwise (`:284-292`). Mobile is `(min-width: 48rem)` negated (`ARTEX/web/src/hooks/use-mobile.ts:4`), so 390 px is a drawer and 1280 px is inline.

Observed measurements:

| Viewport | Workspace | Side panel | Main transcript | Note |
| --- | ---: | ---: | ---: | --- |
| 1280 × 800 | 654 px | 280 px (42.9%) | 373 px | The 280 px minimum wins over the 38% default |
| 1440 × 900 | 814 px | 309 px (38%) | 504 px | The default applies |
| 1600 × 900 | 974 px | 370 px (38%) | 603 px | The default applies |
| 390 × 844 | 390 px | Drawer 675 px tall | Behind the drawer | 80vh cap, not the requested 85svh |

The desktop panel's `defaultSize="38%"` and `minSize="280px"` (`side-question-workspace.tsx:278`) mean the percentage only holds once the chat workspace exceeds about 737 px. At 1280 with both the app sidebar and the conversation rail open, the workspace is 654 px, the panel takes its floor, and the main thread is 373 px wide — narrower than many phone layouts. The mobile drawer asks for `85svh` but the shared `DrawerContent` caps bottom drawers at `max-h-[80vh]` (`ARTEX/web/src/components/ui/drawer.tsx:59`), so the measured height was 675 px of 844. The drawer closed and reopened from its X, covered the width, and produced no horizontal overflow; the desktop panel had a vertical resize handle and no overflow.

**Decision (judgment): design the 1280 case, and stop claiming 85svh.** Either raise the panel minimum at the cost of the transcript, or collapse the conversation rail when the side panel opens; 373 px of answer column is too little for a security answer. On mobile, make the drawer's actual cap the stated one. Keep the drawer/X pattern and the same state on both surfaces; it worked.

## Failure modes the reader can hit

| Symptom | Trigger | Evidence | Status | Decision |
| --- | --- | --- | --- | --- |
| Send is disabled, Enter still posts | No snapshot | Observed: button disabled, Enter showed `no context snapshot yet; run the main Agent first` | Observed | Change: disable Enter or explain before submit |
| Two answers look identical | Same local time, different dates | Observed: both `Context 2:05:00 PM` | Observed | Change: date in the row |
| The answer's own time is unknown | Any exchange | `created_at` sent, never rendered (`side-questions.ts:19`) | Reference | Change: show asked time |
| Cost is invisible | Any completed answer | `usage` sent, type omits it (`request.go:13-29`; `side-questions.ts:9-31`) | Reference | Add: usage line |
| Typing during an answer does nothing | Enter while `running` | Observed: draft kept, no request, no message | Observed | Change: disable with a reason or queue |
| Panel and draft vanish on switch | Switch conversation | Observed: remount, draft lost | Observed | Change: remember per conversation |
| Answer column collapses | 1280 with both rails | Observed: 373 px main | Observed | Change: collapse a rail or raise the min |
| Drawer is shorter than intended | Mobile | Observed: 675 px, 80vh cap | Observed | Change: reconcile the class and the cap |
| Demo cannot show the feature | Mock mode | `ARTEX/web/src/lib/mock/handler.ts:2655-2657` returns no snapshot and throws on POST | Reference | Add: a demo fixture, or label the demo |
| Empty state talks about a task | Regular chat | Observed: `while the main task keeps running` | Observed | Change: conversation wording |
| Snapshot contents are unknowable | Any snapshot | Header has model and time only (`side-question-workspace.tsx:113-124`) | Reference | Add: a short provenance summary |
| A late frame could resurrect cleared rows | Clear race | Client epoch and server generation exist; not reproduced in browser | Backend claim + inferred | Keep the guards; test the race |

## Keep, change, add, defer

| Decision | What | Why |
| --- | --- | --- |
| Keep | Separate provider call from an immutable snapshot, no tools, no session, no main-transcript write | The safety and cost story; tested at the service boundary |
| Keep | The five states `running`, `completed`, `failed`, `cancelled`, `interrupted` and their badges | One vocabulary for the server, the hook and the reader |
| Keep | Server-owned request: closing and refreshing do not cancel | Observed completion while closed; the reopen restored it |
| Keep | Stop as a command that keeps the partial | Observed; backend keeps usage too |
| Keep | Clear keeps the snapshot, deletes the Q&A, confirms both | Observed |
| Keep | 20 replayed exchanges plus a rolling summary; 20 per history page | Bounded context and bounded first paint |
| Keep | One running request per parent; 4000-character limit; Enter/Shift+Enter | Simple rules the UI can state |
| Keep | Desktop panel with a resize handle and mobile drawer over the same state | Observed on both surfaces |
| Change | Date-bearing provenance per exchange, and asked time | The two-date failure is user-visible |
| Change | Make the no-snapshot path consistent (button and Enter agree) | A disabled control that still submits is a trap |
| Change | Keep the panel open and the draft per conversation, or close with a reason | Observed loss on switch |
| Change | Show usage and a short snapshot provenance | The data exists; the citation does not |
| Change | Reconcile the mobile height; design the 1280 width | Measured mismatch and a 373 px answer column |
| Change | Reword the empty state for regular chat | It says "main task" |
| Add | A visible "context advanced since this answer" marker | Two clocks are on screen |
| Add | An export or copy action, and a count in the clear dialog | Clear is otherwise the only exit |
| Add | A demo fixture for mock mode, or a clear "not in the demo" state | The shipped demo cannot show `/btw` |
| Defer | Branching the main thread at the snapshot | A second transcript and a second author; the panel already answers the need |
| Defer | Parallel side questions, tools in side answers, side Q&A in the main transcript | Each changes the isolation contract |

## User-visible acceptance cases

Each case is written as a SmartEx acceptance test. The harness ran the current build against the same fixtures; the failures it found are the changes above, not a claim that every case already passes.

1. **Ask while the main turn runs.** Type `/btw What did the last tool return?` while the main chat shows Live. The panel opens beside it, the main Stop and Live badge stay, the side answer streams, and the main transcript text is unchanged.
2. **Empty `/btw`.** Type `/btw` and press Enter. The history opens, the main composer clears, and no request is sent.
3. **Command edges.** `/btwx` and `/BTW` are ordinary text: no panel, no side request.
4. **No snapshot.** Open a conversation whose agent has not run. The header says `Ask anytime after the main agent's first run`; Send is disabled; pressing Enter surfaces the same reason and creates no exchange.
5. **Stop.** Ask, wait for a partial, press Stop. The partial stays, the badge reads `Stopped`, the input accepts the next question, and the main run is untouched.
6. **Close and reopen.** Ask, close at the partial, wait for completion, reopen. The answer is complete and the page was not reloaded.
7. **Refresh.** Reload with an empty `/btw`. The history returns; a running answer reattaches from a cumulative snapshot (backend claim).
8. **Clear.** Confirm the dialog. The exchanges disappear, the snapshot header stays, Send works, and the main transcript is byte-identical.
9. **Two dates.** Two exchanges captured at the same local time on consecutive days are distinguishable without hover, on desktop and on the mobile drawer.
10. **Follow-ups and paging.** A follow-up appends after the previous answer, clears the input and keeps the order; 23 exchanges page 20 at a time and `Load earlier` prepends the rest.
11. **Failures.** A failed request shows `Failed` and its reason and restores the question; an interrupted one shows `Interrupted` and restores it; a cancelled one shows `Stopped` and does not.
12. **Composer rules.** The side input stops at 4000 characters, Enter sends, Shift+Enter inserts a newline, and Enter during an answer does nothing visible (or explains why).
13. **Switch.** Switching conversations and returning preserves the panel and the draft, or states why it closed; the other conversation never shows this one's answer.
14. **Mobile.** The drawer opens and closes from its X, the history and input are usable, there is no horizontal overflow, and the date is reachable without hover.

## Effect-only design implications

These assume the Effect-only option in [the Effect brief](08-effect-ecosystem.md), pinned to `effect@4.2.1`. Rivet is out of scope.

### Schema

Model the exchange as a closed union, not a string. `SideQuestionStatus = Literal("running","completed","failed","cancelled","interrupted")`; `SideQuestion` carries `id`, `ordinal`, `clientRequestId`, `question`, `answer`, `status`, `error: Option`, `model`, `snapshotAt`, `createdAt`, `sequence`, `usage`, and `context: Option<ContextInfo>`. `SnapshotMeta` carries `capturedAt`, `model`, `available`, `reason: Option`. The question is a refinement of 1–4000 characters, and the client request id is a UUID-shaped string, so the form, the hook and the server share one rule (`server/side_questions.go:352`).

Decode at the boundary and normalize the collection. ARTEX's API module already turns a missing `items` into `[]` with a comment explaining that a non-array reaches a `setState` updater and takes the page to the error boundary (`side-questions.ts:44-55`). In Effect, `Schema.decodeUnknown(SideHistory)` plus a defaulted array does the same job and makes the failure a typed decode error rather than a render crash. Decode every SSE `data` frame as `SideQuestion`; a bad frame becomes a logged decode failure, not a page error (`use-side-questions.ts:136-144` currently parses unvalidated JSON).

### SQL

Keep the two tables and the session key. The parent is the conversation id; the session row holds the latest snapshot, run number and cleanup generation, and the request rows hold question, cumulative answer, status, model, snapshot time, usage, sequence and ordinal (`db/schema.sql:1377-1413`). The partial unique index on `(session_key) WHERE status='running'` is the one-running rule (`:1412`); the `(session_key, ordinal DESC)` index is the history page (`:1413`). Keep `usage` (`:1409`); it is already the column the UI should read.

Three writes carry the contract. `SaveSideSnapshot` before `StartSideRequest` makes the submitted context the one recorded (`server/side_questions.go:404-411`). A conditional update guarded by `status='running'`, the expected `sequence` and the session generation is what makes late frames harmless (`db/side_questions.go:192`, `:219`, `:253`). `ClearSideHistory` increments the generation and deletes the rows in one transaction (`:200-213`). On start, mark leftover `running` rows `interrupted` and keep the partial and usage (`:263-266`). Do not rebuild context from UI activity records; a session without a snapshot must ask the main agent to run (`sidequestion/README.md:38`).

### Reactive state

One atom per conversation: `Atom.family(conversationId)`, value `{ snapshot: Option<SnapshotMeta>, items: Chunk<SideQuestion>, running: Option<SideQuestion> }`. The running exchange is derived, not stored separately. Merge by `(id, sequence)` and sort by `ordinal`, which is the rule the hook already implements (`use-side-questions.ts:19-25`). A stream re-subscription starts with a cumulative snapshot, so the merge is idempotent and a reconnect cannot duplicate or rewind text (`server/side_questions.go:565-577`; backend claim `server/side_questions_test.go:253-275`).

Keep four things out of the atom: the panel's open flag, the draft, the clear confirmation and the scroll position. They are view state; if the product wants them to survive a conversation switch, hold them in a separate per-conversation map and clear an entry when the conversation is deleted. Model clear as an epoch bump plus a server confirmation: the epoch invalidates in-flight callbacks before the delete returns, and a failed delete leaves the old list and the draft intact (`use-side-questions.ts:196-220`). Model Stop as a command, not an interruption of the subscription: closing a consumer must not cancel the request, and the server's `cancelled` state is the only truth (`server/side_questions.go:511-526`).

With Effect, the subscription is `Stream` + `Effect.acquireRelease` keyed by the running id, the epoch is a `Ref`, and the atom is fed by a `SubscriptionRef`; a 409 or 429 is a typed failure rendered in the panel's alert, and a decode failure is logged rather than thrown. The 120-second timeout belongs on the server (`server/side_questions.go:413`); the client should not duplicate it.

## The one decision, and the smallest check

**Decide whether a follow-up answers from the newest snapshot or from the snapshot the side conversation started with.** ARTEX takes the newest: the server saves the current snapshot before every side submission (`server/side_questions.go:404-411`), each exchange stores its own `snapshot_at` (`sidequestion/request.go:23`), the header shows the latest capture and the row shows the one that answer used (`side-question-workspace.tsx:113-124`, `:151-153`). The observed two-clock state, a header at `9/12/2026, 5:00 AM` over a row at `Context 2:05:00 PM`, is what that rule looks like when the main thread moves between questions.

**Recommendation: keep the newest snapshot per submission, and label the change.** A security question should use the evidence the main agent has now, not evidence it had an hour ago. The cost is that one side conversation can mix two moments, so every answer must carry the date it used and a marker when the header's snapshot is newer. A pinned snapshot would make the conversation internally consistent but would answer today's question with yesterday's tools, which is worse for this product.

The smallest check is a scripted provider, no live model and no UI. Ask Q1 and record its `snapshot_at`; advance the main conversation with one new tool result; ask Q2 and record the provider input and Q2's `snapshot_at`. Pass if Q2's input contains the new tool result and its snapshot time is newer than Q1's; fail if Q2 reuses Q1's snapshot. Then render the two rows: if a reader cannot tell which moment each answer used, the display is the defect, not the mechanism. That costs one fixture and two requests and settles both the server rule and the provenance requirement.

## What remains unverified

- **The Go suite.** Every backend claim above is read, not run: the one-running and 4-per-process limits, the 120-second timeout, the 20-per-page cursor, idempotency, the restart sweep, the clear generation and the late-writer test. They need PostgreSQL and model credentials, both excluded here.
- **A real provider.** No live model was called. Streaming cadence, real usage reporting, context-overflow recovery and summary quality are unmeasured; the fixture emitted whole cumulative objects.
- **The real API's error shapes.** The harness reproduced `no context snapshot yet`, a 409 and a provider error. It did not exercise a 429, an auth failure, a deleted profile, or a non-array `items` response.
- **Screen readers.** The panel has `aria-label`s, `role="status"` for the preparation phase and `<time datetime>` values, but no announcement was listened to. The row's status badge is a `span` with text, not a live region.
- **Touch and other browsers.** The 390 × 844 drawer was Chrome emulation, not a phone. The date's `title` is not reachable by touch in this build; long-press behavior was not tested. Safari and Firefox were not run.
- **The switch rule.** The panel closed because the chat view remounted; whether that is the intended product rule is a decision, not a measurement. The draft-loss consequence is observed.
- **A late SSE frame after clear.** The fixture dropped it server-side; the client epoch guard was read, not raced.

## References

- `ARTEX/web/src/app/(main)/chat/page.tsx`: `/btw` interception (`:733`); side hook parent (`:514`); workspace and header button (`:766`, `:781`); composer exception while running (`:233`, `:237-242`); running placeholder (`:860`); keyed chat view (`:1533`).
- `ARTEX/web/src/hooks/use-side-questions.ts`: merge by id and sequence (`:19-25`); open state (`:30`); running (`:45`); draft restore (`:48-57`); load and epoch (`:59-79`); parent reset (`:81-120`); poll while open (`:122-127`); SSE (`:130-151`); ask (`:153-182`); command (`:184-194`); clear (`:196-220`); stop (`:222-230`).
- `ARTEX/web/src/lib/side-questions.ts`: status union (`:15`); history normalization (`:44-55`); ask/clear/cancel (`:56-59`); `/btw` matcher (`:62-64`).
- `ARTEX/web/src/components/side-question-workspace.tsx`: header button (`:42-50`); status labels (`:79-85`); panel label (`:87`); clear and close (`:95-111`); snapshot header (`:113-124`); load earlier (`:128-132`); empty state (`:134-143`); exchange row (`:145-174`); context line (`:155-161`); phase status (`:163-167`); error (`:168-172`); footer alert (`:181-185`); composer (`:186-230`); clear dialog (`:237-252`); desktop and drawer (`:270-292`).
- `ARTEX/web/src/components/ui/drawer.tsx`: bottom drawer cap (`:59`). `ARTEX/web/src/hooks/use-mobile.ts`: 48rem breakpoint (`:4`).
- `ARTEX/web/src/lib/mock/handler.ts`: mock mode has no side-question session (`:2655-2657`).
- `ARTEX/sidequestion/README.md`: snapshot, isolation and limits (`:5`, `:24-27`); restart and clear (`:38`, `:40`).
- `ARTEX/sidequestion/request.go`: exchange shape (`:13-29`); instruction (`:33`); replay cap (`:36`); historical date prefix (`:73-79`).
- `ARTEX/sidequestion/CONTEXT_BUDGET.md`: 20 verbatim exchanges, rolling summary and overflow rules.
- `ARTEX/sidequestion/VALIDATION.md`: browser record at desktop and 390 × 844 (`:55-62`); real-model isolation record.
- `ARTEX/server/side_questions.go`: history page (`:321-322`); question limit (`:352`); idempotency (`:362-373`); no snapshot (`:374`); busy and global limits (`:383-396`); snapshot save and start (`:404-411`); timeout (`:413`); cancel (`:511-526`); SSE (`:541-580`).
- `ARTEX/db/schema.sql`: side tables, status constraint and usage (`:1377-1413`); running index (`:1412`).
- `ARTEX/db/side_questions.go`: clear generation (`:200-213`); conditional updates (`:192`, `:219`, `:253`); restart sweep (`:263-266`).
- `ARTEX/server/side_questions_test.go`: busy isolation, clear and reconnect (`:227-305`); partial and usage after cancel (`:277-282`). `ARTEX/db/side_questions_test.go`: late writers (`:261`). `ARTEX/sidequestion/sidequestion_test.go`: no tools and no mutation (`:127-164`).
- Harness, built today and deleted afterwards: a private copy of `web/` with `NEXT_PUBLIC_MOCK=1`, `NEXT_PUBLIC_SSE_BASE=` empty, the demo mock handler's side-question branch replaced by a proxy to a synthetic in-memory fixture, and two additive fixture routes (`/btw-fixture/*` and `/api/side-questions/[requestID]/events`). The panel, hook, API module and components were unmodified. 85 checks across four runs, 0 failures, no console errors or exceptions.
