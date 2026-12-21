# Usage and cost in standalone chat

**Decision: give every conversation one server-owned usage record, show non-overlapping token quantities, and show a price only as a labelled estimate. Never add input, cache and output together, and never turn a missing usage record into zero.** At ARTEX `521e0121` the header derives its numbers from the activities currently loaded in the page, counts model calls as "turns", hides cache writes, and shows no cost. Loading an older page of a 260-row thread changed `3 turns · input 2.4k · cache 900 · output 300` to `6 turns · input 7.4k · cache 2.9k · output 900` with no new send. A side answer's usage crosses the API and is dropped by the client type. Those three failures are why this surface needs a usage record instead of a client-side sum.

Scope is the standalone regular chat at ARTEX `521e0121694664128d6d6bde0832a51fe9b12a84` (`ARTEX/`): the header total, a running turn, a completed turn, a page boundary, a missing or zero usage record, and the side-question panel only where it affects the conversation total. The task console and dashboard are references, not the subject. Paths below are relative to `ARTEX/web` unless noted. No live backend, provider, credential or inference was used.

## How the evidence was produced

**I ran the real chat page in a real browser against synthetic usage, in an isolated copy.** The copy lived outside the repository and outside the reference clone, and used the clone's own `chat/page.tsx`, `Transcript`, `SideQuestionWorkspace`, `ScrollArea` and `globals.css`. It ran with `NEXT_PUBLIC_MOCK=1` and the repository's mock API, instrumented in that copy only to add paging, scripted usage steps and one side-question history. I added 10 benign fixture conversations (`#101` to `#110`): a 260-row thread with usage in the older page, a live turn that becomes final, a final result that reports zero cache, a cache-heavy result, side answers with stored usage, zero tokens, tokens without usage rows, a run before its first usage, a result without usage fields, and a usage row without a result. No ARTEX backend, `.env`, admin route, security tooling, live model or real bill was touched.

Evidence is labelled by what it proves:

| Label | What it means here |
| --- | --- |
| Source | I read this code at the revision. |
| Browser | Chrome `159.0.8154.113` at 1440 × 900, driven by Playwright, with the real chat page and the mock API. |
| DOM | The rendered text and title attributes, read from that page. |
| Calculated | Independent arithmetic from the fixture's token fields, using the ledger's formula. It is not read from the UI. |
| Not run | A real provider, real streaming cadence, a real invoice, or a screen reader. |

The page's own one-second poll moved each scripted step, so the live and final states are the real render path, not a static snapshot. The mock resets on reload; every observation below started from a fresh page. The cost figures use illustrative EUR list prices of €3.00 input, €15.00 output, €0.30 cache read and €3.75 cache write per 1M tokens. ARTEX has no default prices; a profile with all four at 0 is unpriced (`lib/api.ts:1412-1416`). These figures are estimates, not bills.

## The header counts a window, not the conversation

**`tokenTotal` walks `messages`, the activities currently loaded in the view, so its scope is the history page rather than the conversation.** The page loads the latest 200 steps (`chat/page.tsx:74-77`, `:555-575`) and merges one older page when the reader scrolls to the top (`:638-655`). The header then renders whatever that window contains (`:803-818`). The server already has a per-conversation summary, but it sums only completed `result` rows and carries no conversation id (`db/conversation.go:9-30`); the endpoint is global (`server/server.go:3787-3800`; `lib/api.ts:977-980`). The chat never calls it.

The 260-row fixture makes the change observable. It contains two completed turns: turn A at seq 62-65 in the latest page, turn B at seq 2-5 in the older page. Opening the thread shows turn A. Scrolling to the top, with no send, adds turn B:

| State | Header text | Exact input | Cache read | Cache write | Output | Metered input + output | List-price estimate |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Latest 200 loaded | `3 turns · input 2.4k · cache 900 · output 300` | 2,400 | 900 | 200 | 300 | 2,700 | €0.009420 |
| After scroll, all 260 | `6 turns · input 7.4k · cache 2.9k · output 900` | 7,400 | 2,900 | 500 | 900 | 8,300 | €0.028245 |

