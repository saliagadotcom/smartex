# A passing task still needs an integrated demonstration

Apply the task's own acceptance cases first. The following checklist applies to every handoff. Record a reason for any item that does not apply.

## Task review

- [ ] Name the user-visible outcome or contract, task ID, base and head commits, changed paths and unresolved decisions.
- [ ] Exercise the happy path, a boundary and a negative control. For a bug, show the regression test failing before the fix and passing after it.
- [ ] Keep tests at the public boundary. Use virtual time for Effect behavior, isolated PostgreSQL for persistence and Playwright for browser behavior. Run the task commands and `just verify`. Report skipped checks separately.
- [ ] Run `just arch` after import changes. Check public exports, typed failures, cancellation and cleanup. No cycles, reference imports, private data in logs or weakened diagnostics.
- [ ] For UI, inspect the working screen on desktop and narrow widths, use the keyboard, and capture normal and relevant loading, failure and recovery states. State what was simulated.
- [ ] Provide a short reproduction, expected versus observed result and local evidence location. Leave no test services or disposable databases running.

## Integration and milestone review

- [ ] Independent review resolved. Combined `just verify` and CI pass on the exact integrated commit. A branch-only pass is insufficient.
- [ ] Demonstrate the [milestone journey](milestones/01-first-conversation/README.md) from a fresh start and repeat its failure case. Verify persisted state and actual provider-start counts independently of what the screen shows.
- [ ] Update user-facing setup or troubleshooting instructions when behavior changes. Record feedback, deferred cases and which tasks can start next.
- [ ] Distinguish **scripted verified**, **live verified** and **live unverified**. Without paid approval, finish the scripted review and leave the live task pending. Never infer billing or remote cancellation from local interruption.
