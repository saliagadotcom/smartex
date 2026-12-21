# Personal preferences: one service, three scopes, no flash

**Keep light/dark/system, the boot script and the send-key preference; drop the preset gallery, the font picker and the two shell-chrome controls that do not belong in a chat panel; and replace the seven independently written 7-day cookies with one preference service whose boot path validates every key.** Today a theme choice expires after a week, a retired preset paints the page background before the store repairs it, a second tab keeps the old theme until reload, and the composer still says "Enter to send" when the stored binding is Ctrl+Enter.

Scope is the standalone chat page and the preference surfaces it shares with the rest of the shell at ARTEX `521e0121694664128d6d6bde0832a51fe9b12a84` (`ARTEX/`): the panel opened from the profile menu, the pre-hydration boot script, the cookie and localStorage stores, the send-key setting and its hint, and the chat's own browser-local keys. Language and accessibility belong to R23; the sidebar and navbar chrome belong to R24. This spec states only what those surfaces owe the chat. No application change is proposed here, and nothing in `ARTEX/` was modified.

## The decision

**One service, two certain scopes, and a boot path that agrees with it.** Language and the send key follow the person, because a new browser currently loses them; the last conversation and collapsed agent groups follow the device, which is the only place they make sense; the model stays on the conversation row, as [the reference catalog](01-reference-application.md) already proposes. Theme is the one scope left open below, because "System" already makes the device the authority for colour. The panel stops being a dashboard layout form: it keeps Theme Mode, drops the five presets and eighteen fonts, and hands Page Layout and Navbar Behavior to the shell, because Navbar Behavior does nothing on the chat page and Page Layout only matters above 1536 px.

| Consequence | Why it is forced |
| --- | --- |
| A preference needs a scope and a lifetime, not a cookie name | The seven cookies expire in 7 days while the send key never does (`lib/cookie.client.ts:10-12`; `lib/chat-send-mode.ts:13-14`) |
| The boot path must know every valid value | It validates only `theme_mode`; the other six reach the first paint raw (`scripts/theme-boot.tsx:81-101`) |
| Reset must mean delete | Restore Defaults writes seven default cookies instead of clearing them (`layout-controls.tsx:118-127`), so a later default change never reaches that user |
| The hint and the binding must be one value | The placeholder is a fixed string in both call sites (`chat/page.tsx:463`, `:858-862`) while the binding reads localStorage (`:167-172`) |
| A change should reach every tab | Cookies fire no event; the send key already updates other tabs live (`lib/chat-send-mode.ts:27-32`) |

## How to read the evidence

**Observed** means I ran it in a browser against the real chat page. **Inferred** means I read the code and did not execute the path. **Proposed** is SmartEx's design, not ARTEX behaviour.

The runs used an isolated copy of `ARTEX/web` at the same revision, served by `next dev` (Next 16.4.6, Turbopack) with the repository's own mock API (`NEXT_PUBLIC_MOCK=1`), driven by headless Chromium 1260 over CDP through Playwright. Viewports were 1440×900 and 1920×1080 on macOS; the OS colour scheme was emulated per context. Each scenario started from a cleared storage profile; settings were seeded as synthetic cookies and localStorage values, and every control was then exercised through its real UI (profile menu → Preferences). No real user data, `.env`, backend, admin, security or task surface, or live inference was touched. Times below are milliseconds from navigation start on a local dev server; they show order of events, not production timing.

## What holds "how I like it" today

**Seven cookies, three localStorage keys and two conversation columns, written by four mechanisms that do not know about each other.** The panel writes the cookies through a per-key persistence table (`lib/preferences/preferences-config.ts:68-90`; `lib/preferences/preferences-storage.ts:8-27`); the send key writes its own localStorage key (`lib/chat-send-mode.ts:13-14`); the chat page reads and writes the last conversation and collapsed agent groups directly (`chat/page.tsx:82-86`, `:1174-1209`); the model and turbo flag live on the conversation row (`chat/page.tsx:512-536`). The panel itself is a popover anchored to the profile button (`nav-user.tsx:69`), and the same profile menu offers a second Theme Mode control (`nav-user.tsx:127-135`).

