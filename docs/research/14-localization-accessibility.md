# Localization and accessibility: the locale belongs to the request, the transcript to assistive technology

**Render the chosen language on the server and treat the transcript as the accessibility surface.** Today the standalone chat ships HTML with no interface text at all and `lang="en"` for every locale, then waits for a 238 KB dictionary before the first character appears; a failed dictionary silently reverts to English, and changing language reloads the page and destroys the draft. Measured at this revision, the English window is a blank screen whose length is the dictionary's download. The composer is the best accessibility work in the clone and should be kept as-is; the transcript is where a reader loses headings, disclosure state and any announcement that an answer is arriving or finished.

Scope is the standalone regular chat at ARTEX `521e0121694664128d6d6bde0832a51fe9b12a84`: the `/chat` route, its shell and rail, the transcript, the composer's combobox, the preferences panel's language control, and the side-question panel as a localization surface. Task chat, triggers, approvals, admin screens and every offensive workflow are excluded. Paths are relative to `ARTEX/web/` unless noted. No application change is proposed here.

The browser evidence is a private copy of `web/` at that revision, served by `next dev` with the repository's own mock API (`NEXT_PUBLIC_MOCK=1`), driven by headless Chrome over CDP at 1440 × 1000. One line of the copy's mock was changed so `GET /conversations/1/messages` reports `running: true`, which renders the live indicator and the Stop button without running any task; nothing else in the copy differs from the revision. A second copy was built with `NEXT_EXPORT=1` and served as static files by `python3 -m http.server` (no compression) to measure a cold, throttled first load. No ARTEX backend, database, `.env`, live model or shared service was used, and the copies are deleted afterwards.

## How to read the evidence

**Observed** means I ran it in a browser against the real page and report what rendered. **Reference** is what the source says at this revision. **Inferred** is reasoning from the code or the observed DOM, not a measurement. **Judgment** is SmartEx's choice, not ARTEX behaviour. Decisions use four words: **keep**, **change**, **add**, **defer**. A **component/HTML** claim is proved by markup or the accessibility tree; a **screen-reader** claim would need a real VoiceOver or NVDA run, and none was done here.

| Claim | Status | Evidence |
| --- | --- | --- |
| The shipped HTML contains no interface text, in any locale | Observed | Static export `chat/index.html`: 23,736 bytes, 0 visible characters, `lang="en"` |
| The first visible text waits for the dictionary | Observed | 3,000 ms delayed chunk: blank until 3,219 ms, Chinese text at 3,282 ms |
| A failed dictionary renders English and says nothing | Observed | Chunk request failed twice; English UI at 881 ms, `lang="en"`, no notice |
| Changing language reloads and drops the draft | Observed | Typed draft gone after the switch; URL and locale preference kept |
| The transcript has no live region and no busy state | Observed | No `aria-live`/`role=status`/`aria-busy` inside the transcript at full load |
| Tool disclosures expose no expanded state | Observed | AX tree: three transcript disclosure buttons, `expanded` absent |
| The transcript has no headings | Observed | One `h2` on the page, the closed command palette's title |
| 50 tab stops precede the composer, no skip link | Observed | 50 Tab presses, all named, focus ring visible; `rg "Skip to"` finds nothing |
| Reduced motion does not stop the decoration | Observed | `prefers-reduced-motion: reduce` matched; 4 animations still running, 63 elements still transition |
| Message text, commands and titles inherit the UI language | Observed | `lang` absent on message, tool command, agent name, conversation title, model name |
| The side panel is fully localized and its controls are named | Observed | `<section aria-label="旁路提问面板">`, three named icon buttons, named textarea |
| A streamed side answer is not announced | Inferred | No live region on the answer body; `role="status"` covers only the preparation line |
| VoiceOver/NVDA output, order and repetition | Unverified | No screen reader was run |

## The decision

**Two decisions, one per half of the brief.**

1. **The locale is a request property, not a client afterthought.** The server reads it from a cookie it sets, renders the first HTML in that language, and answers with `Content-Language` and a matching `lang`. Changing language fetches the new catalog and swaps it in place, with no reload. The per-locale file and the English fallback stay; the reload and the client-only choice go.
2. **The transcript is the accessibility surface.** One polite live region that announces a turn's start and its settled text, `aria-busy` while a turn streams, `aria-expanded` on every disclosure, real heading levels inside an answer, a name on every icon control, one global reduced-motion rule, and a skip link past the rail. The composer's combobox, focus system and dialogs are already better than most products ship and are kept unchanged.

