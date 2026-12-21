# The shell around standalone chat: two rails, one width budget

**Collapse the app sidebar before the conversation rail, and size the chat from the stack above it.** At 768 px the shell shows a 272 px app sidebar, a 288 px conversation rail and a 144 px thread, with a 110 px text column; at 820 px the column is 162 px. The thread needs about 360 px to read, and only a 1024 px viewport gives it that. The drawer itself works, but it never closes on navigation, the sidebar never marks the current page in the shipped static export, and the chat's height is computed from a header constant, so any banner above the header pushes the composer and the model row below the fold.

Scope is the frame around the standalone regular chat at ARTEX `521e0121694664128d6d6bde0832a51fe9b12a84` (`ARTEX/`): the app sidebar, the header, the mobile drawer, the chat page's two-pane grid, and the shell's loading and unavailable states. The conversation list and its rows are [04](04-conversation-lifecycle.md), the composer's send and recovery behavior is [05](05-composer-recovery.md), the transcript is [06](06-transcript-presentation.md) and side questions are [07](07-side-conversations.md); search is R21, preferences R22 and localization R23, and none of the three is measured here. Task chat, triggers, approvals, admin, credentials and every backend are excluded. Paths below are relative to `ARTEX/web/`.

The browser evidence is about 90 measurements in Chrome 159 against a private copy of `web/` built with `NEXT_EXPORT=1 NEXT_PUBLIC_MOCK=1`, served as the static export the release ships (`build:static`), at 390 × 844, 768 × 1024, 820 × 1180, 1024 × 768, 1280 × 800 and 1440 × 900. The shell, the chat page, the drawer and the i18n layer are the revision's own files; I added one fixture module and two branches to the mock handler (48 synthetic conversations, a list latency, a list failure, a health failure, and a zero-count posture response). No backend, database, `.env`, credential, live model or shared service was used, and the copy was deleted afterwards.

## How to read the evidence

**Measured** means I read a rectangle or a DOM state in the browser and report the number. **Reference** is what the source says at this revision. **Inferred** is reasoning from the measurement about a device or browser I did not run. **Judgment** is SmartEx's choice, not ARTEX behavior. Decisions use four words: **keep**, **change**, **add**, **defer**.

Two conventions recur. The app sidebar is 272 px, not the component's 16 rem default, because the layout overrides the width with `calc(var(--spacing) * 68)` (`src/app/(main)/layout.tsx:67`; default at `src/components/ui/sidebar.tsx:30`). And the conversation rail is a fixed 18 rem column from `md` up (`src/app/(main)/chat/page.tsx:1374`), so every width question is really a question about what is left after 272 + 288 + 16. Chrome used overlay scrollbars in every run, so `clientWidth` equalled `innerWidth`; a classic 15 px scrollbar would narrow every pane by 15 px and change no verdict.

## The thread width is the shell's whole budget

**The two rails are sized independently and the thread absorbs the difference.** The chat page is a grid of an 18 rem rail and the rest (`chat/page.tsx:1374`), inside a page that fills what the app sidebar leaves (`src/app/(main)/layout.tsx:63-84`). Measured with an open conversation, a 48-row rail and no posture banner:

| Viewport | App sidebar | Chat rail | Thread pane | Text column | Verdict |
| --- | ---: | ---: | ---: | ---: | --- |
| 390 × 844 | drawer, closed | 366 × 240 above the pane | 366 | 332 | Reads; the rail takes 28% of the height |
| 768 × 1024 | 272 | 288 | 144 | 110 | Unusable: one word per line |
| 820 × 1180 | 272 | 288 | 196 | 162 | Unusable for a paragraph |
| 1024 × 768 | 272 | 288 | 400 | 366 | Reads |
| 1280 × 800 | 272 | 288 | 656 | 622 | Reads |
| 1440 × 900 | 272 | 288 | 816 | 782 | Reads |

The text column is the transcript's width less its 16 px padding on each side (`chat/page.tsx:825-826`). At 768 the pane header wraps to 165 px tall and the composer to 185 px, with a 38 px textarea and the send button on its own line; at 820 the same header is 133 px and the textarea 90 px. The breakpoint is `md`, 48 rem (`src/hooks/use-mobile.ts:4`), so the shell switches to both rails at the exact width where they no longer fit.

