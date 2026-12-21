# 1D · Verify the combined journey from a clean start

[M1 review](README.md) · [Prerequisites](../../03-feature-dependencies.md) · [Testing guide](../../../development/03-testing.md) · [Definition of done](../../04-definition-of-done.md)

## M1.13 · Persistence and restart verification

Own `tests/integration` and extend the [restart test](../../../../tests/integration/restart.test.ts). Exercise public HTTP through the real worker and isolated PostgreSQL. Reuse focused tests where possible. Add cross-boundary cases only. Keep failure injection in test infrastructure, outside public production routes.

Drop the first receipt after commit, resend the frozen request concurrently and compare SQL rows and external scripted starts. Expect one conversation, message, turn and start. Reusing the key with changed text must fail. A fresh key with identical text must succeed. Kill the child after a visible delta and restart on the same disposable database. Assert the exact committed prefix, interrupted status and no new inference. Check completed history separately.

Run `just integration` twice with distinct projects. Return observed rows and counts, negative control and cleanup evidence. Compare with the [shared crash scenario](../../../../spikes/18-durability/README.md).

## M1.14 · Browser journey verification

Own `tests/e2e` and extend the [existing chat cases](../../../../tests/e2e/chat.spec.ts). Use synthetic unique questions and assertions scoped to the created turn. Exercise real scripted streaming, setup, Stop, follow-up, lost receipt with newer draft and a second tab. Trigger a failed history fetch and prove that retrying retrieval does not create an answer. Keep the paid smoke case separate from failure injection.

Run `just e2e` with desktop and narrow-screen cases, then `just e2e --grep @provider-smoke` in scripted mode. Verify keyboard focus, interim text before completion and the exact answer after reload. Use observable events rather than fixed sleeps. Return inspected captures and the failing trace location if any. No paid inference or shared development data.

## M1.15 · Independent review

A reviewer who did not implement the slice owns the report. Inspect the combined diff and [dependency rules](../../../development/04-architecture-rules.md). Check server-only credentials, ownership of background work, transaction boundaries, usage attribution, stale UI updates, migration safety and cancellation claims. Confirm the integrated tests exercise actual services rather than fixture-only routes.

Run `just setup` in a fresh worktree and `just verify`. Independently reproduce at least one interrupted or uncertain case and one success. Report severity, reproduction, expected result and evidence for each finding. Return fixes to owners. Recheck the revised SHA and CI before marking scripted verification complete. No scope expansion or release authorization.

## M1.16 · Separately approved Fireworks smoke

The coordinator owns this optional run. Obtain explicit approval for the current commit, provider, model and maximum spend or call count. Confirm the harness enforces the approved bound before starting. Use the credential-bearing checkout only if it matches the reviewed SHA. Never print or copy `.env`. If permission, credentials or limits are missing, record **live unverified** and stop here.

First run `just e2e --grep @provider-smoke` offline. Only after approval run `just e2e-live` once. Send one synthetic prompt and compare the final reply to the reloaded history. Inspect the sanitized request count, model and reported usage. Treat missing usage as unknown. On a timeout or uncertain outcome, do not repeat the call. Report the result separately from scripted checks. This smoke test does not establish cancellation or billing guarantees.