The exact columns are the fixture's stored fields, not the rounded header. The estimate applies the ledger formula in the next section. The visible input count more than tripled while the conversation did not change.

**"Turns" counts model calls, not user turns.** The counter increments once per `usage` row (`chat/page.tsx:695`, `:702-703`). The fixture's two user messages contain six model calls, so the header says `6 turns`. The title attribute says "Agent loop turns (model calls)", but the visible text does not. A one-call conversation renders `1 turns`, which is also wrong English because the i18n dictionary has no plural form (`01-reference-application.md:127`).

**The displayed numbers are rounded, and the header has no exact view.** `formatTokens` rounds to one decimal in `k` or `M`, and switches to `M` at 999,950 so it never shows `1000k` (`lib/format.ts:21-29`). The clone's format tests confirm that 999,949 shows `999.9k` and 999,950 shows `1M` (`lib/format.test.mjs`), so a displayed `1M` can hide about 100,000 tokens. The task console pairs its badges with a tooltip of exact counts and cache write (`sessions-tab.tsx:1683-1689`); the chat header has only the string.

## The three numbers are not a total

**ARTEX's accounting treats `input` as including cache read and cache write, so `input + cache + output` counts the cached tokens twice.** The budget code says norma's usage "already folds the cache buckets into InputTokens, so they are not added again" (`agent/budget.go:22-24`). The cost query subtracts both cache buckets from input before applying the input price (`db/llm_usage.go:107-115`), and the dashboard's own comment says "input already includes cache; split into three non-overlapping segments: uncached input + cache hits + output = total" (`dashboard/page.tsx:689-700`). The chat header's `cache` is cache read only. Cache write is stored on the same activity row (`db/schema.sql:1075-1078`) but is not rendered (`chat/page.tsx:810-816`).

The cache-heavy fixture makes the arithmetic concrete. It has one result with input 1,000, cache read 800, cache write 50 and output 100. The header reads `input 1k · cache 800 · output 100`. The additive reading is 1,900 tokens. The metered reading is 1,000 input (150 fresh + 800 read + 50 write) plus 100 output, or 1,100 tokens. At the illustrative prices the estimate is €0.002378. Pricing all 1,900 as input would give €0.005700, about 2.4 times the estimate.

**Use the dashboard's wording or the task console's component, not a new three-number string.** The dashboard already says `In {input} (incl. cache {cache}) · Out {output}` (`dashboard/page.tsx:560-574`). The task console has a `TokenMetrics` component with short and long labels and a tooltip that includes cache write (`sessions-tab.tsx:163-191`, `:1683-1689`). The chat header should reuse one of them so the same numbers mean the same thing on every surface. If the product needs one headline number, use `input + output` as the dashboard does, not `input + cache + output`.

**A cost estimate needs fresh input and all four prices.** The ledger's formula is:

\[
\text{cost} = \text{freshInput} \times p_{in} + \text{output} \times p_{out} + \text{cacheRead} \times p_{cr} + \text{cacheWrite} \times p_{cw}
\]

with \(\text{freshInput} = \max(\text{input} - \text{cacheRead} - \text{cacheWrite}, 0)\), rounded per call to the nearest micro-unit (`db/llm_usage.go:107-115`, `:202-205`). The chat header currently has no cache-write number and no price, so it cannot produce that estimate without a new record. Applying the current profile's price to the whole thread is also wrong: the conversation can switch profiles (`chat/page.tsx:529-536`, `:871-876`), and the activities carry no profile or model. A thread can mix two models and two price lists.

## Streaming and final can disagree

**A live `usage` row is cumulative within the run; a `result` row is the terminal record.** The capture code emits non-rendered `usage` activities for live cumulative usage (`agent/capture.go:176-187`) and writes the terminal usage on `result` (`:206-212`), including failures and cancellations. The chat adds completed `result` rows and the latest live `usage` row, and resets the live part when a result arrives (`chat/page.tsx:697-711`). That is correct for one window. It does not survive a missing or changed terminal record.