**Decision (judgment): below 1024, one rail yields, and the app sidebar goes first.** Measured recovery at 768: collapsing the app sidebar to its 64 px icon rail moves the thread from 144 to 352 px and the text column from 110 to 318; at 1024 it moves 366 to 574. The conversation rail is the one the reader uses constantly, and the app sidebar is navigation they leave once per task, so it is the cheaper one to shrink. Two options work: auto-collapse the app sidebar below a width where the thread falls under about 360 px, or keep both rails and hide the conversation rail behind a button at the same threshold. The first needs one derived class; the second needs a new rail state and a way back to it.

**Decision (judgment): give the collapsed rail labels on touch.** The icon rail renders a tooltip per item (`src/components/ui/sidebar.tsx:542-556`) and every label disappears (measured opacity 1 → 0 over the 200 ms transition). A tooltip needs hover, so a tablet in the icon state shows 23 unlabeled icons. Either keep a label under the icon or reach the labels another way on touch.

**Reference: collapsing is a real 200 ms width animation, and the thread reflows every frame.** The gap animates 272 → 237 → 185 → 133 → 64 px at 40, 90, 140 and 260 ms, and the thread grows 656 → 690 → 742 → 794 → 864 in lockstep (`src/components/ui/sidebar.tsx:232-241`). It is short enough to keep, but a re-wrapping paragraph during the animation is what the reader sees; a fade or a two-step swap would cost less.

| Behavior | Evidence | Status | Decision |
| --- | --- | --- | --- |
| 272 px app sidebar + 288 px chat rail from 768 up | `layout.tsx:67`; `chat/page.tsx:1374` | Measured | Change the threshold |
| Thread falls to 144 px at 768, 196 px at 820 | Measured | Measured | Change |
| Collapse restores 352 px at 768, 608 px at 1024 | `sidebar.tsx:232-241` | Measured | Keep the mechanism |
| Icon rail is 64 px wide, 50 px inner | Measured | Measured | Keep |
| ⌘B and the header trigger both toggle, cookie persists | `sidebar.tsx:95-113`, `:267-291`; `layout.tsx:48` | Measured | Keep |
| Icon labels exist only as hover tooltips | `sidebar.tsx:542-556` | Measured 0 tooltips until hover | Change on touch |

## The page height ignores the stack above it

**The chat is sized `100svh - 3rem` on phones and `100svh - 4rem` from `md` up, as if the header were the only thing above it** (`chat/page.tsx:1372`). The source allows three banners above that header, in this order: the isolation alert, the target-gate posture banner and the update notice (`src/app/(main)/_components/main-content.tsx:91-93`, `:101-103`), and the header itself is 48 px (`:106`). Measured with the stock mock, whose posture response reports one ungated task, the posture banner is 25 px tall on a desktop and wraps to 57 px at 768 and 390 (`src/app/(main)/_components/target-gate-posture-banner.tsx:46-49`).

| Viewport | Banner | Chat page bottom | Document height | Effect |
| --- | ---: | ---: | ---: | --- |
| 390 × 844 | 57 | 901 | 901 | Model row 44 px below the fold, composer 22 px |
| 768 × 1024 | 57 | 1065 | 1065 | 41 px of the pane below the fold |
| 820 × 1180 | 57 | 1221 | 1221 | 41 px below |
| 1024 × 768 | 25 | 777 | 777 | 9 px below |
| 1280 × 800 | 25 | 809 | 809 | 9 px below |
| 1440 × 900 | 25 | 909 | 909 | 9 px below |

Without the banner the document fits exactly, and the same measurement shows the opposite error on every desktop: the chat ends 16 px above the viewport bottom, because the desktop height subtracts 4 rem from a 3 rem header (`chatRoot.bottom` 784 of 800, 752 of 768, 884 of 900). So the constant is wrong in both directions at once: 16 px of empty strip when nothing is above the header, and 9 to 57 px of missing room when anything is.

**Decision (judgment): take the chat's height from the layout, not from arithmetic on the header.** A `grid-rows-[auto_auto_minmax(0,1fr)]` on the inset, with the banner stack and the header as the two `auto` rows, removes both errors and survives a fourth banner. The `--dashboard-header-height` variable the layout already defines (`layout.tsx:78`) is declared and never read, which is a hint that the constant was meant to be shared and was not.

