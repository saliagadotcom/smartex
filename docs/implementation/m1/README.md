# M1: First run and application shell

**M1 engineering work is closed on `m1-wave-e`.** A new installation can recover from an outage, initialize once, sign in again after a restart and retain display preferences. See the [acceptance record](delivery.md#wave-e-engineering-closeout), [desktop and phone comparison](https://ampcode.com/artifacts/m1-visual-review-c0c2ce9d-2a5b-4735-8601-71c3b840f108?version=2) and [M2 proposal](../m2/README.md). This closeout does not approve a merge, release or final copy.

The [reference review](../../reference-review.md) distinguishes browser observations from source readings. Use `ab27718` for comparisons. M1 covers first use, access and shared navigation. It does not define the release backlog. The empty logs screen is a visual fixture, not a landing-page decision. No ARTEX migration, live model calls, distributed runtime or implementation of destination features belongs in M1.

## One demonstration ties the work together

1. Start a fresh installation with the status service unreachable. Show Retry without a setup form. Restore connectivity and retry without clearing browser data.
2. Open setup in two browsers. Complete setup in one, then submit from the other. Only the first owner exists. The second browser must sign in.
3. Enter the shared shell. Collapse the desktop sidebar, change appearance, select French and reload. Open a separate phone profile and verify independent presentation defaults.
4. Sign out. Restart against the same database. Sign in again, use keyboard navigation and open Preferences from the phone drawer. Confirm that setup never reopens and the original browser retains its choices.
5. Repeat the failure controls and isolated restore in the [acceptance plan](delivery.md). Keep proof of database state separate from screenshots.

## Seven workstreams, one acceptance standard

| ID | Outcome | Detailed specification |
| --- | --- | --- |
| M1.1 | Reference typography, layout and accessible controls | [Visual foundation](interface.md#11-visual-foundation) |
| M1.2 | Browser and server agree on setup and access outcomes | [Contracts](first-run.md#12-shared-contracts) |
| M1.3 | Initial owner and installation persist atomically | [Storage](first-run.md#13-installation-storage) |
| M1.4 | First use, returning sign-in, sign-out and recovery work | [Access](first-run.md#14-first-use-and-access) |
| M1.5 | Shared navigation works on desktop and phone | [Shell](interface.md#15-responsive-shell) |
| M1.6 | Appearance and language survive reload locally | [Preferences](interface.md#16-preferences-and-localization) |
| M1.7 | Integrated proof, isolation and handoff | [Delivery and tests](delivery.md) |

## Decisions before product sign-off

The owner chose fresh installations and reference behavior. React, TypeScript, Effect 4 and PostgreSQL are the foundation. Use Effect Schema and HttpApi for shared interfaces, Effect Atom for shared browser state, and Tailwind with shadcn/ui primitives for the visual layer. Adopt only the components used in this milestone. Keep Rivet, Workflow and Cluster out of setup: a single local transaction satisfies the observed durability requirement. This says nothing about future workloads.

| Decision | Recommended treatment | Blocks |
| --- | --- | --- |
| Identity and branding | Preserve the fixed, read-only account interaction and one initial owner. Use SmartEx branding with an approved mark and account label. Do not reuse ARTEX artwork by default. | Final branded captures and account copy |
| Setup instructions and legal text | Keep the reference field order, notice area and terms interaction. Use approved SmartEx notices that describe actual behavior. Provide the initial setup secret through a protected local operator channel, never ordinary logs. | Final setup and sign-in acceptance |
| Entry route and unfinished destinations | Preserve navigation hierarchy. Use an explicitly labeled test fixture for unimplemented pages during comparison. Agree on the first real destination before enabling product navigation. | Integrated entry route and M1 sign-off |

Record owner approval for visible differences, including operator instructions, before relying on them. A fixture may unblock isolated checks; it cannot close a blocked acceptance item.
