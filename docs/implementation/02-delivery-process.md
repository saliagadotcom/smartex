# One coordinator integrates up to four independent tasks

The coordinator owns product decisions, shared contracts, task assignments, integration and the working preview. Use isolated DeepSeek implementation threads for bounded changes. A task becomes eligible only after its [dependencies](03-feature-dependencies.md) pass and its paths are free. A wave is a grouping, not permission to start every task in it.

## Before a thread starts

1. Record the task ID, base SHA, owner, branch, exclusive paths, acceptance cases and review owner in the coordination thread. Track **ready → active → review → integrated → demonstrated**. Mark a blocked task with its missing decision or failing check.
2. Give the thread a separate Git worktree and feature branch from the exact verified commit. Use a sibling directory, never a nested checkout. Confirm the SHA and clean status. Run `just setup`. Never copy `.env` or reset the shared development database.
3. Give it the relevant task section, architecture links, approved design when needed and the [handoff checklist](04-definition-of-done.md). It owns the implementation and tests for that task only. It must report a missing contract before changing another owner's files.

## Keep the integration path clear

The coordinator serializes workspace manifests, lockfile, package exports, migration numbering, root tooling, composition entry points and shared test harness changes. Land required dependencies and public signatures before consumers branch. Assign one owner at a time for each shared edit. Never solve a conflict by adding a parallel contract or disabling a boundary rule.

Use the [repository commands](../development/02-commands.md). Separate worktrees still share Docker. Use `just integration` and `just e2e` for isolated runs. Scripted replies are the default. A design approval or milestone approval never authorizes paid inference.

## Review and integrate

The implementer commits locally and reports the SHA, reproduction steps, changed behavior, failed controls, passing checks and open risks. An independent reviewer checks the diff against the task and exercises its highest-risk case. Return failures to the owner before integration.

The coordinator tests the combined changes on the integration branch, resolves overlaps with the owners, runs `just verify` and checks CI for the exact combined SHA. Obtain approval before merging or pushing to the default branch. Start dependents from the verified integrated commit, never from a sibling's unreviewed worktree. If a regression appears, stop dependents and fix or revert the smallest affected change with its regression test.

After each usable integration, demonstrate the actual journey with synthetic data. Show a normal path and a failure path. Record feedback and update the next task before launching it. Keep raw traces, screenshots and provider data out of commits.