Why the first decision is forced rather than preferred: at this revision the server cannot know the locale (`i18n/index.ts:60` returns English without a `window`), so every deployment mode ships `lang="en"` and no translated text, and the client pays the full catalog download before its first render (`i18n/index.ts:98`). A rewrite that server-renders and keeps this design reproduces the blank window and the wrong document language; it cannot inherit the current behaviour and improve it.

Why the second is forced: a screen reader has nothing to attach to. There is no live region around the streaming answer (`transcript.tsx:818-829`), no busy state, no expanded state on the disclosures (`transcript.tsx:493`, `:566`), and no heading inside an answer, because `h1`–`h4` render as `div`s unless a caller opts in and the chat does not. Those are markup facts, not judgments.

## What localization does today

**English source text is the key, eight dictionaries translate it, and the browser chooses after the page has already been sent.** `t()` looks the string up in the active dictionary and falls back to the key (`i18n/index.ts:105-109`); only `{name}` placeholders are interpolated. Nine locales are registered and English has no dictionary (`:19-29`, `:35-44`). Detection prefers a saved `artex.locale`, then the browser's language list, matching the full tag and then the base language, with Traditional Chinese for `zh-Hant`, TW, HK and MO (`:58-82`).

| Element | Behaviour at this revision | Evidence |
| --- | --- | --- |
| Initial document language | `lang="en"`, hard-coded in the root layout | `app/layout.tsx:26` |
| Locale resolution | Client only; no `window` means English | `i18n/index.ts:58-82` |
| Catalog load | Top-level `await` on a dynamic import; the whole client module graph waits | `i18n/index.ts:89-98` |
| Document language after load | Set once, after the catalog resolves | `i18n/index.ts:101` |
| Failure | The import's rejection is caught, the dictionary is empty, the UI is English and `lang` becomes `"en"` | `i18n/index.ts:89-96`, `:101` |
| Switching | Writes the key and reloads the page | `i18n/index.ts:111-119` |
| Dates and numbers | One `intlLocale` per locale, used by the rail, the transcript and `formatBytes` | `i18n/index.ts:46-56`; `chat/page.tsx:991-998`; `transcript.tsx:147-155` |
| Interface strings | Every visible string in the chat surface goes through `t()`; no literal `title`/`aria-label` and no bare JSX text node turned up in the three chat files | `rg` over `chat/page.tsx`, `transcript.tsx`, `side-question-workspace.tsx`; strings built inside expressions were not audited |
| Browser tab and metadata | Static English, every locale | `app/layout.tsx:16-18` |

The catalog is a real cost: the Simplified Chinese chunk is 237,856 bytes raw and 89,843 bytes gzipped. Because the import is top-level awaited, that file is on the critical path before *any* interface renders.

## The English window is a blank window

Doc 01 left one experiment open: how much English a non-English reader sees before the chosen language loads. The answer at this revision is none, and the cost is a blank screen rather than a flash of English. Two mechanisms produce it. The whole `(main)` layout renders `null` until a client-side auth check resolves (`(main)/layout.tsx:35`, `:60`), and every route that calls `t()` sits behind the catalog's top-level await, so React cannot paint a shell either.

Timeline at 1440 × 1000, `zh-CN` saved, warm dev server, no throttling:

| Time | `lang` | Visible text | Event |
| --- | --- | --- | --- |
| 56 ms | `en` | 0 characters | first paint, blank |
| 174 ms | `zh-CN` | 0 characters | catalog resolved, language set before any text |
| 293 ms | `zh-CN` | 221 characters, Chinese | sidebar and rail appear |
| 308 ms | `zh-CN` | | first contentful paint |

The order is right even though the mechanism is fragile: `lang` is corrected 119 ms before the first character. Nothing English is ever painted, so a sighted reader sees a blank frame and then Chinese. **Inferred:** a screen reader starting at load announces the English document title with the browser's default voice, because the title is static English and `lang` changes only after the module runs.

Delaying the dictionary chunk by 3,000 ms moves the blank window by exactly that much, and it also holds the `load` event:

