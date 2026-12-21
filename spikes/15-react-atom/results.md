# Two conversations: React-local state vs an Atom family

**Verdict.** Both ownership models pass the same two-conversation recovery cases once the draft outlives the conversation view, but they pay differently. React-local state re-renders the whole screen for every streamed delta and every keystroke; a per-conversation Atom family narrows a keystroke to the composer (1 component instead of 5) and a delta to the transcript plus the status line only when it changes. The Atom registry also gives the stream subscription an explicit lifetime: the live link atom is disposed when its view unmounts, while the conversation state atom is kept with `Atom.keepAlive`. Five switches during one stream left the server at one provider call, two messages, one subscriber at a time and zero afterwards for both variants. The deliberately naive control leaked two concurrent subscribers, bled a draft and a transcript across conversations, and restored an older draft over a newer one.

## What A, B and N are

| Variant | Ownership | Subscription lifetime | Draft lifetime |
|---|---|---|---|
| A, React-local | one `useState` map in the screen, keyed by conversation | effect on `[active, token]`, aborted on switch | screen state plus `sessionStorage` |
| B, Atom family | `Atom.family` per conversation; split components subscribe with selectors | `useAtomMount(linkAtom(id))`; auto-dispose on unmount | `Atom.keepAlive` state atom plus `sessionStorage` |
| N, negative control | one unkeyed `Conversation` component holds transcript and draft | never cancelled | component state only |

A and B share the client, the pure state machine, the view, and the fixture. B differs by ownership only: `stateAtom(id)` (kept), `statusAtom(id)` (derived), `tokenAtom(id)` (bumped only when a new turn must be followed), and `linkAtom(id)` (auto-disposed effect that loads history, resumes at the server cursor and writes events back into `stateAtom`). The link reads the token reactively and the state snapshot with `get.once`, so a delta never restarts the stream effect.

The fixture is in memory: two conversations (`Design review`, `Pricing`), a four-chunk scripted reply, an acceptance delay, a one-shot refusal, SSE replay from a cursor, dedupe by client message id, and counters for provider calls, messages and subscribers. No `.env`, shared database, Docker database or paid provider call is used.

The three pages are separate Vite entries (`p2-a.html`, `p2-b.html`, `p2-n.html`). `apps/web/src/main.tsx` is unchanged and nothing in the application imports `src/p2`; `just arch` passes. The P1 prototype patch was applied for its Effect and `@effect/atom-react` dependency setup and its fixture patterns; the P2 pages do not import it.

## Browser evidence

`node scripts/p2-e2e.ts` ran 13 Playwright tests (six per A/B plus the negative control), all passing in about 30 s. Screenshots are in `evidence/`.

| Case | What passed | Evidence |
|---|---|---|
| Two conversations | Send in `Design review`, switch to `Pricing` mid-stream, type an independent draft, return, reload. One article and the full answer in the first conversation; the second is empty; its draft survives the switch and reload; `providerCalls` 1, `messages` 2. | `two-conversations-react.png`, `two-conversations-atom.png` |
| Repeated navigation | Five switches while the reply streams. One answer, one article, `providerCalls` 1, `subscribers` 0 at the end, `maxSubscribers` 1, every started stream closed. Status returns to “Receiving reply…” from the turn, not from a stored flag. | `navigation-partial-atom.png` |
| Delayed acceptance, commit | Ack held 1.2 s; the composer stays filled, a newer draft is typed, then the ack lands. The draft remains `first, revised`; the optimistic echo reconciles to one server message; the reply completes. | `delayed-acceptance-atom.png` |
| Delayed acceptance, refusal | Ack held 0.8 s and refused. The newer draft stays, no message is stored (`providerCalls` 0), the reason is shown with Retry. Sending the newer draft then stores exactly one message. | `refused-atom.png` |
| Unconfirmed send | POST stored server-side but answered 500. The echo stays once marked unconfirmed, the draft stays. Reload restores the attempt as unconfirmed; Check finds the server message and reconciles once (`duplicates` 0, `providerCalls` 1). | `unconfirmed-atom.png`, `reconciled-atom.png` |
| Negative control | The unkeyed component shows the first conversation’s reply and the second conversation’s draft in the wrong place, holds two subscribers at once, and overwrites a newer draft with the older snapshot. | `negative-bleed.png`, `negative-overwrite.png` |

## Render and subscription counts

Counted in the page (`evidence/renders.jsonl`), one reset per phase, React 19 development build. “Typing” is one `fill`; “stream” is one send through completion.

| Phase | React-local | Atom family |
|---|---|---|
| Typing a draft | app 1, tabs 1, transcript 1, status 1, composer 1 | composer 1; every other component 0 |
| Streaming a reply | app 8, tabs 8, transcript 8, status 8, composer 8 | transcript 7, composer 4, status 3; app and tabs 0 |
| Five switches during one stream | 1 provider call, 2 messages, 0 subscribers, max 1 | same |
| Negative control, same moment | — | 2 subscribers, max 2, streams opened 2, closed 0 |

The transcript renders once per visible change in both models; that is the work a delta must do. The difference is everything else: React-local re-renders the composer and status line on every delta because the screen owns the state, while the Atom components re-render only when their selected value changes. The negative control proves the counters and the server’s subscriber gauge detect a leak rather than merely reporting zero.

## Negative controls

