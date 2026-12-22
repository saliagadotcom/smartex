# M2 proposal: entry routes and company selection

**After setup or sign-in, open Tasks at `/function/tasks`. Let the owner choose a company, reload and return to All companies.** M1 opens the first fixture, Dashboard, and offers a single company option. Fix those two visible differences before building more pages against temporary navigation.

This proposal covers navigation and a read-only company directory. Tasks remains a labeled placeholder. No task execution, company editing, paid calls or new runtime is included. This orders the work without deciding the remaining backlog.

## What the reference establishes

Source readings at [ARTEX ab27718](https://github.com/BaaRai/ARTEX/tree/ab27718c7b7034e0ef833015710c436ef14444fe/web/src), relative to `web/src`. Confirm the interactions in a browser before implementation.

| Evidence | Reference behavior | Still to check |
| --- | --- | --- |
| `app/(external)/page.tsx:6`, `app/(auth)/login/page.tsx:52,74`, `app/(auth)/setup/page.tsx:53` | Root, successful login and setup point to `/function/tasks`. | Signed-out deep links, unknown URLs, reload, Back and Forward. |
| `app/(main)/_components/sidebar/company-switcher.tsx:39–70` | The selector refreshes its list on mount and state changes. Selection closes the mobile drawer. | Empty directory, search, failed refresh, stale selection, focus and Escape. |
| `stores/company/company-store.ts:12–27` | Browser storage holds the choice. All companies clears the selected ID and name. | Sibling tabs, blocked storage, sign-out and a deleted company. |

## Delivery order

1. **A: verify in parallel.** Record the entry and history matrix in one track. In another, capture the selector with zero, one and two synthetic companies, delayed replies and a failed refresh. Compare desktop and phone. Resolve unknowns and approve differences before coding.
2. **B: build independent boundaries.** The web track uses one route table for sidebar, search, direct visits and history. Keep setup and login behind the M1 access check. The data track defines a minimal read-only directory with Effect Schema, HttpApi and PostgreSQL. Reuse the existing owner session. A clean installation returns an empty list; seed examples only in disposable tests.
3. **C: connect the selector.** Use Effect Atom for the browser choice and the generated client for directory reads. A company choice is a display filter, never authorization. Keep unavailable data distinct from an empty directory. Verify that a late response cannot undo a newer choice.
4. **D: demonstrate and review.** Run the journey below against the real local API and isolated PostgreSQL. Compare both widths with the pinned reference, rerun M1 regressions, `just verify`, independent review and CI. Record differences before sign-off.

## Acceptance journey

Start fresh, finish setup and check the URL, active navigation and heading agree. Sign out and sign in again. Visit a supported destination directly, use search, reload and go Back. Confirm no protected content appears after sign-out. Keep the development simulator separate.

In a disposable two-company installation, choose the second company on a phone. Check that the drawer closes, reload preserves the choice and a fresh profile starts on All companies. Switch back, then repeat with the directory offline. Check the actual saved choice separately from the visible label. Resolve any discrepancy with the reference in Wave A.

**Decision requested:** approve the reference landing route and read-only selector as the M2 boundary. If the directory needs an authoring flow to be useful on a fresh installation, scope that separately before Wave B. No Workflow, Cluster or Rivet dependency is justified by these reads.