The live fixture shows the intended progression:

| State | Header text | Live badge | Exact input | Cache read | Cache write | Output | Estimate |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| Open, first turn complete, second live | `2 turns · input 3k · cache 2k · output 250` | yes | 3,000 | 2,000 | 170 | 250 | €0.007478 |
| After one more usage step | `3 turns · input 3.5k · cache 2.3k · output 320` | yes | 3,500 | 2,300 | 300 | 320 | €0.009263 |
| After the final result | `3 turns · input 4k · cache 2.6k · output 400` | no | 4,000 | 2,600 | 450 | 400 | €0.011206 |

The final result does not double count the live row. The count rises because the turn produced more tokens, which is correct. The header still hides cache write and still gives no cost.

**A final result can erase a live cache count.** In the zero-cache fixture the live header reads `1 turns · input 3k · cache 1.8k · output 300`; the terminal result reports input 3,000, output 300, cache read 0 and cache write 0. The final header reads `1 turns · input 3k · cache 0 · output 300`. The exact input and output did not change, but the estimate rose from €0.008790 to €0.013500 because the same input is now treated as fresh. The UI cannot tell "the provider used no cache" from "the provider did not report cache". A zero is a reported value; it is not proof of no cache.

**Before the first usage event there is no estimate at all.** A running fixture with one user message shows the `Live` badge and no counters. After the first usage step it shows `1 turns · input 1.2k · cache 900 · output 20`; after the final result, `1 turns · input 1.5k · cache 1k · output 60`. The empty state avoids a false number, but it does not say "measuring" or "usage not reported yet", and a reader cannot tell a slow provider from a broken one.

**A usage row without a result looks final.** A fixture with one usage row and no result, and no `Live` badge, shows `1 turns · input 1.8k · cache 1.2k · output 200`. A partial turn is presented exactly like a completed one. The server writes a result on cancellation and error (`agent/capture.go:206-212`), so this shape needs a crash or a lost row, but the presentation has no way to mark it.

## Missing, zero and unknown are different facts

**`a.input_tokens ?? 0` collapses a missing field and a reported zero, and `turns` only counts `usage` rows.** The header's `any` flag is `I + O + CR > 0` (`chat/page.tsx:712`), so a zero record renders no token line, while a missing record renders the same nothing. The turn counter increments on `usage` rows only (`:702-703`), so tokens without usage rows show tokens but no call count. These are different facts:

| Record in the fixture | Header at `521e0121` | What the record says | What the header implies |
| --- | --- | --- | --- |
| Result with tokens, no usage rows (`#107`) | `input 500 · cache 0 · output 50`; no turns | Tokens are measured; model-call count is absent | A total with no call count |
| Result with explicit zeros (`#106`) | No token line; `1 turns` | One call reported zero tokens | A call happened, with no tokens and no cost |
| Result with no token fields (`#109`) | No token line; no turns | Usage is unavailable | Nothing, which reads as free |
| Usage row, no result (`#110`) | `1 turns · input 1.8k · cache 1.2k · output 200`; no Live | A partial turn with no terminal record | A final total |

The fixture values are synthetic, but the distinctions are the code's. A missing field, a provider that reports no usage and a genuine zero all reach the same `0` in the counter; an interrupted turn reaches a partial count that looks final. The interface needs four states: measured, partial, estimated and unavailable. "Unavailable" must not render as `0`, and a zero must be labelled as a reported zero.

## Side answers are a second ledger

**The side exchange carries its own usage, including the context preparation and summary calls, and the panel drops it.** The server type has `Usage llm.Usage` (`sidequestion/request.go:13-29`), the table stores it (`db/schema.sql:1409`), and the context builder adds summary work into the answer's usage (`sidequestion/context.go:354-390`). The client type omits the field (`lib/side-questions.ts:9-31`), and the panel renders status, model, context time and scope but no tokens or cost (`components/side-question-workspace.tsx:145-161`). The `estimated_input_tokens` in the context is a byte-based estimate with a 4/3 safety factor (`sidequestion/request.go:40-50`); the panel uses only its presence to show the scope line (`side-question-workspace.tsx:155-161`), so the estimate is not even displayed as a number.

