# Finding, opening and deleting a conversation

**Make the open conversation always visible, and delete only what the user can name.** Today a thread can be open in the pane with no row in the rail, a dead link silently becomes a blank new chat, and "select all" reaches rows the reader never saw. Keep the rail, the pin block, the counted confirmation and the retry-after-partial-failure rule; change the states that mislead.

Scope is the regular chat rail and the paths that find, organize, open and delete a thread. Sending is R16, the transcript is R17 and side questions are R18; this brief stops at the pane boundary and names them only where a state crosses it. Task chat, triggers and approvals are excluded. Evidence is the clone at `521e0121694664128d6d6bde0832a51fe9b12a84` (`ARTEX/`), the chat reducers and their tests, and a browser harness built from the same source today. Paths below are relative to `ARTEX/`.

## How to read the evidence

**Reference fact** is what the source says at this revision. **Verified** means I ran it in a browser against the real chat page module with mocked API responses, and report the observation. **Judgment** is SmartEx's choice, not ARTEX behavior. Decisions use four words: **keep**, **change**, **add**, **defer**.

The harness is a temporary copy of `web/` with `src/lib/api.ts` replaced by an in-browser mock, and a `/harness` route that re-exports `src/app/(main)/chat/page.tsx`. It renders the real page component, the real reducers, the real Radix and Tailwind surfaces and the real i18n layer. It is not the full app: there is no sidebar, no auth, no Go server and no database, and every response is generated in the page. "Verified" below therefore means the component behaves this way given those responses, not that the deployed product does. I made no request to a real backend, deleted no real conversation, and left the repository untouched.

## Can I find a conversation again?

**Every thread comes back from the server in one response, and the rail renders the first 100.** `ListConversations` selects all rows ordered by pinned state, then `updated_at` descending (`db/conversation.go:164-166`); `CONVERSATION_LIST_PAGE` is 100 (`web/src/app/(main)/chat/_state/chat-page.reducer.ts:13`) and the rail slices the filtered list to that count (`chat/page.tsx:1218-1221`). "Load more" adds another 100 (`:1514-1524`). Pinned rows leave the groups and form a flat block above them, in server pin order (`:1459-1478`; `db/conversation.go:166`).

There is no search. The rail offers a new-conversation button, an agent filter with counts, selection mode, groups and paging (`chat/page.tsx:1376-1445`); the only search in the product is `⌘J`, and it indexes navigation entries, not conversations (`web/src/app/(main)/_components/sidebar/search-dialog.tsx:40-71`). A user with a hundred threads has pin, rename, one agent filter and scroll.

| What the rail does | Evidence | Status | Decision |
| --- | --- | --- | --- |
| One response holds every thread; order is pinned, then last activity | `db/conversation.go:164-166` | Reference | Keep |
| At most 100 rows render; "Load more" adds 100 | `chat-page.reducer.ts:13`; `chat/page.tsx:1218-1221`, `:1514-1524` | Reference; verified 100 of 151 | Keep the window, change what it hides |
| Pinned rows form a block above the agent groups | `chat/page.tsx:1459-1478` | Reference; verified | Keep |
| Group header shows the rendered count, the filter menu shows the full count | `chat/page.tsx:1091`, `:1240-1255` | Verified: header "Web assessment 100", menu "Web assessment (150)" | Change |
| Row date comes from `created_at`, order from `updated_at` | `chat/page.tsx:991-998`; `db/conversation.go:166` | Verified: a thread updated a minute earlier showed `12/12` | Change |
| Each row shows the numeric id after the date | `chat/page.tsx:999` | Reference | Keep |
| No search over titles or message text | `chat/page.tsx:1376-1445`; `search-dialog.tsx:40-71` | Reference; verified no search field in the rail | Add |
| The whole list is polled every 2 seconds | `chat/page.tsx:1154-1167` | Reference | Change |

