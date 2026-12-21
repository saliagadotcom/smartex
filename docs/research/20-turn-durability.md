# Use Effect SQL for the first conversation runtime

**Recommendation:** start with a scoped Effect worker and PostgreSQL. Keep the durable receipt, ownership check and terminal state in SQL. Revisit Workflow for multi-step jobs and Cluster when several servers need to share work. Neither removed the need to guard the provider call and its writes.

The [shared test](../../spikes/18-durability/README.md) recovered both visible chunks after a lost receipt, two stream disconnects and a process kill. The replacement started no inference until explicit retry. These prototypes use scripted replies. Remote cancellation and actual charges remain unknown.

## Recovery needs two different protections

- [Workflow](../../spikes/18-durability/workflow.md) resumed finalization after the last commit without repeating generation. Naive replay started the provider twice and repeated visible text. The durable experiment used ClusterWorkflowEngine with one runner and SQL message storage. It needed an application dispatch marker to handle uncertain starts.
- [Cluster](../../spikes/18-durability/cluster.md) routed work between two processes. Without a per-turn ownership version, a resumed worker overwrote an interrupted turn as completed. With the version check, PostgreSQL rejected both its late text and final write. This was a separate two-runner test, not a distributed Workflow test.

## Five failures belong in the first implementation tests

The [failure experiment](../../spikes/18-durability/failures.md) reproduced five failures. The revised fixture passed all 18 checks in four consecutive runs.

1. Reject a changed payload under an accepted submission key.
2. Serialize Stop against completion. The fixture knew which chunk was final. Real providers may only signal completion separately.
3. Distinguish local Stop from confirmed provider cancellation.
4. When retained events expire, replace the old prefix with a snapshot and continue after its sequence number.
5. Retry the database update that closes a failed attempt, never the ambiguous inference. Reconcile abandoned attempts after longer outages.

## Start with a 25 ms batch and measure first text separately

The [benchmark](../../spikes/18-durability/batching.md) ran 990 replies at 1, 10 and 50 concurrent streams. Each reply produced 12 chunks. At 50 streams:

| Commit window | Chunk transactions per reply | First delta p95 | Completion p95 |
| --- | ---: | ---: | ---: |
| Immediate | 12 | 190 ms | 425 ms |
| 25 ms | 4 | 144 ms | 320 ms |
| 100 ms | 2 | 238 ms | 294 ms |

All three preserved displayed text across a crash. Publishing before commit lost all nine visible characters in the control. Batching reduced transactions, not stored rows. At one stream the 25 ms policy raised first-delta p95 from 83 to 124 ms. The fixture polled every 50 ms on a busy machine. Test an immediate first flush before fixing the product default.