| Key | Values | Store | Lifetime | Read at |
| --- | --- | --- | --- | --- |
| `theme_mode` | light, dark, system | cookie | 7 days | boot + store |
| `theme_preset` | default, brutalist, neon, soft-pop, tangerine | cookie | 7 days | boot + store |
| `font` | 18 families | cookie | 7 days | boot + store |
| `content_layout` | centered, full-width | cookie | 7 days | boot + store |
| `navbar_style` | sticky, scroll | cookie | 7 days | boot + store |
| `sidebar_variant` | inset, sidebar, floating | cookie | 7 days | boot + shell |
| `sidebar_collapsible` | icon, offcanvas | cookie | 7 days | boot + shell |
| `artex_chat_send_mode` | enter, ctrl-enter | localStorage | none | composer |
| `artex.chat.last-conversation` | id | localStorage | none | chat page |
| `artex.chat.collapsed-agents` | agent keys | localStorage | none | chat page |
| model, turbo | profile id, boolean | conversation row | server | chat view |

A fresh profile carries none of these: the page rendered light/default/geist/full-width/sticky/floating/icon with `document.cookie` empty and `localStorage` empty. Defaults are code, not stored values (`lib/preferences/preferences-config.ts:68-75`; `app/layout.tsx:25-35`).

## Seven cookies hold appearance, and they expire in seven days

**The store with the shortest life is the one that decides the first paint.** Choosing Dark wrote `theme_mode=dark; expires=…; path=/` with `SameSite=Lax`, not `HttpOnly`, and 7 days remaining; the same 7-day expiry applies to every appearance key, because one helper hard-codes it (`lib/cookie.client.ts:10-12`). The send key has no expiry, and the chat-local keys have none either.

**Inferred.** A user who returns after eight days gets the default theme, the default preset, the default font and the default layout, while their send key and last conversation survive. Nothing in the product says so. That asymmetry is a defect even before account sync: the preference a user notices most is the one that quietly forgets.

## A change reaches a second tab only after a reload; the send key reaches it live

**Observed.** With two tabs open in the same profile, choosing Dark in tab A changed tab A immediately (dark class, `color-scheme: dark`, background `lab(2.75 0 0)`) and left tab B light until it was reloaded. A fresh profile stayed light with no cookies. The reason is structural: cookies fire no event, and nothing subscribes to them.

**Observed.** The send key behaves the opposite way. With a chat tab and a settings tab open, switching the settings tab to Ctrl+Enter made the chat tab use Ctrl+Enter without a reload: Enter inserted a newline and posted nothing. The storage listener and the same-tab fan-out do that (`lib/chat-send-mode.ts:27-32`, `:52-55`).

Two preferences in one product, two sync stories. Users will read the theme's behaviour as a bug once they have seen the send key update live.

## Reset writes defaults instead of forgetting

**Observed.** After changing mode, preset, font, layout, navbar and sidebar, Restore Defaults (`layout-controls.tsx:332-334`) returned the page to default and survived a reload. The store afterwards held seven cookies, each with its default value and a fresh 7-day expiry. Nothing was deleted, although the cookie helper has a delete path (`lib/cookie.client.ts:22-24`).

Two consequences follow. A user who presses Restore Defaults pins today's defaults until the cookie expires: when the product later changes a default, that user keeps the old one because their cookie now names it. And reset cannot clear a retired key the panel no longer writes, so that value survives.

## A retired value paints once, then the panel and the cookie disagree

**Observed.** With seven invented values seeded as cookies (`theme_mode=sepia`, `theme_preset=retired-preset`, `font=gone-font`, `content_layout=weird`, `navbar_style=bogus`, both sidebar keys `nope`), the boot script ran at 32 ms and wrote six raw strings to `<html>`; it validated only the mode, which fell back to light (`scripts/theme-boot.tsx:81-101`). At 224 ms, after hydration, the store replaced all six attributes with defaults (`stores/preferences/preferences-provider.tsx:27-38`; `lib/preferences/layout-utils.ts:2-12`). The cookies still held the retired values, so the next load repeated the sequence.

