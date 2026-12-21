# Effect owns work with a lifetime

Use Effect 4 for I/O, typed failures, cancellation, resource ownership and composition. Keep deterministic transformations as ordinary TypeScript functions. React renders state. The application entry points run Effects.

## Choose the smallest boundary that owns the work

| Situation | Default |
| --- | --- |
| Validate a request, provider response or stored row | Decode with Schema at the boundary. Use distinct identifiers and explicit state variants. |
| Perform a leaf operation with explicit dependencies | Use `Effect.fn` when naming the operation helps tracing. Use `Effect.gen` for inline composition. |
| Own a resource or share a capability across handlers | Define a `Context.Service` and provide its implementation with a Layer beside the feature. |
| Select implementations | Compose Layers in the application. Substitute the scripted provider at the same boundary as the live provider. |
| Bridge to a callback or framework | Use the application runtime at the edge. Dispose it on shutdown. Keep runtime execution out of feature functions. |

The [Stop experiment](../../spikes/17-effect-conventions/results.md) passed the same 15 cases with either pattern. A service was useful because it owned the running-fiber registry and its cleanup. A leaf that consults that registry needs no second service.

## Give each resource a release point

The server scope owns connection pools and workers. A turn worker owns the provider stream. A request owns its subscriber, never the turn. Fork into the scope that must outlive the caller and release resources on success, failure and interruption. A browser leaving releases its subscription. Only an explicit Stop requests cancellation of the selected attempt.

## Recover only when the operation is safe to repeat

Represent expected failures as tagged values and translate them at the API boundary. Preserve interruption separately from failure. Let defects surface to diagnostics rather than reporting an empty history or a successful reply.

Set timeouts and bounded retry schedules per operation. Retrying a read or an idempotent finalization can be safe. A provider timeout after dispatch leaves the outcome unknown. Never retry that inference automatically. See [attempt accounting](06-ai.md).

Correlate an attempt with a server run ID. Allowlist stage, duration, counts and outcome. Keep prompts, credentials, SQL values and raw causes out of logs and exported traces. The [observability experiment](../research/17-observability.md) explains why trace export needs a separate review.

## Verify the boundary that can fail

Use `@effect/vitest` and virtual time for service behavior. Check typed failures and interruptions independently. Exercise migrations and concurrency against disposable PostgreSQL. Use Playwright and scripted replies for recovery across navigation and reload. Run `just effect-lint` for Effect-specific diagnostics and `just verify` before handoff. See the [testing guide](../development/03-testing.md) for live-call rules and diagnostics.
