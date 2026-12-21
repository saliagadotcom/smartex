# Reading a standalone chat answer

**Decision: an answer is a record with a body state, and the transcript must never present a summary as the answer.** SmartEx should show loading, excerpt, partial, unavailable and complete as distinct states, source copy and print from the stored body, and render print as its own document. At ARTEX `521e0121` the opposite happens: when the body request fails, the 166-character summary stays on screen with no error, no retry and no marker, and printing the chat page produces one blank PDF page. Those two failures are why this surface needs a spec instead of a port.

This brief covers the reading surface of the standalone regular chat: the thread, one answer, its body states, older-page scroll, progressive updates, keyboard and assistive cues, copy and print. Navigation (rail, search, landmarks) belongs to R15, the composer to R16, and side questions to R18. The clone is `521e0121694664128d6d6bde0832a51fe9b12a84` (`ARTEX/`); paths below are relative to `ARTEX/web`.

## How the evidence was produced

**I ran the real chat page in a real browser against mock data, in an isolated copy.** The copy lives outside the repository, uses the clone's own `chat/page.tsx`, `Transcript`, `Markdown`, `ScrollArea` and `globals.css`, and runs with `NEXT_PUBLIC_MOCK=1`. The ARTEX backend, its `.env`, its offensive-security demo conversations (which stayed in the rail and were never opened) and any live model were not used. I added six benign fixture conversations to the copy only: a long answer, a 202-message paged thread, an empty conversation, a history request that fails, a running answer that polls in fragments, and a slow history. The long answer's summary is 166 characters; its body renders to 1,548 characters of text ending in the unique string `R06-END-9F3A`. The browser is Chrome 159 driven by Playwright, at 1280 × 860.

Evidence is labelled by what it proves:

| Label | What it means here |
| --- | --- |
| Source | I read this code at the revision. |
| DOM | The rendered document's text, attributes, roles and computed styles. |
| Browser | A live Chrome page: rendering, scrolling, selection, the real clipboard, and the accessibility tree Chromium exposes. |
| Print | Chromium's print pipeline producing a PDF from that page, through Playwright `page.pdf()` and independently through `--headless --print-to-pdf`. It applies `@media print`; it is not an OS print dialog or a physical printer. |
| Assistive | The accessibility tree from CDP. It is not a screen-reader announcement; no VoiceOver or NVDA session was run. |

I also ran the clone's own Markdown and scroll suites: 14 Markdown tests and 8 scroll tests passed. No test covers a failed history load; `rg "latestHistoryFailed" src --include=*.mjs` finds nothing.

## The states a reader can be in

The table separates the states this surface must distinguish. The ARTEX column is current behavior at `521e0121`, not a proposal.

| State | What the reader sees at `521e0121` | Evidence | SmartEx rule |
| --- | --- | --- | --- |
| History loading | The same line as an empty conversation: `Start a conversation with "Main agent"` | Browser: slow-history fixture, first paint; `chat/page.tsx:827-831` | A loading state for the thread, not the empty copy |
| Empty conversation | The same line, composer enabled | Browser: empty fixture | An empty state that names the next step, owned by R16 |
| Failed history | The same line, no error and no retry | Browser: failing-history fixture; `chat-view.reducer.ts:81-83` | A distinct failure with a retry; never look new |
| Body loading | The summary is shown as content, with no label and no spinner | Browser: 3 s body delay; `transcript.tsx:689-705` | A labelled loading state that reserves the answer's place |
| Body failed | The summary stays, with no error, retry or marker; scrolling does not retry | Browser: detail request rejects; `transcript.tsx:699-701` | An unavailable state with retry; never the summary |
| Empty body | The summary stays; `d \|\| step.summary` treats `""` as missing | Browser: empty-detail mode; `transcript.tsx:697` | Same unavailable state as a failed request |
| Summary versus full answer | 166 characters versus 1,548; only the body contains the ending | Browser: same fixture, two modes | An excerpt is labelled as an excerpt; the body is the reading copy |
| Progressive update | One new answer block per polled row, plus three bouncing dots | Browser: running fixture; `transcript.tsx:820-829` | One growing answer with a polite status line |
| Older page | Works: the reader's row stays put and details load only near the viewport | Browser: 202-row fixture; `chat/page.tsx:638-657` | Keep the paging and the scroll preservation |
| Copy | No action; selecting and copying yields the summary when the body failed | Browser: clipboard reads 166 and 1,570 characters | A copy action sourced from the record |
| Print | One blank page | Print: 1 page, 0 characters, two independent paths; `globals.css:246-283` | A print document built from the record |
| Keyboard and assistive | Headings are `div`s, the answer has no tab stop, and the stream has no live region | Browser and Assistive: DOM and AX tree | Real headings, a named copy control, a polite status |

