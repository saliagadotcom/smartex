# Which model is answering, and how would the reader know?

**Make the requested model and the answering model two separate, visible facts, and attach the second to every answer.** Keep the per-conversation picker: it is the right control, the server already accepts a profile at creation and at change, and a thread's model is a property users should be able to set. Change what the control claims. Today the row below the composer is the only model signal in regular chat, it prints `Default` for a thread pinned to a profile the catalog failed to load, it offers two rows that read almost the same for "follow the default" and "pin the profile that is currently the default", and it never shows which model produced a reply.

This brief covers model selection in standalone regular chat only. It compares the chat page at ARTEX `521e0121694664128d6d6bde0832a51fe9b12a84` with the findings in [03](03-standalone-inventory-gaps.md) through [07](07-side-conversations.md), then reports what an isolated browser fixture showed for defaults, explicit selection, switching threads, unavailable profiles and rejected changes. Paths are relative to `ARTEX/`. No backend, `.env`, credentials, admin surface, task automation or live model was used.

The picker is present and usable. The problem is that it answers a different question from the one a reader asks: it says what was requested, while nothing in chat says what answered.

## How to read the evidence

**Observed** means I ran the real chat page in a browser against mocked responses and report what rendered or what the page sent. **Reference** is what the source says at this revision. **Inferred** is reasoning from source or from the observed DOM, not a measurement. **Judgment** is SmartEx's choice, not ARTEX behavior. Decisions use four words: **keep**, **change**, **add**, **defer**.

The fixture is a temporary copy of `web/` outside the repository, run with `NEXT_PUBLIC_MOCK=1`, the real `chat/page.tsx`, the real reducers, the real Radix surfaces and the real i18n layer. Only the demo mock's data and handler changed in that copy: four benign threads, three profiles, one agent binding, a profile-change route that reproduces the server's validation, and switches for a failed catalog, a slow change and a changed default. The browser is Chrome for Testing 161.0.8219.4 driven by Playwright 1.64.1 at 1280 × 860, with one 390 × 844 pass. "Observed" below therefore means the component behaves this way given those responses, not that the deployed product does.

## The row names a request, and six states prove it

**The label is computed from the conversation's stored profile id and the catalog, never from a turn.** `LLMProfileRow` finds the active default with `profiles.find((p) => p.is_default)` and the current profile with `selected != null ? profiles.find(...) : null` (`web/src/app/(main)/chat/page.tsx:280-286`). `ChatView` passes `conv.llm_profile_id ?? null` (`:511`); the draft passes its local `llmProfileId` (`:468-472`). The catalog is fetched once on mount and a failure is swallowed (`:1137-1150`). Nothing in the label depends on what the last answer used.

| State | What the row says | Evidence | Status | Decision |
| --- | --- | --- | --- | --- |
| New draft, one default profile | `Default (Claude Opus 4.8)` | `chat/page.tsx:280-286`; observed | Reference; observed | Change the wording |
| Thread pinned to profile 1 | `Claude Opus 4.8` | `:511`; observed | Reference; observed | Keep the pin, show its source |
| Thread with no pin | `Default (Claude Opus 4.8)` | `:280-286`; observed | Reference; observed | Keep, call it "follow default" |
| Thread pinned, profile catalog failed to load | `Default` | `:280-286`, `:1144-1149`; observed with a failed catalog | Observed | Change: never report a pin as default |
| Thread pinned to a profile that has no API key | `Offline Lab`, selected normally | `:280-286`, `:328-346`; observed | Observed | Change: mark and block it |
| No profile is marked default | `Default`; the first option has no model line | `:280-286`, `:319-326`; observed with no default | Observed | Change: say no default exists |

