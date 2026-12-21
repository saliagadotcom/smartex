# Stopping a selected reply: two Effect 4 patterns

**Same behaviour, two wirings: the feature service plus Layer costs 25 more code lines but owns its scope, config and test substitution; the explicit `Effect.fn` version is smaller and its error union is inferred, at the price of a caller-owned registry.** Both pass the same 15 contract cases.

This experiment implements SmartEx V1 slice 02's stop requirement, *stop the selected answer, retain its text and report whether cancellation reached the provider*, twice against one fake provider and one in-memory turn store:

- [explicit.ts](tests/unit/stop-reply/explicit.ts): plain `Effect.fn` operations that receive `{ turns, provider, settings, running }` as arguments. No feature service, no feature layer.
- [service.ts](tests/unit/stop-reply/service.ts): `TurnReplies extends Context.Service` with `layerNoDeps` (requires `TurnStore | ReplyProvider`) and a composed `layer`.

The boundary ([boundary.ts](tests/unit/stop-reply/boundary.ts)), the contract ([contract.ts](tests/unit/stop-reply/contract.ts)) and the compile-time probes ([inference.ts](tests/unit/stop-reply/inference.ts)) are shared, so only the wiring differs. Everything lives under `tests/unit/stop-reply/` so `just check`, `just test` and `just verify` cover it; the application does not import it.

## The contract both implementations satisfy

`start({ turnId, prompt })` decodes input, registers the running fiber in a `FiberMap<string>` keyed by turn, creates the turn as `streaming`, appends each chunk, then finishes `completed`. Interruption finishes `stopped`; a typed stream failure finishes `failed`; a defect leaves the record untouched. `stop({ turnId })` decodes input, fails `TurnNotFound` or `TurnAlreadyTerminal(status)`, records `cancellationReachedProvider: false`, interrupts the registered fiber, asks the provider with a grace timeout (default 1 s), records the answer and returns the retained text. A typed provider failure becomes `ProviderStopFailed`; a provider defect stays a defect. There is no catch-all.

Fifteen cases per implementation: partial text retained after Stop (including that the second chunk never arrives and the producer finalizer ran), missing turn, completed turn, second Stop, Stop interrupted mid-acknowledgement, typed provider stop failure, provider stop defect, schema-rejected input, grace-period expiry, configured grace period, application shutdown, typed stream failure, stream defect, span name and attributes, log content.

## Run it

```bash copy
just setup
just pnpm exec vitest run --dir tests/unit tests/unit/stop-reply   # 30 contract cases, ~0.9 s
just typecheck                                                      # includes inference.ts assertions
just effect-lint
just verify                                                         # check + unit + integration + e2e
```

`just verify` passed in this clone: fmt, lint, `tsc`, Effect diagnostics (0 errors on 20 files), dependency-cruiser, 33 unit tests, 1 integration test and 2 scripted e2e tests.

## Measurements

| Measure | A · explicit `Effect.fn` | B · `Context.Service` + Layer |
|---|---|---|
| Feature code (non-blank, non-comment) | **69** | **87** |
| Test harness / wiring | **21** | **28** |
| Total | 90 | 115 (+25, +28 %) |
| Type annotations in the feature | 0 | 4 lines (service interface, 2 layer types) |
| Context requirement of the feature | none; `TurnRepliesDeps` written by hand | inferred `TurnStore \| ReplyProvider` |
| Scope in the caller's signature | yes (`FiberMap.make` in the harness) | no; the layer owns it |
| Owner of running replies | caller (`FiberMap.clear`) | layer scope (`FiberMap` finalizer) |
| Configuration path | value in the deps object | `StopSettings` reference, overridden with `Layer.succeed` |
| Contract cases passing | 15 | 15 |

The shared boundary is 175 code lines and the contract suite 306; both patterns use them unchanged.