## Current behavior

### One answer has two bodies, and failure is silent

**The transcript shows the server's summary until the body arrives, and keeps the summary if the body never arrives.** `AnswerBlock` observes the scroll viewport with a 400 px margin, latches once seen, then calls `getDetail(seq)`; on success it renders the body, on failure it calls `setFull(step.summary)` (`transcript.tsx:56-76`, `:689-705`). The chat passes a conversation-scoped fetcher at `chat/page.tsx:539`, which calls `GET /conversations/{id}/messages/{seq}` (`lib/api.ts:1488-1489`).

With the fixture's detail request rejecting, the answer block contained exactly 166 characters, the summary, and not `R06-END-9F3A`. It contained no `aria-live`, no `role="alert"`, no button and no tab stop. The page logged exactly one detail request. Scrolling away and back did not produce a second request; switching to another conversation and back did, because that remounts the view; the request count went 1, then 1 after scrolling, then 2 after the switch. A reader therefore has no way to know the answer is incomplete, and no way to retry it without leaving the conversation.

The same block rendered the successful body as 1,548 characters, including the ending, one table, one code block and five list items. The summary and a genuinely short answer share one presentation; nothing in the markup tells them apart.

An empty response is treated the same way: `d || step.summary` turns `""` into the summary. The browser check with an empty body produced the same 166 characters as the rejected request.

### Loading, empty and failed history are one line

**The thread chooses its copy from `messages.length === 0 && !running`, so it cannot tell a new conversation from a conversation whose history has not arrived or has failed.** The condition is at `chat/page.tsx:827-831`; the reducer marks `historyLoaded: true` on failure and keeps no error (`chat-view.reducer.ts:81-83`).

The browser produced the identical line `Start a conversation with "Main agent"` in three cases: an empty conversation, a history request that rejects, and a conversation whose history was delayed by 2.5 s (captured before the delay elapsed). In the failed case there was no toast, no error text, no retry, and no console error. The composer stayed enabled, so a reader could send into a thread whose earlier messages never loaded. The composer's state is R16's decision; the reading surface still has to say that history failed.

While a body is loading, the summary is already readable. In the 3 s-delay run, the answer showed the 166-character summary with no `Loading` text, and the detail log was still empty at that instant, so the request had not even started when the summary became visible. The full body then replaced it in place. A reader can start reading a sentence that is later replaced, and content below it moves.

### A long thread fetches only what approaches the viewport

**Lazy fetching works, and it is per row.** The 202-message fixture loaded its latest 200 activities, rendered 100 answer blocks, and issued 7 detail requests, for the answer rows near the viewport (sequence numbers 190 through 202). Scrolling to the top loaded the remaining 3 activities, kept the reader's row at 118 px from the top, grew the scroll height from 15,124 to 15,424 px, and issued 8 more detail requests for the newly visible rows. There were no duplicates. This matches the reducer and scroll tests (`chat-view.reducer.test.mjs:26`, `scroll-to-bottom-button.test.mjs`).

The cost is the one the summary fallback hides: copy and print of a thread the reader has not scrolled through only have the rows that were fetched. At this revision there is no action that fetches the rest.

### Progressive updates arrive as separate answers

**A running chat appends polled activities, and each `text` or `result` row becomes its own answer block.** In the running fixture, four polled fragments plus a final `result` produced five separate muted blocks. The only progress cue is a `div` containing three `animate-bounce` dots and the text `Live streaming…` (`transcript.tsx:820-829`); it has no role and no live region.

