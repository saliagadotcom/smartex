# One application owns the conversation

SmartEx targets a self-hosted modular monolith: one React client, one TypeScript server and PostgreSQL. The server composes Effect services by product capability. A personal installation needs neither a distributed runtime nor a separate worker deployment.

These six documents describe the target design. The current simulator and isolated experiments implement only parts of it. Use the [V1 journeys](../strategy/03-v1-scope.md) to decide what to build and the [development guide](../development/01-getting-started.md) to run what exists.

## Follow a message across the boundaries

1. The [frontend](05-frontend.md) freezes the submitted draft and keeps later edits separate. It sends a new submission key for each deliberate send.
2. The [API](04-api-and-streaming.md) validates the request. The server returns a receipt once [PostgreSQL](03-persistence.md) has committed acceptance. Retrying delivery with the same input returns that receipt.
3. A server-scoped worker resolves the [model, context and spending allowance](06-ai.md). It records each attempt separately and streams the result into short database transactions.
4. Readers consume committed updates. A tab can leave and return without owning the worker. Stop targets the selected attempt. A worker crash preserves visible text without authorizing another inference.

## Keep dependencies pointing toward shared contracts

| Workspace | Owns | May depend on internally |
| --- | --- | --- |
| `packages/domain` | Browser-safe identifiers, schemas, states, failures and API contracts | None |
| `packages/database` | PostgreSQL queries, migrations and transactional operations | `domain` |
| `packages/ai` | Model adapters, capabilities, prompt construction and usage normalization | `domain` |
| `apps/server` | Request handling, feature orchestration, worker scopes and Layer composition | `domain`, `database`, `ai` |
| `apps/web` | Navigation, presentation, drafts and stream subscriptions | `domain` |

For example, the server reads history through database operations and supplies it to the AI service. The AI package never opens a database connection. The browser never loads a provider SDK or a server configuration module.

## Grow one capability at a time

Keep a feature's operations, state and public entry point together. Start with a shallow module. Extract a workspace when a capability needs a separately enforced boundary. Introduce a repository interface only when a caller needs a distinct contract. Organize the UI around user actions such as composing or browsing history, independently of server module names.

Use `@smartex/*` public exports. Follow the [Effect conventions](02-effect-conventions.md) for composition. Run `just arch` after changing imports. The [architecture rules](../development/04-architecture-rules.md) cover type-only imports and package manifest cycles too. Keep reference code and experiments outside the application graph.