The side fixture has two exchanges: a completed answer with input 4,000, output 300, cache read 3,000 and cache write 200, and a cancelled answer with input 2,000, output 50, cache read 1,500 and cache write 100. The API response contains both usage objects. The panel's text contains none of `input`, `output`, `cache`, `usage`, or any of the token numbers. The main header stays `input 1k · cache 800 · output 100` before and after the panel opens. At the illustrative prices the main thread is €0.002378, the two side answers are €0.011325, and the combined total is €0.013703. The visible header covers the smallest part.

`07-side-conversations.md:65` already records that the API sends usage and the frontend type drops it, and `:69` decides to show it. This brief confirms the same gap in a browser and adds the boundary: the main header's total does not include side answers. The product has to decide whether "this conversation" means the main thread or the main thread plus side Q&A. The next section keeps that decision open.

## A token count, an estimate and a bill are different objects

**The token counts are measured, the list-price total is an estimate, and ARTEX has no bill.** The measured counts are the provider-reported fields on `conversation_activities` (`db/schema.sql:1065-1080`) and on side requests (`:1409`). The list-price estimate is what the ledger computes from its per-call rows and the profile's four prices (`db/llm_usage.go:107-115`, `:450-459`). A bill is the provider's invoice; ARTEX neither imports nor displays one. The dashboard type carries `cost_eur` (`lib/types.ts:914-920`), and the server fills it, but no web surface reads it: a search for `cost_eur` in `web/src` finds only the type. Even the global dashboard shows tokens, not the cost it computes.

**The ledger cannot currently attribute a chat call to a conversation.** Chat runs use the session id `conv-<id>` (`server/conversations.go:602`). The ledger's `parseSession` only understands `exp<N>-<role>` and returns empty for anything else (`llmrec/llmrec.go:133-155`); with no explicit task id, the row's task id becomes that empty value (`:172-182`). The ledger stores `model` and `profile_name` (`db/llm_usage.go:142-152`), so a global per-profile cost exists, but there is no conversation id to group it by. A per-conversation bill cannot be reconstructed reliably from the current ledger, and the conversation activities do not store the profile or model that produced each turn.

This gives the product three separate promises to make, and they should not share a label:

| Object | Source | What it can say | What it must not say |
| --- | --- | --- | --- |
| Token count | Provider usage on the activity or side request | "This turn used 3,000 input (2,000 cached) and 250 output" | "This is what you paid" |
| Estimate | List prices applied to measured counts | "About €0.0112 at this profile's prices, prices as of this revision" | "Your bill is €0.0112" |
| Bill | Provider invoice or billing export | "The provider charged X" | Anything about tokens the provider did not report |

## Keep, change, add, defer

| Decision | What | Why |
| --- | --- | --- |
| Keep | The compact header placement and the `Live` badge | The status is useful and costs no transcript space |
| Keep | The `result` + latest `usage` accounting for one loaded window | It is correct while the window is complete; the browser showed no double count |
| Keep | Per-turn `result` usage, including failures and cancellations | The terminal record is the only durable count (`agent/capture.go:206-212`) |
| Keep | The server's side-answer usage, including summary calls | It is already stored and priced by the same ledger |
| Change | Source the total from a conversation-wide record, not `messages` | The browser changed the total from 2.4k to 7.4k by scrolling |
| Change | Label the count as model calls, or count user turns | `6 turns` for two messages is misleading; `1 turns` is wrong |
| Change | Show input as including cache, and show cache write | The three numbers are not additive; cache write is stored and hidden |
| Change | Reuse `TokenMetrics` or the dashboard's `In (incl. cache) · Out` wording | One meaning across chat, task console and dashboard |
| Change | Keep the last measured usage when a terminal record is missing | A partial turn must not look final |
| Change | Treat a missing record as unavailable, not zero | `#109` currently reads as free |
| Add | A per-conversation usage endpoint with completed, live, turns, provenance and an optional cost quote | The page window cannot answer a conversation question |
| Add | A per-turn usage record with profile, model and price revision | A thread can switch profiles, so one current price is wrong |
| Add | A side-panel usage line, and a main/side breakdown | The data is already in the response |
| Add | Exact counts in a tooltip or detail view | `formatTokens` can hide 100k tokens at `1M` |
| Defer | Per-answer usage chips in the transcript | Useful, but the header and side panel come first |
| Defer | A tokenizer-based estimate before the first usage event | It needs a model-specific tokenizer and a clear error bar |
| Defer | Chat budget caps and pre-send cost warnings | A separate product decision from presentation |
| Defer | Backfilling old rows with no usage | Historical data cannot be invented; label it unavailable |