**When a default exists, the popover lists it twice.** The first row is the synthetic default (`chat/page.tsx:307-327`); the loop then renders every profile, including the one that is the default (`:328-346`). Observed in a draft: `Default (Claude Opus 4.8) | anthropic · claude-opus-4-8`, then `Claude Opus 4.8 | anthropic · claude-opus-4-8`, then `DeepSeek V4 | openai · deepseek-v4-flash`, then `Offline Lab | openai · lab-model-7`. The first two rows differ only by the word "Default", and both describe the same model at that moment. Choosing the first means follow the default (and on a thread, clears its pin); choosing the second pins the profile. The states diverge later, when the default changes. Observed: on a thread pinned to profile 1, choosing `Default (Claude Opus 4.8)` sent `{"llm_profile_id":null}` and the row changed to `Default (Claude Opus 4.8)`; choosing `Claude Opus 4.8` then sent `{"llm_profile_id":1}`.

**The current row is marked only by a background.** The selected option gets `bg-accent` (`:314-317`, `:336-339`). Observed: four plain buttons, no `role="option"`, no `aria-checked`, no `aria-selected`, no check icon. The trigger's accessible name is `Change`, with `aria-haspopup="dialog"`; the current profile is a sibling span, not part of the button's name (`:291-303`). Focus lands on the default option, Tab moves through the others, and Escape returns focus to `Change`.

**Unusable profiles look exactly like usable ones.** The profile DTO has no usability field (`server/dto.go:675-719`); `api_key_hint` is present only when a key exists (`:684`), and the picker never reads it. The server rejects a missing profile, or a keyless one when its format requires a key, at creation (`server/conversations.go:107-111`) and at change (`:141-145`) with the sentence `The specified LLM profile does not exist or is not usable (no API key for the key-requiring formats)`. Observed: `Offline Lab` appeared with the same styling and subline as the others; choosing it on an existing thread produced `Failed to switch LLM: The specified LLM profile does not exist or is not usable (no API key for the key-requiring formats)` and the row stayed unchanged. Choosing it in a draft produced `Send failed: The specified ...`; the text stayed in the composer, the row still said `Offline Lab`, no thread was created, and the create request had already carried `{"agent_key":"retester","title":"","llm_profile_id":3}`.

**A failed catalog turns a pinned thread into `Default`, and the only option silently clears the pin.** With `/llm/profiles` returning 500, a thread pinned to DeepSeek rendered `Default` and the popover contained one row, `Default`. Clicking it sent `PATCH /conversations/3/profile {"llm_profile_id":null}`. The row still read `Default`, so the write was invisible. The development build made two catalog attempts at mount and none in the next five seconds; the silent catch at `chat/page.tsx:1147-1149` has no retry. The failure state was observed on a thread pinned to DeepSeek and on one pinned to Claude.

**A chosen model in a draft is not remembered.** Observed: choose `DeepSeek V4` in a new draft, open a thread, then press `New conversation`; the row returns to `Default (Claude Opus 4.8)`. The draft reducer holds the choice in component state (`_state/draft-chat.reducer.ts:71-72`), and the draft unmounts when a thread opens. The choice is deliberately scoped to the draft; it exists only while that draft is on screen.

## The request can be overridden or silently dropped

**The server resolves the model at send time, and the conversation pin is only one input.** The precedence is agent binding, then the task or conversation pin, then the global active profile (`server/server.go:730-742`). `resolveChatAgent` starts from the global chat agent and replaces it only when `chatAgentForProfile` returns one (`:744-758`); an unusable pin or binding returns nil from that function (`:840-850`, `:703-727`), so the send falls back to the global agent when one exists, and fails with the unavailable reason when none does. Creation and change validate a profile, but sending an existing thread does not re-validate its pin.

That gives four different meanings to one row:

| The row says | What may actually answer | Why | Evidence |
| --- | --- | --- | --- |
| `DeepSeek V4` | Claude Opus 4.8 | The agent is bound to Claude; the binding wins over the thread pin | `server/server.go:735-742` |
| `DeepSeek V4` | The global default | The pinned profile lost its key or disappeared from the usable set | `:750-757`, `:703-727` |
| `Default (Claude Opus 4.8)` | The agent's binding | "Default" means no thread pin, not the global default | `:735-742` |
| `Default` | Anything, including a fallback | The catalog failed, so the client guessed | `chat/page.tsx:280-286`, `:1147-1149` |

The first three rows are reference facts from the resolution order. The fourth is inferred from the observed failed-catalog state. None was produced by a live model.

**There is no per-answer record to settle it.** The header shows the agent, a live badge, turns and token totals (`chat/page.tsx:803-817`); the transcript renders text, tools and token rows; `Activity` has no per-answer model field, and its only model-shaped metadata is a task failover transition (`web/src/lib/types.ts:747-772`) that the chat transcript does not render. Observed: changing a thread from Claude to DeepSeek changed the only model label in the pane while the header and transcript text stayed identical. In a real thread, the answer above the row would have been produced under the old profile, and nothing would say so.

The data does exist in two places, neither attached to the answer in chat:

- `llm_records` stores `model`, `profile_name` and `session_id` per call (`db/commands.go:129-135`), and chat sets the session to `conv-<id>` (`server/conversations.go:602`; `agent/chat.go:283`). The recorder is wrapped with the profile name at `server/server.go:818-821`. Recording is **off by default** (`server/manager.go:725-731`), and the chat page neither links to the record page nor passes the session.
- `llm_usage` is the always-on metering ledger and carries `model` and `profile_name` (`db/migrations/0002_llm_usage.sql`), but no session or conversation id. Its task and worker are parsed from `exp<N>-...` session names (`llmrec/llmrec.go:133-155`), and chat's `conv-<id>` does not match, so a chat row carries only model, profile, tokens and time. It can price a call; it cannot attribute one to a thread.

Even a recorded model is the model the server configured and sent (`llmrec.Wrap(..., cfg.Model, p.Name, ...)` at `server/server.go:820`), not a provider-attested identity. A gateway can route elsewhere. The record is evidence of the request; it is not proof of the answer.

**The only durable thread-level fact in the conversation tables is the pin, and it is mutable.** `conversations.llm_profile_id` is one column (`db/schema.sql:1049`), updated in place (`db/conversation.go:157`). Changing it rewrites the thread's label for every past answer. Nothing in the conversation tables records which profile was resolved for turn 3, so a later reader cannot reconstruct it even with database access unless recording happened to be on.

## What I ran

Nineteen observations, each from a fresh browser context, against the same four-thread fixture. No console error or page error appeared in any run. Mock latency was 120 ms unless stated; the page's own list poll is 2 s.

The fixture had four threads: A pinned to profile 1, B with no pin, C pinned to profile 2, D pinned to profile 3. The profiles were 1 `Claude Opus 4.8` (`anthropic`, `claude-opus-4-8`, default), 2 `DeepSeek V4` (`openai`, `deepseek-v4-flash`), and 3 `Offline Lab` (`openai`, `lab-model-7`, no key). The agent `recon-bot` was bound to profile 1 in the fixture, modelling the server precedence.