**Observed.** To see whether that is merely cosmetic, I removed Neon from the allow-list in the isolated copy while leaving its stylesheet in place, then loaded with `theme_preset=neon` and `theme_mode=dark`. The first frame used Neon's palette: `--primary` was `#54eccd` and the body background `rgb(14, 24, 31)`. After hydration it became the default dark palette (`--primary: lab(90.95 0 0)`, background `lab(2.75 0 0)`). The chrome itself rendered after the repair in this run, so the visible flash was the background; on a slower first paint more of the page would carry the retired theme (inferred).

The structural problem is the disagreement, not the pixels. After hydration the panel shows Default while the cookie still says `retired-preset`, so only Restore Defaults, a change to that key, or clearing site data removes it. [The reference catalog](01-reference-application.md) already noted that the boot path validates only the mode; this run adds the order of events, the persistence of the bad value, and a case where the first frame is visibly wrong.

## System theme is the one fully specified control

**Observed.** Choosing System stored `theme_mode=system` and resolved against the OS immediately; with the OS dark, the page went dark without a reload, flipped back to light when the emulated OS scheme changed, and flipped to dark again. A reload with the OS dark was dark before first paint (the boot write landed at 32 ms). A saved Light or Dark wins over a dark OS, which is the right precedence.

The mechanism is small and correct: resolve at boot (`scripts/theme-boot.tsx:82-93`), apply the class and `color-scheme` (`lib/preferences/theme-utils.ts:11-23`), subscribe to `prefers-color-scheme` only while the mode is System (`stores/preferences/preferences-provider.tsx:78-88`; `lib/preferences/theme-utils.ts:28-42`). This is the pattern the other appearance keys should follow: one resolved value, one writer, one listener.

## The send hint contradicts the binding, and it is the only hint

**Observed.** With `artex_chat_send_mode=ctrl-enter` stored, the composer placeholder still read "Type a message, @ to reference records, Enter to send". Enter inserted a newline and posted nothing; Ctrl+Enter sent and created the conversation. The binding follows the preference (`lib/chat-send-mode.ts:61-67`), the hint does not (`chat/page.tsx:463`, `:858-862`), and the placeholder is the only description of the key next to the composer. An invalid stored value (`bogus`) fell back to Enter and was left in storage.

The settings card is the only control (`system/settings/page.tsx:927-962`), and its copy is honest: it "lives only in this browser", applies immediately, and is shared with task-detail inputs. So the preference is well specified and badly surfaced: the one place a user looks for the key tells them the wrong one. [The composer spec](05-composer-recovery.md) already treats the hint as a defect; this review confirms it from the preference side and adds that the hint is the only affordance.

## Most of the panel does not change the chat

**Observed.** I measured each control's effect on the chat page at two widths. Language is the one row taken from code: it writes its key and reloads (`i18n/index.ts:111-119`), and R23 owns it. Three of the remaining seven do nothing on the chat page, and one works only on wide screens.

| Control | Effect on `/chat` at 1440×900 | Effect at 1920×1080 | Call |
| --- | --- | --- | --- |
| Theme Mode | Dark class, `color-scheme`, body background and primary all change | Same | Keep |
| Theme Preset | Primary changes from `lab(7.78 0 0)` to Tangerine `lab(56.81 50.04 46.52)`; persists | Same | Drop the gallery |
| Fonts | Attribute and family name change; rendered width of the same 32 px string is 363.59 for Geist and 363.59 for Inter | Same | Drop the picker |
| Page Layout | None: chat 1120 both ways | Chat 1600 full-width vs 1488 centered | Move to R24 |
| Navbar Behavior | None: the chat document scrolls 9 px, header moves 25 → 16 px in both modes | None: 9 px again | Move to R24 |
| Sidebar Style, Collapse Mode | Shell only | Shell only | R24 |
| Language | Reloads the page | Reloads the page | R23 |
| Send key | Binding only; hint unchanged | Same | Keep, add hint |