**Decision (judgment): show last activity, not creation time.** The rail sorts by `updated_at` and then prints `created_at` (`chat/page.tsx:992`). A thread that is active today but was created nine days ago sorts to the top and displays a nine-day-old date, so the one column that could help a user recognize "the one I used this morning" argues against the order. One field swap fixes it; the same formatter should also carry the year when it is not this year, as the transcript brief already argues.

**Decision (judgment): the group header must not contradict the filter menu.** The header prints `group.conversations.length`, which is computed from the visible slice (`chat/page.tsx:1091`), while the filter menu counts every thread for that agent (`:1240-1252`). With 150 web threads the same agent reads "150" in the menu and "100" in its own header. Either print the group total and let the window be invisible, or label the header count as "100 of 150".

**Decision (judgment): add conversation search, and let it search message text.** This is the largest missing capability on the surface and the first thing to add after the rail states are honest. It needs an index and a retention rule, so it deserves its own brief; the rail should reserve the slot now rather than add another filter.

## Which conversation is open, and can I tell?

**The pane resolves the open thread from the full list, while the rail draws only the window.** `selected` searches every conversation (`chat/page.tsx:1212`), so `?c=` opens a thread outside the first 100 and the pane renders it; the rail never draws its row. Verified with 101 threads and `?c=101`: the pane header read "Auto" and the transcript loaded, the rail showed 100 rows, no row was highlighted, and the DOM contained no `aria-current` at all. After "Load more" the row appeared and carried the active background.

The active row is marked only by a background class (`chat/page.tsx:936`), and the row button has no `aria-current`, no `aria-selected` and no list role (`:966-972`). A screen-reader user gets the title, the agent, the date and the id, and nothing that says which one is open.

A link to a thread that does not exist falls through to the new-conversation draft. The pane renders `ChatView` when `selected` resolves, an "unavailable" status only when an `approval` parameter is also present, and otherwise `DraftChat` (`chat/page.tsx:1531-1558`). Verified with `?c=9999`: the pane showed "Start a conversation with "Auto"", a working composer and no message that anything was missing. The same render is what a user sees after deleting the open thread (`:1281-1293`) and while the list is still loading on a cold open.

The stale id is then remembered. The page writes `selectedId` to `artex.chat.last-conversation` whenever it is non-null (`chat/page.tsx:1207-1210`), so after visiting `?c=9999` a bare `/chat` re-read the same dead id and showed another draft. Verified end to end. Filtering to another agent erases the key instead (`:1257-1261`, `:1207-1210`), so the two paths disagree about what "last conversation" means.

| State | What the user sees | Evidence | Status | Decision |
| --- | --- | --- | --- | --- |
| Open thread inside the window | Row highlighted by background only | `chat/page.tsx:936` | Verified; 0 `aria-current` in the DOM | Change |
| Open thread outside the first 100 | Pane opens, no row, nothing highlighted | `:1212`, `:1218-1221`, `:1531-1540` | Verified with 101 rows | Change |
| Open thread inside a collapsed group | Row hidden; header shows a dot and keeps the group name in full color | `:1079-1084` | Verified: dot title "The current conversation is in this group" | Keep |
| Link to a deleted thread | New-conversation draft, no notice | `:1541-1558` | Verified | Change |
| Link to a deleted thread with `?approval=` | "The conversation has been deleted" | `:1541-1544` | Verified | Keep the message, widen it |
| Cold open with a slow list | Draft first, then the thread; anything typed in the draft is lost | `:1212`, `:1531` | Verified at 1500 ms list latency: draft at 150 ms, textarea emptied when the list landed | Change |
| Delete the open thread | URL becomes `?c=`, draft appears, no notice | `:1281-1293`, `:1541` | Verified | Change |
| Returning with a saved id | `?c=` wins; the saved id is reused on a bare `/chat` | `:1200-1210` | Reference; verified | Keep |

