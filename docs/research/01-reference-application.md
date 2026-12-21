# Reference application: ARTEX chat

**Keep the transcript-first chat, its two-pane layout and its reading order. Combine the four preference stores into one service with account, browser and conversation scopes, rethink localization and the transcript's accessibility, and drop the font picker and the preset gallery.**

The chat puts the answer first and keeps navigation alongside it. Users can pin and rename conversations, but navigation search does not cover conversation titles or message text. A long answer can appear as a truncated summary until the reader scrolls near it. The browser checks below distinguish visible behavior from questions that still need a screen reader or a real backend.

## Six browser studies inform the supporting features

| User question | What changed our understanding | Proposed SmartEx rule |
|---|---|---|
| [Which model answered?](10-model-choices.md) | A failed catalog load can make a pinned choice look like Default. | Preserve the requested choice and show the answering model separately when known. |
| [How much did this conversation use?](11-usage-economics.md) | Fetching older history changed the displayed total without a send. | Count usage independently of loaded messages and distinguish estimates from bills. |
| [Can I find this chat again?](12-search-discovery.md) | The palette could not find even the open chat by title. | Start with recent conversations and title matches. Measure the need for full-text search separately. |
| [Which settings follow me?](13-personalization.md) | Send mode synced across tabs, but theme changes needed a reload in the other tab. | Separate account defaults from device appearance and conversation choices. |
| [Can I change languages mid-draft?](14-localization-accessibility.md) | Switching languages reloaded the page and erased unsent text. | Preserve the draft and update labels in place. |
| [Can I still read at tablet widths?](15-application-shell.md) | At 768 px, two open rails left 144 px for the thread. | Collapse global navigation first and keep the thread list accessible. |

Scope is the standalone chat page, the transcript renderer it shares, the preference surfaces and the localization layer. Task chat, triggers, approvals, tool execution and every security control are excluded; tool rows appear here only as presentation, never as automation. Evidence is the clone at `521e0121694664128d6d6bde0832a51fe9b12a84` (`ARTEX/`); paths and line numbers are from that revision. [Conversational experience](02-conversational-experience.md) already covers what survives a reload, a stop, a side question and a return visit, and this catalog links to it instead of restating it.

## Ten user questions decide what the chat must do

| The user asks | Capability that answers it | Evidence at this revision | Confidence | Decision |
| --- | --- | --- | --- | --- |
| Where do I write, and what does Enter do? | One composer, a send-key preference, an IME guard | `web/src/app/(main)/chat/page.tsx:132-262`; `web/src/lib/chat-send-mode.ts:61-66` | High | Keep |
| Can I start typing before naming a thread? | Conversation created on first send | `chat/page.tsx:388-402`, `:1200-1210` | High | Keep |
| Can I find a thread again? | Rail with pin, inline rename, agent filter, bulk delete | `chat/page.tsx:885-1052`, `:1376-1445` | High | Combine filter with grouping |
| Can I search what was said? | Nothing: search covers navigation only | `web/src/app/(main)/_components/sidebar/search-dialog.tsx:40-71` | High | Rethink |
| What does an answer look like? | GFM Markdown, styled tables, plain code, image policy | `web/src/components/markdown.tsx:70-134`; `markdown.test.mjs` | High | Keep; rethink code blocks |
| Whose turn is which, and when? | Right-aligned bubble, avatar, `<time>`, full-width answer | `web/src/components/transcript.tsx:616-723`, `:139-158` | High | Keep; rethink one formatter |
| Can I read a long answer later? | Body fetched on approach, sticky bottom | `transcript.tsx:616-640`, `:689-700`; `scroll-to-bottom-button.tsx` | High | Keep; rethink copy and print |
| Can I make it mine? | Theme, preset, font, layout, language, send key | `layout-controls.tsx:29-345`; `preferences-config.ts:68-90`; `chat-send-mode.ts` | Medium | Combine per account; drop the font |
| Can I read it in my language? | Nine locales, `Intl`, `lang` | `web/src/i18n/index.ts:1-119`; `locales/*.json` | High | Keep the checker; rethink the keys |
| Can I use it with a keyboard and a screen reader? | Focus rings, combobox, dialogs, shortcuts | `ui/button.tsx:8`; `mention-textarea.tsx:153-206`; `search-dialog.tsx:73-102` | Medium | Keep the strong parts; rethink the transcript |