**Inference.** Pattern A infers both operation error unions exactly from the body. `inference.ts` asserts `StopError` and `StartError` equality, and that the factory is a plain function. Pattern B writes the service interface by hand (that is the public contract) but infers the layer requirement `TurnStore | ReplyProvider`; because `StopSettings` is a `Context.Reference`, it is not a requirement and its default applies without wiring. Removing the explicit `Layer.Layer<...>` annotation on `layerNoDeps` still typechecks, and the `inference.ts` assertion still holds, so the requirement is genuinely inferred.

**Test substitution.** The harnesses are 21 lines (A) and 28 lines (B). A passes the fake service object into the deps; B builds the layer with `Layer.provide(fake.layer)` and needs `Scope.make` + `Layer.buildWithScope` to control shutdown. Substituting the turn store is equally cheap in both because it is a shared service; the difference is only whether the substitution travels as a value or as a layer.

**Schema boundary.** Identical by construction: both call `parseStartInput` / `parseStopInput` from the boundary, and both reject `{ turnId: 42 }` with `StopInputInvalid` before reading the store or calling the provider. Neither implementation re-validates or duplicates the schema.

**Configuration.** A freezes `stopGrace` when the deps object is built. B reads `StopSettings` when the layer is built, defaults to 1 s, and tests override it with `Layer.succeed(StopSettings, …)`; both grace-period cases pass with the same numbers (2 s provider delay vs 1 s default, and 500 ms delay vs a 100 ms override). B's override is one line at the composition root; A's is a field in the deps object.

**Scoped resource lifetime.** A leaves the `FiberMap` with the caller: the harness creates it in the test scope and `dispose` calls `FiberMap.clear`. B creates it inside `Layer.effect`, so closing the layer scope interrupts every running reply and runs the same `onInterrupt` finalizer. The shutdown case passes for both, but A depends on the caller remembering `dispose`; B hides the registry, which a caller would need for something like a "running replies" indicator.

**Trace safety.** Both open a named span for the operation (`turnReplies.stop` and `TurnReplies.stop`) and no prompt text reaches a span attribute: the contract captures spans through a custom `Tracer` reference and asserts the `.stop` suffix plus the absence of the synthetic prompt marker. The log case asserts the turn id is logged and the prompt is not. A names spans after the operation; B gets the service prefix from the class name. Neither implementation adds attributes, so nothing content-shaped can leak by accident.

## Negative controls

- **Effect diagnostics.** Baseline `just effect-lint` reports `0 errors, 0 warnings and 0 messages` on 20 files. A temporary `control.ts` with a discarded `Effect.logInfo` produced `effect(floatingEffect): This Effect value is neither yielded nor used in an assignment` at line 4 and `1 errors` on 21 files; deleting the file restored 0/0/0. This reproduces the finding in [research 16](docs/research/16-effect-development.md).
- **Type boundary.** A temporary `import { type TurnNotFound }` used as `new TurnNotFound(...)` failed `tsc` with `TS1361: 'TurnNotFound' cannot be used as a value because it was imported using 'import type'`; the file was removed. The contract suite had already caught the same mistake as a runtime defect in the missing-turn case, which is why that case asserts a typed tag and not just failure.
- **Mutation checks.** Deleting the `Effect.onInterrupt` finalizer from both implementations failed 16 of 30 contract cases. Replacing `Fiber.interrupt` with `Effect.void` failed 14 of 30. Restoring both files returned 30/30. The suite is not vacuous.

## Recommendation for future coding agents

**Default to `Context.Service` + Layer for SmartEx server features that own lifetime or serve more than one entry point.** That covers anything that starts background work, keeps a registry keyed by an id, needs shutdown, or reads ambient configuration. The 25 extra lines buy one composition root, teardown with the layer scope, substitution at the layer boundary, and a single place to override configuration.

**Default to plain `Effect.fn` with explicit dependencies for leaf operations.** Use it for helpers inside an existing service, pure transformations, provider adapters, and features with one caller whose dependencies are already in hand. Do not add a service and a layer per helper; the extra indirection hides the dependency list without buying lifetime or substitution.

Exceptions in both directions:

