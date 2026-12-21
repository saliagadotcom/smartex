# SmartEx product strategy

SmartEx is a self-hosted AI conversation workspace for technical individuals. **You should be able to pick up a conversation tomorrow, see exactly where it stopped and decide what happens next.** That includes knowing which model answered, what context it used and what another attempt might cost.

The [capability map](02-product-capabilities.md) connects those goals to research. The [V1 scope](03-v1-scope.md) defines what we must demonstrate. The [product principles](04-product-principles.md) guide decisions when goals compete. These are commitments for the product we’re building, not claims about what ships today.

## Start with people who run their own tools

We’re our first users. We want to bring our own provider, keep our history and get back to work without operating a distributed system. One person should be able to install SmartEx, configure a model and use it daily. A hosted deployment should remain possible without becoming a prerequisite.

Give every conversation and preference an owner from the start. A person should get a useful workspace without setting up an organization, inviting colleagues or learning a permissions system. We’ll revisit shared work when we can name a task that two people need to complete together.

## Give people a reason to switch

Imagine sending a long question, losing the connection and starting a follow-up while you wait. When you come back, there’s half an answer. Would pressing Retry recover the missing text, send the question twice or pay for a second answer?

SmartEx should tell you what arrived, preserve your follow-up and distinguish fetching an existing answer from requesting a new one. You should be able to inspect the details without reading a log. The normal conversation stays compact; delivery status, context, model and cost are available when they matter.

The [composer study](../research/05-composer-recovery.md) exposed duplicate submissions in a browser fixture. The [runtime experiments](../research/spikes/README.md) showed that recovering an answer can involve another model request. Neither tells us whether people will switch. Two weeks of daily use is our first test of whether we trust SmartEx with real work.

## Keep control of data and spending with the owner

PostgreSQL holds the authoritative saved history on the owner’s installation. People can inspect, export and delete their data, choose how long to keep it and see what gets sent to a provider. Self-hosting alone doesn’t make remote inference private. External telemetry is optional.

People choose what SmartEx remembers beyond a conversation. Personal instructions and preferences are visible, editable and removable. We’ll defer automatic long-term memory and shared workspace knowledge.

Fireworks is our [first development provider](../research/spikes/01-fireworks-compatibility.md). People should be able to choose a model per conversation, see its capabilities and understand any fallback. Keep past answers attributable when preferences change. Support spending limits and account for side questions, retries and background calls. A calculated price is an estimate. Local models are a later goal.

## Learn from ARTEX and design independently

Use the [standalone inventory](../research/03-standalone-inventory-gaps.md) to discover the job behind each feature. We have no compatibility or feature parity obligation. We’ll take a smaller set of complete conversational journeys over a wider set people can’t rely on.

SmartEx gets its own visual language. A frequent user should be able to scan a dense transcript, read code comfortably and navigate by keyboard. A person returning on a phone should find the same conversation and recovery actions. Build on accessible primitives and reveal secondary detail on demand.

## Use one runtime and earn additional complexity

Build a modular monolith in TypeScript with Effect 4 across the stack, React and PostgreSQL. Use Schema for contracts, services and Layers for replaceable implementations, SQL for persistence, HttpApi or RPC at application boundaries, Atom for client state, and AI and Stream for model interactions. Include observability in each slice without requiring an external service.

Use Effect Workflow when work must resume durably and Effect Cluster when execution must span workers or machines. Saving a partial answer alone requires neither. Keep Rivet out of the current stack. Exercise internal boundaries by changing providers before designing a public plugin system.

Build [end-to-end slices](03-v1-scope.md#deliver-one-usable-journey-at-a-time). The first meaningful recovery demonstration is a lost send confirmation with a newer draft still intact.