**Decision (judgment): keep the phone's scroll as the fallback, but make the composer the last thing it hides.** On the phone the send button stays in the viewport, the textarea's last 10 px and the 22 px model row fall below it, and the page scrolls 57 px to reveal them with the header stuck at the top (measured `headerY` 0 at `scrollY` 57). That is survivable. What is not is a second banner making the send button itself scroll away, so the height fix is the real one.

## The phone is a rail above a pane, and both fit

**At 390 the chat page is one column: a 160–240 px conversation block, then the pane** (`chat/page.tsx:1374`). Measured with the banner: rail 366 × 240, pane 366 × 520, pane header 109, transcript 296, composer 91, model row 22. The rail's own scroll viewport is 121 px of its 240, two and a half rows, because the new-conversation button, the agent filter and the "48 total / Select" line take the other 119 (`chat/page.tsx:1378-1450`). With 48 conversations the rail's content is 2544 px tall.

The transcript still scrolls on its own: with the page at 0, a wheel up over the transcript moved it 310 → 110 → 0 and left the page at 0. With the page scrolled to its 57 px maximum, the same gesture scrolled the transcript and left the page at 57. There is no scroll trap in either direction, which is the part I expected to be broken and is not.

**Decision (judgment): keep the stacked layout and change what the rail block is for.** A 240 px block that shows two and a half rows and costs the answer 30% of the screen is a list pretending to be a sidebar. Either let the rail shrink to a header with a count and a "Browse" action that opens it full-height, or make the block resizable and remember the height. The measured 121 px viewport is the number to design against.

**Measured: every shell control is smaller than a fingertip.** The header's sidebar trigger is 28 × 28; nav rows, group headers and the chat rail's new-conversation button and filter are 32 px tall (`src/components/ui/sidebar.tsx:493`, `:526`; `chat/page.tsx:1378-1400`). The send button is 32 × 32. Conversation rows are 49 px, the one control that clears the bar. A 32 px row in a 24-row list is where the wrong row gets tapped.

## The drawer is a sheet that does not close itself

**On phones the app sidebar is a left sheet, and it stays open after you pick a destination.** `Sidebar` renders a `Sheet` when `useIsMobile()` is true (`sidebar.tsx:195-215`), the sheet closes on an overlay click and on Escape, and the body is scroll-locked while it is open (measured `data-scroll-locked`, `overflow: hidden`). Nothing closes it on a route change: measured, tapping Dashboard inside the drawer moved the URL to `/dashboard/` and left the sheet open at 292.5 px with its overlay over the new page. The reader has to tap the dimmed strip to see the page they just chose.

The same branch hides the close button: `SheetContent` draws one (`src/components/ui/sheet.tsx:84-90`) and the sidebar hides it with `[&>button]:hidden` (`sidebar.tsx:203`). So the only exits are the overlay, Escape, or the trigger behind the overlay.

**The declared width never applies.** The sidebar sets `--sidebar-width: 18rem` on the sheet (`sidebar.tsx:206`) and adds `w-(--sidebar-width)`, but `SheetContent`'s own `w-3/4` (`sheet.tsx:78`) wins: measured 292.5 px at 390 (75%), 375 at 500, 450 at 600, and 384 from 512 up where `sm:max-w-sm` caps it. At 390 the two numbers are 4.5 px apart, which is why the mismatch is invisible in the demo and obvious on a 600 px device. This is the same shape as the side panel's `85svh` against the drawer's `80vh` cap that [07](07-side-conversations.md) measured.

| Behavior | Evidence | Status | Decision |
| --- | --- | --- | --- |
| Drawer opens over the page, body locked, focus inside | `sidebar.tsx:195-215` | Measured | Keep |
| Escape and overlay click close it | `sheet.tsx:67-76` | Measured | Keep |
| A destination tap leaves the drawer open | No close on navigation | Measured | Change |
| No visible close button | `sidebar.tsx:203`; `sheet.tsx:84-90` | Measured `display: none` | Change |
| Width is 75vw, not the declared 18 rem | `sheet.tsx:78`; `sidebar.tsx:203-207` | Measured 292.5 / 375 / 450 / 384 | Change |
| 24 rows, 17 fully visible, 348 px scrolled | Measured | Measured | Keep the scroll, change the targets |
| Rows are 32 px tall | `sidebar.tsx:493`, `:526` | Measured | Change |

