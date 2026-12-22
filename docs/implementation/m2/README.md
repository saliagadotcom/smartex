# M2: entry routes and company selection

**Wave B opens Tasks at `/function/tasks` after setup or sign-in.** The owner can list, create and delete companies through the API. Wave C brings those actions and saved company selection to the browser.

Tasks remains a labeled placeholder. M2 covers ordinary company names only. No rename, task execution, paid calls or new runtime is included.

## What the reference establishes

The [Wave A browser study](wave-a.md) compares [ARTEX ab27718](https://github.com/BaaRai/ARTEX/tree/ab27718c7b7034e0ef833015710c436ef14444fe/web/src) with SmartEx `a7fdca5`. Paths below are relative to `web/src`.

| Evidence                                                                                       | Reference behavior                                                                              | Remaining checks                                        |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `app/(external)/page.tsx:6`, `app/(auth)/login/page.tsx:52,74`, `app/(auth)/setup/page.tsx:53` | Signed-in root, successful login and setup point to `/function/tasks`.                          | Production host fallback and HTTP status.               |
| `app/(main)/_components/sidebar/company-switcher.tsx:39–70`                                    | The selector refreshes its list on mount and state changes. Selection closes the mobile drawer. | Full drawer integration and approved error behavior.    |
| `stores/company/company-store.ts:12–27`                                                        | Browser storage holds the choice. All companies clears the selected ID and name.                | Company choice through a complete sign-out and sign-in. |

## Delivery order

1. **A and A2: research complete.** See the [approved differences](wave-a.md#decisions-before-wave-b) and [management evidence](wave-a.md#company-management-wave-a2).
2. **B: routes and directory API.** Sidebar, search, direct visits and history share one route table. The M1 owner session protects `GET` and `POST /api/companies` and `DELETE /api/companies/:id`. A fresh PostgreSQL installation starts empty. Creation returns the new ID and trimmed name (201), or 409 for a duplicate. Deletion returns 204 or 404 for an absent ID.
3. **C: connect the selector and management forms.** Use Effect Atom for the browser choice and the generated client for reads and writes. Link Manage companies to `/function/assets`. A choice is a display filter, never authorization. Refresh after creation and confirmed deletion. Verify a late response cannot undo a newer choice.
4. **D: demonstrate and review.** Run the journey below against the real local API and isolated PostgreSQL. Compare both widths with the pinned reference, rerun M1 regressions, `just verify`, independent review and CI. Record differences before sign-off.

## Acceptance journey

Start fresh, finish setup and check the URL, active navigation and heading agree. Sign out and sign in again. Visit a supported destination directly, use search, reload and go Back. Confirm no protected content appears after sign-out. Keep the development simulator separate.

Create two companies in a disposable installation. Try a duplicate and correct it without losing the draft. Choose the second company on a phone. Check that the drawer closes, reload preserves the choice and a fresh profile starts on All companies. Cancel deletion, then confirm it. Check that the missing selection stays unavailable until explicitly changed. Test offline retry and blocked storage separately.
