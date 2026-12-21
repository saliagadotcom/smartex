# Search finds destinations, not conversations

**⌘J searches the 23 navigation destinations and none of the conversations in the rail.** Typing the exact title of the chat that is open on screen returns "No results found." Keep the palette, the shortcut and the deep link; add conversation hits above the destinations, with a real `href`; change what Enter does on an empty query and where focus goes after Escape; defer message-text search until an index and a retention rule exist. Outside the rail, the only way to reach one particular chat is a `?c=` URL the user already has.

Scope is the global search dialog in the header, its keyboard shortcut, and the chat deep link it would have to produce. The rail's own list, paging, pin, rename and delete are the [conversation brief](04-conversation-lifecycle.md) and are cited here only where the palette depends on them. Task chat, approvals, admin destinations, side questions and sending are out of scope. Evidence is the clone at `521e0121694664128d6d6bde0832a51fe9b12a84` (`ARTEX/`), and a browser fixture built from the same source. Paths below are relative to `ARTEX/`.

## How to read the evidence

**Reference fact** is what the source says at this revision. **Verified** means I ran it in a browser against the real app modules with mocked API responses, and report what I observed. **Judgment** is SmartEx's choice, not ARTEX behavior. Decisions use four words: **keep**, **change**, **add**, **defer**.

The fixture is a copy of `web/` at this revision started with `NEXT_PUBLIC_MOCK=1`, which serves every API call from the in-browser mock in `web/src/lib/mock/handler.ts` and skips the login guard. I added two synthetic conversations to the copy's mock data, `#901 "Kerberos delegation review"` and `#902 "Wardrobe inventory sync"`, and a message in #901 containing "silver ticket". The real sidebar, header, `SearchDialog`, Radix dialog, cmdk list, i18n layer and chat page all render unmodified. The browser was Chrome 161 headless through Playwright 1.66.1 at 1440×900 on macOS, so the shortcut was Meta+J. There was no Go server, no database, no auth and no provider. "Verified" therefore means the component behaves this way given those responses; it is not the deployed product. The repository was not modified and no real conversation was read or changed.

## What the palette searches

**The palette is built from one static array, `sidebarItems`.** `searchItems` flattens that array into 23 entries in 6 groups (`search-dialog.tsx:40-65`), and no other source is consulted. The component is mounted once, in the header (`main-content.tsx:117`). The rail has no search field at all; the conversation brief records that and reserves the slot (`04-conversation-lifecycle.md`, "Can I find a conversation again?").

| What it searches | Evidence | Status | Decision |
| --- | --- | --- | --- |
| Items come only from `sidebarItems` | `search-dialog.tsx:40-65` | Reference; verified 23 items, 6 groups | Keep for the destination half |
| Conversations are never an input | `search-dialog.tsx:40-65`; no search route in `server/server.go:1104-1116` | Reference; verified empty result for a title and for message text | Add |
| The empty query lists every destination | `search-dialog.tsx:71`, `:166` | Verified: 23 rows, "Dashboard" preselected | Change |
| Match value is the group name plus the label | `search-dialog.tsx:128` | Verified: "Engagements" returns its 5 items | Keep |
| Placeholder promises dashboards, users and more | `search-dialog.tsx:163` | Verified: "users" returns Interception Rules and Approval Records; "dashboards" returns nothing | Change |
| Disabled and coming-soon filtering | `search-dialog.tsx:67-69` | Reference: no item in `sidebar-items.ts` sets `disabled`, so it filters nothing today | Keep as a guard |

**Decision (judgment): the palette becomes the one place that answers "where is that chat?".** It already owns the product-wide search shortcut. A second search surface in the rail would split the answer, and the conversation brief already asks for conversation search without saying where it lives. Put conversation hits first, in their own group, then the destination groups. Keep the destination list complete: it is a working command palette for the product's other screens.

**Decision (judgment): fix the promise before adding results.** The placeholder names "dashboards" and "users"; the first is a destination called Dashboard, the second matches nothing relevant and returns two admin screens by fuzzy accident. Replace it with what the surface will actually search, for example "Search chats and pages…", and let the group headings carry the rest.

## Can I find a chat by what I remember about it?

**No. A title, a message and an id all return the same empty state.** Verified against the open thread #901, whose row and transcript were on screen while the query was typed.

