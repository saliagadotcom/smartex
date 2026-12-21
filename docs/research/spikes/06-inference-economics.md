# S06: Separate a valid response from a correct answer

**The offline scorer rejected valid JSON with wrong answers in all five cases.** This clears the scoring prerequisite for a future structured-output check. It says nothing yet about model quality, speed or price. S06 contains no live sender and makes no API requests.

The [fixtures](../../../spikes/06-inference-economics/score.ts) cover arithmetic, a changed meeting time, a missing address, mixed feedback and extracting a date and venue from a notice. This is a constrained extraction test. It cannot score free-form summaries. Only the prompt, never the answer key, belongs in a future request.

## The scorer checks values as well as syntax

The [controls](../../../spikes/06-inference-economics/score.test.ts) exercise four answers per fixture. Five exact answers passed even when key order changed. Five plausible errors and five answers with an extra property parsed but failed correctness. Five truncated answers failed parsing. A missing value must be represented as requested: `null` and the string `"null"` have different meanings.

Reproduce on Node 26.10.0 from `spikes/06-inference-economics/` with `npm ci`, `npm run check`, then `npm run spike`. The clean local install and all five tests passed without a key.

## A live run needs a separate decision

The [protocol](README.md#s06-what-does-the-model-deliver-for-the-cost) proposes two passes in opposite orders through the S01 Effect compatibility provider, using the same Fireworks router and reasoning disabled. No request budget remains from S01. The first batch would measure whether each answer meets the JSON contract and the recorded token use per correct answer. Include usage from failed attempts in the numerator. If any usage is missing or no answer is correct, report the ratio as unknown. Report truncations and failures alongside the denominator; ten attempts cannot establish production reliability.