## How to read the evidence

**Inspected** means I read the code at this revision. **Tested** means the repository's own test asserts it; I name the file. **Ran** means I executed it today and report the result. **Judgment** is SmartEx's choice, not ARTEX behavior. Confidence is High when code and a test agree or I ran the path, Medium when only code was read, Low when I inferred it from adjacent code.

Decisions use four words. **Keep** copies the behavior. **Rethink** keeps the goal and changes the mechanism. **Combine** merges two overlapping mechanisms into one. **Drop** leaves it out. A decision applies to the rewrite, not to ARTEX's own backlog.

Two conventions recur. The chat page is a client component, so everything below is browser-rendered (`chat/page.tsx:1`, `"use client"`). And one `Transcript` component draws both the chat and the task console, with a `chat` flag that changes whether `text` rows count as an answer (`transcript.tsx:729-770`; used at `chat/page.tsx:838` and `function/tasks/detail/_tabs/sessions-tab.tsx:1774`), so a presentation change lands in both places.

## The chat is one page, and the rail is deliberately secondary

**A desktop user gets an 18rem rail and the rest of the width for the answer; a narrow user gets a 10–15rem rail stacked above it, and nothing else competes for attention.** The page is a single grid (`chat/page.tsx:1374`) that switches at the `md` breakpoint. The landing state is a draft: agent picker, composer, model row, and one sentence naming the agent (`chat/page.tsx:358-478`). A conversation is created only when the first message or the first attachment needs an id (`:393-395`, `:411-413`).

The rail is busier than the thread. It offers a new-conversation button, an agent filter with per-agent counts, a selection mode with a header checkbox and a counted confirmation dialog, a pinned block above per-agent groups, and 100-row paging (`chat/page.tsx:1376-1445`, `:1459-1525`; `chat/_state/chat-page.reducer.ts:13`). Each row carries a title, the agent, a local timestamp, the numeric id and a running badge; double-click starts a rename that commits on Enter or blur and cancels on Escape (`:947-964`); the overflow menu holds rename, pin and delete with a confirmation dialog (`:1003-1045`). The reducer tests cover the parts that are easy to break: a new conversation lands above the first unpinned row and clears a filter that would hide it, a filter change resets paging and selection, a deleted row leaves the selection, and a partially failed bulk delete keeps the mode open for a retry (`chat/_state/chat-page.reducer.test.mjs:9-65`).

| Capability | Evidence | Confidence | Decision |
| --- | --- | --- | --- |
| Two-pane rail and thread, stacked below `md` | `chat/page.tsx:1374`; `hooks/use-mobile.ts:3-20` | High | Keep |
| Draft that becomes a thread on first send | `chat/page.tsx:388-402` | High | Keep |
| Pin, inline rename, delete with confirmation | `chat/page.tsx:947-1045` | High | Keep |
| Bulk selection and counted delete | `chat/page.tsx:1401-1445`; reducer tests | High | Keep |
| Agent filter with counts, and per-agent groups | `chat/page.tsx:1215-1250`, `:1479-1500` | High | Combine |
| Text search across conversations | Absent; `search-dialog.tsx:40-71` indexes navigation | High | Rethink |

**Decision (judgment): combine the filter and the grouping.** The rail already groups rows by agent and then offers a control that hides every other group. One affordance, either a group header that acts as a filter or a filter that collapses the rest, does the same job with half the state. The reducer's filter-reset test exists because those two mechanisms interact.

**Decision (judgment): add conversation search before adding more rail features.** The only search in the product is `⌘J`, and it lists dashboards and settings, not conversations (`search-dialog.tsx:40-71`). A user with fifty threads has pin, rename, one agent filter and scroll. That is the largest missing capability in this surface.

**Decision (judgment): rethink the draft upload.** Picking a file before the first message creates the conversation, uploads into it and hands the typed text to the real view (`chat/page.tsx:411-413`). If the user then closes the tab, an empty, titleless conversation stays in the rail. Creating on send and treating the upload as a pending attachment removes that state.