| Query | What it was | Observed result |
| --- | --- | --- |
| `Kerberos delegation review` | Exact title of the open conversation | "No results found." |
| `silver ticket` | Text in the user message of the open conversation | "No results found." |
| `FS01` | Text in the assistant reply | "No results found." |
| `901` and `#901` | The row's numeric id, which the rail prints | "No results found." |
| `Chat` | The navigation label | "Chat" and "Chat bot" |
| `Dashboard` | A navigation label | "Dashboard" |

The result is not a filtering bug. There is nothing to filter: the array has no conversation entries, the server has no search route (`server/server.go:1104-1116` lists every conversation endpoint and none of them searches), and `conversation_activities` stores `summary` and `detail` with no full-text index (`db/schema.sql:1065-1087`). Conversation text exists; no read exposes it by content.

| Capability | Status | Decision |
| --- | --- | --- |
| Find a chat by its title | Absent | Add |
| Find a chat by its agent or id | Absent | Add the agent as secondary text; keep the id out of matching |
| Find a chat by message text | Absent | Defer |
| Find a chat by recency alone | Absent | Add recent chats to the empty state |
| Find a page by label | Present, fuzzy | Keep |

**Decision (judgment): titles and recency first, message text later.** A title hit is cheap, exact enough to rank, and needs no retention policy. Message text needs an index over `conversation_activities`, a tenant filter, a retention rule and a snippet that does not leak tool output the user did not open. The conversation brief already reserved that decision. Shipping titles now does not block text later, because the hit type can carry an optional snippet from the start.

## Observed, absent and proposed

| Capability | State at this revision | Evidence |
| --- | --- | --- |
| Find a page by its label | Observed working, with fuzzy and group-name matches | `search-dialog.tsx:40-65`, `:128`; verified |
| Open a chat from a URL | Observed working | `/chat?c=901` in a new tab; `chat/page.tsx:1100-1101` |
| Walk back through chats and pages | Observed working | `navigation.ts:4-14`; verified both directions |
| Find a chat by title, agent or id | Absent | `search-dialog.tsx:40-65`; verified empty |
| Find a chat by message text | Absent | no search route; `db/schema.sql:1065-1087`; verified empty |
| Search from inside the rail | Absent | `04-conversation-lifecycle.md` |
| Copy a link to the open chat | Absent | no action in `chat/page.tsx` |
| Conversation hits in the palette | Proposed | this brief |
| Recent chats in the empty state | Proposed | this brief |
| Every hit rendered as a link | Proposed | this brief |

## What does the one route to a chat actually do?

**The word "Chat" is a destination, not a conversation, and it reopens whatever was last open.** The nav entry points at a bare `/chat` (`sidebar-items.ts:74`). The chat page reads `?c=` when present (`chat/page.tsx:1100-1101`), otherwise restores `artex.chat.last-conversation` with a replace (`:1200-1206`), and writes that key whenever a conversation is selected (`:1207-1210`).

Verified from `/dashboard` with #901 last open: ⌘J, type `Chat`, Enter navigates to `/chat?c=901`, the thread the user had before. In a fresh browser profile with no stored key, the same path lands on `/chat?c=` and an empty composer. So the palette can return a user to chat, but it cannot take them to a chat, and the answer depends on local history the user cannot see.

| Behavior | Evidence | Status | Decision |
| --- | --- | --- | --- |
| Chat nav entry is a bare `/chat` | `sidebar-items.ts:74` | Reference | Keep |
| Bare `/chat` restores the last conversation | `chat/page.tsx:1200-1210` | Reference; verified | Keep, and label it |
| Selecting a conversation pushes `?c=` | `chat/page.tsx:1102-1106`; `navigation.ts:4-14` | Verified: `?c=1` → row click → `?c=901` → Back → `?c=1` | Keep |
| Enter on an empty palette opens Dashboard | `search-dialog.tsx:166`; cmdk preselects the first item | Verified: ⌘J then Enter lands on `/dashboard` | Change |

**Decision (judgment): do not preselect a destination when the query is empty.** The reflex "open search, press Enter" currently leaves the chat and opens the dashboard. With recent chats in the empty state, the first row should be the chat the user came from, or nothing should be selected until they type or arrow. A palette should never navigate on an empty commit.