**Decision (judgment): the open conversation always gets a row.** Three options work; pick one and apply it to deep links, to "open last", and to a thread whose group is collapsed. Reveal it in place (expand the group and scroll the row into view), or pin an "Open now" row above the pinned block when it falls outside the window, or replace the window with a cursor that always includes it. The first is the smallest change and preserves the list's meaning; it costs one `scrollIntoView` and one forced expansion.

**Decision (judgment): give an unknown id its own pane state, and never a draft.** A draft is an invitation to start work; a dead link is a fact the user needs. One `role="status"` panel with the id, "This conversation was deleted or is not available", and two actions ("Open the last conversation", "Start a new conversation") covers the stale link, the deleted-while-open case and the first paint. The same state must not write the dead id to `last-conversation`.

**Decision (judgment): do not render the draft until the list has settled.** Verified data loss: with the list one and a half seconds slow, the draft accepted typing and then unmounted. Gate the pane on `convsLoaded` when `?c=` is present, and show a skeleton in the rail, so the draft only appears when "no conversation is open" is a fact rather than a guess.

**Decision (judgment): mark the open row semantically.** `aria-current="page"` on the row button, or `aria-selected` inside a `listbox`, costs one attribute and gives the rail the state it already draws.

## Can I pin and rename without surprises?

**Pin and rename are server round trips with no optimistic state.** Pin flips `pinned_at` on the server and reloads the list (`chat/page.tsx:1335-1350`; `db/conversation.go:207-220`), so the row moves on the next poll, and pinning an already-pinned thread preserves its place. Rename commits on Enter or blur, cancels on Escape, and the row keeps its old title until a reload lands (`chat/page.tsx:952-962`, `:1353-1366`). Verified with a 1.2-second rename: the row still read "Web thread one" right after Enter, and the new title appeared after the reload. Escape produced no request; the menu path and double-click both start the same input, which focuses and selects its text.

Two input cases are handled badly. An empty or whitespace-only title closes the editor, sends nothing and says nothing (`chat/page.tsx:1353-1358`); verified: no request, no toast, old title kept. A title longer than 200 runes is sent, rejected by the server and surfaced as a toast (`server/conversations.go:201-204`); verified against a mock that reproduces that rule, the toast read "Rename failed: Title must be at most 200 characters" and the old title stayed. The input has no `maxLength` and no counter.

| Behavior | Evidence | Status | Decision |
| --- | --- | --- | --- |
| Pin and unpin from the row menu; no optimistic update | `chat/page.tsx:1003-1033`, `:1335-1350` | Verified: row moved after the poll | Keep the round trip, add a pending state |
| Pinned block above the groups; pin order preserved | `db/conversation.go:207-220`; `chat/page.tsx:1459` | Reference | Keep |
| Pin failure leaves the row and shows a toast | `chat/page.tsx:1345-1349` | Verified: "Failed to pin: mock: pin refused" | Keep |
| Rename by double-click or menu; Enter and blur commit, Escape cancels | `:952-962`, `:969`, `:1016-1019` | Verified | Keep |
| Empty title is a silent no-op | `:1353-1358` | Verified | Change |
| Over-length title reaches the server and fails there | `:1353-1366`; `server/conversations.go:201-204` | Verified against the server's rule | Change |
| The row keeps the old title until the list reloads | `:1355-1362` | Verified at 1.2 s | Change |
| Every row advertises "Double-click to rename" in its tooltip | `:970` | Reference | Keep |

**Decision (judgment): make the empty title explain itself.** Either disable the commit and show "A title is required", or treat an empty commit as a cancel with a one-line hint. Silence reads as a broken editor, not as a refusal.

**Decision (judgment): validate the title where it is typed.** A `maxLength` of 200 and a character counter remove a round trip that can only fail. Keep the server rule as the authority.

**Decision (judgment): show the new title as soon as the server accepts it.** The rail already knows the row; a local patch on success is cheaper than waiting for the next poll and removes the moment where the user's edit appears to be ignored.

## What exactly am I about to delete?