The DOM's live regions were the approvals banner (`role="alert"`), two empty status icons, and Next's empty polite announcer; the AX tree exposed the approvals alert and the rail's `status` reading `1 conversations running`. None belonged to the answer. With `prefers-reduced-motion: reduce` matching, all three dots still reported `animationName: "bounce"`.

The fixture models the poll path, one text row per second. It does not prove how ARTEX's server splits a real provider stream into stored rows. The presentation fact is what matters: a fragment that arrives as a new activity is a new block, not an update to the previous one.

### Copy reads the DOM, and there is no copy action

**The chat has no copy control at this revision.** `CopyButton` is used in findings, reports and LLM records, not in `Transcript` or the chat page (`rg "CopyButton" src`). A reader can select text and copy it.

In Chrome, selecting the answer block and pressing Cmd+C put 1,570 characters on the real clipboard when the body loaded, including `R06-END-9F3A`, and 166 characters when the body failed. So copy fidelity is exactly the body state: complete when fetched, the summary when not. A copy that starts from the DOM can also miss answers that were never scrolled into view.

### Print hides the app

**Chromium's print pipeline produced one page with zero text from the chat page.** The stylesheet hides every `body` child that is not `[data-print-root]` (`globals.css:260-262`) and no source file creates that attribute; `rg "data-print-root" src` finds only `globals.css`. In print media, all 15 `body` children computed `display: none`, `document.body.innerText.length` was 0, and the answer's client rectangles were empty. Playwright `page.pdf()` and an independent `chrome --headless --print-to-pdf` both returned 1 page with no extractable characters. The failed-body state printed the same blank page.

Removing only the blanket rule is not enough. With `body > * { display: block !important }` injected for print, the PDF grew to two pages and contained the rail plus only the slice of the answer visible inside the scroll viewport: the `Release checklist` heading, the table's end and `R06-END-9F3A` were all missing. The scroll container clips, and `html, body { overflow: hidden }` in print (`globals.css:252-258`) keeps it clipped. That is a control, not shipped behavior, and it shows that print needs its own layout rather than a rule deletion.

### The transcript is visually structured but not semantically

**Answer Markdown gets styled `div`s for headings, because `Markdown` defaults `semanticHeadings` to false and the transcript does not pass it.** `markdown.tsx:118-124` maps `h1` through `h4` to `div`s; `markdown.tsx:126-131` chooses the semantic map only when asked. In the successful run, the answer contained no `h1` to `h6`; `Release checklist` was a styled `div`. Chromium's AX tree exposed it as `StaticText`, and the only heading in the tree was `Command Palette` from a mounted dialog.

The answer container is not focusable, and the fixture answer contains no links, so the block had zero tab stops. A real answer's only tab stops would be its links. There is no skip link in the chat surface (`rg "Skip to"` finds nothing), and no per-answer control to reach.

## Keep, change, add, defer

| Decision | What | Why |
| --- | --- | --- |
| Keep | The server-first turn record and the stored activity rows | The body state must come from the record, not from what the browser happened to fetch |
| Keep | Latest page first, older pages on scroll, prepend preservation | The browser run and the scroll tests show it holds position and avoids duplicates |
| Keep | Lazy body loading as an optimization for long threads | 7 requests for 100 rendered answers is the right default for opening a long thread |
| Keep | GFM Markdown, styled tables and lists, verbatim error text, same-origin images | These are sound presentation rules already covered by 14 passing Markdown tests |
| Change | Silent summary fallback | A summary is an excerpt; the body is the answer. Failed and empty bodies need their own state and retry |
| Change | One line for loading, empty and failed history | A reader must know whether the thread is new, arriving or broken |
| Change | Progress dots with no semantics | One growing answer plus a polite status line; reduced motion must stop the decoration |
| Change | Headings as `div`s | A chat answer is the document the reader came for; real `h1` to `h4` give screen-reader navigation |
| Change | Print from the app shell | The shell hides itself in print and the scroll container clips; print needs a document layout |
| Change | Copy from the rendered selection | Copy must read the record so it includes text outside the viewport and refuses cleanly when the body is unavailable |
| Add | A body state on every answer: loading, excerpt, partial, unavailable, complete | This is the state machine the rest of the design depends on |
| Add | A named copy control per answer, with a Markdown and plain-text choice | The primary artifact has to leave the page intact |
| Add | A print or export action for the conversation | It is the only way to get a reliable printed record |
| Add | A retry on a failed body and on a failed history load | The current failure is permanent for the life of the mounted row |
| Defer | Conversation search and rail changes | R15 owns them |
| Defer | Composer enablement and draft behavior | R16 owns them |
| Defer | Side-question history and its panel | R18 owns them |
| Defer | Syntax highlighting, code language labels and font preferences | Useful, but not needed to make the answer readable and complete |