**Decision (judgment): conversation hits carry the URL.** A hit for #901 renders as a link to `/chat?c=901`, so the address bar, a copied link and a new tab all identify the same chat. The destination row stays as it is; its label can read "Chat" and its group can say "Overview", but its subtitle should say "last conversation" when one exists, so the two kinds of row are not confused.

## Does the keyboard do what the screen suggests?

**Arrow keys work; Enter commits whatever is highlighted, including a row the user never chose; Tab never leaves the input.** cmdk preselects the first match and `CommandItem` activates on select (`command.tsx:150-167`, `search-dialog.tsx:125-135`).

| Action | Observed | Status | Decision |
| --- | --- | --- | --- |
| Open with ⌘J | Dialog opens, input focused | Verified | Keep |
| Open with the header button | Dialog opens, input focused | Verified | Keep |
| Type `tool`, press Enter | 8 fuzzy rows, first "Tool Execution"; Enter opens `/function/commands` | Verified | Change |
| Type `ch`, press Enter | "Chat" first; Enter opens `/chat?c=901` | Verified | Keep the activation, change the ranking |
| Arrow Down on `a` | Selection moved Dashboard → Chat → Assets, `aria-selected` followed | Verified | Keep |
| Tab and Shift+Tab | Focus stayed on the input through 6 presses | Verified | Change |
| ⌘J while the dialog is open | Dialog closes | Verified (`search-dialog.tsx:156-161`) | Keep |
| ⌘J inside the message textarea | Nothing opens | Verified (`search-dialog.tsx:92-96`) | Keep |
| Query after close and reopen | Empty; recommendations return | Verified (`:104-107`) | Keep |
| Shortcut hint | Always renders `⌘J` (`search-dialog.tsx:150-152`) | Reference | Change to the platform's modifier |
| Input semantics | `role=combobox`, `aria-expanded=true`, `aria-controls` set, `aria-activedescendant` null | Verified | Change |
| List semantics | `role=listbox`, items `role=option`, no `tabindex`, no `href` | Verified | Change |

**Decision (judgment): keep Enter as "open the highlighted row", but make the highlight earned.** Preselect nothing for an empty query, keep the first match selected once the user has typed, and rank exact title prefixes above fuzzy matches so "tool" does not put an unrelated Evidence page first. A chat titled "Tool inventory review" should beat "Tool Execution" for that query.

**Decision (judgment): make Tab reach the results, or say that arrows are the only way.** Today the only tabbable element in the modal is the input, so Tab and Shift+Tab do nothing and a keyboard user who does not know cmdk's arrow convention is stuck. A roving `tabIndex` (0 on the active option, -1 on the rest) with Tab handled, or a visible hint ("↑↓ to move, Enter to open"), closes the gap. The input also needs `aria-activedescendant` pointing at the selected option; without it a screen reader has no link between the combobox and the `aria-selected` option.

## What happens on Escape, and where does focus go?

**Escape closes the dialog and leaves focus on `<body>`, in all three ways of opening it.** Verified after opening by ⌘J with body focus, by clicking the header button, and by focusing the button and pressing Enter. In every case `document.activeElement` after Escape was `body`; the next Tab landed on the sidebar brand button (`a[sidebar-menu-button]`), not on the search control.

The trigger is a plain `Button` with no `aria-haspopup`, `aria-expanded` or `aria-controls` (all null when inspected, `search-dialog.tsx:143-153`). The dialog does have an accessible name and description, but the description is "Search for a command to run..." (`command.tsx:52-55`) while the surface searches destinations.

| Behavior | Evidence | Status | Decision |
| --- | --- | --- | --- |
| Escape closes, with or without a query | `search-dialog.tsx:104-107` | Verified | Keep |
| Focus returns to the opener | `search-dialog.tsx:143-153` | Verified: focus on `body` in all three opens | Change |
| Trigger announces that it opens a dialog | `search-dialog.tsx:143-153` | Verified: no `aria-haspopup` or `aria-expanded` | Change |
| Dialog description matches the surface | `command.tsx:52-55` | Reference | Change |

**Decision (judgment): restore focus to the control that opened the palette, not to the page.** Remember the opener (the header button, or the element focused when ⌘J fired) and focus it on close. Add `aria-haspopup="dialog"` and `aria-expanded` to the button, and change the dialog description to "Search chats and pages". These are attributes and one ref, not a redesign, and they are what makes the shortcut usable without a mouse.