**Selection is scoped to the filtered list, not to the rendered window, and the confirmation names only the total.** The header checkbox calls `selection/set` with every filtered id (`chat/page.tsx:1276-1279`), while the rail renders 100 of them (`:1218-1221`). Verified with 101 matching threads: the rail showed 100 rows and the bar read "101 selected"; the confirmation read "Delete 101 selected conversations?" with the consequence sentence. Confirming sent two requests, 100 ids then 1 (`:1302-1306`), which matches the server's 100-id batch limit (`server/conversations.go:243`), and deleted the row that was never rendered.

A single delete confirms by title, then removes the row and clears the selection (`chat/page.tsx:1034-1047`, `:1281-1293`). A failure leaves the row and toasts (`:1288-1290`); verified. A batch reports per-id outcomes (`server/conversations.go:306-315`), and the page keeps the failed ids selected, closes the dialog and leaves selection mode on so the user can retry (`chat-page.reducer.ts:183-191`). Verified with one refused id among 101: the bar fell to "1 selected", the failed row stayed checked, and the next confirmation read "Delete 1 selected conversations?" and succeeded.

Two gaps sit around that good design. If a batch request itself throws, the loop stops, the partial successes are never dispatched and the dialog stays open with the whole selection intact (`chat/page.tsx:1302-1331`); verified: "Bulk delete failed: mock: batch request failed", six still selected and the dialog still open. And the selection is pruned to whatever the list still contains on every poll (`:1169-1171`), so a failure reported as "not found" disappears from the selection silently while selection mode stays on.

| Behavior | Evidence | Status | Decision |
| --- | --- | --- | --- |
| Single delete confirms by title and the consequence | `chat/page.tsx:1034-1047` | Verified | Keep |
| Single delete failure leaves the row and toasts | `:1281-1293` | Verified | Keep |
| Select-all covers every filtered thread, not the 100 rendered | `:1276-1279` | Verified: 101 selected, 100 row checkboxes | Change |
| Header checkbox is tri-state | `:1264-1270` | Verified: checked, indeterminate at 5 of 6 | Keep |
| Confirmation states the count and what is removed | `:1562-1582` | Verified | Keep; add the hidden count |
| Client sends 100-id batches | `:1302-1306`; `server/conversations.go:243` | Verified: `[100, 1]` | Keep |
| Partial failure keeps only the failed ids selected | `chat-page.reducer.ts:183-191` | Verified | Keep |
| Retry targets only unresolved ids | `:1300`, `:1302-1325` | Verified | Keep |
| A thrown batch keeps the dialog and the full selection | `:1326-1331` | Verified | Change |
| Polling prunes selection to ids still in the list | `:1169-1171` | Reference | Keep |
| Deleting the open thread falls back to a draft | `:1281-1293`, `:1541` | Verified | Change |

**Decision (judgment): make the deletion scope equal the visible scope, or state the difference.** Two honest options. Bound select-all to the rows on screen, so "select all" means what it looks like and the user repeats the action after "Load more". Or keep whole-filter selection and change the confirmation to "Delete 101 conversations? 1 is not shown in the list." The first removes a class of mistakes; the second keeps bulk cleanup fast. Either way the count in the button, the bar and the dialog must describe the same set.

**Decision (judgment): settle a thrown batch before leaving the dialog.** Wrap the chunk loop so each response is applied as it arrives, dispatch `bulkDeleteSettled` with the ids that succeeded, and let the error toast name the chunk that failed. The current path reports only a failure, so the user cannot tell what was removed, and the next poll silently rewrites the selection to whatever the server still holds.

**Decision (judgment): do not let a poll edit a selection.** Pruning by the list is right for ids that are gone, but it hides the reason. Prune only on a settled delete, and let the confirmation own the difference.

## What happens when I change the filter?