## Observable acceptance scenarios

Each scenario runs against the isolated fixture with the real page. The first four are the priority.

1. **A conversation total does not change when older history loads.** Open the 260-row thread and note the header. Scroll to the top and load the older page. The header's completed total and call count stay the same, or the header explicitly says it covers the loaded window and names that window. The page may show `200 of 260 loaded`, but the headline must not silently grow from 2.4k to 7.4k.
2. **A live turn and its final result are one record.** Run the live fixture. While running, the header shows the last measured usage with a `live` or `partial` marker. When the result arrives, the final numbers replace the live numbers, the marker disappears, and the total does not double count. If the final result has no usage fields, the header keeps the last measured numbers and says they are partial.
3. **Cache is a subset, and the estimate uses fresh input.** Open the cache-heavy fixture. The header says `In 1k (incl. cache 800, write 50) · Out 100` or an equivalent non-additive form. The exact detail shows 1,100 metered tokens, not 1,900. At the fixture's illustrative prices the estimate uses 150 fresh input, 800 read, 50 write and 100 output.
4. **Missing, zero and partial are distinguishable.** A result with explicit zeros shows `0 tokens`, and a €0 estimate appears only when the profile is priced and the provider reported zero. A result with no token fields shows `usage not reported` and no cost. A usage row with no result shows a partial marker. A zero-usage row still counts as a call; tokens without usage rows show tokens with an unavailable call count.
5. **Side answers show their own usage and the headline states its scope.** Open the side fixture. Each exchange shows its input, cache read, cache write, output and an estimate, including the cancelled one. The main header is unchanged when the panel opens. If the headline is combined, it says `incl. side Q&A` and offers a breakdown; if it is main-only, the side panel carries the rest.
6. **A profile switch does not reprice history.** Switch the conversation from profile A to B after one turn. The cost view shows a per-turn or per-model breakdown, or says `mixed models`; it does not apply B's price to A's tokens. The token counts remain exact.
7. **Rounding never becomes the source of truth.** A thread whose exact input is 999,950 shows `1M` in the compact line and the exact count in its detail. The estimate uses the exact count, not the rounded string.

## Effect-only design implications

These assume the Effect-only option in [the Effect brief](08-effect-ecosystem.md), pinned to `effect@4.2.1`. Rivet is out of scope.

### Schema and record

Model usage as a closed union, not four loose integers. `UsageCounts` carries non-overlapping `freshInput`, `cacheRead`, `cacheWrite` and `output`, plus the provider's `inputTotal` when it reports one; `UsageSource` is `Reported`, `Estimated` or `Unavailable`; `TurnUsage` carries `turnId`, `conversationId`, `profile`, `model`, `pricesRevision`, `counts`, `source` and `capturedAt`. `CostQuote` carries `currency`, `amount`, `basis: "list_price"` and the same `pricesRevision`; a `Bill` is a separate type with a provider reference and never shares a field with the estimate. A missing record is `Unavailable`, not `UsageCounts` of zero. Persist one row per model call with that call's own counts, not only a cumulative row per turn, because the ledger prices each call and the cache subtraction is per call (`db/llm_usage.go:107-115`). The conversation record can aggregate those rows, but the aggregate must keep the per-turn profile and price revision so a mixed thread stays explainable.