- A feature that must outlive the call that started it, or be stopped by id later, belongs in a service layer: `FiberMap` in the layer scope is what makes shutdown and "already terminal" correct.
- A feature with no scoped state, one caller and one or two dependencies should stay an explicit function even inside `apps/server`; wrapping it in a service adds wiring that no test or caller benefits from.
- Keep the provider boundary (`packages/ai` today) a service and add an explicit cancel operation that returns whether the provider acknowledged. Do not implement cancellation inside the feature layer: `Replies.stream` currently has no `stop`, and the server's `conversation.send` has no cancel path, so the boundary has to grow before either pattern can report provider cancellation.
- Put `Schema.TaggedError` types and decoders in the shared boundary, never catch all errors, and let defects escape. A defect that is converted into a typed failure cannot be told apart from a refused request.
- Use `Context.Reference` only for values with a safe default that a test or a deployment must override; keep `Config` reads at the composition root. Never read environment variables inside feature code.
- Name spans `<service>.<operation>` and log ids and outcomes, not prompt text.
- Write one contract suite parameterized by a harness and run it against every implementation. Virtual time plus producer-finalizer checks is enough for this behaviour; no paid call is needed.

## Installed sources

- `apps/server/node_modules/effect/src/Context.ts:210` (`Context.Service`), `:500` (`Reference` interface with `defaultValue`), `:2306` (`Context.Reference`)
- `apps/server/node_modules/effect/src/Layer.ts:844` (`Layer.build`), `:908` (`buildWithScope`), `:1404` (`Layer.effect` runs in the layer scope)
- `apps/server/node_modules/effect/src/FiberMap.ts:171` (`make` acquires a scope), `:549` (`set`), `:814` (`get`), `:1289` (`run`)
- `apps/server/node_modules/effect/src/Effect.ts:19422` (`Effect.fiber`), `:25045`/`:25174` (`fnUntraced`/`fn`), `:16095` (`onInterrupt`), `:9449` (`timeoutOption`), `:204`–`:244` (`Success`/`Error`/`Services`)
- `apps/server/node_modules/effect/src/Scope.ts:254` (`Scope.make`), `:599` (`Scope.close`)
- `apps/server/node_modules/effect/src/Schema.ts:1535` (`decodeUnknownEffect`), `:17896` (`Schema.TaggedError`)
- `apps/server/node_modules/effect/src/Tracer.ts:31` (`Tracer`), `:402` (`Span`), `:672` (`Tracer` reference)
- `apps/server/node_modules/effect/ai-docs/src/01_effect/03_services/20_layer-composition.ts` and `09_testing/20-layer-tests.ts`

## Tradeoffs and gaps

- **No real cancellation.** The provider is scripted; whether an OpenAI-compatible stream actually stops, and how it bills, is untested. Research 16 also notes that a turn outliving the HTTP connection is unproven in this app.
- **Concurrent stops and completion races.** Two simultaneous `stop` calls can both read `streaming` and both reach the provider, and a Stop that races natural completion can record `false` on a turn that just completed. Only sequential cases are covered. A per-turn lock or a single-flight `Deferred` would close this.
- **Duplicate starts.** `start` on an existing turn replaces the registered fiber (`FiberMap.set` interrupts the previous one) and resets the record; that is untested and probably wants a typed `TurnAlreadyExists`.
- **Defects leave state behind.** A defect in the stream leaves the turn `streaming`; a defect in Stop leaves it `stopped` with `cancellationReachedProvider: false`. Production needs a reconciler or supervisor to settle those records.
- **Persistence is in memory.** The real store is PostgreSQL (`packages/database`); restart behaviour and write failures are out of scope here.
- **Trace coverage is partial.** Spans are captured for the Stop call only, with no exporter and no OpenTelemetry; content checks cover attributes and log messages, not raw exported spans (see [research 17](docs/research/17-observability.md)).
- **Not integrated.** `apps/server` still streams inside the request and has no Stop endpoint; the experiment shows the shape, not the wiring into the HTTP API or the React client.