**Changing the agent filter resets the rail and closes an open thread that no longer matches.** The reducer restores the first page, clears the selection, closes the bulk dialog and ends a rename (`chat-page.reducer.ts:104-112`); the page also clears the open conversation when it does not match the new filter (`chat/page.tsx:1257-1261`; `web/src/lib/chat-agent-filter.ts:8-17`). Verified: with `?c=1` open, choosing "Auto" left `?c=` in the URL, removed `artex.chat.last-conversation`, and rendered the draft; the rail showed the two auto threads. The paging and selection reset is asserted by the reducer test rather than observed here.

The filter menu lists every agent key that appears in the list, including agents with no threads and agents that no longer exist (`chat/page.tsx:1240-1255`); verified, "Penetration testing (0)" appeared with a zero count. The control is disabled while a bulk delete runs (`:1384`).

| Behavior | Evidence | Status | Decision |
| --- | --- | --- | --- |
| Filter change resets paging, selection, dialog and rename | `chat-page.reducer.ts:104-112`; test at `chat-page.reducer.test.mjs:29-42` | Reference; test-covered | Keep |
| An open thread that does not match closes to the draft | `chat/page.tsx:1257-1261` | Verified | Keep closing, change the memory |
| The same filter change erases the remembered thread | `:1207-1210` | Verified: key removed | Change |
| Filter options include zero-count and orphaned agents | `:1240-1255` | Verified | Keep |
| Filter is disabled during a bulk delete | `:1384` | Reference | Keep |

**Decision (judgment): remember the last thread, not the current URL.** `last-conversation` should hold the last thread the user actually opened, and be written only when a thread is opened or sent to, not cleared when the pane goes to a draft. That makes a bare `/chat` return to real work after a filter change, a "New conversation" click or a delete, and it stops a dead id from becoming permanent.

## What the tests already guard

The rail's reducer tests cover the parts that are easy to break: a started thread lands above the first unpinned row and carries its pending handoff, a started thread clears a filter that would hide it, a filter change resets paging, selection, dialog and rename, a deleted row leaves the selection, a partial bulk delete keeps selection mode, an unchanged poll returns the same object, and an empty first load still marks the list loaded (`web/src/app/(main)/chat/_state/chat-page.reducer.test.mjs:9-79`). Seven tests, all passing at this revision as reported in the inventory brief; I did not re-run them.

They do not cover any of the states above. No test mounts the rail, so the 100-row window, the hidden selection, the active row, the stale link and the draft fallback have no guard. The `selected` lookup and the `visibleConversations` slice are two lines in the page, which is exactly the kind of split that a component test would catch.

## What I ran in the harness

Twelve checks across five browser sessions, each with a fresh seed and a fresh page, against the mocked client. No console error or page error appeared in any run. The fixture sizes and latencies are the test conditions; the last column is what the component did.

| Fixture and mock | Action | Observed |
| --- | --- | --- |
| 151 threads (150 web, 1 auto) | Open the rail | 100 rows, "151 total", "Load more"; group header "Web assessment 100", filter menu "Web assessment (150)" |
| 101 threads, delete of #57 refused | Select all, confirm | 101 selected, 100 row checkboxes; "Delete 101 selected conversations?"; requests of 100 then 1; toasts "Deleted 100 conversations" and "Failed to delete 1 conversations: #57"; 1 selected; dialog closed; #57 still listed |
| 101 threads | Open `?c=101` | Pane header "Auto" and transcript; 100 rows; no highlighted row; 0 `aria-current`; after "Load more" the row appears highlighted |
| 101 threads | Open `?c=9999`, then bare `/harness` | Draft with composer, no notice; `last-conversation` = 9999; bare URL becomes `?c=9999` and shows another draft |
| 101 threads, 1500 ms list | Open `?c=1`, type at 150 ms | Draft at 150 ms; textarea empty and header "Web assessment" once the list landed |
| 4 threads | Filter web to auto with `?c=1` open | URL `?c=`, key removed, draft, 2 rows, filter reads "Auto (2)" |
| 6 threads, delete of #3 refused | Select 5, confirm, then retry | 2 rows, 1 selected, #3 still checked, retry reads "Delete 1 selected conversations?", success returns to normal mode |
| 5 threads, batch request throws | Select all, confirm | "Bulk delete failed", dialog still open, 6 still selected |
| 4 threads, 1200 ms rename | Rename on Enter; Escape; spaces; 201 characters | Old title at 200 ms, new title after reload; Escape sends nothing; spaces send nothing and toast nothing; 201 characters reach the server rule and toast "Title must be at most 200 characters" |
| 4 threads, pin of #3 refused | Pin #2, then pin #3 | #2 moves to the top with the pin icon; #3 stays and toasts "Failed to pin: mock: pin refused" |
| 3 threads, `?c=2`, group collapsed | Collapse the web group | 1 row (the auto thread), no highlighted row, header dot titled "The current conversation is in this group" |
| 3 threads, `?c=1` | Delete the open thread | URL `?c=`, draft, no notice, key removed |