| Fixture or mock | Action | Observed |
| --- | --- | --- |
| Default catalog | Open a new draft, open the picker | Row `Default (Claude Opus 4.8)`; four rows, and the default and the named Claude share the subline `anthropic · claude-opus-4-8` |
| Default catalog | Pick `DeepSeek V4`, choose an agent, send | Row `DeepSeek V4` before and after send; create body `{agent_key:"retester",title:"",llm_profile_id:2}`; new thread at `?c=5` |
| Four threads | Open A, B, C; open B's picker | `Claude Opus 4.8`, `Default (Claude Opus 4.8)`, `DeepSeek V4`; on B only the default row has the selected background |
| Four threads | Change B to DeepSeek, reopen A, reopen B | Label changed in 270 ms; `PATCH /conversations/2/profile {"llm_profile_id":2}`; A still `Claude Opus 4.8`; B still `DeepSeek V4` |
| `PATCH` returns 400 | Change A to DeepSeek | Toast `Failed to switch LLM: mock: profile switch refused`; row stays `Claude Opus 4.8`; PATCH body is 2 |
| Profile 3 has no key | Change B to `Offline Lab` | Toast with the server's unusable-profile sentence; row stays `Default (Claude Opus 4.8)`; option looked identical to usable ones |
| Profile 3 has no key | Pick `Offline Lab` in a draft, send | Toast `Send failed: The specified ...`; composer keeps the text; row stays `Offline Lab`; four threads before and after; create body carried `llm_profile_id:3` |
| `/llm/profiles` returns 500 | Open C (pinned DeepSeek) | Row `Default`; picker has one row, `Default`, and it is not marked selected; two failed fetches at mount, none in the next 5 s; A also reads `Default` |
| 1500 ms PATCH, then 400 | Change B, immediately open A | Failure toast appears while A is open; A reads `Claude Opus 4.8`; B still reads `Default (Claude Opus 4.8)`; PATCH path is `/conversations/2/profile` |
| Default catalog | Pick DeepSeek in a draft, open A, press `New conversation` | New draft reads `Default (Claude Opus 4.8)` |
| Default changes to profile 2 | Wait 4 s, then reload | Row stays `Default (Claude Opus 4.8)` on the same page; two catalog fetches total; after reload `Default (DeepSeek V4)` |
| Default catalog | On A choose `Default (Claude Opus 4.8)`, then `Claude Opus 4.8` | PATCH bodies `null`, then `1`; rows `Default (Claude Opus 4.8)`, then `Claude Opus 4.8` |
| 390 × 844 | Open A, open the picker | Row `Claude Opus 4.8`; no horizontal overflow (390 of 390); popover 243 × 249 fits; the row sits at the bottom edge and the popover covers the composer |
| Default catalog | Open A, record header and transcript, change to DeepSeek | Header and transcript text identical before and after; neither mentions a model; the only model mention in the pane is the picker row |
| Thread D pinned to profile 3 | Open D | Row `Offline Lab`; that row is selected; no warning or unavailable state |
| Default catalog | Draft keeps the default, send | Create body `{...,llm_profile_id:null}`; row `Default (Claude Opus 4.8)` |
| No profile marked default | Open a draft | Row `Default`; first option `Default` with no model line; profiles still listed |
| `/llm/profiles` returns 500 | Open C, click the only option | `PATCH /conversations/3/profile {"llm_profile_id":null}`; row still `Default`; the pin was cleared invisibly |
| Default catalog | Inspect the trigger and options | Trigger name `Change`, `aria-haspopup="dialog"`; four plain buttons; zero selected semantics; no check icon; focus lands on the default row, Tab moves to the next, Escape returns focus to `Change` |

## What this changes in the earlier briefs

- [03](03-standalone-inventory-gaps.md) asked whether a selected profile proves which model answered. It does not, and the gap is larger than that row suggested: the agent binding can override the pin, an unusable pin falls back silently, and no answer stores its model. The "compare requested and effective with simulated responses" case is now specified below.
- [04](04-conversation-lifecycle.md) keeps the rail to title, agent, date and id; it does not discuss the model. That stays right. A model column would repeat one mutable value in every row and still not describe any answer.
- [05](05-composer-recovery.md) established the draft's landing state and lazy create. The draft does send its model choice at creation (`chat/page.tsx:393`), and a rejected create keeps the text (`:396-399`). What 05 did not cover is the model row's validity or the model that follows.
- [06](06-transcript-presentation.md) argued that an answer needs provenance. The transcript has none today; the header's turns and token totals are aggregate, not per answer. The provenance belongs on the answer row, not only in the header.
- [07](07-side-conversations.md) shows the contrast inside the same product: a side exchange prints the raw model id beside its status (`web/src/components/side-question-workspace.tsx:145-154`), while the main answer prints nothing. SmartEx should give the main answer at least what the side panel gives, plus the profile name and the reason for the choice.

