# Switching conversations preserves the draft and releases the stream

**Accepted design, not current application behavior.** React 19 renders the Vite app. TanStack Router identifies the destination. Effect Atom manages shared browser state. The typed HttpApi client follows the [delivery and streaming contract](04-api-and-streaming.md).

## Give each piece of state one owner

| Owner | Responsibility |
| --- | --- |
| Server | Accepted messages, attempts, generation status, final text, usage and saved preferences |
| URL | Active conversation, side question, search or settings destination |
| Conversation-scoped Atom family | Transcript projection, draft revision, pending sends and derived delivery state |
| Scoped Effect subscription | Read committed events while the view is mounted. Release on navigation without stopping generation. |
| React and CSS | Local controls, focus, hover and presentation |

Start with `/`, `/c/:conversationId`, `/c/:conversationId/side/:sideId`, `/search` and `/settings` with provider and usage subpages. Back, forward, reload and direct links must restore the destination. Bound inactive conversation memory. Evicting a projection must not delete a draft.

## Keep the next draft independent of the last send

Persist drafts and frozen pending submissions through an IndexedDB-backed Effect service. Show a pending message immediately. On receipt, clear only the submitted revision. If delivery is uncertain after reload, check the original key. Never replace newer edits with older text when a send fails.

The [two-conversation experiment](../../spikes/15-react-atom/results.md) tested Atom families with session storage. Verify IndexedDB recovery across tab closure, storage failure and cache eviction separately.

## Organize around features

Keep routing, runtime and providers in `apps/web/src/app`. Add feature directories as journeys land. Expose each feature through its public entry point. Keep reusable UI in `components/ui` and transport and storage in `infrastructure`. Enforce boundaries and prevent cycles with dependency-cruiser.

Use Tailwind, semantic theme tokens, shadcn/ui components and Lucide icons. Preserve reading space with a collapsible sidebar, optional side pane and mobile drawers. Support keyboard navigation, a command palette, light and dark themes, and distinct loading, empty, disconnected, failed and unavailable states. Test focus and narrow screens in Playwright. Visual identity remains open.
