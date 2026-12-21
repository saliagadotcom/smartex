# Reconnecting reads an answer without starting another

**Accepted design, not current application behavior.** Define requests, receipts, stream events and expected failures with Effect Schema and HttpApi in the browser-safe domain package. Generate the typed client from that contract. The server owns [acceptance and generation](03-persistence.md). The browser owns its draft and its position in the stream.

## A receipt confirms delivery only

Freeze the submitted input and its submission key when the user sends. Return a receipt identifying the conversation, accepted message and turn as soon as the transaction commits. Do not wait for model output.

If the response is lost, look up the receipt by submission key within the current owner's scope. If acceptance is still unknown, keep the pending input. Resubmit the same input with the same key to resolve a race with the original request. Reject changed input under that key. Never overwrite a newer draft when an old send resolves.

## Read only committed updates

Stream typed server-sent events (SSE) with a monotonic sequence per turn. Associate answer text with its attempt. Track the last contiguous sequence applied, ignore repeats and reconnect after that sequence on a gap. A disconnect ends the subscription only.

When the cursor predates retained events, replace the local prefix with an authoritative snapshot through a declared sequence. Apply only later events. Never append the snapshot to the existing prefix. A retrieval failure leaves history unavailable, not empty.

## Three commands express three intentions

| Command | Target | Visible result |
| --- | --- | --- |
| Stop | Selected active attempt | Keep committed text. If completion won the race, report completion. Show remote cancellation as unconfirmed unless the provider acknowledged it. |
| Retry | Interrupted, failed or stopped turn | Open a new attempt. Preserve the prior answer and show the replacement separately. |
| Regenerate | Completed answer | Create a new turn for the same message. Keep the completed answer available. |

Test the [lost receipt and restart](../../spikes/18-durability/README.md), [cursor expiry and Stop race](../../spikes/18-durability/failures.md) and [draft revision cases](../../spikes/15-react-atom/results.md) together. The fixture's concatenated text is not the display contract.