## Keep, change, add, defer

| Decision | Item | Why |
| --- | --- | --- |
| Keep | A per-conversation model choice, stored as a nullable profile id | It is the right scope: one thread, one default, no global surprise |
| Keep | The picker below the composer, disabled while a turn runs or a send is pending | It sits next to the send action and cannot change a turn already in flight (`chat/page.tsx:875`) |
| Keep | Lazy creation with the draft's choice sent at create | Verified: the create body carries the chosen id, and the new thread keeps it |
| Keep | Server validation at create and change | The client cannot know whether a profile has a usable key |
| Change | The label: name the request and the effective model, and never print `Default` for an unknown pin | The label misdescribes a pin as default, an unusable profile as usable, and a failed catalog as no pin |
| Change | The option list: one "follow default" row, a distinct "pinned" state, unusable profiles marked and disabled | Two rows describe the same model today, and `Offline Lab` looks usable |
| Change | Failure handling: keep the old value, show an inline reason at the picker, and name the thread when the user has switched away | Today a failure is a toast with no thread name and the popover is already closed |
| Change | Do not let a missing catalog offer a "Default" action that clears a pin | Observed: one click cleared the pin while the row still read `Default` |
| Change | Do not send a PATCH when the chosen profile is already the current one | Every option click calls `onChange` (`:310-312`, `:332-334`) and `changeProfile` always PATCHes (`:529-534`), so a no-op writes and closes |
| Change | Copy: say "model" in the chat row, keep "LLM profile" for the admin page | The current popover says `Select an LLM profile`; the user is choosing a model |
| Add | A resolved model per turn, with profile name, model id, source and time; `Model not recorded` when unknown | This is the fact the reader needs; the server already resolves it at send time |
| Add | A visible "agent binding" state, or a disabled picker with the binding named | The server gives the binding precedence, so the control is a no-op for those agents |
| Add | A catalog loading, failed and retry state, with the last known values retained | Today a failed catalog silently becomes `Default` with no retry |
| Add | A link from an answer to its LLM record when recording is on | `llm_records` already has `session_id=conv-<id>`, model and profile |
| Defer | Automatic routing or failover in chat | The task path has a failover chain; regular chat has one resolved profile per turn. Adding routing needs its own policy and audit |
| Defer | A per-message model override, model comparison, or cost preview in the picker | These are new capabilities beyond the current control |
| Defer | Remembering the draft's last choice across drafts | The default is a product decision; carrying a one-off choice into every new thread is a separate rule |

## Acceptance cases

Each row is observable from the UI with a controlled catalog, thread list and profile-change response. "Effective" means the model the server resolved for that turn.