**Decision (judgment): close the drawer when the route changes, and keep one visible exit.** Closing on navigation is the rule every phone app uses and costs one effect on `usePathname`. The exit can be the trigger inside the sheet header or a labeled "Close" in the footer; hiding the standard X and relying on a dimmed strip is the part to drop. Then make the width one token, so the declared 18 rem is the measured 18 rem.

## Navigation never marks the current page

**The active check compares the pathname to the item URL with `===`, and the shipped export always has a trailing slash.** `isItemActive` and `isSubItemActive` are `path === item.url` (`src/app/(main)/_components/sidebar/nav-main.tsx:132-141`); the static export sets `trailingSlash: true` (`next.config.mjs:26`), so `usePathname()` returns `/dashboard/` and the rendered links carry `/dashboard/`. Measured on the export: zero `[data-active=true]` and zero `aria-current` elements on `/dashboard/`, `/chat/`, `/system/llm/` and `/function/tasks/`. The control is the same component in dev, where there is no trailing slash: `/dashboard`, `/chat` and `/system/llm` each mark exactly their own item active. So the mechanism is the comparison, not the data.

Every sidebar entry in this revision is a leaf link, so the whole nav loses its state, not one item. The chat rail's own open-row state is [04](04-conversation-lifecycle.md)'s problem; this is the frame around it.

**Decision (judgment): match on a normalized route, and expose the state to assistive technology.** Strip the trailing slash before comparing, or compare against a route object, and put `aria-current="page"` on the active link. Today the state is a background color on a `data-active` attribute, which no screen reader announces; the only `aria-current` in the shell is on dropdown sub-items (`nav-main.tsx:304`), a branch the current item list never takes.

## Loading and unavailable look exactly like empty

**The rail says "No conversations yet" until the first list response, and the same words when it fails.** With a 1500 ms list, at 350 ms both 390 and 1280 render "New conversation / All agents / No conversations yet" plus the draft pane, with zero spinners. With the list request throwing, the rail and the pane render the identical text at 1.2 s and at 7.2 s: no error, no retry, nothing that distinguishes a slow network, a broken backend and a genuinely empty account. `reloadConvs` swallows the failure by design (`chat/page.tsx:1134-1137`) and only a successful load dispatches `list/loaded` (`:1130-1132`), so the rail's `loaded` flag never turns true on a failing backend.

The shell's other reads fail the same way. A failing `/health` produces no banner and no message; the posture banner shows an "unavailable" line only for its own endpoint (`target-gate-posture-banner.tsx:52-53`). And the first paint is empty by construction: the served `/chat/index.html` contains zero `data-slot="sidebar"` elements, because the layout renders nothing until its client effect confirms a token (`layout.tsx:60`). Locally the shell appeared 59 ms after navigation and the first rows at 210 ms; on a cold phone that is a blank screen with no logo and no frame.

**Decision (judgment): make the rail a three-state read.** `Loading` renders a skeleton row or a shimmer in the list area; `Ready` renders the rows and the total; `Failed` renders "Conversations unavailable", the reason and a Retry. The draft pane should not be the fallback for all three, because a draft is an invitation to start work and a failed read is not. The same union belongs on the shell's health read, even if the only visible form is a quiet "reconnecting" dot in the header.

**Decision (judgment): paint the frame before the token check.** The auth gate can render the static chrome (logo, nav skeleton) and swap in the real content when the token resolves; the current `return null` trades a flash of protected UI for a blank first paint on every cold load.

## Keep, change, add, defer

| Decision | What | Why |
| --- | --- | --- |
| Keep | Floating app sidebar with a 64 px icon state, ⌘B, header trigger, cookie memory | Measured on both surfaces; the cheapest width to reclaim |
| Keep | 18 rem conversation rail and the 10–15 rem stacked block on phones | The rail is the product's index; the grid is right, the budget is not |
| Keep | Drawer with overlay, Escape, body lock and focus containment | Measured; only its exits and its width are wrong |
| Keep | Sticky header and the page scroll as the phone's last resort | The send button stays visible at 390 |
| Change | Collapse the app sidebar (or the rail) below ~1024 so the thread keeps ≥360 px | 144 px and 110 px at 768 |
| Change | Derive the chat height from the banner stack and header, not `100svh - 4rem` | 16 px strip without a banner, 9–57 px overflow with one |
| Change | Close the drawer on navigation and keep one visible exit | It stays open over the destination |
| Change | One width token for the drawer | 75vw measured against 18 rem declared |
| Change | Normalize the route before the active comparison, and add `aria-current` | No nav item is ever active in the static export |
| Change | 44 px touch targets in the shell and the rail | 28–32 px measured |
| Add | Loading, ready and failed states for the list, with a retry | A failure is indistinguishable from an empty account |
| Add | A quiet connection state for the shell's health read | A failed health check is silent today |
| Add | A skeleton or static frame before the token check | Blank first paint on every cold load |
| Defer | Search, preferences and localization in the shell | R21, R22 and R23 own them |
| Defer | Swipe gestures, a rail that remembers its height, landscape-phone layouts | None is measured here, and each adds state |