### HttpApi and RPC

Add `GET /api/conversations/{id}/usage`, returning `completed`, `live`, `turnCount`, `cost: Option<CostQuote>`, `scope: "main" | "main+side"` and the revision of the price list used. Add `GET /api/conversations/{id}/usage/turns` for the breakdown by turn and model. The header subscribes to the first; the side panel reads the side exchange's usage from the existing side history, which already carries it. The server computes the aggregate once, from the stored rows, so two clients cannot disagree and a page boundary cannot change it. The existing global `/api/tokens/conversations` cannot serve this: its rows have no conversation id and include only `result` rows (`db/conversation.go:9-30`).

### Stream

A turn's stream carries usage parts with cumulative counts, a source and the call's profile. The terminal part carries the final counts or `Unavailable`, plus the stop reason. Persist each part and the terminal with `Stream.ensuring`, so a closed tab or a stop leaves the last measured value. A late subscriber gets the stored snapshot first, then live parts. If the stream fails, the turn stays `partial` with the last measured counts; it never falls back to zero or to the previous turn's numbers.

### Atom

`conversationUsageAtom(id)` returns `AsyncResult<ConversationUsage, UsageError>` from `effect/reactivity`. Its `Success` carries completed, live and unavailable turns; a derived atom produces the compact line, the exact detail and the cost quote from the same value, so the tooltip and the headline cannot disagree. A live update replaces the `live` field; a terminal event replaces `live` with the final turn and clears it; a missing terminal keeps the last measured value and sets `partial`. The cost atom is `Option`, not `0`, when the profile is unpriced or the source is unavailable.

### React

The header renders the atom's state and owns no arithmetic. It reuses `TokenMetrics` or the dashboard's wording, with a tooltip for exact counts and cache write. The side panel renders its own usage line from the side history, and a breakdown popover shows main, side and combined. The accessible label names the scope and the source: "Main thread, 4,000 input including 2,600 cached, 400 output, estimated €0.0112 at list prices." A `role="status"` line announces the transition from measuring to measured once, not every streamed part.

## One open choice: does the headline include side answers?

**The unresolved product choice is whether "this conversation" means the main thread or the main thread plus its side Q&A.** The data supports either. The 105 fixture's main header is 1k input, 800 cache, 100 output (€0.002378); its two side answers add 6,000 input, 4,500 cache read, 300 cache write and 350 output (€0.011325). The combined estimate is 5.8 times the main one. A reader who asks "what did this conversation cost" may expect the combined number; a reader who treats `/btw` as a scratchpad may expect the main thread.

The recommendation is to keep the headline as the main thread, show each side exchange's usage in the panel, and put the combined total in a breakdown labelled `Main + side Q&A`. That preserves the 07 boundary and keeps the headline stable when a side panel opens. The alternative is a combined headline marked `incl. side Q&A`, which answers the cost question directly but makes the number change when a side answer arrives.

The smallest check is a five-person card sort on the 105 fixture: show the main header and the side panel, ask which number they would call "this conversation", and record whether they choose main, combined, or ask for a breakdown. That is one fixture and five questions, with no model call. If most choose combined, put it in the headline with a breakdown; if most choose main, keep it in the panel.

## What remains unverified