| # | Given | When | Then |
| --- | --- | --- | --- |
| 1 | One default profile, no thread pin | Open a new draft | The row reads `Follow default · Claude Opus 4.8 · claude-opus-4-8`, and the picker has one default row, not two |
| 2 | Same draft | Choose DeepSeek and send | The row shows `Pinned · DeepSeek V4 · deepseek-v4-flash` before send; the create request carries that id; the first answer's provenance names the same profile and model |
| 3 | A thread pinned to DeepSeek and a thread with no pin | Switch between them | Each row describes its own thread; no stale value from the previous thread |
| 4 | An agent bound to Claude, a thread pinned to DeepSeek | Open the thread | The picker shows the binding and says the thread choice does not apply, or the thread control is disabled; it never presents DeepSeek as effective |
| 5 | A profile with no API key | Open the picker | The profile is marked `No API key` and cannot be selected |
| 6 | A thread already pinned to a profile that lost its key | Open the thread, send | The row says the pin is unavailable and names the fallback; the next answer's provenance says `fallback` and why |
| 7 | A change request the server rejects | Choose another profile | The row keeps the old value, the picker shows the profile and the reason inline, and a retry is one click away |
| 8 | A draft whose chosen profile is rejected at create | Send | The text stays, the profile stays selected, and an inline message next to the picker says what is wrong and how to fix it; no thread is created |
| 9 | The catalog request fails | Open a pinned thread | The row keeps the pinned name with `Profiles unavailable · retry`; no `Default` action can clear the pin; retry refetches |
| 10 | A change is slow and the user opens another thread | The rejection arrives | The message names the thread that failed; the open thread's row and answers are unchanged |
| 11 | A thread with two answers under two profiles | Open it | Each answer shows the model that produced it; the header may summarize, but it cannot replace the per-answer line |
| 12 | Recording is off | Open an old answer | It says `Model not recorded`, with the requested profile if known; it never presents the request as the answer |
| 13 | No profile is marked default | Open a draft | The row says `No default profile`, and send is blocked with a link to the profile settings; no bare `Default` |
| 14 | Keyboard or screen reader | Open and choose a profile | The trigger is named with the current model; the options form a radio or listbox group with a checked state; Escape returns focus |

## An Effect-only design direction

The fix is one new fact per turn. The send path already resolves a profile; give that resolution a typed shape, keep it next to the answer, and stop deriving the model from a mutable thread field.

**Schema.** Model the choice as a closed union and keep it apart from the resolution.

```ts
const ProfileId = Schema.Number.pipe(Schema.check(Schema.isInt(), Schema.isGreaterThan(0)))

const ModelChoice = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal("followDefault") }),
  Schema.Struct({ _tag: Schema.Literal("profile"), profileId: ProfileId }),
])

const ProfileRef = Schema.Struct({
  id: ProfileId,
  name: Schema.NonEmptyString,
  format: Schema.Literals(["openai", "anthropic", "openai-responses", "ollama", "bedrock-gateway"]),
  model: Schema.NonEmptyString,
  usable: Schema.Boolean,
  unusableReason: Schema.OptionFromNullOr(Schema.String),
})

const ResolutionSource = Schema.Literals(["thread", "agent", "default", "fallback"])

const ResolvedModel = Schema.Struct({
  profile: ProfileRef,
  model: Schema.NonEmptyString,
  source: ResolutionSource,
  resolvedAt: Schema.DateFromString,
})

const AnswerModel = Schema.Union([
  Schema.Struct({ _tag: Schema.Literal("recorded"), resolved: ResolvedModel }),
  Schema.Struct({ _tag: Schema.Literal("unrecorded"), requested: ModelChoice }),
])
```

`usable` and `unusableReason` belong on the catalog entry because only the server can answer them. `AnswerModel` makes "unknown" a value instead of an empty string, so the UI cannot accidentally render the request as the answer. The block above decodes against `effect@4.2.1` in a scratch script; a zero id and an unknown format were both rejected.

**Service.** One `ModelResolver` service owns the precedence: `resolve(agentKey, choice)` reads the agent binding, the thread choice and the active default, checks the selected profile, and returns `ResolvedModel` or a typed `ModelResolutionError` (`ProfileUnavailable`, `ProfileMissing`, `NoDefaultProfile`). The send path calls it once, before the provider call, and writes the result on the turn row. The catalog endpoint uses the same service to compute `usable`, so the picker and the send cannot disagree about a profile.

**SQL.** Keep `conversations.llm_profile_id` as the request. The turn row from the Effect brief is the right home for the resolution: add `requested_profile_id`, `resolved_profile_id`, `resolved_profile_name`, `resolved_model`, `resolution_source` and `resolved_at`. Snapshot the name and model strings because a profile can be renamed or deleted; the FK can be `ON DELETE SET NULL` without erasing history. Write them in the same transaction as the result row, so an answer and its model commit together. Add `(conversation_id, seq)` for reading a thread's models. The existing `llm_records.session_id = conv-<id>` remains the deep audit trail when recording is on. Existing turns backfill as `unrecorded`; do not guess their model from the thread's current pin. Add `conversation_id` to `llm_usage` in the same migration, so older rows stay null and new chat calls become attributable without request recording.