## Acceptance scenarios

Each row is observable from the UI with a controlled list response. "Hidden row" means a conversation in the filtered list that the window does not render.

| # | Given | When | Then |
| --- | --- | --- | --- |
| 1 | 151 threads, 150 for one agent | Open the rail | 100 rows, "Load more", and the group header count matches the filter menu count or says "100 of 150" |
| 2 | 101 matching threads | Select all | The bar, the button and the dialog name the same set, and any count beyond the window is stated before confirming |
| 3 | 101 selected, one delete refused | Confirm, then retry | The bar shows 1 selected, the failed row stays checked, the retry dialog says 1, and success returns to the clean list |
| 4 | 101 selected, the batch request throws | Confirm | The dialog reports what was deleted and what was not, and a retry never re-sends a deleted id |
| 5 | A thread outside the first 100 | Open it from a link | Its row is revealed and marked, or an "Open now" row stands in for it |
| 6 | A thread in a collapsed group | Open it from a link | The group expands and the row is visible, or the header dot is the only state and the row is one click away |
| 7 | A link to a deleted thread | Open it | An unavailable state names the thread and offers the last conversation and a new one; no draft; `last-conversation` is not overwritten |
| 8 | A slow list and `?c=` to a real thread | Open, type, wait | No draft is rendered before the list settles, and typed text is never discarded |
| 9 | A thread open in the pane | Delete it | The pane says the thread was deleted and offers the next action; it does not present a fresh draft |
| 10 | A thread open, filter set to another agent | Change the filter | The thread closes, the selection clears, and a bare `/chat` still returns to the last real thread |
| 11 | A thread renamed to spaces | Commit | The editor explains that a title is required; the old title is kept |
| 12 | A 201-character title | Type and commit | The input stops at the limit or the counter warns; no request is sent |
| 13 | A rename accepted by the server | Commit | The row shows the new title without waiting for the poll |
| 14 | A pin request refused | Pin | The row does not move and the toast names the failure |
| 15 | A selected row deleted by another tab | Wait for a poll | The selection drops the id and the rail says the row is gone; no confirmation can still name it |

## An Effect-only design direction

The needs above are two reads and three writes: list by filter with a window, fetch one by id, rename, pin, delete a set. An Effect-only build should let each of them answer one user question without borrowing the list's answer.

**Schema.** One `Conversation` schema with `id`, `agentKey`, `title`, `pinnedAt` as an `Option`, `createdAt`, `updatedAt`, plus a `ConversationSummary` for the rail that carries `lastActivityAt` and `running`. A `Title` refinement encodes non-empty and 200 characters at the boundary, so the rename endpoint and the form share one rule. A `DeleteRequest` is a non-empty array of ids capped at 100, and a `DeleteResult` is `{ deleted: ids, missing: ids }` rather than a per-item `ok` flag, so a partial result is a value the client can render directly.