## Observable acceptance scenarios

Each scenario is written to be run against the isolated fixture, with a real browser. The first three are the priority checks from this review.

1. **A failed body is never shown as the answer.** Open the long-answer conversation with the detail request rejecting. The answer shows an unavailable state that names the failure and offers Retry. The DOM, a selection, the clipboard and the print output do not contain the summary as if it were complete, and `R06-END-9F3A` is absent. Retry after recovery shows the ending.
2. **A successful body is complete everywhere.** With the detail request resolving, the answer contains `R06-END-9F3A`, the table, the code block and the list. Copy puts the full body, including the ending, on the clipboard. Print contains the ending. The answer has a real heading and a named copy control.
3. **Print produces the conversation, not a blank page.** Print the chat page and the print action for a conversation whose bodies have loaded. Each PDF contains the conversation title, every turn, and every full answer, with no rail, no composer and no clipped text. With a body unavailable, print either waits for the retry or marks that answer unavailable; it never omits it silently.
4. **Loading is visible and does not pretend to be an answer.** Delay the body by 3 s. The answer shows a labelled loading state and reserves its place; the summary is not presented as final. When the body arrives, the reading position does not jump.
5. **Empty and failed history are different.** A new conversation says it has no messages. A failed history says it could not load and offers Retry. Neither case is shown while history is still loading.
6. **A progressive answer is one answer.** A running turn appends fragments. The fragments grow one answer block, not five. A polite status announces start and completion once each, and the decorative dots stop under reduced motion. A stop leaves a partial answer labelled as partial.
7. **Older history keeps the reader in place.** Open a 202-message thread, scroll to the top, and load the older page. The visible row stays within a few pixels, a loading row appears at the top, and no activity appears twice.
8. **Keyboard and assistive users can navigate answers.** Each answer exposes real heading levels and a focusable, named copy control. The AX tree contains an answer heading and a copy button. A screen-reader pass announces the answer's start and completion without reading every streamed fragment.
9. **Copy survives what is not on screen.** In a 202-message thread, copy an answer near the top without scrolling to it. The clipboard contains its full body, including text below the fold, or a clear unavailable state if the body could not be fetched.

## Effect-only design implications

These implications assume the Effect-only option in [the Effect brief](08-effect-ecosystem.md), pinned to `effect@4.2.1`. Rivet is out of scope.

### Stream

The live answer is a `Stream` of parts with an explicit terminal event; the record is the stored parts. A part carries text and its position; the terminal event carries `complete`, `stopped`, `failed` or `interrupted`, plus the reason. Persist each part as it arrives, and write the partial with `Stream.ensuring` so a closed tab or a stop still leaves the text the reader saw. A late subscriber gets a snapshot of the stored parts first, then live parts, which is what makes reopening a running answer safe. A stream's failure is not a reason to render a summary; it is an `unavailable` state on the answer.

### Atom

The read model is one atom per answer, keyed by message id, for example `Atom.family((id) => ...)`. Its value is an `AsyncResult<AnswerBody, BodyError>` from `effect/reactivity`; `AnswerBody` is `Excerpt(text)`, `Complete(markdown)` or `Partial(markdown, reason)`. `AsyncResult.Initial` is the loading state, `Failure` is the unavailable state with a retryable error, and `Success` carries the body. A derived atom produces the copy text and the print document from the same value, so those actions cannot disagree with the screen. A failed atom stays failed until an explicit refresh or retry; it does not silently fall back to the excerpt.

### React