## Can a result be opened in a new tab, copied, or shared?

**No. A result is a `div` with a click handler.** `CommandItem` renders `CommandPrimitive.Item` (`command.tsx:150-167`), which is a `div role="option"`; `handleSelect` calls `router.push` (`search-dialog.tsx:109-117`). Inspected in the browser: `tagName=DIV`, `href=null`, no ancestor anchor. Meta-click on "Dashboard" navigated in the same tab; middle-click did nothing; the page count stayed at one in both cases.

Back navigation does work, because `router.push` adds a history entry: from `/chat?c=901`, selecting Dashboard and pressing Back returned to `/chat?c=901`. The same is true inside chat, where row clicks push `?c=` (`chat/page.tsx:1102-1106`, `navigation.ts:4-14`): `?c=1` → click #901 → `?c=901` → Back → `?c=1`, all verified.

The deep link itself is sound. Opening `/chat?c=901` in a new tab rendered the rail, the highlighted row and the transcript, so a URL is enough to reconstruct a chat. What is missing is a way to get that URL from inside the product: there is no copy-link action on the chat page, and `document.title` stays the application title on every conversation, so browser tabs and bookmarks cannot tell chats apart.

| Capability | Evidence | Status | Decision |
| --- | --- | --- | --- |
| Result row is a link | `command.tsx:150-167`; `search-dialog.tsx:125-135` | Verified: `DIV`, no `href` | Change |
| Modified click or middle click opens a new tab | same | Verified: Meta-click same tab, middle-click nothing | Change |
| Back returns to the previous page | `search-dialog.tsx:115`; `navigation.ts:4-14` | Verified | Keep |
| Chat URL reconstructs the chat | `chat/page.tsx:1100-1101`, `:1531-1540` | Verified in a new tab | Keep |
| Copy a link to the open chat | absent from `chat/page.tsx` | Absent | Add |
| Tab title identifies the chat | `web/src/app/layout.tsx:16-19` | Verified: constant title | Add |

