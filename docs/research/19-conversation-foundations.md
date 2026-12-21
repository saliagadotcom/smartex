# One accepted message can have several answer attempts

Keep the receipt, partial answer and generation attempts in PostgreSQL. Let Effect own the work and let browsers subscribe. These are recommendations from six independent experiments. No single build has proved the whole path.

## What the experiments established

| Question | Observed result | Proposed default |
| --- | --- | --- |
| [Did my first message arrive?](../../spikes/12-effect-sql/results.md) | Two PostgreSQL connections returned the same receipt and created one conversation, message and turn. A forced rollback left none. | Use Effect SQL, Schema and Migrator. Save the receipt in the acceptance transaction. Scope keys to owners and reject changed payloads. |
| [What survived a crash?](../../spikes/13-turn-lifecycle/results.md) | Killing the server after one committed chunk left that text marked interrupted. Restart initiated zero new calls. | Commit before display. Reject stale writers. Retry explicitly as a new attempt. |
| [Can I reconnect?](../../spikes/14-http-api-streaming/results.md) | Three reconnects yielded one exact answer from one call. A slow reader recovered dropped events from memory. Sending twice started two calls. | Use typed HttpApi and SSE. Resume from the last contiguous cursor. Add the SQL receipt before retrying delivery. |
| [Can I switch chats?](../../spikes/15-react-atom/results.md) | Both clients preserved drafts across switches. Typing rendered one component with Atom versus five with React-local state. | Keep the submitted draft revision separate from current edits. Scope shared atoms by conversation and release subscriptions on navigation. Test cache eviction before retaining every conversation. |
| [What did the model see?](../../spikes/16-ai-context/results.md) | Both AI APIs reconstructed the same inputs from SQLite. Side text stayed out of the main request. An estimate of 111 missed reported usage of 131 against a 120 budget. | Build explicit LanguageModel inputs from saved history and side snapshots. Record resolved model and usage per attempt. Reserve headroom and distinguish unknown from zero. |
| [Who owns Stop?](../../spikes/17-effect-conventions/results.md) | Both implementations passed 15 cases. The service needed 25 more lines and owned cleanup. | Use scoped services and Layers for running work, Effect.fn for leaf operations. Local interruption cannot confirm remote cancellation. |

## Next: test one contract across runtimes

First combine acceptance, generation and replay in one disposable Effect SQL harness. Lose the first receipt, retry delivery, detach twice, kill the worker after a visible chunk and reopen. Assert one message, one provider start, exact visible text and an interrupted status. Only explicit retry may start call two. Count starts outside the worker.

1. **Workflow:** run that same test under Effect Workflow. Crash before dispatch, after dispatch and before finalization. Record which activities replay and whether an ambiguous provider result causes another call.
2. **Cluster:** run two owners against the same database. Pause one beyond takeover, then resume it. Reject late writes and duplicate finalization. Measure takeover delay and compare with SQL alone.
3. **Failure injection:** race Stop with completion, lose the database during a chunk commit and reconnect with an expired cursor. Assert a single terminal state, no invented cancellation acknowledgement and no text gaps after snapshot recovery.
4. **Cost:** compare immediate commit with 25 ms and 100 ms batches at 1, 10 and 50 scripted streams. Measure p95 first-visible delay, writes per reply, memory and lost visible text. Reject any policy that loses displayed text.

Keep SQL alone unless another runtime meets the same guarantees and removes enough custom recovery work to justify its operational cost. None of these tests establishes live provider billing or cancellation semantics.

## Reproduce a single experiment

From the repository root, select one patch. Each targets the same clean baseline. Run the linked report's commands inside the temporary checkout. Generated evidence stays there.

```bash copy Copy commands
patch="$PWD/spikes/13-turn-lifecycle/prototype.patch"
work=$(mktemp -d)
git archive fc8075f79ebd92ac9e096347bc145730fffc4725 | tar -x -C "$work"
git -C "$work" apply --unidiff-zero "$patch" && cd "$work"
```