## Presentation puts the answer first and hides what it has not fetched

**The transcript reads as messages, not rows, because grouping happens in the renderer and the answer is never collapsed.** Consecutive steps from one agent coalesce into a message; `result` (and, in chat, `text`) becomes a full Markdown answer; tool calls pair with their results by id rather than by adjacency; planner rounds become dividers (`transcript.tsx:91-135`). A human turn is a right-aligned bubble with an avatar, attachment chips and a timestamp (`:616-684`); the answer is a full-width muted block with Markdown and a timestamp (`:689-723`). Errors render verbatim as pre-wrapped text, not Markdown (`:714-716`).

Markdown is GitHub-flavoured with hand-styled tables, lists, blockquotes and rules (`markdown.tsx:70-116`). Two limits matter for a security product. Code blocks are monospace text with no language label, no highlighting and no copy button (`:23-35`); the shared `CopyButton` exists but only the findings views use it, and LLM records carry their own copy (`components/copy-button.tsx:25`; `app/(main)/function/llm-records/page.tsx:63`). And `h1`–`h4` render as styled `div`s unless a caller asks for semantic headings (`markdown.tsx:118-124`), which the chat does not, so a long answer has no heading structure for a screen reader to navigate. The Markdown test asserts exactly that: the report outline gets real headings, the default does not (`markdown.test.mjs:6-47`).

Remote images never render; they become a link with the alt text and URL, and only same-origin `/api/` and `/uploads/` paths load (`markdown.tsx:37-102`; four of its five tests cover image handling). Treat that as a presentation rule here; the policy behind it is out of scope.

Timestamps are `<time datetime>` with the full value in `title` and a short 24-hour display without a year (`transcript.tsx:139-158`). The rail asks `toLocaleDateString` for hour and minute (`chat/page.tsx:991-998`), which V8 honours as 12-hour time: the same conversation shows `12/20, 05:05 AM` in the rail and `12/20, 05:05` in the thread. The rail renders it at 11px, the thread at 10px.

Bodies are fetched lazily. A user turn or answer fetches its full text only when it comes within 400px of the viewport, and until then the markup holds the server's truncated first line (`transcript.tsx:50-76`, `:630-644`, `:692-705`). That is the right trade for opening a long thread, and it has a cost: selecting the whole thread, or printing it, captures summaries for everything the reader has not scrolled past. I confirmed the truncated body in rendered markup; see the checks below.

| Capability | Evidence | Confidence | Decision |
| --- | --- | --- | --- |
| Grouped turns, answers never collapsed | `transcript.tsx:91-135`, `:689-723` | High | Keep |
| GFM Markdown with styled tables and lists | `markdown.tsx:70-134`; `markdown.test.mjs` | High | Keep |
| Code blocks without language, highlight or copy | `markdown.tsx:23-35`; `copy-button.tsx:25` | High | Rethink |
| Headings as `div`s in chat | `markdown.tsx:118-124`; `markdown.test.mjs:47` | High | Rethink |
| Timestamp with machine value and full title | `transcript.tsx:139-158` | High | Keep |
| Two different timestamp formats and no year | `transcript.tsx:149-156`; `chat/page.tsx:991-998` | High | Rethink |
| Body fetched on approach, summary before that | `transcript.tsx:50-76`, `:630-644` | High | Keep |
| Copy or print of an unscrolled thread is lossy | Same, confirmed by rendering | High | Rethink |

**Decision (judgment): one timestamp formatter, with the year when it is not this year, and the locale's own hour cycle.** The transcript hard-codes `hour12: false` (`transcript.tsx:154`), which is a product choice applied to every locale, and the rail reaches for a different API that produces a different answer. One formatter removes both.

**Decision (judgment): make code and answers copyable from the server, not the DOM.** A copy button per answer and per code block is table stakes for a security tool; taking the text from the fetched body rather than the rendered node also fixes the truncation above.