React renders the atom's state and owns none of the fetching. There is no `IntersectionObserver` in the answer component and no per-row `useEffect` that can fail invisibly; the conversation atom decides which bodies to request, and each answer subscribes to its own. A single status element for the thread carries `role="status"` and polite announcements for start, completion and failure, while the answer text stays out of the live region. Headings come from the Markdown renderer's semantic map. Copy and print read the atom, and the print route renders the same values in a document layout, so a virtualized or scrolled thread cannot change what is copied or printed.

## One open choice: bodies inline or on demand

**The unresolved choice is whether the first page of history should carry full answer bodies, or keep the separate detail request.** Inline bodies remove the loading, failed and empty body states from the first page, and make copy and print correct by construction; they also make the first page larger and slower. The current two-request design keeps the page small; the silent fallback is how it handles a failed second request.

The smallest check is a measurement in the same harness. Add a mode that returns the 202-message fixture with full bodies in the history response, and compare it with the current path on the same machine:

| Measure | Current | Inline |
| --- | --- | --- |
| Response bytes for the latest 200 activities | summaries only | summaries plus bodies |
| Time to first answer visible | after history plus one detail request | after history |
| Same, with one 20 KB answer in the page | unchanged for that row until it is approached | 20 KB added to the page |
| Requests before the first answer is readable | 2 or more | 1 |

If the inline page stays under about 500 KB and the first answer appears within about 300 ms on the slowest connection SmartEx supports, drop the detail request for the first page and keep it only for older pages. Otherwise keep the request and implement the explicit body states above. The thresholds are a product budget.

## What remains unverified

- **Screen-reader announcements.** The AX tree proves the roles and names; it does not prove what VoiceOver or NVDA says, in what order, or whether a polite status is read once or repeatedly.
- **Actual print.** Both PDFs came from Chromium's print pipeline. No OS print dialog, printer driver or paper size was exercised, and no 202-message conversation was printed end to end.
- **Other browsers.** Only Chrome 159 was run. Safari and Firefox may clip the scroll container differently in print and may expose a different AX tree.
- **Real backend behavior.** The fixture is synthetic. Real payload sizes, real latency, the server's actual summary length, and whether a failed detail returns an error or an empty body are unmeasured. Both failure shapes render the same summary at this revision.
- **Real streaming granularity.** The progressive fixture polls one text row per second. It does not show how ARTEX's server splits a provider stream into stored activities.
- **ARTEX with its backend.** The app ran in mock mode only; authentication, tenant state and the real conversation list were not exercised.
- **The chat page's composer state during a failed history.** The browser showed it enabled; R16 decides whether that is correct.

## References

- `ARTEX/web/src/components/transcript.tsx`: `useInView` and the 400 px latch (`:56-76`); `AnswerBlock` and the summary fallback (`:689-720`); the live indicator (`:812-832`); `Transcript` (`:783-832`).
- `ARTEX/web/src/components/markdown.tsx`: code and pre (`:13-35`); heading map (`:118-124`); `semanticHeadings` (`:126-131`).
- `ARTEX/web/src/app/(main)/chat/page.tsx`: history load and failure (`:559-575`); detail fetcher (`:539`); older-page load (`:638-657`); empty state and `Transcript` (`:823-847`); scroll reset and sync (`:672-684`).
- `ARTEX/web/src/app/(main)/chat/_state/chat-view.reducer.ts`: transcript states (`:53`); history failure (`:81-83`); older-page merge (`:84-93`).
- `ARTEX/web/src/app/globals.css`: print root and print rules (`:242-283`).
- `ARTEX/web/src/components/scroll-to-bottom-button.tsx`: prepend preservation (`:32-41`); reduced-motion jump (`:159-162`); prepend restore (`:214`).
- `ARTEX/web/src/lib/api.ts`: history and detail endpoints (`:1481-1489`).
- `ARTEX/web/src/components/copy-button.tsx` and its callers in findings, reports and LLM records: the copy pattern that the chat does not use.
- `ARTEX/web/src/components/scroll-to-bottom-button.test.mjs`, `src/components/markdown.test.mjs`: the 8 scroll and 14 Markdown tests run for this brief.
