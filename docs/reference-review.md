# ARTEX reference review

**Keep browser preferences local. Use Effect 4 and PostgreSQL for server-owned setup state. Defer the application-wide runtime decision.** The reviewed behaviors require neither durable replay nor distributed coordination. They cannot settle the runtime for unrelated workloads.

Seven DeepSeek threads covered the ten questions in the [research plan](plan.md). The reference is [ab27718](https://github.com/BaaRai/ARTEX/tree/ab27718c7b7034e0ef833015710c436ef14444fe). Upstream advanced 13 commits to [de50113](https://github.com/BaaRai/ARTEX/compare/ab27718...de50113) by the follow-up check. The shared layout, sidebar, setup and login pages, preference modules and locale code studied here did not change. The API client did change. Recheck integrated behavior before adopting a newer baseline.

## Browser evidence changes the storage decision

I ran the pinned components in isolated Chromium fixtures with intercepted requests. The sidebar fixture mounted the actual provider and mobile hook with the layout's cookie default, and read provider state. Setup and login used the reference pages and reducers with a scripted status response, navigation shim and English labels. A separate fixture used the actual locale and preference modules. These checks establish component behavior, not full navigation, visual fidelity, server behavior or SmartEx parity. All SmartEx comparisons are pending.

| ID | Reference check and outcome | Consequence for review |
| --- | --- | --- |
| UI1 | Desktop starts expanded. Ctrl+B in an input left it unchanged. Outside the input it collapsed and set a seven-day cookie. Another tab could expand it without updating the first tab until reload. | Test focus, expiry and reload separately. A live account-wide setting would change behavior. |
| UI2 | At default browser font size, 767px used mobile state and 768px used desktop state. The styled drawer reopened after resizing from 390 to 1280 and back. Escape closed it. Reload cleared mobile state without losing desktop collapse. | Keep the two states independent. Closing the drawer permanently on resize would change behavior. |
| UI3 | A French browser selected French. Selecting Traditional Chinese reloaded that tab. The other tab stayed French until reload. A dark-theme write set a browser cookie. | Keep language and appearance out of server backups by default. Test blocked storage and a fresh profile before sign-off. |
| UX1 | A failed setup status check rendered Retry with no form. Retry with an uninitialized response showed the form. Initialized setup redirected to login, and uninitialized login redirected to setup. | Unknown initialization must never expose the form. Test pending, failure, both resolved states and retry. |
| UX2 | Login showed a connection error when the initial status request failed. Source inspection alone shows submission failures share one incorrect-password message. | Preserve the distinction in the baseline. Changing error copy requires approval. No credentials were submitted. |

Reference paths under `web/src`: `components/ui/sidebar.tsx:27–125`, `hooks/use-mobile.ts:1–17`, `app/(main)/layout.tsx:46–84`, `lib/preferences/preferences-config.ts:68–90`, `lib/preferences/preferences-storage.ts:7–23`, `i18n/index.ts:59–118`, `app/(auth)/setup/page.tsx:24–104` and `app/(auth)/login/page.tsx:45–79`.

## The styled reference uses two navigation modes

The [reference gallery](https://ampcode.com/artifacts/smartex-research-plan-d3149e80-20aa-4d72-b89f-e1e814653a10) contains 14 Chromium captures from `ab27718`. The fixture rendered ARTEX’s pages, main layout, navigation, preferences, locale dictionaries and compiled Tailwind styles with local Geist fonts. It replaced framework routing, current user, authentication state, API responses and live data. The empty System logs view provides page context, not a proposed landing page. No sign-in or setup submission ran.

| State | 1280 × 900 | 390 × 844 |
| --- | --- | --- |
| Setup, sign-in and outage | Dark branding panel occupies one third. The form or retry message occupies the remaining area. | Branding panel disappears. The form keeps its labels and order. |
| Shared shell | Grouped navigation, profile at the bottom, search above page content. Ctrl+B switches to an icon rail. | Header trigger opens a drawer over the page. Escape closes it. |
| Preferences | Profile menu opens a popover beside the sidebar. | Popover overlays the drawer. Selecting French reloads the page and closes the drawer. |

Both widths showed Retry without a form during an outage, and the setup form after recovery. The French toolbar wrapped on the phone. No captured document exceeded its viewport width. Compare states and focus behavior rather than requiring identical pixels after different interaction paths.

## SmartEx starts with an empty database

The owner chose fresh installations only. SmartEx does not need to read ARTEX backups, import existing records or upgrade an ARTEX installation. Design the schema around the required behavior. SmartEx still needs its own upgrade, backup and recovery plan.

The [server](../apps/server/src/index.ts) runs migrations before listening and only serves the simulator’s `/api/turns`. The [database](../packages/database/src/index.ts) creates `turns` only. Neither table existence nor an empty history tells us whether setup finished. The following is a proposal, not implemented behavior.

| Boundary | Proposed responsibility | Acceptance check |
| --- | --- | --- |
| Shared contract | Distinguish setup required, initialized and temporarily unavailable. The browser separately tracks a pending check. | Only a successful read confirming setup is required displays the form. A connection failure before the server starts and a database failure after startup both allow retry. |
| Effect service and PostgreSQL | Write the initial owner and installation record in one transaction. Enforce a single installation in the database, independent of schema migration locks. | Race two initializations against disposable PostgreSQL. Exactly one commits. The other rechecks status without overwriting the owner. An interrupted transaction leaves no partial setup. |
| Browser | Show sign-in for initialized visitors without an active session. Keep display preferences local. | Lose the response after commit, reload and confirm setup stays closed. A second browser sees the same installation with its own display defaults. |
| Operations | Preserve committed setup across restarts and SmartEx upgrades. Validate restoration in isolation. | Restart with the same database, then restore a synthetic backup into an empty one. Verify the owner and installation agree and setup stays closed in both cases. |

## Rivet remains a candidate, not a dependency

| Decision | Evidence | Reopen when |
| --- | --- | --- |
| Use plain Effect services and SQL for server-owned setup | The observed UI asks for a status and distinguishes initialized, uninitialized and unavailable. No evidence here requires a durable multi-step runtime. | A verified requirement needs progress across independent commits or coordination between processes. Compare Workflow and Cluster separately. |
| Avoid a second store for preferences | The browser owns the tested values. [Rivet's self-hosted backup guide](https://rivet.dev/docs/deploy/self-host/control-plane/backups/) also says recovery from a bucket into a fresh cluster is unvalidated for that release. | An independent requirement justifies stateful actors and an isolated restore verifies acknowledged data for the chosen version. |
| Leave the LLM runtime open | [Typed interop](research/spikes/08-typed-interop.md) improved compile-time checks but retained runtime decoding. [Rivet](research/spikes/04-effect-rivet.md) and [Effect](research/spikes/07-workflow-chat.md) each repeated a scripted call in different crash tests. | A verified, non-offensive use case permits an equal comparison. Require identical failure timing and count duplicate calls, state loss and recovery cost. |

The SDK evidence concerns Effect 4.2.1, RivetKit 3.1.4 and `@rivet-dev/pi` 0.5.9. No new engine benchmark or paid inference ran. A browser preference is a poor proxy for a long-lived workload. Treating it as a runtime benchmark would repeat the original scope mistake.

## Proposed first demonstration needs approval

Approve the state contract and reference layouts first. Then the browser team can exercise the shell with scripted states while the server team tests initialization against disposable PostgreSQL. Integrate both before judging the result: start unavailable, recover, complete first use, restart, return, change language and reload. Compare both widths against the gallery and follow the [review checklist](development/08-review.md).

This sequence sets work order only. The general UI and platform studies exclude offensive functionality and cannot establish whole-product parity.