## Observable acceptance cases

Each case is written as a SmartEx acceptance test; the measurements above are what the current build does, not a claim that these pass.

1. **Tablet width.** At 768 × 1024 with a conversation open, the thread's text column is at least 360 px, or one rail is hidden behind a control that is visible without scrolling.
2. **Collapse.** From 768 expanded, one tap on the trigger gives the thread at least 300 px of text column, and the collapsed rail keeps a label per icon on a touch device.
3. **No banner.** With no posture, isolation or update banner, the chat's bottom edge sits on the viewport bottom, not 16 px above it, at 1024, 1280 and 1440.
4. **One banner.** With the posture banner shown, the document does not scroll at any of the six sizes, and the model row under the composer is visible without scrolling at 390.
5. **Two banners.** With the posture banner and the isolation alert, the composer and its model row stay in the viewport at 390 and 768.
6. **Phone composition.** At 390 the rail block, the pane header, the transcript and the composer all fit, the transcript scrolls independently, and the rail shows its own scroll.
7. **Drawer exit.** Tapping a destination inside the drawer navigates and closes it; Escape closes it; the overlay closes it; a visible close control exists.
8. **Drawer width.** At 390, 500 and 600 the drawer is the same declared width, and it never covers more than the declared fraction of the screen.
9. **Current page.** On the static export, the nav item for the current route carries `data-active` and `aria-current="page"` on `/chat/`, `/dashboard/` and `/system/llm/`, with or without a trailing slash.
10. **Slow list.** With a 1500 ms list the rail shows a loading state, not "No conversations yet", and the state changes to rows when the response lands.
11. **Failed list.** With the list failing, the rail shows a failure with a retry; the retry recovers when the backend returns; no draft is presented as if the account were empty.
12. **Failed health.** With `/health` failing, the shell shows one quiet, non-blocking indication, and nothing else in the frame changes.
13. **Touch targets.** Every shell control and nav row is at least 44 × 44 in the mobile drawer and on the phone.

## Effect-only design implications

The shell is a layout function plus two navigation states; it owns no SQL and no RPC, so the Effect-only work is in one derived model and one route match.

**One layout atom.** Model the frame as `{ viewport: { width, height }, sidebar: "expanded" | "icon" | "drawer", rail: "docked" | "stacked" | "sheet", bannerHeight: number }` and derive `threadWidth = viewport.width - sidebarWidth(sidebar) - railWidth(rail) - gaps`, plus a `threadFits = threadWidth >= 360` that drives the collapse rule. Today that arithmetic is implicit in three Tailwind classes; making it a value means the threshold is testable without a browser and cannot disagree between the CSS and the collapse behavior. Feed `viewport` from a `matchMedia`/`ResizeObserver` stream rather than a boolean breakpoint like `use-mobile.ts:6-18`, which answers "narrower than 48 rem" and not "how many pixels are left".

**Height from measurement, not constants.** The banner stack is 0 to 3 rows of unknown height (25 px on desktop, 57 px at 768 when it wraps). A `ResizeObserver` on the inset's first children, or a CSS grid with `auto auto minmax(0,1fr)`, replaces `100svh - 4rem`; the Effect version is a `Ref<number>` updated by the observer and a `grid-template-rows` bound to it. The `--dashboard-header-height` variable at `layout.tsx:78` should either be that source or be deleted.

**Route as a typed value.** Encode the shell's destinations as a union and a `match(pathname)` that normalizes the trailing slash and returns `Option<Destination>`. The active state then derives from the match instead of `path === item.url` (`nav-main.tsx:137`), and the same match closes the drawer on change: `pathname` is a `Stream`, `drawer.open` follows it to `false`, and the route's destination is what the nav renders.