1. **Ownership:** N keeps state in one unkeyed component, never aborts its stream and restores a snapshot on failure. The same assertions that pass for A/B fail visibly here: a draft appears in the other conversation, the transcript shows the abandoned reply, `maxSubscribers` is 2, and the input returns to the older text. This shows the browser assertions are sensitive to the defects the spike is about.
2. **Atom lifetime:** `tests/unit/p2-atom-lifetime.test.ts` mounts an effect atom, observes its acquire run once, unmounts and observes its release, then remounts and observes one acquire again. It also shows that a family atom **without** `keepAlive` resets when its view unmounts, while the same atom with `keepAlive` retains the draft. That is why B applies `keepAlive` to state and not to the live link.
3. **Measurement:** `streamsOpened` counts subscription attempts (before the fetch resolves) and `streamsClosed` counts aborts and completions. Counting on response headers undercounts through the Vite proxy, which buffers headers until the first chunk; the first version of the harness made that mistake and reported one open stream after five switches.

## What the server remains authoritative for

- **Whether a message exists.** The client never promotes an optimistic echo on its own. A refusal removes it; an unconfirmed echo is resolved by `GET .../messages/by-client-id/:id` and a fresh history read.
- **Identity and acceptance.** The server assigns message, reply and turn ids and answers 201, 200 (duplicate), 409 or 5xx. The client’s `clientId` is only a retry key.
- **Generation.** One accepted message starts one server-owned producer. Switching conversations, closing the tab or dropping the SSE response does not start, stop or repeat generation. Leaving is not Stop.
- **Order and replay.** The turn id, the accumulated text and the cursor come from the server; the client resumes from that cursor and ignores a delta at or below it.
- **Final text.** The `done` event’s full answer replaces the accumulated text, so a missed chunk cannot become the final answer.
- **Deduplication.** The same `clientId` returns the existing message and does not generate again; identical text under a new `clientId` is a new message. The unit fixture test covers both.
- **Observability used here.** Subscriber count and maximum are fixture-only, but they are the server’s view of how many clients are attached.

The client is authoritative only for the draft text and its revision, which attempt froze which revision, and the per-device copy in `sessionStorage`. A reload restores the draft from the device, not from the server; an in-flight attempt becomes unconfirmed because the acknowledgement cannot arrive after the reload.

## Tradeoffs

- **Atom state needs a retention policy.** `Atom.keepAlive` on every visited conversation means memory grows with the number of conversations. A real app needs an idle TTL, an LRU or a persisted draft store. `Atom.setIdleTTL` exists in this Effect version; it was not measured here.
- **The live link is an effect atom, not a hook.** Its lifetime is the mount, and the registry interrupts it on unmount. That is the property this spike wanted, but it means the stream writer and the React tree are coupled through the registry; a second view of the same conversation would mount the same link atom and share one subscription only if the registry keeps it mounted, which the current code does not guarantee.
- **React-local is smaller and correct.** A screen-level map avoids the registry, the provider and the atom family. It is the right choice for one view; it becomes expensive when several components need the same turn, which is exactly when the Atom split pays.
- **The send promise lives in the event handler in both variants.** Switching away does not cancel it, which is what lets a late acknowledgement land in the right conversation. Closing the tab loses it; the reload path marks the attempt unconfirmed and offers Check.
- **The fixture is not the server.** Active turns are one process and in memory, there is no auth or tenant scoping, no multi-instance fan-out, no durable finalize, no real provider cancellation, and the refusal is a scripted switch. The real server still needs all of those.

## Unknowns

- No production server or PostgreSQL was exercised; the fixture contract is the only server used.
- No cold-load or bundle measurement for these pages. The earlier P1 spike measured Atom at about +6 KiB gzip over the typed transport; this spike did not repeat it.
- No multi-tab, two-device or last-writer-wins draft merge.
- No screen-reader or keyboard-only pass. Tabs and buttons are native elements, but that is not the same as testing them.
- The five-switch window is timed with 800 ms chunks; a slower machine would resume fewer times. It is a behavior test, not a load test.
- The negative control is intentionally wrong and is not a candidate implementation.

## Reproduce

```sh copy Copy commands
just setup
node scripts/p2-e2e.ts                  # fixture + Vite + Playwright, 13 tests
node_modules/.bin/vitest run tests/unit/p2-fixture.test.ts tests/unit/p2-state.test.ts tests/unit/p2-atom-lifetime.test.ts
just verify                             # formatting, lint, tsc, Effect diagnostics, arch, unit, integration, existing e2e
```

The P2 harness starts and stops its own fixture and Vite server; it uses no Docker database. `just verify` also passed in this clone. The Playwright report and traces are under `.test-results/p2/e2e/`.

## Sources

- Fixture: `apps/server/src/p2-fixture.ts`.
- Shared client and state: `apps/web/src/p2/{types,state,storage,client,metrics,view}.ts(x)`.
- Ownership variants: `apps/web/src/p2/{react,atom,negative}.tsx`; entries `apps/web/p2-{a,b,n}.html`; `apps/web/vite.p2.config.ts`.
- Tests: `tests/p2/p2.spec.ts`, `tests/p2/playwright.config.ts`, `tests/unit/p2-{fixture,state,atom-lifetime}.test.ts`.
- Harness: `scripts/p2-e2e.ts`.
- Installed Effect 4.2.1: `apps/web/node_modules/effect/src/reactivity/Atom.ts` (`family`, `keepAlive`, `autoDispose`, `makeEffect` finalizers), `AtomRegistry.ts` (`mount`, `dispose`, equality), `apps/web/node_modules/@effect/atom-react/dist/Hooks.js` (`useAtomMount`, `useAtomSet`, selector stores).
- Prior work: [composer recovery](../research/05-composer-recovery.md), [Effect frontend](../research/18-effect-frontend.md), [V1 scope](../strategy/03-v1-scope.md), and `spikes/11-effect-frontend/prototype.patch` for the typed transport and fixture patterns.