| Scenario | `lang` while blank | First text | `load` |
| --- | --- | --- | --- |
| No delay | `en` for 174 ms | 293 ms | 168 ms |
| Chunk delayed 3 s | `en` for 3,219 ms | 3,282 ms | 3,218 ms |
| `en` locale, no dictionary | `en` throughout | 538 ms | 438 ms |

The three rows are separate runs on a warm dev server, two of them concurrent; only the delayed row's own delta is a controlled measurement. The absolute numbers are not a performance budget.

**Observed.** In the delayed run the document was empty and `lang="en"` from 0 to 3,219 ms; the catalog then arrived, `lang` became `zh-CN`, and Chinese text painted 63 ms later. The `load` event fired at 3,218 ms, so the catalog blocks the page's own load signal, not just its text.

A cold, throttled load of the static export (150 ms RTT, 1.6 Mbps down, cache disabled) puts the same gap in seconds:

| Locale | First text | First contentful paint | Transfer |
| --- | --- | --- | --- |
| `zh-CN` | 11,447 ms | 11,464 ms | 2,340,246 bytes |
| `en` | 10,299 ms | 10,312 ms | 2,102,090 bytes |

Both locales wait seconds, because the application's own JavaScript dominates; the catalog adds about 1.1 s and 238 KB on top, uncompressed. The exported HTML is the part that decides the first paint, and it contains nothing: `out/chat/index.html` is 23,736 bytes with 0 visible characters and `lang="en"`. The dev server's response is the same shape. So the shipped document is an empty document that claims to be English, in every locale.

**Judgment: the blank window is worse than the English flash it replaced.** A reader on a slow link gets no text and no skeleton for several seconds, and the document claims a language it does not display. Server-side locale selection removes both at once.

## The fallback is silent, and the switch is destructive

**Observed.** I failed the dictionary chunk request for `zh-CN`. The browser requested it twice and both requests failed. The page then rendered the full interface in English at 881 ms with `lang="en"` and no banner, toast or inline note. The saved preference stayed `zh-CN`, so a reload retries the same failing download. The fallback itself is correct and matches `i18n/index.ts:89-96`; what is missing is that the reader is never told their language did not load.

**Observed.** With `draft survives switch? 草稿` typed into the thread composer, I opened the profile menu, chose Preferences, opened the Language select and picked 简体中文. The page reloaded. Afterwards: `lang="zh-CN"`, the interface in Chinese, the URL still `/chat?c=1`, `artex.locale=zh-CN` saved, and the composer empty. The draft was gone from the textarea and from the page.

| Gesture | Draft | Locale | Position | Preferences panel |
| --- | --- | --- | --- | --- |
| Switch language in an open thread | Lost | Saved and applied | URL kept | Closed by the reload |

The loss is the reload (`i18n/index.ts:118`), not the language change: the same switch performed by swapping a catalog would leave the draft, the chips and the open panel untouched. The composer brief already prices the reload's cost for a draft (`05-composer-recovery.md`); this adds the panel and the scroll position to the bill.

## What is localized, what is data, and what is neither

**The interface is fully localized; the content is not marked, and the metadata never is.** In a `zh-CN` document, the user message, the `bash` command, the agent name, the conversation title and the model name all have no `lang` attribute and inherit `zh-CN` from the root. A screen reader using a Chinese voice reads `curl -s https://admin.acme.com/login | grep -Eo 'element-ui|captcha|csrf'` as Chinese. Marking content is hard in general, because nobody knows what language a user will type, but a shell command, a hostname and a code block are not Chinese in any locale.

| Surface | Localized | Marked |
| --- | --- | --- |
| Rail labels, buttons, placeholders, aria-labels | Yes, through `t()` | n/a |
| Conversation title, message text, tool command | No, by design | No `lang` |
| Agent name and description | No, server data | No `lang` |
| Browser tab title, meta description | No | `lang="en"` |
| Locale list in Preferences | Labels in their own script | No `lang` per option |
| Dates | Yes, `intlLocale` | `<time datetime>` present |

Two smaller inconsistencies fall out of the same surface. The rail and the transcript format the same timestamp differently, because the transcript forces a 24-hour cycle for every locale (`transcript.tsx:154`) while the rail lets the locale choose (`chat/page.tsx:991-998`): with `en-US` the rail shows `11/13, 05:00 AM` and the thread shows `11/13, 05:00`. With `fr` both follow French (`13/11 05:00`), so the locale plumbing works and only the hour-cycle override is wrong. And `formatBytes` builds sizes with `toFixed` and English unit letters (`format.ts:20`), so a French reader sees `1.5 KB` where the locale would write `1,5 Ko`.

