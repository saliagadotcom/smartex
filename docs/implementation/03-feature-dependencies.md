# The first shared contract unlocks three parallel tasks

Use this table as the M1 scheduling source. Every task also needs the [delivery gates](02-delivery-process.md). A dash means no earlier task. **Design** means the owner has approved the visual direction for that surface. **Paid** means explicit approval of the current live run and budget.

| ID | Task | Requires | Primary owner |
| --- | --- | --- | --- |
| M1.01 | Domain vocabulary | — | Domain |
| M1.02 | Shell and routes | Design | Web shell |
| M1.03 | Provider configuration and catalog | M1.01 | AI configuration |
| M1.04 | Diagnostics | M1.01 | Server diagnostics |
| M1.05 | Durable acceptance | M1.01 | Database |
| M1.06 | Model invocation | M1.03 | AI execution |
| M1.07 | HttpApi and client | M1.01, M1.03 | API contracts |
| M1.08 | Composer and transcript | M1.02, M1.07 | Conversation UI |
| M1.09 | Turn execution | M1.04, M1.05, M1.06 | Server worker |
| M1.10 | Committed event delivery | M1.07, M1.09 | Server HTTP |
| M1.11 | Setup journey | M1.02, M1.03, M1.07 | Setup feature |
| M1.12 | Integrated conversation | M1.08, M1.10, M1.11 | Coordinator |
| M1.13 | Persistence verification | M1.12 | Integration tests |
| M1.14 | Browser verification | M1.12 | Browser tests |
| M1.15 | Independent review | M1.13, M1.14 | Reviewer |
| M1.16 | Live smoke | M1.15, Paid | Coordinator |

## Suggested scheduling

Start M1.01 while design is under discussion. M1.02 can start as soon as design is approved. After M1.01, run M1.03, M1.04 and M1.05 alongside any remaining shell work. Next, run M1.06 and M1.07 in parallel. When their individual prerequisites clear, M1.08, M1.09 and M1.11 can overlap. M1.10 follows the worker and API. M1.12 joins them. M1.13 and M1.14 share a base, never a database. Review precedes the optional paid run.

## Later dependencies

M2 exercises M1's identities, persisted chunks and draft revisions. M3 builds discovery atop stable conversation IDs and reads. M4 needs independent turn lifetimes and context boundaries. M5 reconciles M1 attempts and M4 side usage. M6 changes preferences used by model resolution. M7 needs the full inventory of stored information. M8 checks all journeys. Start accessibility, privacy and daily-use feedback earlier rather than waiting for release week.