Two measurements make the font call concrete. In this revision's registry, fifteen sans families and two mono families point at two shared files, under a comment that calls it an offline fallback (`lib/fonts/registry.ts:1-2`, `:6-57`); only Geist Pixel Square is a different face. Choosing Inter changed `data-font` and the computed family but not the glyphs: the same string measured 363.59 px in both, against 380.61 px in Pixel Square. [The catalog](01-reference-application.md) recommends dropping the picker on product grounds; the measurement shows the control cannot even be trusted to change the typeface in this build.

The layout controls are not broken, they are in the wrong surface. At 1920 the chat is 1600 px wide with Full Width and 1488 px with Centered, because Centered caps the shell's children at `max-w-screen-2xl` (`app/(main)/layout.tsx:73-78`). Navbar Behavior works on a page that scrolls: on `/system/settings` a Sticky header stayed at 0 after a 600 px scroll while Scroll left it at −575. On the chat page the document has only 9 px of scroll at both viewports, and the transcript scrolls inside its own pane, so the control is invisible.

## The chat's own browser state has a different lifetime

**Observed.** With `artex.chat.last-conversation=3` and a collapsed agent group stored, visiting settings and returning to `/chat` landed on `/chat?c=3` with the group still collapsed. These keys are read and written directly, without the panel, the store or a schema (`chat/page.tsx:82-86`, `:1174-1209`). They belong to browser scope: a different device should not inherit the last conversation, and a new conversation should not require a server round trip. But they need the same cleanup rule as the cookies, or a deleted conversation id lingers as a key that resolves to nothing.

## The panel's own semantics are worth keeping

**Observed.** The panel is a `dialog` with `aria-labelledby`, each toggle group is a `radiogroup` whose items expose `aria-checked`, the select triggers are labelled, and Escape closes it. That is better than most settings panels ship. The content is wrong for a chat product, not the form: the description still says "Customize your dashboard layout preferences" (`layout-controls.tsx:145`). R23 owns the accessibility review; this surface should arrive there unchanged in structure.

## Keep, change, add, defer

| Call | Item | Reason |
| --- | --- | --- |
| Keep | Light, Dark, System with live OS follow | Fully specified and observed correct; the best-built control here (`theme-utils.ts:11-42`) |
| Keep | Pre-hydration boot script | A saved valid theme paints before content; removing it trades a real flash for a small script (`app/layout.tsx:37-40`) |
| Keep | Send key with the IME guard and cross-tab updates | Correct binding and the only preference that already syncs live (`chat-send-mode.ts:27-32`, `:61-67`) |
| Keep | Chat-local last conversation and collapsed groups | Right scope, right lifetime, already works (`chat/page.tsx:1174-1209`) |
| Keep | Defaults as code, nothing written until a change | A fresh profile is clean today; do not turn first load into a write |
| Keep | Panel dialog and radiogroup semantics | Costs nothing and is better than the average settings surface |
| Keep | The quick Theme Mode switch in the profile menu | A useful shortcut, provided it reads the same value as the panel (`nav-user.tsx:126-135`) |
| Change | Derive the composer hint from the send key | One value, one sentence; the placeholder currently contradicts the binding (`chat/page.tsx:463`, `:861`) |
| Change | Make reset delete the keys | Restoring defaults must not pin today's defaults or leave retired values (`layout-controls.tsx:118-127`) |
| Change | Validate every key in the boot path against the store's allow-lists | Removes the first-frame flash and the DOM/store disagreement (`theme-boot.tsx:81-101`) |
| Change | Give theme, language and the send key a lifetime that survives a new browser and an eight-day absence | Scope is the open choice below; the 7-day cookie is not defensible either way (`cookie.client.ts:10-12`) |
| Change | Sync appearance across tabs with a storage event | The send key already does; two behaviours for one kind of preference is a bug (`chat-send-mode.ts:27-32`) |
| Change | Rename the panel and its copy for chat | "Dashboard layout preferences" is the wrong product (`layout-controls.tsx:145`) |
| Change | Move Page Layout and Navbar Behavior out of the chat panel | Navbar does nothing on `/chat`; Page Layout only matters above 1536 px; both belong to R24 |
| Add | One versioned preference schema with a migration step | A retired value must be dropped once, not replayed every load |
| Add | An account preference record with a local cache for the boot path | Theme must be known before the network; the account copy reconciles after |
| Add | A single `hintFor(sendKey)` used by the composer and the settings card | Prevents the two from drifting again |
| Drop | The five-preset gallery | A palette swap with no question behind it |
| Drop | The eighteen-family font picker | Fifteen families are one file; measured width is identical |
| Defer | Density, accent colour, per-conversation appearance | No user question yet; each adds a scope |
| Defer | Scheduled theme (light by day, dark by night) | System already covers the common case |