**Judgment: keep the localized interface and the `intlLocale` plumbing; change the hour cycle to the locale's own, mark non-UI text with `lang`, and let one formatter own every number and date.** The locale list is the cheapest fix of all: each option is already written in its own language, so it only needs the matching `lang`.

## Accessibility: the composer is the model, the transcript is the gap

**The input path is the best-built accessibility work in the clone.** The mention picker is a real combobox. Observed at full load with `@` typed: the textarea has `aria-label="消息，输入 @ 引用记录"`, `aria-autocomplete="list"`, `aria-expanded="true"`, `aria-controls`, `aria-activedescendant`, and a `listbox` whose `option`s carry `aria-selected` (`mention-textarea.tsx:202-206`, `:234`, `:249`). Arrow keys move the active option and the selected option follows. The send-key guard refuses to submit while composing (`lib/chat-send-mode.ts:61-66`). This is kept unchanged.

The component library carries the rest: a shared `focus-visible` ring, named dialog close buttons, a named sidebar toggle, and rail row controls named after the conversation they act on. In a 50-stop Tab walk every stop had a name and a visible focus indicator.

**The transcript has none of that.** With the forced running conversation open, the only live regions on the page were the fixture's approval banner (`role="alert"`) and the toast container (`aria-live="polite"`, empty). Inside the transcript there is no `aria-live`, no `role="status"`, no `role="log"` and no `aria-busy`, while the visible cue is three bouncing dots and the text `实时流式中…` (`transcript.tsx:818-829`). A screen reader gets nothing when a turn starts and nothing when it ends.

| Element | What a reader gets | Evidence |
| --- | --- | --- |
| Streaming answer | No announcement, no busy state | No live region in the transcript; `transcript.tsx:818-829` |
| Tool and thinking rows | A named button that opens a pane, with no expanded state | `transcript.tsx:493`, `:566`; AX `expanded` absent |
| Answer headings | No headings; the only `h2` on the page is the closed command palette's title, 1 px wide | `markdown.tsx:118-124`; DOM heading list |
| Icon controls | Upload, stop and remove are named only by `title` | `chat/page.tsx:191`, `:222`, `:245`; AX resolves them, touch and some AT do not |
| Rail group header | Correct: `aria-expanded` present | `chat/page.tsx:1069` |
| Side panel | Named region, named buttons, named input; preparation line is `role="status"`; the answer body is not live | `side-question-workspace.tsx:87`, `:100-108`, `:164`, `:190` |

The icon-control point needs care, because doc 01 called them unnamed and the accessibility tree disagrees: Chrome computes a name from `title`, so `上传文件` and `停止本次运行` are announced. The defect is the mechanism: `title` is not shown on touch, is not exposed by every assistive technology, and disappears when the pointer rests. `aria-label` on the three controls that already carry `title` is a one-line change each.

**Observed: 50 tab stops before the composer, and no skip link.** From the top of the document, stops 0–37 cross the sidebar and the banner; stop 38 is the first conversation row; stops 47–49 are the transcript's thinking and tool rows; stop 50 is the composer. A keyboard user cannot reach the thread without crossing the whole rail, and `rg "Skip to"` finds nothing.

**Observed: reduced motion is honoured in one place.** With `prefers-reduced-motion: reduce` emulated and matched, four decorative animations kept running: the `Live` chip's `animate-pulse` (`chat/page.tsx:124`) and the three `animate-bounce` dots (`transcript.tsx:823-825`). 63 elements still had non-zero transitions. Only the scroll-to-bottom jump checks the media query (`scroll-to-bottom-button.tsx:158-162`).

**Judgment: apply reduced motion once, globally, and make the transcript's state legible without motion.** The dots can stop; the status line already carries the meaning in text.

## What this answers in docs 01, 06 and 07