- **Real provider usage semantics.** The fixture assumes the provider's `input_tokens` includes cache read and write, and that `Terminal.Usage` is cumulative for the session. The code comments and the cost query say so (`agent/budget.go:22-24`; `db/llm_usage.go:107-115`), but no live provider was called.
- **Whether one `usage` row equals one model call.** The header counts rows as calls (`chat/page.tsx:695`). The harness's emission cadence was not exercised; a provider or harness that emits two usage events for one call would inflate the count.
- **Real streaming cadence and cancellation.** The fixture releases one step per poll. Real partial usage, a provider that reports no cache, and a stop that writes a terminal row are unmeasured.
- **A real bill.** No invoice, tax, discount, currency conversion or provider billing export was used. The cost figures are list-price estimates.
- **A crashed run.** The usage-row-without-result fixture is synthetic. Whether the server leaves that shape after a hard crash, and whether recovery marks it interrupted, was not run.
- **Other browsers and assistive technology.** Only Chrome 159 was run. The AX tree and a screen-reader announcement of the usage line were not checked.
- **Persistence.** The mock resets on reload. A server-owned total across reloads, conversation switches and multiple tabs was not exercised.
- **The task console and dashboard.** They were read as references, not changed or exercised with the same fixtures. The dashboard's `cost_eur` is computed but not rendered, and the task console has no cost field; whether that is intentional was not established.

## How this changes the earlier briefs

- **`03-standalone-inventory-gaps.md:23`** asked what the token counter covers and proposed a conversation-wide total that stays stable when older pages load. The browser confirms the defect and gives the number: 2.4k became 7.4k with no send. The acceptance case should require a server total or an explicit window label, not a stable-looking client sum.
- **`06-transcript-presentation.md:3`** makes an answer a record with a body state and forbids presenting a summary as the answer. Usage needs the same treatment: measured, partial and unavailable are states on the record, and the header must not present a partial turn as a final total.
- **`07-side-conversations.md:65` and `:69`** already found the side usage gap and decided to show it. This brief confirms it in the browser and adds the scope question: the main header does not include side usage, so a combined total needs its own label and breakdown.
- **`04-conversation-lifecycle.md` and `05-composer-recovery.md`** keep their decisions. A conversation-wide usage record survives the remount that both already describe; a windowed total does not.

## References

- `ARTEX/web/src/app/(main)/chat/page.tsx`: history page size (`:74-77`); latest load (`:555-575`); older page (`:638-655`); profile switch (`:529-536`, `:871-876`); token total (`:686-713`); header (`:803-818`).
- `ARTEX/web/src/lib/format.ts`: `formatTokens` (`:21-29`). `lib/format.test.mjs`: rounding cases.
- `ARTEX/web/src/components/transcript.tsx`: usage rows skipped (`:94-96`); result as answer (`:111-115`).
- `ARTEX/agent/budget.go`: input includes cache (`:22-24`).
- `ARTEX/agent/capture.go`: live usage rows (`:176-187`); terminal result usage (`:206-212`).
- `ARTEX/db/llm_usage.go`: cost formula (`:107-115`); fresh input (`:202-205`); profile cost (`:450-459`); ledger insert (`:142-152`).
- `ARTEX/db/conversation.go`: summary sums `result` rows (`:9-30`).
- `ARTEX/db/schema.sql`: conversation activities (`:1065-1080`); side usage (`:1409`).
- `ARTEX/server/server.go`: token endpoints (`:1043-1045`); conversation summary (`:3787-3800`).
- `ARTEX/server/conversations.go`: chat session id (`:602`).
- `ARTEX/llmrec/llmrec.go`: `parseSession` (`:133-155`); task-id fallback (`:172-182`).
- `ARTEX/sidequestion/request.go`: exchange usage (`:13-29`); input estimate (`:40-50`).
- `ARTEX/sidequestion/context.go`: summary usage added to the answer (`:354-390`).
- `ARTEX/web/src/lib/side-questions.ts`: client type omits usage (`:9-31`).
- `ARTEX/web/src/components/side-question-workspace.tsx`: side panel (`:145-161`).
- `ARTEX/web/src/app/(main)/dashboard/page.tsx`: wording (`:560-574`); non-overlapping split (`:686-700`).
- `ARTEX/web/src/app/(main)/function/tasks/detail/_tabs/sessions-tab.tsx`: `TokenMetrics` (`:163-191`); exact tooltip (`:1683-1689`).
- `ARTEX/web/src/lib/api.ts`: conversation token summary (`:977-980`); profile prices (`:1412-1416`).
- `ARTEX/web/src/lib/types.ts`: `cost_eur` (`:914-920`); profile prices (`:1289-1293`).
