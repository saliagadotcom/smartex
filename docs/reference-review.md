# ARTEX reference review

**Keep browser preferences local. Use Effect 4 and PostgreSQL for server-owned setup state. Defer the application-wide runtime decision.** The reviewed behaviors require neither durable replay nor distributed coordination. They cannot settle the runtime for unrelated workloads.

Seven DeepSeek threads covered the ten questions in the [research plan](plan.md). The reference is [ab27718](https://github.com/BaaRai/ARTEX/tree/ab27718c7b7034e0ef833015710c436ef14444fe). Upstream advanced 13 commits to [de50113](https://github.com/BaaRai/ARTEX/compare/ab27718...de50113) by the follow-up check. The shared layout, sidebar, setup and login pages, preference modules and locale code studied here did not change. The API client did change. Recheck integrated behavior before adopting a newer baseline.

## Browser evidence changes the storage decision

I ran the pinned components in isolated Chromium fixtures with intercepted requests. The sidebar fixture mounted the actual provider and mobile hook with the layout's cookie default, and read provider state. Setup and login used the reference pages and reducers with a scripted status response, navigation shim and English labels. A separate fixture used the actual locale and preference modules. These checks establish component behavior, not full navigation, visual fidelity, server behavior or SmartEx parity. All SmartEx comparisons are pending.

| ID | Reference check and outcome | Consequence for review |
| --- | --- | --- |
| UI1 | Desktop starts expanded. Ctrl+B in an input left it unchanged. Outside the input it collapsed and set a seven-day cookie. Another tab could expand it without updating the first tab until reload. | Test focus, expiry and reload separately. A live account-wide setting would change behavior. |
| UI2 | At default browser font size, 767px used mobile state and 768px used desktop state. Opening at 767, widening to 768 and returning to 390 retained the mobile open flag. Reload cleared it without losing desktop collapse. | Keep the two states independent. Verify actual drawer visibility before calling the retained flag a defect. |
| UI3 | A French browser selected French. Selecting Traditional Chinese reloaded that tab. The other tab stayed French until reload. A dark-theme write set a browser cookie. | Keep language and appearance out of server backups by default. Test blocked storage and a fresh profile before sign-off. |
| UX1 | A failed setup status check rendered Retry with no form. Retry with an uninitialized response showed the form. Initialized setup redirected to login, and uninitialized login redirected to setup. | Unknown initialization must never expose the form. Test pending, failure, both resolved states and retry. |
| UX2 | Login showed a connection error when the initial status request failed. Source inspection alone shows submission failures share one incorrect-password message. | Preserve the distinction in the baseline. Changing error copy requires approval. No credentials were submitted. |

Reference paths under `web/src`: `components/ui/sidebar.tsx:27–125`, `hooks/use-mobile.ts:1–17`, `app/(main)/layout.tsx:46–84`, `lib/preferences/preferences-config.ts:68–90`, `lib/preferences/preferences-storage.ts:7–23`, `i18n/index.ts:59–118`, `app/(auth)/setup/page.tsx:24–104` and `app/(auth)/login/page.tsx:45–79`.

## Existing installation compatibility is the costly decision

[ARTEX operations](https://github.com/BaaRai/ARTEX/blob/ab27718c7b7034e0ef833015710c436ef14444fe/docs/OPS.md#L57-L81) describe a whole-installation backup, separate protected key material and forward-only migrations. Rollback uses a pre-upgrade backup and an empty database. The [SmartEx development database](development/05-database.md) offers no equivalent portability contract. A fresh SmartEx schema alone would not establish upgrade compatibility.

**Recommendation:** rehearse a side-by-side migration with synthetic records before fixing the target schema. Keep the original installation untouched. Compare supported record counts, identifiers and values, reject an incompatible version before writes, interrupt and repeat the import, then prove rollback against the original snapshot. Record every omission. Do not treat an import as equivalent to an in-place upgrade without approval. No restore was run in this review.

## Rivet remains a candidate, not a dependency

| Decision | Evidence | Reopen when |
| --- | --- | --- |
| Use plain Effect services and SQL for server-owned setup | The observed UI asks for a status and distinguishes initialized, uninitialized and unavailable. No evidence here requires a durable multi-step runtime. | A verified requirement needs progress across independent commits or coordination between processes. Compare Workflow and Cluster separately. |
| Avoid a second store for preferences | The browser owns the tested values. [Rivet's self-hosted backup guide](https://rivet.dev/docs/deploy/self-host/control-plane/backups/) also says recovery from a bucket into a fresh cluster is unvalidated for that release. | An independent requirement justifies stateful actors and an isolated restore verifies acknowledged data for the chosen version. |
| Leave the LLM runtime open | [Typed interop](research/spikes/08-typed-interop.md) improved compile-time checks but retained runtime decoding. [Rivet](research/spikes/04-effect-rivet.md) and [Effect](research/spikes/07-workflow-chat.md) each repeated a scripted call in different crash tests. | A verified, non-offensive use case permits an equal comparison. Require identical failure timing and count duplicate calls, state loss and recovery cost. |

The SDK evidence concerns Effect 4.2.1, RivetKit 3.1.4 and `@rivet-dev/pi` 0.5.9. No new engine benchmark or paid inference ran. A browser preference is a poor proxy for a long-lived workload. Treating it as a runtime benchmark would repeat the original scope mistake.

## Proposed sequence before implementation

1. **Reference review.** Capture the styled first-run, returning-user and unavailable states plus the shared shell at desktop and phone widths. Include a keyboard path, open drawer and changed locale. Compare against the pinned source, with mocks labeled. Resolve intentional differences separately from unknowns.
2. **Compatibility rehearsal in parallel.** Decide whether existing installs must upgrade in place. Run the disposable migration and rollback comparison above against the agreed contract. Block schema work on missing evidence.
3. **Architecture review.** Record state ownership, public compatibility requirements, failure semantics and evidence for each runtime choice. Keep unresolved capabilities visible. The general UI and platform studies exclude offensive functionality and cannot establish whole-product parity.
4. **First proposed demonstration, subject to approval.** Start with setup unavailable, recover, complete first use, return to the shared shell, change a local preference and reload. Compare the reference and SmartEx side by side, including narrow layout and errors. Follow the [review checklist](development/08-review.md). This demonstration orders work; it does not set release scope.