| Open item | What this review adds |
| --- | --- |
| 01: does a reader see English before the chosen language loads? | No. No frame contains English interface text; the wait is a blank document with `lang="en"`, and `lang` is corrected 119 ms before the first Chinese character. The shipped HTML is empty and claims `en` in every locale. 01's step 4 (a screen reader from load) and step 5 (`next start`) remain open. |
| 01: the transcript's accessibility gaps | Confirmed at full load, with one correction: the icon buttons do get a name from `title` in Chrome's accessibility tree, so the defect is the mechanism, not silence. The missing live region, busy state, expanded state, headings, skip link and reduced-motion rule all reproduce. |
| 06: "one growing answer plus a polite status line; reduced motion must stop the decoration" | Neither exists yet: the transcript has no live region or busy state, and the dots and chip animate with reduced motion matched. This brief adds the rule that the settled answer is announced once and tokens are not. |
| 06: "screen-reader announcements" left unverified | Still unverified. What is now known is that there is nothing to announce: no live region exists in the transcript, so the question is deferred to the new markup rather than answered. |
| 07: the panel's `role="status"` preparation line, and a row badge that is not live | The panel's chrome is named and fully localized, including its section label and three icon buttons. The answer body still has no live region. The streaming path was not executed, because the mock refuses side-question posts. |

## Keep, change, add, defer

| Call | Item | Reason |
| --- | --- | --- |
| Keep | The combobox, its ARIA and its IME-aware keys | Observed working; better than most products ship (`mention-textarea.tsx:202-206`) |
| Keep | English fallback for a missing key | Correct and already tested; a missing string must not break a screen |
| Keep | Lazy per-locale files | One catalog per load is right; only its position on the critical path is wrong |
| Keep | The dictionary checker and its placeholder rules | Doc 01 reports it failing on a renamed placeholder and on a missing key in a mutated copy |
| Keep | `intlLocale` as the one source for date and number locales | It already drives the rail, the transcript and the sizes |
| Keep | The side panel's named region and controls | Observed complete; only the answer announcement is missing |
| Change | Resolve the locale on the server from a cookie | The shipped HTML is empty and says `en` in every locale |
| Change | Set `lang` from the rendered locale, before first paint | Today it is `en` until the client module runs (`layout.tsx:26`) |
| Change | Apply a language change in place, without a reload | The reload is what drops the draft (`i18n/index.ts:118`) |
| Change | Announce a failed catalog and offer a retry | The English fallback is silent today |
| Change | Use the locale's own hour cycle in the transcript | The rail says `05:00 AM`, the thread says `05:00` (`transcript.tsx:154`) |
| Change | `aria-expanded` on every transcript disclosure | The rail already does it; the transcript does not (`chat/page.tsx:1069`) |
| Change | Real heading levels inside an answer | An answer is the document the reader came for |
| Change | `aria-label` on upload, stop and remove | `title` alone is not a durable name |
| Change | One global reduced-motion rule | Four animations ignore the preference today |
| Change | Mark commands, code and non-UI text with `lang` | A Chinese voice reads shell commands as Chinese |
| Add | One polite live region and `aria-busy` for a turn | No announcement exists at start, during or after |
| Add | A skip link to the thread and composer | 50 stops precede the composer |
| Add | `lang` on each locale option | The labels are already in their own scripts |
| Add | `Content-Language` on the response | Nothing tells a proxy or a reader which language was rendered |
| Defer | Right-to-left locales | No RTL locale is registered and `DirectionProvider` is unused; decide before translating one, because the utilities are physical |
| Defer | Plurals and gender in copy | Needs the message-format decision below, not a locale |
| Defer | A screen-reader acceptance run on the new live region | Needs VoiceOver or NVDA, not a DOM check |
| Defer | Translating the browser tab title and metadata | Cheap once the locale is on the request; no question behind it yet |

## User-visible acceptance cases

Each case is stated as what a person perceives, not as what the code does. Cases 1–6 are the ones this review measured the need for.

