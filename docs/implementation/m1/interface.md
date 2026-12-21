# Shared interface

Use the [14 reference captures](https://ampcode.com/artifacts/smartex-research-plan-d3149e80-20aa-4d72-b89f-e1e814653a10) and [browser evidence UI1–UI3](../../reference-review.md) together. Screenshots establish layout. Repeated actions establish behavior. The pinned ARTEX source is evidence only and must never become a workspace import.

## 1.1 Visual foundation

Build the shared styles and controls under `apps/web/src`. Keep global color, type, spacing, radius, border and focus values in one theme. Use the approved branding and locally available licensed fonts. Match the light neutral reference first. Avoid new navigation patterns or redesigned forms.

| Surface | Baseline and checks |
| --- | --- |
| First-run frame | At 1280 × 900 a dark brand panel takes one third; center a form of at most 28rem in the remaining area. Below the reference `lg` breakpoint hide the brand panel. At 390 × 844 preserve labels and field order with 2rem horizontal padding. |
| Controls | Share button, labeled input, checkbox, dialog, popover, select, toggle group, drawer and tooltip behavior. Verify normal, focused, disabled, busy and invalid states where applicable. No unlabelled icon action or color-only error. |
| Keyboard and zoom | Match reading and tab order. Contain focus in modal surfaces, restore it on dismissal and keep actions reachable at 200% zoom. Check visible focus in light and dark modes. |

Compare setup, sign-in and outage at both reference sizes. Check both sides of the branding breakpoint at default font size. No horizontal document overflow. Explain differences in text, art and font metrics separately from layout regressions.

## 1.5 Responsive shell

The shell owns layout and navigation. Page content occupies the remaining area. Use one destination list for sidebar and search. Test layout with the empty content fixture from the gallery. The fixture must not be mistaken for a working destination.

| Interaction | Required result |
| --- | --- |
| Desktop first visit | Floating, expanded sidebar with brand, context selector, grouped navigation and bottom profile. Preserve the header trigger, separator and search. Reference width is 17rem with a 3rem icon rail and 3rem header before surrounding insets. |
| Desktop collapse | Button or Ctrl/Cmd+B toggles the rail or off-canvas mode. Ignore editing fields, composing, repeated and already-handled events. Persist the desktop choice for seven days. Other open tabs retain their current view until reload. |
| Groups and search | Group expansion is independent of rail collapse. Restore closed groups locally. Button or Ctrl/Cmd+J opens destination search. Support keyboard selection, empty results, Escape and focus return. Exclude disabled destinations from results. Preserve active location on refresh and history navigation. |
| Mobile drawer | Below 48rem use a separate, initially closed 18rem drawer. Trigger opens it above the page. Escape, backdrop or confirmed navigation closes it. Returning to phone width after widening an open drawer reopens it. Reload closes it without changing desktop collapse. |
| Profile | Keep the profile reachable while navigation scrolls. Preferences opens alongside the desktop sidebar or over the phone drawer. Escape returns focus to the profile trigger. Sign-out uses M1.4. |

Verify at 767 and 768 CSS pixels with default browser font size, then repeat the 390 → 1280 → 390 resize sequence. Check the keyboard shortcut in a text field as a negative control. Record unsupported page actions separately; do not simulate success or silently remove destinations.

## 1.6 Preferences and localization

Use Effect Atom for shared browser selections. Keep transient focus, draft fields and overlay state local to React. Resolve saved display settings before the first visible shell paint. Validate browser values and fall back to defaults for missing or invalid entries. A denied storage write must not break navigation.

| Preference | Default and choices | Lifetime |
| --- | --- | --- |
| Language | Saved choice, then browser languages, then English. Match `tr`, `en`, `es`, `fr`, `id`, `pt-BR`, `zh-CN`, `zh-TW`, `vi`. | Browser-local storage. A change reloads that tab. Other tabs adopt it on reload. Missing strings fall back to English. |
| Theme | Light, dark or system. Default preset plus Brutalist, Neon, Soft Pop and Tangerine. | Seven-day browser cookies. Apply immediately. Follow OS changes only in system mode. |
| Font | Geist by default. Preserve the pinned registry's option order and labels. | Same appearance lifetime. Document unavailable font assets rather than silently removing choices. |
| Page and header | Full width or centered; sticky or scrolling. First option in each pair is default. | Same appearance lifetime. Verify with long content. |
| Sidebar | Floating, inset or sidebar; icon or off-canvas collapse. Defaults: floating and icon. | Same appearance lifetime. Open state and group expansion are separate. |

Restore Defaults resets the seven appearance selections: mode, preset, font, content layout, navbar style, sidebar variant and collapse mode. It leaves language and the independent sidebar open choice alone. Test a non-default combination, reload, reset, reload again and compare a second clean browser profile. Check translated toolbar wrapping in French and saved Traditional Chinese overriding a French browser. Include blocked storage and unsupported locale controls.

Source anchors at `ab27718` under `web/src`: `app/globals.css`, `app/(main)/layout.tsx`, `app/(main)/_components/sidebar/` (navigation, search and layout controls), `components/ui/sidebar.tsx`, `hooks/use-mobile.ts`, `lib/preferences/`, `lib/fonts/registry.ts` and `i18n/index.ts`.