## Observable acceptance cases

Each case is what a user sees, not what the code does. They are the test list for the rewrite.

| # | Case | Passes when |
| --- | --- | --- |
| 1 | Dark chosen, then a hard reload | The first painted frame is dark; no light frame appears |
| 2 | Fresh profile | Default light appearance, and no preference key is written until the user changes something |
| 3 | Theme changed in one tab, a second tab already open | The second tab follows without a reload; a fresh profile is unaffected |
| 4 | System mode, OS flips while the page is open | The page follows within a frame; a reload keeps the resolved theme; saved Light or Dark ignores the OS |
| 5 | A preset removed from the product, still stored | The first paint uses the default palette; the stored value is gone by the time the page is interactive; a reload does not repeat |
| 6 | Restore defaults | Every appearance key is deleted, the page is default, a reload stays default, and a later default change reaches the user |
| 7 | Ctrl+Enter mode | The hint says Ctrl+Enter; Enter inserts a newline and posts nothing; Ctrl/Cmd+Enter sends; a second tab reflects the change without a reload |
| 8 | Invalid send key stored | The composer behaves as Enter and the stored value is replaced by a valid one |
| 9 | Fresh profile, send key | Enter sends, and the hint says Enter |
| 10 | Font control, if kept | No two options render the same glyphs; otherwise the control is absent |
| 11 | Page Layout at 1440 | The chat panel does not offer it; if the shell keeps it, its wide-screen effect is documented and the chat is unaffected at 1440 |
| 12 | Navbar Behavior | Not in the chat panel; on a scrolling page Sticky pins the header and Scroll lets it leave |
| 13 | Return after eight days | Theme, language and send key are as the user left them |
| 14 | Panel copy | No "dashboard" in a chat product's preferences |

## Effect-only design: one decoded record per scope

The stack is the pinned `effect@4.2.1` set from [the Effect brief](08-effect-ecosystem.md). Each choice below removes one observed defect, not a hypothetical one.

| Layer | Choice | What it prevents |
| --- | --- | --- |
| Schema (`effect/Schema`, stable) | `ThemeMode`, `SendKey` and `Locale` as literal unions; `BrowserPrefs { version, theme, lastConversation, collapsedAgents }` and `AccountPrefs { version, locale, sendKey }`; decode with defaults and drop excess keys | A retired value stops being a string that reaches the DOM; a version makes the drop a one-time migration |
| Atom (`effect/reactivity/Atom` + `@effect/atom-react@4.2.1`, both unstable) | `Atom.kvs` with the `BrowserPrefs` schema for the local cache; one atom per scope; the composer reads the send key from it | The two sync stories: every tab reads the same atom and the storage event refreshes it |
| SQL (`effect/sql`) | `user_preference(user_id, version, locale, send_key, updated_at)` with an upsert on `user_id`; `theme_mode` joins it only if the open choice below says account; typed columns rather than a key/value table | A new browser or an eight-day absence no longer resets the person's choices; values that change together stay together |
| HttpApi (`effect/http`) | `GET /preferences` returns the canonical account record; `PUT /preferences` takes the full record and returns it | Two tabs or two devices writing one key cannot half-merge; last writer wins on the whole record |
| Boot script | Generated from the same literal unions and defaults; reads the local cache, writes only valid attributes, deletes unknown keys | The 32 ms raw write and the 224 ms repair: one validation point, one first frame |
| Composer | `hintFor(sendKey)` used by the placeholder and the settings card | The hint that contradicts the binding |

