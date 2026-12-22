# M2 Wave A: entry and company selection

**ARTEX opens Tasks after setup and sign-in. SmartEx opens Dashboard even for valid deep links.** Change the shared navigation first. The company selector also needs a decision: on a fresh installation a read-only list has no companies to choose from.

## Entry and history

The [routing study](https://ampcode.com/threads/T-01a29bf3-1142-76b7-86e6-bf85047ced43) ran the ARTEX `ab27718` frontend in Chromium with Next.js routing, scripted API responses and no live data. All 27 checks passed across 1280 × 900 and 390 × 844. This verifies browser navigation in the fixture, not a deployed static host or a real authentication service.

| Action | ARTEX result | SmartEx M2 check |
| --- | --- | --- |
| Open `/` signed out, visit a nested path signed out, or sign out | `/login` | Verify both the URL and form. Back after sign-out must never restore protected content. |
| Complete setup, sign in, or open `/` signed in | `/function/tasks` | Replace the access history entry. Keep Dashboard available at `/dashboard`. |
| Reload Tasks, choose Dashboard, then Back and Forward | Tasks survives reload. Back returns to Tasks, Forward to Dashboard. Mobile navigation closes the drawer. | Check URL, active link and heading together. Reuse the route table in search. |
| Open an unknown path signed in | Path stays visible. Next.js returned HTTP 404 and displayed “Page not found.” | Render a localized missing-page view. `web/src/app/not-found.tsx:18–22` links home to Tasks using replace. Test the HTTP status separately at the serving layer. |

**SmartEx baseline:** at both widths, with scripted access status on `a7fdca5`, signed-in visits to `/function/tasks`, `/system/logs/` and an unknown path all became `/` with Dashboard. `/?destination=logs` opened System logs. Signed-out `/system/logs` showed Sign in without changing the URL. `apps/web/src/main.tsx` treats every non-setup entry as login and resets signed-in paths to root. Migrate first-run and preference tests alongside the application; keep isolated shell cases independent of the default landing page.

## Company selection

The [selector study](https://ampcode.com/threads/T-01a29bf3-182b-70d4-92f3-afa16ced9b5f) rendered the pinned switcher and store with synthetic directory replies, a sidebar context, a mobile drawer stand-in and a link shim. The coordinator repeated the checks with pinned UI primitives. No company records were changed.

- Zero, one and two rows: All companies remains available. Searching narrows the list. Selecting the second company saved its ID and name and survived reload. All companies persisted a null ID and empty name. Selection closed the phone drawer in the fixture; SmartEx M1 left it open.
- Keyboard: an immediate focus read caught the trigger. After two animation frames, typing went into Search. Escape closed the panel and returned focus to Switch company. Test readiness rather than relying on a fixed delay.
- Persistence: a sibling tab saw the storage write but kept its displayed choice. Blocked writes raised an error; the choice still changed in memory and disappeared on reload. `web/src/lib/auth.ts:22–26` clears authentication on sign-out, but the selector fixture did not exercise a full sign-out cycle. Clearing storage manually is not evidence of logout behavior.
- Refresh: a late older response did not overwrite newer rows. A failed refresh retained old rows. The error only appeared when a search removed every match, including All companies. A missing saved company kept its old name and ID with no checked row.
- `web/src/app/(main)/_components/sidebar/company-switcher.tsx:140–145` links Manage companies to `/function/assets`. That link is source evidence only. The selector does not create companies.

## Decisions before Wave B

Preserve the reference URLs, visible navigation, search, reload behavior and per-tab choice. Keep company selection separate from authorization. The following are recommendations awaiting owner approval:

1. Keep cached choices on refresh failure and show a visible retry message even when rows remain.
2. When a successful complete directory read no longer includes the selected ID, label it unavailable and require an explicit new choice. Never silently broaden the view to All companies.
3. When storage is blocked, keep the choice for this tab without throwing. A fresh load starts on All companies.
4. Keep Wave B read-only and use two synthetic companies in disposable tests. Decide separately whether to include a minimal company creation flow before calling M2 usable on a fresh installation. Do not seed production data or pretend a placeholder saves changes.
