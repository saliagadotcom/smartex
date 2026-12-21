# SmartEx research plan

**Start with the [findings and proposed sequence](reference-review.md).** The sections below describe the research method. Seven threads covered ten questions. Browser fixtures checked shared controls and first-run states. Integrated visual comparisons and a migration rehearsal remain open.

**Keep ARTEX’s observable behavior and navigation as the reference. Choose the TypeScript and Effect 4 implementation separately.** Reopen Rivet for evaluation without adopting it. No first milestone or redesign is approved.

The previous research studied one screen in depth. At [ARTEX ab27718](https://github.com/BaaRai/ARTEX/tree/ab27718c7b7034e0ef833015710c436ef14444fe), Git lists 29 `page.tsx` files and three `layout.tsx` files under `web/src/app`, versus 12 PNGs in `screenshots`. Neither count measures functionality. A page can redirect, expose several states or share behavior with other pages. The [historical studies](research/README.md) cannot establish product coverage.

This plan covers general application UX, defensive controls and platform engineering. Offensive functionality is outside this assessment. Record that gap explicitly: it prevents a full parity claim and does not imply approval to remove features.

## 1. Freeze the reference before comparing anything

Use the upstream commit above, verified on 2026-12-21. The local `ARTEX/` checkout at `521e012` is 58 commits behind. Read the pinned Git tree or a separate clean snapshot. Keep local changes, credentials and persistent data out of the comparison. Record the revision, configuration, locale, viewport and fixture with every observation. Review later upstream changes as a separate diff.

Start with one calibration case: **does the sidebar reopen the way the user left it?** The [main layout](https://github.com/BaaRai/ARTEX/blob/ab27718c7b7034e0ef833015710c436ef14444fe/web/src/app/%28main%29/layout.tsx#L46-L84) reads `sidebar_state`, variant and collapse preferences. That establishes a read path. It does not establish which interaction saves the state or how long it lasts. Compare fresh, collapsed, navigated, reloaded and narrow-screen states against a fresh browser profile. Record the observed differences before deciding where SmartEx stores anything.

**Review point:** agree on one evidence record and the reference version. Reject a record that presents a screenshot as proof of persistence or a fixture as a live backend.

## 2. Run four independent studies against the same revision

| Study | Question to resolve | Deliverable |
| --- | --- | --- |
| Shared interface | What stays on screen between destinations? How do layout, focus, shortcuts and browser history change on mobile? | Annotated reference captures, including overlays, at desktop and phone widths. No redesign. |
| Setup and access | What does a new installation show versus a returning user? What happens on sign-out, expired access or an unavailable server? | State transitions, expected redirects and checks that protected content stays hidden. |
| Preferences and accessibility | Which appearance, language and keyboard preferences persist across reload, tabs and devices? | One row per preference with its default, scope, observed write, recovery and unknowns. |
| Operations and compatibility | Which existing data, settings and public interfaces must remain usable? What does self-hosting require? | Compatibility decisions for fresh install, upgrade, backup, restore and rollback using disposable data. |

For each finding record an ID, user goal, starting state, action, visible outcome, persisted result, failure or recovery case, evidence link and verification method. Label evidence **observed**, **fixture**, **source only** or **unknown**. Track SmartEx separately as untested, matches, differs or approved exception. Require a named owner decision for any exception.

**Review point:** reconcile navigation, screenshots and source evidence. Count redirects separately, include non-page controls and surface contradictions. Show a short list of unresolved differences with the consequences of each choice. Unknowns stay visible. Do not convert omissions into a smaller V1.

## 3. Decide what the rewrite must preserve

Review the evidence in three rounds. In each round, record the recommendation, competing option, affected evidence IDs, cost of reversing it and owner decision.

1. Visual fidelity: preserve hierarchy, interaction order, density and responsive behavior. Compare matching states side by side before proposing a change. Separate deliberate differences from rendering noise.
2. Compatibility: decide whether existing installations must upgrade in place, import into a new installation or start fresh. Inventory data loss and downtime before selecting a storage model. Treat external API compatibility as a separate decision.
3. Reliability: identify what must survive a tab closing, a server restart or a node loss. Distinguish work that may safely repeat from work whose outcome is unknown. Establish the required deployment topology and recovery expectations before picking a runtime.

## 4. Make Rivet earn a specific responsibility

Effect remains the application foundation. [Rivet](https://github.com/rivet-dev/rivet) offers Actors with persistent state and live connections, Workflows for replay and an optional Agents library. Evaluate these separately. Needing one does not justify all three.

| Candidate | When to test it | What would rule it out |
| --- | --- | --- |
| Effect services and SQL | Baseline for transactional state, typed APIs and ordinary requests | Required recovery or coordination needs substantial custom machinery. |
| Effect Workflow or Cluster | An observed requirement calls for resumable steps or coordination across processes, respectively | The extra runtime cannot meet the recovery requirement or adds no benefit over SQL. |
| Effect with Rivet | A verified requirement combines long-lived state, multiple live viewers or durable replay, and the baseline is costly | Conflicting sources of truth, unsafe replay, unclear restore procedure or unacceptable self-hosting cost. |

The [Rivet adapter study](research/spikes/04-effect-rivet.md) recorded two scripted provider starts after a crash. [Effect experiments](research/20-turn-durability.md) also repeated work under naive replay. Those were different tests. Neither proves production billing or a winner. The [old startup comparison](research/spikes/09-development-costs.md) used SQLite and a local engine, not equivalent production deployments.

Only run a comparison if a verified, non-offensive product scenario needs it. Use the same inputs, failure timing, hardware and expected results. Check disconnect, second viewer, process restart, duplicate submission and restore where applicable. Measure duplicate external calls, lost or stale state, time to recover, idle memory, operating dependencies and custom code. Use scripted services and disposable stores. Reject incorrect results before comparing speed. If both pass, prefer Effect alone unless Rivet removes enough work to justify its control plane and backup burden. Assign each durable record and retry policy to one owner.

## 5. Approve the first milestone only after review

Bring back the evidence register, open gaps, side-by-side captures, compatibility decisions and a short runtime recommendation. Select the first demonstrable scenario by dependency, uncertainty and user value. A first milestone orders work; it never defines the remaining product scope.

Before implementation, link each proposed task to an approved behavior, a reproducible comparison, a negative case and the [review checklist](development/08-review.md). Leave tasks blocked when their required evidence or decisions are missing. No dependency additions, data migrations or implementation threads follow from this plan alone.