**HttpApi.** Prefer `HttpApi` for the catalog and the model change, as the conversation brief argues.

- `getProfiles()` returns `{ profiles: ProfileRef[], version }`, including unusable entries with a reason.
- `getConversation(id)` returns the conversation plus `{ requested: ModelChoice, lastResolved: Option<ResolvedModel> }`, so a deep link can render the picker without the list.
- `setConversationModel(id, choice)` returns `ModelChangeResult = Applied(conversation) | Rejected(reason)`, where `reason` is `ProfileUnavailable | ProfileMissing | AgentBindingOverrides | CatalogUnavailable`. A bare `{ ok: true }` is not enough for the client to explain a refusal.
- `createConversation(agentKey, choice)` returns the same conversation shape, with the effective resolution if the server can compute it before the first turn.
- Message and turn payloads carry `AnswerModel` on the answer row. No extra request is needed to render provenance.

**Atom.** Keep the catalog, the request and the resolution in three places.

- `profileCatalogAtom: Atom<AsyncResult<ProfileCatalog, CatalogError>>` with an explicit `refresh`. `Initial` is a loading row, `Failure` keeps the last successful value and offers retry, `Success` carries the version. Never default a failed catalog to `[]`.
- `conversationModelAtom: Atom.family(conversationId, ...)` derives `{ requested, effective, source }` from the conversation and the catalog. The row reads `effective`, not `requested`, and shows the request as the pin.
- `modelChangeAtom: Atom.family(conversationId, ...)` is a command atom whose value is `AsyncResult<ModelChangeResult, never>`; the row changes only on `Applied`, and a `Rejected` is rendered inline beside the picker. This removes the current gap where the popover closes, the label waits for a poll, and a failure becomes a toast after the user has moved on.
- `answerModelAtom: Atom.family(answerId, ...)`, or the turn row's `AnswerModel` as part of the transcript atom. `Unrecorded` is a first-class state, not a fallback to the picker.

**Errors and copy.** One mapping from the closed reason set to user language: `ProfileUnavailable` says which profile and that it has no key; `AgentBindingOverrides` names the bound profile; `CatalogUnavailable` says the list could not be loaded and offers retry. Do not surface the server's `(no API key for the key-requiring formats)` sentence; it names an implementation detail, not a user action.

**One boundary.** Resolution belongs to the send path. The client may preview the effective model, but the turn's `AnswerModel` is the authority. That is also what makes the display honest when a profile is deleted between opening the thread and sending.

## The one decision: who wins, the agent binding or the thread?

The server currently gives the agent binding precedence over the conversation pin (`server/server.go:730-742`). The client still offers the thread picker for every agent, including bound ones (`chat/page.tsx:468-472`, `:871-876`), and the agent DTO already carries `llm_profile_id` (`server/dto.go:622-634`). So the product has a control that can be a no-op, and no screen says so.

There are three coherent answers:

1. **Keep the binding first and make the thread picker honest.** For a bound agent, show the binding and disable the thread control, or label it `Agent default · Claude Opus 4.8` with no change action. The thread choice applies only to unbound agents. This preserves the binding as an administrative decision and removes the silent mismatch.
2. **Let the thread win.** Change the precedence so a pin overrides the binding, and treat the binding as the default for threads without a pin. This gives users the override they may expect, but it lets any thread bypass an agent-level model policy.
3. **Keep the binding first and warn on pin.** Leave the control enabled, accept the write, and tell the user it will be ignored until the binding is cleared. This keeps the data model unchanged but ships a control that visibly does not work.