**Decision (judgment): use real headings in chat answers.** The default exists for compact surfaces; a chat answer is the document the reader came for. Passing `semanticHeadings` costs one prop and gives screen-reader users a table of contents.

## Preferences are per browser, not per person

**Four mechanisms hold "how I like it", and none of them knows who I am.** The layout panel writes seven keys to browser cookies (`preferences-config.ts:68-90`; `preferences-storage.ts:14-18`); the send-key preference writes one key to localStorage through its own subscription (`chat-send-mode.ts:25-52`); the last conversation and the collapsed agent groups are read and written directly (`chat/page.tsx:82`, `:86`, `:1173-1210`); and the model and turbo flag live on the conversation row on the server (`chat/page.tsx:512-536`). The panel's own copy calls it a dashboard: "Customize your dashboard layout preferences" (`layout-controls.tsx:141-146`).

| Key | Values | Stored | Evidence |
| --- | --- | --- | --- |
| Theme mode | light, dark, system | cookie | `preferences-config.ts:69`, `:83` |
| Theme preset | default, brutalist, neon, soft-pop, tangerine | cookie | `lib/preferences/theme.ts:15-56` |
| Font | 18 families | cookie | `lib/fonts/registry.ts:77-95` |
| Content layout | centered, full width | cookie | `preferences-config.ts:72`, `:86` |
| Navbar, sidebar style, collapse | sticky/scroll; inset/sidebar/floating; icon/offcanvas | cookie | `layout-controls.tsx:241-330` |
| Language | nine locales | localStorage, own key | `i18n/index.ts:31`, `:111-119` |
| Send key | Enter, Ctrl/Cmd+Enter | localStorage, own key | `chat-send-mode.ts:13-14` |
| Last conversation, collapsed groups | id, agent keys | localStorage, direct | `chat/page.tsx:82`, `:86` |
| Model, turbo | profile id, boolean | conversation row | `chat/page.tsx:512`, `:529-536` |

The panel is a popover anchored to the profile menu, with a restore-defaults action (`layout-controls.tsx:118-126`; `nav-user.tsx:69-88`). Theme mode follows the system and re-applies when the media query changes (`lib/preferences/theme-utils.ts:11-22`, `:28-42`). A boot script applies the saved attributes before hydration so the first paint has no theme flash (`scripts/theme-boot.tsx:1-113`). It validates only the mode: any other saved string is written to the document as-is (`:81-101`). The store repairs an unknown preset after hydration, and that repair is tested (`layout-utils.test.mjs:5-20`), but the first frame is wrong. I verified the gap directly; see the failure cases below.

The font picker is the clearest thing to drop. At this revision every sans entry in the registry resolves to the same Geist variable file and both mono entries to the same Geist Mono file, under a committed comment that says `TEMPORARY: offline build fallback` (`lib/fonts/registry.ts:1-76`). Choosing Inter changes `data-font` and the label, not the typeface; only Geist Pixel Square ships a distinct face. That is an artifact of this clone's offline build rather than necessarily the shipped product, so the drop rests on the product judgment, not the bug: 18 families is a support surface with no question behind it.

The send-key preference is the one chat preference that is well specified: a stored choice, an IME guard so Enter while composing never sends, Ctrl or Cmd accepted on macOS, same-tab listeners plus the cross-tab `storage` event, and a card that says it lives only in this browser (`chat-send-mode.ts:1-66`; `system/settings/page.tsx:927-962`). It sits in system settings, not next to the composer.

**Decision (judgment): combine the four mechanisms into one preferences service with three scopes.** Account preferences (theme, language, send key) follow the person across browsers; browser preferences (last conversation, collapsed groups) stay local; conversation preferences (model) stay on the row. The config already models per-key persistence (`preferences-config.ts:1-14`), so the shape exists; only the account scope and the server write are missing.

**Decision (judgment): keep the boot script and give it the same allow-lists the store uses.** A theme flash is a real defect, and the store already knows the valid values. The failure is that the boot path and the store validate different things.

**Decision (judgment): drop the font picker and the preset gallery; keep light/dark/system and the sidebar collapse.** The font list is scaffolding that ships as a control, and five brand palettes are a support surface with no product question behind it. The panel's remaining layout knobs are generic dashboard chrome; a chat product needs the composer, the language and the theme.

