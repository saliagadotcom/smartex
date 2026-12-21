# First run and access

The server owns initialization. A browser may show setup only after a successful read confirms a fresh installation. An empty transcript, a missing table and a failed request are never evidence of a fresh installation.

## 1.2 Shared contracts

Define the following **proposed** operations in `packages/domain/src` with Effect Schema and HttpApi. Export through `@smartex/domain`. Share the contract with the React client and server handlers. No database, browser APIs or provider dependencies in the domain. Freeze operation names, status mapping and example outcomes before parallel implementation.

| Operation | Success | Expected non-success and UI response |
| --- | --- | --- |
| `GET /api/auth/status` | 200: `SetupRequired`, `SignedOut` or `SignedIn` with minimal display identity only for the last case | 503 or transport failure: `Unavailable`. Show Retry on setup. Never cache a positive setup decision. |
| `POST /api/auth/setup` | 201: owner established, signed in. Input: setup token and new password. Confirmation stays in the browser. | 400 invalid input, 403 rejected setup proof, 409 already initialized, 503 unavailable. On conflict or lost reply read status again. |
| `POST /api/auth/login` | 200: signed in for the fixed account. Input: password and terms acknowledgement. | 400 incomplete submission, 401 rejected sign-in, 409 setup required, 503 unavailable. Keep the form usable and never disclose account details in an error. |
| `POST /api/auth/logout` | 204: sign-out complete, including repeated sign-out | On transport failure clear private UI, return to sign-in and distinguish local exit from confirmed server sign-out. |

Use tagged expected failures, bounded validation messages and a separate unexpected-error path. Model `Checking` only in the browser. The server decides access on each protected request. Keep credentials and session material out of response bodies, browser persistence accessible to scripts, URLs, analytics and diagnostic output. Treat the proposed session transport as an implementation decision subject to review; prefer an established server-managed, HTTP-only cookie mechanism.

**Contract checks:** decode each success and expected failure, reject malformed or contradictory responses, and verify the browser never maps an unknown response to `SetupRequired`. Check the generated client against the real handlers. A late response from an older status check must not replace a newer sign-in or sign-out result.

## 1.3 Installation storage

Add a numbered migration after `001_turns` in `packages/database`. Leave the applied migration and existing simulator data intact. Schema creation prepares storage only. After migration an empty installation has no owner and no completed setup record.

| State | Durable invariant | What the browser can do |
| --- | --- | --- |
| Fresh | A successful read finds no initialized installation or initial owner. | Display setup. |
| Initialized | One installation references one valid initial owner. Required setup changes committed together. | Show sign-in or the shell according to current access. |
| Unknown or inconsistent | Database unavailable, schema missing or records inconsistent. | Hide setup, allow retry, surface a safe diagnostic. Never repair by overwriting data. |

Use a database-enforced singleton and a transaction for the initial owner, installation and one-time setup completion. The migration lock does not coordinate application requests. No process-local flag or read-then-write check can be the only guard. A losing transaction leaves no orphan. Use an established password-storage library and store no plaintext. If access cannot be established after the installation commits, recover through sign-in rather than starting over.

**PostgreSQL checks:** start two independent servers against one disposable database. Coordinate two valid submissions so they overlap. Expect one creation, one conflict and one owner; a later submission cannot replace it. Force a failure between writes and check from a new connection that neither write survived. Repeat successfully, lose the success response, restart and verify setup remains closed. Restore a synthetic backup to a separate empty database and verify the same owner and installation identifiers. Verify fresh migrations and a second migration run independently.

## 1.4 First use and access

The server composes the database, access service and HTTP handlers in `apps/server`. The client in `apps/web` renders these states. Use the [reference review](../../reference-review.md) UX1 and UX2 plus the pinned `web/src/app/(auth)/setup/page.tsx` and `login/page.tsx` for interaction order.

| Starting state or event | Expected behavior |
| --- | --- |
| Checking | No setup form or private content. A failed initial check on sign-in shows the reference connection error. A failed setup check replaces the form with the unavailable notice and Retry. |
| Setup required | Route sign-in to `/setup`. Focus setup token. Follow with new password, confirmation, submit and the approved notice. Disable submission while any required field is empty or saving. |
| Invalid setup | Trim the token, not the password. Reject mismatch and passwords shorter than 12 characters. Match the reference length check on both sides. Show an inline error and allow correction. |
| Setup completed | Enter the shared shell after confirmed sign-in. On an ambiguous result read status first. Never silently repeat setup. An initialized visitor opening `/setup` goes to sign-in or the signed-in shell. |
| Returning visitor | `/login` shows a read-only account, focused password, unchecked agreement and a Terms dialog. Disable sign-in until password and agreement are present. Recheck the dialog's scroll position on every opening. Enable its Agree action when the end is reached or all content fits. |
| Rejection or failure | Re-enable controls, show the reference error and keep focus recoverable. The reference distinguishes a failed status check from a generic failed login submission. Obtain approval before changing that copy. |
| Sign-out or expired access | Clear private view state and return to sign-in. Back navigation must not display cached private content. Keep browser appearance settings. Do not treat a local timeout as a confirmed remote sign-out. |

**Browser checks:** exercise blank fields, whitespace-only token, 11 versus 12 characters, mismatch, busy double-click, status retry, short and scrolling terms, keyboard dismissal and focus return. Test both entry URLs from fresh and initialized states. Use synthetic inputs only. Verify the successful integrated path without stubbing server responses.