| # | Case | Passes when |
| --- | --- | --- |
| 1 | Cold load with `zh-CN` | The first painted text is Chinese; `lang` is `zh-CN` before that text appears; no frame shows English interface text |
| 2 | Cold load with `zh-CN` on a slow link | A translated shell or skeleton appears within the app's own budget; the document never claims a language it is not showing |
| 3 | Catalog fails to load | The interface is in the fallback language, `lang` matches what is shown, and a visible notice offers Retry |
| 4 | Switch language with a draft and a scroll position | The draft, the attachment chips and the scroll position survive; the interface and `lang` change; no reload |
| 5 | Switch back | Same as 4, in the other direction, with the preference persisted |
| 6 | A turn starts and finishes | A screen reader announces the start once and the settled answer once; nothing is announced per token |
| 7 | A tool row is opened and closed | The control reports expanded and collapsed, and its name includes the command |
| 8 | A long answer | Its headings appear in the document outline and can be navigated |
| 9 | Keyboard only, from load | One skip link reaches the thread and the composer; every control has a name; focus is always visible |
| 10 | Reduced motion enabled | The chip and dots do not pulse or bounce; progress is still conveyed by text |
| 11 | English content in a Chinese interface | Message text, commands and titles are marked with a language so assistive technology switches voice |
| 12 | The same timestamp in rail and thread | One format, using the locale's own hour cycle |
| 13 | The locale list is read aloud | Each option is announced in its own language |
| 14 | A size or a duration | Decimal separator and unit follow the interface locale |

## Effect-only design: one locale per request, one live region per turn

The stack is the pinned `effect@4.2.1` set from [the Effect brief](08-effect-ecosystem.md). Each layer removes one observed defect, and no localization or accessibility library is added: catalogs are schemas, the locale is a request service, and formatting goes through Effect's own `DateTime`.

| Layer | Choice | What it prevents |
| --- | --- | --- |
| Schema (`effect/Schema`) | `Locale` as a literal union; `MessageCatalog = Record<MessageId, string>` with a branded `MessageId`; decode the active catalog at startup | A partial or malformed catalog fails loudly instead of `t()` quietly returning a key; the checker becomes a schema test |
| HttpApi (`effect/http`) | Read `Accept-Language` and a `smartex_locale` cookie; `PUT /preferences/locale` writes the preference; every HTML and JSON response carries `Content-Language` | A server that cannot know the language, and a client that cannot tell what was rendered |
| Server render | A request-scoped `LocaleService` (`Context.Tag`) providing the decoded catalog to the render; `<html lang>` comes from it | The empty document, the `lang="en"` default, and the blank window |
| SQL (`effect/sql`) | `user_preference (user_id, key, value)` with the locale as a row, plus a catalog version | A new browser losing the choice, which doc 01 already lists as a gap |
| Atom (`effect/reactivity/Atom` + `@effect/atom-react@4.2.1`, both unstable) | `LocaleAtom` holds the active catalog; switching decodes the fetched catalog and swaps the atom, and the composer's draft atom is untouched | The reload that destroys the draft and closes the panel |
| `effect/DateTime` | One formatter per locale via `DateTime.formatIntl`, with the hour cycle taken from the locale, used by rail, transcript and side panel | The rail/thread 12-hour and 24-hour mismatch and the `hour12: false` override |
| Stream (`effect/Stream`) | The turn's state drives one UI contract: `aria-busy` on the transcript while streaming, cleared when the turn settles; the settled text lands in the polite live region | Per-token screen-reader chatter, and the silent start and finish observed today |

Two notes. The accessibility half is a component contract, not an Effect concern: Effect can say when a turn starts and settles, but only the markup decides whether that is announced. And `Intl` is host JavaScript, so "Effect-only" here means "no i18n library", with `DateTime` as the single formatting entry point rather than a hand-rolled `toLocaleString`.

## What this spec does not own

- **R15, the rail.** Rows, pinning, rename and the agent filter. This spec requires only that the rail's dates share the transcript's formatter and that the rail can be skipped.
- **R16, the composer.** Draft persistence and send semantics. This spec requires that a language change does not touch the draft and that the hint and placeholder stay localized.
- **R17, the transcript.** Grouping, bodies, copy and print. This spec states the accessibility contract the rendering must meet: a live region, busy state, expanded state, headings and marked content.
- **R18, side questions.** The panel's lifecycle and provenance. This spec requires only that its answer body is announced and its strings stay in the catalog; both are already true of the strings.
- **The task and admin surfaces.** Their own localization and accessibility are out of scope even though they share the catalog and the component library.

## One open choice: English as the key, or stable message ids

Everything above works with either catalog format, and this is the one decision the evidence cannot make for me.