Two notes. The boot path cannot wait for the network, so the local cache is authoritative for the first paint and the account record reconciles afterwards; a change made on another device appears on the next load, not live. And `Atom.kvs` is unstable, as is the Atom module; that is acceptable for client preferences but should be pinned with the rest of the set, as [the composer spec](05-composer-recovery.md) already does for drafts.

## One open choice: does appearance follow the person or the device?

**Theme is the one preference where the account scope is arguable.** Language and the send key are clearly per person: a user wants their language and their key on every machine. Colour is not: the same person may want light on a work desktop and dark on a phone at night, and the System option already makes the device the authority whenever the user chooses it. Today the answer is "device, for seven days", which is the worst of both.

| If theme is account-scoped | If theme is device-scoped |
| --- | --- |
| A new browser arrives in the user's chosen theme | A new browser starts light until changed |
| A shared laptop inherits the previous user's theme until sign-out | The shared laptop keeps its own appearance |
| A phone can override it only by changing it everywhere | Phone and desktop can differ without a setting |
| Needs the account record, a local cache and a reconcile rule | Needs only a long-lived local store and the validated boot path |

My lean is device scope for theme, account scope for language and send key, because "System" already ties colour to the device and the other two follow the person. That is a refinement of [the catalog's](01-reference-application.md) "account scope for theme, language and send key", and it is the one decision here that changes the storage model rather than the UI.

## Limits of this review

The mock is not the Go server: it has no real accounts, and auth is a fixed demo token, so account sync could only be designed, not exercised. All runs used one browser engine (Chromium 1260) on macOS; Safari and Firefox cookie handling and `matchMedia` behaviour were not tested. The OS colour scheme was emulated per browser context, not switched in the operating system. The font registry in this clone is a committed offline fallback, so "Inter renders as Geist" describes this revision; the drop still rests on the product judgment about eighteen families. The retired-preset experiment removed Neon from the allow-list in the isolated copy only, leaving its stylesheet in place, to simulate a release that drops a preset.

Not exercised: the language switch and its reload (R23), the mobile sheet form of the panel, the sidebar collapse toggle (R24), any screen-reader experience of the panel, and first-paint timing on a cold production load. The eight-day expiry consequence is inferred from the stored expiry, not waited out. The 9 px document scroll on `/chat` was measured but not investigated; it belongs to the shell layout (R24). The panel's version line did not render under the mock, so the health call behind it was not checked.

## References

- `ARTEX/web/src/app/(main)/_components/sidebar/layout-controls.tsx`: panel, handlers, restore, copy.
- `ARTEX/web/src/app/(main)/_components/sidebar/nav-user.tsx`: panel anchor and the quick Theme Mode menu.
- `ARTEX/web/src/lib/preferences/preferences-config.ts`, `preferences-storage.ts`, `layout-utils.ts`, `theme-utils.ts`: keys, defaults, persistence, validation, system theme.
- `ARTEX/web/src/lib/cookie.client.ts`, `lib/local-storage.client.ts`: cookie lifetime and storage helpers.
- `ARTEX/web/src/scripts/theme-boot.tsx`: the pre-hydration read and its single validation.
- `ARTEX/web/src/stores/preferences/preferences-provider.tsx`, `preferences-store.ts`: hydration repair, apply, media subscription.
- `ARTEX/web/src/app/layout.tsx`, `app/(main)/layout.tsx`, `_components/main-content.tsx`: defaults in HTML, content layout, navbar classes.
- `ARTEX/web/src/app/(main)/chat/page.tsx`: composer binding and hint, chat-local keys, grid, model row.
- `ARTEX/web/src/lib/chat-send-mode.ts`, `app/(main)/system/settings/page.tsx`: send-key store, guard, card.
- `ARTEX/web/src/lib/fonts/registry.ts`, `app/globals.css`: font files and the `data-font` rules.
- [The reference catalog](01-reference-application.md), [the composer spec](05-composer-recovery.md), [the Effect brief](08-effect-ecosystem.md).
