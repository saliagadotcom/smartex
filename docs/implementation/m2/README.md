# M2 proposal: entry routes and company selection

**After setup or sign-in, open Tasks at `/function/tasks`. Let the owner choose a company, reload and return to All companies.** M1 opens the first fixture, Dashboard, and offers a single company option. Fix those two visible differences before building more pages against temporary navigation.

This proposal covers navigation and a read-only company directory. Tasks remains a labeled placeholder. No task execution, company editing, paid calls or new runtime is included. This orders the work without deciding the remaining backlog.

## What the reference establishes

The [Wave A browser study](wave-a.md) compares [ARTEX ab27718](https://github.com/BaaRai/ARTEX/tree/ab27718c7b7034e0ef833015710c436ef14444fe/web/src) with SmartEx `a7fdca5`. Paths below are relative to `web/src`.

| Evidence | Reference behavior | Remaining checks |
| --- | --- | --- |
| `app/(external)/page.tsx:6`, `app/(auth)/login/page.tsx:52,74`, `app/(auth)/setup/page.tsx:53` | Signed-in root, successful login and setup point to `/function/tasks`. | Production host fallback and HTTP status. |
| `app/(main)/_components/sidebar/company-switcher.tsx:39–70` | The selector refreshes its list on mount and state changes. Selection closes the mobile drawer. | Full drawer integration and approved error behavior. |
| `stores/company/company-store.ts:12–27` | Browser storage holds the choice. All companies clears the selected ID and name. | Company choice through a complete sign-out and sign-in. |

## Delivery order

1. **A: research complete.** Review the [observations and proposed differences](wave-a.md#decisions-before-wave-b) before coding.
2. **B: build independent boundaries.** The web track uses one route table for sidebar, search, direct visits and history. Keep setup and login behind the M1 access check. The data track defines a minimal read-only directory with Effect Schema, HttpApi and PostgreSQL. Reuse the existing owner session. A clean installation returns an empty list; seed examples only in disposable tests.
3. **C: connect the selector.** Use Effect Atom for the browser choice and the generated client for directory reads. A company choice is a display filter, never authorization. Keep unavailable data distinct from an empty directory. Verify that a late response cannot undo a newer choice.
4. **D: demonstrate and review.** Run the journey below against the real local API and isolated PostgreSQL. Compare both widths with the pinned reference, rerun M1 regressions, `just verify`, independent review and CI. Record differences before sign-off.

## Acceptance journey

Start fresh, finish setup and check the URL, active navigation and heading agree. Sign out and sign in again. Visit a supported destination directly, use search, reload and go Back. Confirm no protected content appears after sign-out. Keep the development simulator separate.

In a disposable two-company installation, choose the second company on a phone. Check that the drawer closes, reload preserves the choice and a fresh profile starts on All companies. Switch back, then repeat with the directory offline. Check the actual saved choice separately from the visible label. Resolve any discrepancy with the reference in Wave A.

**Decision requested:** settle the selector exceptions and whether a fresh installation needs company creation in M2. No Workflow, Cluster or Rivet dependency is justified by these reads.