**SQL.** Keep the table. It already indexes the pinned block (`pinned_at DESC` where `pinned_at` is not null, `db/schema.sql:1060`); add the index the keyset page needs on `(updated_at DESC, id DESC)`. Replace the unbounded `ListConversations` with two reads: the pinned block (`pinned_at` not null, ordered by `pinned_at`) and a keyset page on `(updated_at DESC, id DESC)` with an optional agent key and a limit. Keep a separate `GetConversation(id)` for the pane. Delete stays one statement returning the ids it removed, in one transaction that also revokes pins, which is what `DeleteConversations` already does (`db/conversation.go:271-304`).

**RPC or HttpApi.** Prefer `HttpApi` for the list and the mutations, as the Effect brief argues, and give the client five calls: `listConversations({ agent, cursor, limit })`, `getConversation(id)` returning `Option`, `renameConversation(id, title)`, `pinConversation(id, pinned)`, and `deleteConversations(ids)` returning `DeleteResult`. `getConversation` is the piece ARTEX lacks and the one that removes the stale-link ambiguity: a link asks for its thread directly, and a 404 becomes the unavailable state instead of a guess from the list. The list should also return its total for the filter, so the rail can say "100 of 151" without a second count.

**Atom.** Keep three pieces of state apart: the list atom keyed by filter (with its cursor and total), an open-thread atom derived from the URL that fetches by id, and a selection atom that only a filter change or a settled delete clears. `Atom.family` by conversation id lets a deep link fetch its own row without waiting for the list, and a `visibleWindow` atom keeps paging out of the list's identity. That split is the client-side version of the rule this brief keeps returning to: the open thread, the rendered window and the selected set are three different things, and only the first is conversation truth.

## The decision for us, and the smallest check

**Decide whether an unknown or not-yet-loaded `?c=` gets its own pane state.** The draft fallback is the only behavior today, and it is wrong in every case we verified except a genuine first visit: a deleted thread, a thread deleted while open, and a slow first paint. The cost of the alternative is a loading state and an unavailable panel, neither of which the rail has today.

The smallest check that could change it is one read-only measurement on a real deployment: time a cold `GET /api/conversations` for an account with about 150 threads, and count how many accounts have more than 100. If the list lands within a frame and almost nobody exceeds the window, the loading state is optional and only the stale case needs the panel. If the list is visibly slow or the window is common, both states are required, and the reveal-the-active-row rule becomes mandatory rather than nice to have. I could not run it here because this brief excludes the backend.

## What remains unverified

The harness proves the component's behavior given responses, not the deployed product. Not verified: real list latency and payload size for a large account, the Postgres cascade and pin revocation on a real delete, tenant or permission filtering in front of the list, the mobile rail (a 10–15rem stacked list above the pane, `chat/page.tsx:1374`) where the window and the confirmation have less room, screen-reader output for the active row and the confirmation dialog, and whether real accounts exceed 100 threads. The batch-limit and title-length rules are read from the server, not executed; the harness reproduced them so the client paths could be observed.

## References

- `ARTEX/web/src/app/(main)/chat/page.tsx`: rail, rows, pin, rename, selection, bulk delete, restore, pane fallbacks.
- `ARTEX/web/src/app/(main)/chat/_state/chat-page.reducer.ts` and `.test.mjs`: window, filter reset, selection, partial delete.
- `ARTEX/web/src/lib/chat-agent-filter.ts`: which open thread survives a filter change.
- `ARTEX/web/src/app/(main)/_components/sidebar/search-dialog.tsx`: the only search, over navigation.
- `ARTEX/server/conversations.go`: list, rename and pin validation, batch delete limit and per-id results.
- `ARTEX/db/conversation.go`: list order, pin semantics, batch delete and pin revocation.
- `ARTEX/db/schema.sql`: the `conversations` table, its indexes and cascades.
- Harness, built today and deleted afterwards: a temporary copy of `web/` with a mocked `src/lib/api.ts` and a `/harness` route re-exporting the chat page; 101- and 151-row fixtures, one refused delete, one thrown batch, a 1500 ms list, a 1200 ms rename and a stale link.