## Localization is a client-side layer over English source keys

**English text is the key, eight dictionaries translate it, and the browser chooses.** `t("System logs")` looks the string up in the active dictionary and falls back to the key, so a missing entry shows English instead of breaking; only `{name}` placeholders are interpolated (`i18n/index.ts:1-11`, `:105-109`). Nine locales are registered, English has no dictionary, and the browser downloads only the active file before any module that calls `t()` runs (`:19-29`, `:89-99`). Detection prefers a saved `artex.locale`, then the browser's language list, matching the full tag and then the base language, with Traditional Chinese for `zh-Hant`, TW, HK and MO (`:58-82`). With no `window`, as in a prerender or on the server, it returns English (`:60`).

| What | How it works | Evidence |
| --- | --- | --- |
| Dictionaries | 8 files × 3004 entries; English is the key | `src/i18n/locales/*.json`; checker output |
| Coverage check | TS AST finds literal `t()` keys; every dictionary must hold every key and every placeholder | `scripts/check-i18n.mjs:40-56`; `scripts/i18n-keys.mjs` |
| Runtime behavior | detection, persistence, fallback, prototype-safe lookup, one dictionary per load, failed download stays English | `scripts/i18n.test.mjs` (20 tests) |
| Document language | `document.documentElement.lang` set after the dictionary loads | `i18n/index.ts:101` |
| First paint | Initial `lang="en"`, no visible text in the exported chat HTML | [Browser and export evidence](14-localization-accessibility.md) |
| Switching | writes the key and reloads the page | `i18n/index.ts:111-119` |
| Dates and numbers | one `intlLocale` per locale, used by formatters | `i18n/index.ts:46-56`, `:87`; `lib/format.ts` |
| Scope | interface only; data, user content, model output and tool output are untouched | `src/i18n/README.md` |

The checker is the strongest part. `npm run test:i18n` reported 2920 literal keys checked against 3004 entries in each of eight dictionaries, then ran 20 runtime tests; all passed. I also ran the checker against a mutated copy: renaming a placeholder to `{identifiant}` failed with `fr.json: placeholder mismatch for "Task #{id}"`, and deleting a key failed with `fr.json: missing "Task #{id}" (dictionary parity)`, both exit 1. The 84 entries beyond the literal keys are dynamic keys such as `info`, `warn` and `tool_use`, which the dictionaries do carry; the checker cannot require a new one, because it only sees literals.

Two costs follow from English-as-key. Any copy edit orphans eight translations, and the build fails until all eight are updated, because a literal key that no dictionary holds is an error. And there is no plural or select form: `{count} tasks` works for the eight locales shipped, and would be wrong for the first locale that needs three plural forms.

**Decision (judgment): keep the checker, the lazy per-locale files and the English fallback; rethink the key scheme.** Stable keys with ICU messages give plural and select rules, let copy change without touching eight files, and still allow a source-language fallback. The checker survives the change almost as-is; it would compare message IDs instead of English strings.

**Measure when the selected language becomes available.** The initial document declares `lang="en"`. Whether users see or hear English before the dictionary loads depends on rendering and timing. Compare the current approach with server-side locale selection before choosing one.

**Decision (judgment): stop reloading to change language.** The reload discards the composer draft and any open panel, which the other brief already treats as a loss (`02-conversational-experience.md`). Applying a dictionary in place is the same amount of state and no lost work.

The documentation has drifted from the code: the German README lists six locales and says all Chinese variants use Simplified, while the English README and `LOCALES` list nine with a Traditional dictionary (`src/i18n/README.de.md`; `README.md`; `i18n/index.ts:19-29`). Nothing checks the prose.

## Accessibility is strong in the composer and thin in the transcript

**The input path is the best-built accessibility work in the clone; the transcript is the weakest.** The mention picker is a real combobox: a labelled textarea, `aria-autocomplete`, `aria-expanded`, `aria-controls`, `aria-activedescendant`, a `listbox` with `option` and `aria-selected`, and Arrow, Enter, Tab and Escape handling that yields to the IME (`mention-textarea.tsx:153-206`, `:246-266`). The send-key guard refuses to submit while composing (`chat-send-mode.ts:61-66`), and the picker's own key handler refuses too (`mention-textarea.tsx:154`).