**Decision (judgment): render hits as anchors.** A conversation hit has an `href` by construction (`/chat?c=<id>`); a destination hit already has a `url`. Rendering both as `<a>` (or the router's `Link`) gives copy-link, open-in-new-tab, context menu and middle-click for free, and keeps plain Enter working through the same navigation. It also makes the "links and back navigation" story true instead of approximate.

**Decision (judgment): add one copy-link action to the open chat, and let the tab title name the conversation.** Both are small and both turn an internal URL into something a person can send. This is the cheapest discovery improvement after conversation hits, and it does not need the rail to change.

## What the fixture run showed

Eighteen checks across eight browser sessions, each with a fresh page and the same synthetic seed. No console error or page error appeared in any run.

| Fixture and action | Observed |
| --- | --- |
| Open `/chat?c=901` | Rail row "Kerberos delegation review #901" highlighted; transcript shows "silver ticket" |
| ⌘J on that page | Dialog, input focused, 23 destinations in 6 groups |
| Query the exact title | "No results found." |
| Query "silver ticket" and "FS01" | "No results found." |
| Query "901" and "#901" | "No results found." |
| Query "Dashboard", press Enter | `/dashboard`; dialog closed; Back returned to `/chat?c=901` |
| Query "ch", press Enter | `/chat?c=901` |
| Query "tool", press Enter | `/function/commands` |
| Query "Engagements" | Tasks, Findings, Assets, Asset Sync, Workspace |
| Query "users" | Interception Rules, Approval Records |
| Query "dashboards" | "No results found." |
| ⌘J, Enter with no query | `/dashboard` |
| ⌘J then Escape (body focus before) | Focus on `body` |
| Click header Search, then Escape | Focus on `body` |
| Focus button, Enter, then Escape | Focus on `body`; next Tab on the sidebar brand |
| Six Tabs inside the dialog | Focus stayed on the input |
| Meta-click "Dashboard" / middle-click | Same-tab navigation / nothing; one page throughout |
| `/chat?c=1` → click #901 → Back | `?c=901` → `?c=1`; new tab on `?c=901` loads the thread |

## Acceptance scenarios

Each row is observable from the UI with a controlled conversation list and one open chat.

| # | Given | When | Then |
| --- | --- | --- | --- |
| 1 | A chat titled "Kerberos delegation review" exists | Type its title in ⌘J | A conversation hit names the title, its agent and its last activity |
| 2 | That chat is open | Press Enter on the hit | The same chat opens; the URL is `?c=<id>` and reloads to it |
| 3 | Several chats share a word | Type that word | Hits are ranked by title match and show enough context to choose without opening each |
| 4 | A query matches no chat and no page | Type it | "No results" names both scopes, and offers "start a new chat" |
| 5 | The palette is open with an empty query | Press Enter | Nothing navigates |
| 6 | The palette is open | Press Tab, Shift+Tab | Focus reaches the results or a visible hint explains the arrow keys |
| 7 | The palette is open | Press Escape | Focus returns to the control that opened it |
| 8 | The header button is focused | Press Enter, then Escape | Focus returns to the header button |
| 9 | A conversation hit is visible | Meta-click or middle-click it | It opens in a new tab at its `?c=` URL |
| 10 | A conversation is open | Use copy link | The copied URL opens the same chat in a new browser |
| 11 | A chat title is long or has punctuation | Search a fragment | The hit still matches, and the row truncates without hiding the agent |
| 12 | Two chats are open in two tabs | Look at the tab titles | Each tab names its conversation |

## An Effect-only design direction

The palette should be a view over two sources with one result type, not a static array with a dialog around it.

**Schema.** `SearchQuery` is a trimmed, non-empty string with a maximum length, refined at the boundary so the endpoint and the input share one rule. `SearchHit` is a union: `DestinationHit { kind: "destination", id, label, group, href }` and `ConversationHit { kind: "conversation", id, title, agentKey, lastActivityAt, snippet: Option<string> }`. `SearchResults { query, hits, truncated }`. A `conversationHref(id)` helper is the only place that builds `?c=`, so the client cannot invent a URL the chat page will not resolve.

**SQL.** Destinations stay a static list filtered by the permission map that already gates routes (`server/server.go:1104-1116`). Conversation titles use the existing `conversations` table (`db/schema.sql:1045-1062`) with a trigram index on `title` for the first version, ordered by `updated_at DESC, id DESC` so ties and recency agree with the rail. Message text waits for a retention rule, then uses `to_tsvector` over `conversation_activities.summary` with a GIN index (`db/schema.sql:1065-1087`), scoped by conversation and tenant, and returns a snippet rather than the whole row.

**HttpApi.** One `GET /api/search?q=&limit=` returns `SearchResults` with conversation hits and destination hits in one payload. The server, not the client, decides which destinations the caller may see, so a hidden page never appears in a result and then 403s. The limit is enforced on the server; `truncated` tells the palette whether to say "more results".

**Atom.** Keep three pieces apart: a `queryAtom` (what the user typed, debounced), a `resultsAtom` keyed by query with a stale-response guard (a late answer for an older query never replaces a newer one), and an `activeHitAtom` derived from the results and the arrow keys. Navigation is an effect triggered by selecting a hit, and every hit renders through its `href`. The empty state reads a recent-conversations atom, not the full list, so opening the palette does not depend on the rail's window.

## The decision for us, and the smallest check

**Decide whether the palette searches message text or only titles.** Titles are cheap, private enough, and explain themselves in a result row. Message text is what users often remember ("the one where we discussed the silver ticket"), but it needs an index, a tenant filter, a retention rule and a snippet policy before it can ship, and a bad snippet can expose tool output from a conversation the user has not opened.

The smallest check is a read-only one on a real deployment: take 50 searches where the user retyped or abandoned the query, and count how many would have matched only message text. If that share is small, ship titles and recency now and revisit text with real demand. If it is large, the index and retention rule are prerequisites, not follow-ups. I could not run it here because the brief excludes the backend and the fixture has no real search traffic.

## What remains unverified

The fixture proves the component's behavior given mocked responses, not the deployed product. Not verified: real search latency and ranking (no search exists to measure), the permission filter in front of destinations, screen-reader announcement of the selected option, IME composition during a query, narrow and mobile layouts where the header control and the dialog have less room, Safari and Firefox shortcut handling, and Ctrl+J on Windows and Linux, where Chrome binds it to Downloads and the page may never see the key. The disabled-item filter and the coming-soon filter are read from the source; no item exercises them at this revision.