| | English source text as the key (today) | Stable ids with ICU messages |
| --- | --- | --- |
| A copy edit | Orphans eight translations; the build fails until all eight are updated | Touches one message, no other locale |
| Missing string | Falls back to readable English, which is why the failed-catalog case is usable | Falls back to the source locale's message, same behaviour if the source is shipped |
| Plurals and select | Impossible; `{count} tasks` is already wrong for the first Slavic or Arabic locale | Native |
| Checker | Compares literals found by a TS AST walk; dynamic keys are invisible to it | Compares ids and arguments; a dynamic id is a typed value |
| Migration cost | Zero | Rewrites every call site and all eight dictionaries once |

**Recommendation: stable ids with ICU messages, migrated in one pass.** The fallback behaviour that makes today's failure survivable is preserved by shipping the source locale as a catalog; what is gained is plurals, copy edits that do not fan out, and a checker that can see dynamic keys. If the team would rather not pay the migration now, keep English-as-key and accept that the first locale needing three plural forms forces the change later.

## Limits of this review

- **No screen reader was run.** The accessibility claims are markup and accessibility-tree facts. Whether VoiceOver announces the live region once, twice or not at all, and in what order with the approval banner, is unverified.
- **One browser.** Chrome only. Safari and Firefox compute names and expose the accessibility tree differently, and `title`-only names are exactly where they differ.
- **The mock is not the Go server.** It has no auth, tenant state or real conversation list. The forced `running` flag was added by me, in the isolated copy only, to render the live indicator; no task, trigger or tool was run.
- **The catalog failure was simulated** by failing the chunk request, not by a CDN or proxy failure. The retry observed was the browser's, and its cause was not investigated further.
- **Timings are not production numbers.** The dev server runs warm and unminified; the static export was served uncompressed by `python3 -m http.server`. A production host with Brotli would cut the 238 KB catalog to about 90 KB, so the seconds-scale gap narrows; the ordering does not.
- **`next start` was not run.** The dev response and the exported HTML agree, and neither contains interface text, so the claim is made from those two rather than from a third server mode.
- **The side panel's streaming path was not exercised.** The mock refuses side-question posts, so the answer-announcement claim is inferred from the code and from the empty panel's DOM, not observed.
- **No real user data was touched.** Conversations, titles and messages are the repository's synthetic fixture.

## References

- `ARTEX/web/src/i18n/index.ts`: locale union and list (`:13-29`), storage key (`:31`), dictionaries (`:35-44`), `intlLocale` (`:46-56`), detection (`:58-82`), catalog load and `lang` (`:89-101`), `t()` (`:105-109`), `setLocale` (`:111-119`).
- `ARTEX/web/src/i18n/README.md` and `locales/*.json`: the stated contract and the eight catalogs.
- `ARTEX/web/src/app/layout.tsx`: `lang="en"` (`:26`), static metadata (`:16-18`).
- `ARTEX/web/src/app/(main)/layout.tsx`: client auth gate that renders `null` (`:35`, `:60`).
- `ARTEX/web/src/app/(main)/chat/page.tsx`: live chip (`:121-127`), icon controls (`:191`, `:222`, `:245`, `:254`), rail date (`:991-998`), rail disclosure (`:1069`).
- `ARTEX/web/src/components/transcript.tsx`: timestamp (`:139-158`), disclosures (`:493`, `:566`), live indicator (`:818-829`).
- `ARTEX/web/src/components/markdown.tsx`: heading map and `semanticHeadings` (`:118-131`).
- `ARTEX/web/src/components/mention-textarea.tsx`: combobox ARIA and keys (`:202-206`, `:234`, `:249`).
- `ARTEX/web/src/components/scroll-to-bottom-button.tsx`: the only reduced-motion check (`:158-162`).
- `ARTEX/web/src/components/side-question-workspace.tsx`: named region (`:87`), controls (`:100-108`), preparation status (`:164`), input (`:190`).
- `ARTEX/web/src/app/(main)/_components/sidebar/layout-controls.tsx`: language select (`:150-165`).
- `ARTEX/web/src/lib/format.ts`: byte formatting (`:10-21`).
- `ARTEX/web/scripts/check-i18n.mjs`, `i18n-keys.mjs`, `i18n.test.mjs`: the coverage contract.
- [The reference application](01-reference-application.md), [the transcript](06-transcript-presentation.md), [side conversations](07-side-conversations.md): the open questions this brief answers.
- [The composer](05-composer-recovery.md): the draft record a language switch must not disturb.
- [Effect for a standalone chat server](08-effect-ecosystem.md): pinned versions, Schema, SQL, HTTP-first guidance.