The component library carries the rest. Buttons, inputs, selects and checkboxes all share a `focus-visible` ring (`ui/button.tsx:8`, `ui/input.tsx:11`), dialogs and sheets give their close control a screen-reader label (`ui/dialog.tsx:86`, `ui/sheet.tsx:93`), the sidebar toggle is named (`ui/sidebar.tsx:289`), and the rail names its per-row controls after the conversation they act on (`chat/page.tsx:943`, `:1009`). The agent group header is the one disclosure in the chat surface that exposes its state (`chat/page.tsx:1069`); the sidebar's own collapsibles inherit `aria-expanded` from the component library (`ui/collapsible.tsx:11-20`). `⌘J` or `Ctrl+J` opens search, ignores the shortcut while typing in a field, and closes on a second press (`search-dialog.tsx:73-75`, `:90-102`, `:150-161`).

The transcript is where the gaps are, and I verified two of them by rendering it:

- **No live region in the rendered transcript.** The markup contains neither `aria-live` nor `role="status"`. The visible cue is the text "Live streaming…" and three bouncing dots (`transcript.tsx:820-829`). Screen-reader behavior remains untested.
- **No disclosure state.** Tool and message rows are buttons that open a detail pane, with a chevron as the only signal; neither carries `aria-expanded` (`transcript.tsx:493-502`, `:566-576`), unlike the rail's group header.

Three more are visible in the code. Reduced motion is honoured only by the scroll-to-bottom jump (`scroll-to-bottom-button.tsx:158-162`); the live chip pulses and the dots bounce regardless (`chat/page.tsx:119-126`; `transcript.tsx:823-825`). Icon-only controls are inconsistent: send has a title and an `aria-label`, while upload, stop and remove-attachment have a title only (`chat/page.tsx:191`, `:222`, `:245`, `:253-254`). And there is no skip link, so a keyboard user crosses the whole sidebar before reaching the thread; `rg "Skip to"` finds nothing. The chat surface and transcript use 9–11px text in 16 class occurrences, several at reduced opacity, which is hard to read and hard to enlarge.

**Decision (judgment): keep the combobox, the focus system, the dialogs and the shortcut exactly as they are.** They are better than most products ship and cost nothing to port.

**Decision (judgment): treat the transcript as a first-class accessibility surface.** One polite live region around the streaming answer, `aria-expanded` on every disclosure, a real heading level for answers, and a name on every icon button are four small changes that cover the whole reading experience.

**Decision (judgment): apply reduced motion once, globally.** One media query that disables the decorative animations beats a check inside one scroll handler.

## What the tests already guard, and what I ran

The repository tests the parts that are pure functions, and almost nothing that renders. I installed the clone's own dependencies and ran the suites that cover this scope:

| Suite | Covers | Result |
| --- | --- | --- |
| `npm run test:i18n` | checker over 8 dictionaries, then 20 runtime tests | 2920 keys × 8 pass; 20/20 |
| `npm run test:reducers` | chat page and view reducers, draft reducer, layout-utils, pagination, clipboard focus | 228/228 |
| `npm run test:markdown` | headings, tables, images, `sameOriginImageSrc`, finding reports | 14/14 |
| `npm run test:theme-colors` | preset CSS parsing and light/dark separation | 8/8 |
| `npm run test:scroll-to-bottom` | sticky scroll, prepend preservation, reduced-motion jump | 8/8 |
| `npm run test:chat-mentions` | mention search and token helpers | 3/3 |
| `npm run test:http-href` | link schemes allowed in rendered Markdown | 2/2 |

283 tests passed. They prove the reducers, the dictionary contract, the Markdown rules and the scroll math at this revision. They do not prove the rendered UI: only the Markdown, scroll and pagination suites render a component, and no test mounts the chat page, the composer or the transcript.