**Three-state reads.** Every shell read is `Loading | Ready(value) | Failed(reason)` — the conversation list, the agent catalog, health and posture. `Schema` the payloads at the boundary as the other briefs argue, and render each failure with a retry rather than a default value. The mock's silent `catch` (`chat/page.tsx:1134-1137`) becomes a typed failure the atom stores.

**Touch tokens.** The 28 and 32 px controls are one `--control-size` token in the shell; a component test can assert the token, which a screenshot cannot.

## The one choice, and the smallest check

**Decide which rail yields first below 1024 px: the app sidebar to an icon rail, or the conversation rail to a button.** The measurements make the cost explicit. Collapsing the app sidebar at 768 gives the thread 352 px and the text column 318; hiding the conversation rail would give it 448 px and a text column of 416, but then every conversation switch costs a tap and the rail loses its always-visible index. Keeping both and shrinking the type is the third option and the worst one: 110 px of column is not a type problem.

The smallest check that settles it is a five-minute test with five people, no code: put the 768 open-conversation screenshot next to the 768 collapsed one and ask which they would rather use for a ten-minute read, then ask how often they switch conversations mid-read. If switching is common, collapse the app sidebar; if reading dominates and switching is rare, hide the rail. I could not run it here, and the answer changes the layout rather than the styling.

## What remains unverified

- **Real devices.** Every number is Chrome 159 with device metrics overridden, not an iPad or a phone. Safari on iOS uses overlay scrollbars and a dynamic toolbar: `100svh` freezes the layout to the tallest viewport, so the composer sits under the toolbar when it is expanded, and the software keyboard resizes the visual viewport without changing `svh`. Neither is measured.
- **Touch tooltips.** The icon rail's labels are hover tooltips; whether a long-press or a focus tap reveals them on iOS was not tested.
- **Screen readers.** `aria-current` absence is a DOM fact; the announcement behavior of the drawer, the sticky header and the nav was not listened to.
- **The real deployed host.** The static export was served by a plain file server. A production nginx may redirect `/chat` to `/chat/` differently, and the trailing-slash finding depends on that normalization.
- **The banner stack's real frequency.** The posture banner appeared because the mock reports one ungated task; how often a real account shows 0, 1 or 2 banners decides whether the height fix is urgent or cosmetic.
- **The Go server.** No backend claim is made; the mock answered every request in the page.

## References

- `src/app/(main)/layout.tsx`: auth gate `return null` (`:60`); provider and 272 px width (`:63-68`); `--dashboard-header-height` (`:78`); sidebar cookie default (`:48`).
- `src/app/(main)/_components/main-content.tsx`: banner order (`:91-93`, `:101-103`); 48 px header (`:106`); padding removal for full-bleed pages (`:121`).
- `src/app/(main)/_components/sidebar/nav-main.tsx`: active comparison (`:132-141`); sub-item `aria-current` (`:304`).
- `src/app/(main)/_components/sidebar/app-sidebar.tsx`: header, nav, footer; no rail handle.
- `src/app/(main)/_components/target-gate-posture-banner.tsx`: 25 px banner, wraps at narrow widths (`:46-60`).
- `src/app/(main)/chat/page.tsx`: page height and padding (`:1371-1372`); two-pane grid (`:1374`); rail card and controls (`:1376-1450`); pane card (`:1530`); list load and silent catch (`:1125-1137`); draft fallback (`:1541-1560`).
- `src/components/ui/sidebar.tsx`: widths (`:30-32`); ⌘B (`:95-113`); wrapper and gap (`:154`, `:232-241`); mobile sheet and hidden close button (`:195-215`); trigger (`:267-291`); 32 px menu button (`:493`, `:526`); tooltips (`:542-551`).
- `src/components/ui/sheet.tsx`: base width `w-3/4` and `sm:max-w-sm` (`:78`); close button (`:84-90`); Escape and outside-click rules (`:67-76`).
- `src/hooks/use-mobile.ts`: 48 rem breakpoint (`:4`).
- `next.config.mjs`: `trailingSlash: true` for the static export (`:26`).
- Harness, built today and deleted afterwards: a private copy of `web/` built with `NEXT_EXPORT=1 NEXT_PUBLIC_MOCK=1`, one fixture module (`shell-fixture.ts`) and two branches in `mock/handler.ts` for 48 synthetic conversations, a 1500 ms list, a failing list, a failing health read and a zero-count posture; about 90 measurements in Chrome 159 at six viewports, with screenshots of each state.