**Recommendation: option 1 for v1.** The binding is the narrower, more deliberate setting, and a picker that cannot take effect is worse than no picker. If users later need a per-thread override for a bound agent, that is a policy change with an audit trail rather than a label change. The decision is yours; it determines whether the picker is a control or a read-only statement for bound agents.

## What remains unverified

- **No backend and no model.** Every server claim above is read from the Go source. The unusable-profile sentence was reproduced in the mock from `server/conversations.go:107-111`, not executed against Postgres. No provider was called, so the actual answering model was never observed. The proposed `AnswerModel` records what the server resolved and sent; it cannot prove what a gateway or provider actually ran.
- **The agent-binding override was not observed in the UI.** The fixture bound `recon-bot` to profile 1 while thread C was pinned to profile 2, but the chat surface has no field that would reveal which one won. The precedence is a source fact.
- **The fallback for an unusable pin was not executed.** `resolveChatAgent` falls back to the global agent when `chatAgentForProfile` returns nil (`server/server.go:750-757`, `:840-850`); I did not run a send against a real unusable pin.
- **The LLM record path was not exercised.** `llm_records` and the LLM Recording page are out of scope here. I read the fields and the `conv-<id>` session id; I did not query a record or verify the page's session filter with a real conversation.
- **Catalog fetch counts are a development artifact.** The development build made two `/llm/profiles` requests at mount. The conclusion that it never refetches comes from the empty dependency array (`chat/page.tsx:1150`) and the five-second observation, not from the exact count.
- **The default-change test used a fixture switch.** I changed the default in the running mock and waited; the page did not refetch. A second real tab would behave the same way, but I did not open one.
- **Accessibility is DOM-level.** I checked names, roles and focus order, not a screen reader's announcement. The options are plain buttons today, so the recommended radio or listbox semantics are a design requirement, not an observed behavior.
- **Mobile is one viewport.** At 390 × 844 the picker fits and the popover is 243 × 249, but the row sits at the bottom edge and the popover covers the composer. I did not test a long profile name, a soft keyboard, or a 320 px width.
- **No real permissions.** The mock has no auth, tenant filter or admin policy. Whether a user may change a profile, and which profiles the catalog should expose, is not tested.
- **The draft's choice across a reload was not tested.** I tested leaving the draft for a thread and starting a new draft, not a full page reload with a chosen profile.

## References

- `ARTEX/web/src/app/(main)/chat/page.tsx`: `LLMProfileRow`, the draft and conversation wiring, the catalog fetch, the header, the picker's disabled states.
- `ARTEX/web/src/app/(main)/chat/_state/draft-chat.reducer.ts`: the draft's local `llmProfileId`.
- `ARTEX/web/src/lib/api.ts`: `llmProfiles`, `createConversation`, `updateConversationProfile`.
- `ARTEX/web/src/lib/types.ts`: `Conversation.llm_profile_id`, `LLMProfile`, `Activity`.
- `ARTEX/server/conversations.go`: create and change validation, the chat session id.
- `ARTEX/server/server.go`: `loadProfileConfig`, `effectiveProfileForAgent`, `resolveChatAgent`, the recorder wrap.
- `ARTEX/server/dto.go`: the profile and agent DTOs.
- `ARTEX/db/conversation.go`, `ARTEX/db/schema.sql`: the conversation pin and its FK.
- `ARTEX/db/commands.go`, `ARTEX/db/migrations/0002_llm_usage.sql`, `ARTEX/server/manager.go`: the two usage ledgers and the recording default.
- `docs/research/03-standalone-inventory-gaps.md` through `07-side-conversations.md`: the earlier findings this brief extends.
- Harness, built today and deleted afterwards: a temporary copy of `web/` with four benign threads, three profiles, one bound agent, a mocked profile-change route, and switches for a failed catalog, a 1500 ms change and a changed default. No repository file was modified, and no real conversation, credential or model was used.