Three behaviors have no test at all and are worth naming as gaps: the send-key binding (`chat-send-mode.ts` has no test file), preference persistence and the boot script (only the post-hydration repair is tested), and every accessibility property above. The rail's date formatting, the truncation of unfetched bodies and the icon-button names are also untested.

## The failure cases I verified

I rendered the real `Transcript` and the real boot script with the repo's own loader and asserted the markup, using a scratch test I deleted afterwards. Four checks held:

1. **A streamed answer has no live region.** The markup contains `<time>`, a Markdown table, the text `Live streaming…`, and no `aria-live` and no `role="status"`.
2. **Tool disclosure exposes no state.** No `aria-expanded` appears anywhere in the transcript, while the rail's group header has one.
3. **An unfetched answer renders its summary.** A long answer whose body is fetched only on approach appeared in the markup as its truncated summary, so a copy of the page before scrolling is lossy.
4. **The boot script trusts unknown preferences.** With `theme_preset=retired-preset`, `font=gone-font` and four other invented values, the script wrote every one to the document while validating `theme_mode` correctly; the store repairs the preset only after hydration.

These checks establish what the markup contains. They do not measure keyboard navigation, announcements, visible flashes or printed output. A complete export should use the full message text even when the view shows only a summary.

## A delayed dictionary leaves the chat blank

With `zh-CN` saved, the [Chrome fixture](14-localization-accessibility.md) showed Chinese first at 293 ms. A three-second delay pushed that to 3,282 ms. English appeared only when the dictionary failed. These timings describe the fixture. Screen-reader announcements and production server rendering remain unverified.

## Gaps this catalog cannot close

| Gap | Why it matters | What would close it |
| --- | --- | --- |
| No conversation search | Fifty threads are navigable only by pin, rename, one agent filter and scroll | A design for search across titles and message text, with its indexing and retention cost |
| No copy or export of an answer | The primary artifact cannot leave the page intact | A decision on copy, print and export, and where the text comes from |
| Preferences have no account scope | A new browser loses theme, language and send key | The account preference record and its sync rules |
| Localization is client-only | A slow dictionary delays the first visible text | Compare a localized server response with the static export |
| No plural rules | The first Slavic or Arabic locale breaks `{count} tasks` | Stable keys with ICU messages |
| No right-to-left locale | `DirectionProvider` exists but is unused, and utilities are physical | A decision to support or exclude RTL before translating |
| Transcript accessibility | No explicit live region or expanded state in the rendered transcript | Check announcements and disclosure state with a screen reader |
| Rendering is untested | No test mounts the chat page, composer or transcript | A component test harness for the chat surface |

## References

- `ARTEX/web/src/app/(main)/chat/page.tsx`: page grid, draft, thread, composer, rail, restore and polling.
- `ARTEX/web/src/app/(main)/chat/_state/`: chat page, view and draft reducers and their tests.
- `ARTEX/web/src/components/transcript.tsx`: grouping, bubbles, answers, tool rows, timestamps, live indicator.
- `ARTEX/web/src/components/markdown.tsx` and `markdown.test.mjs`: GFM rendering, headings, images, code.
- `ARTEX/web/src/components/mention-textarea.tsx`: combobox semantics and keyboard handling.
- `ARTEX/web/src/components/scroll-to-bottom-button.tsx` and its test: sticky scroll and reduced motion.
- `ARTEX/web/src/i18n/index.ts`, `README.md`, `locales/*.json`: detection, lookup, switching, dictionaries.
- `ARTEX/web/scripts/check-i18n.mjs`, `i18n-keys.mjs`, `i18n.test.mjs`: the coverage contract.
- `ARTEX/web/src/lib/preferences/`, `ARTEX/web/src/stores/preferences/`, `ARTEX/web/src/scripts/theme-boot.tsx`: preference config, persistence, boot, theme.
- `ARTEX/web/src/lib/fonts/registry.ts`: the font registry and its offline fallback.
- `ARTEX/web/src/lib/chat-send-mode.ts` and `src/app/(main)/system/settings/page.tsx`: send-key preference.
- `ARTEX/web/src/app/(main)/_components/sidebar/`: preference panel, profile menu, `⌘J` search.
