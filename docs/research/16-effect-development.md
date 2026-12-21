# Which Effect tools improve the SmartEx feedback loop?

**Run Effect diagnostics alongside TypeScript and use virtual time for Effect unit tests.** Both changes work with the existing application. The architecture, tracing and browser studies suggest follow-up experiments rather than a rewrite.

Five studies started from [the SmartEx scaffold](https://github.com/saliagadotcom/smartex/commit/c8fe5db46a129dc2cae01a151aca8ed01eea3897). The first two results below include workspace checks. The remaining findings come from source review or isolated probes. See [testing](../development/03-testing.md) for the commands and maintained examples.

## TypeScript accepts a discarded Effect

An isolated `Effect.log(...)` expression in the workspace passed `just typecheck`. `just effect-lint` reported `floatingEffect` at the expression and exited 1. Removing the probe restored a clean check. Pin `@effect/language-service` 0.87.5 for the editor and run its strict diagnostics CLI through `just check`. CI already runs that recipe through `just verify`.

The [language service study](https://ampcode.com/threads/T-01a299aa-28b8-72c5-b2c1-900369706ea1) also caught discarded work with a compiler patch, but reinstalling TypeScript removed the patch. Keep `tsc` unmodified. [Upstream language service](https://github.com/Effect-TS/language-service)

## Virtual time makes interruption tests deterministic

The [testing study](https://ampcode.com/threads/T-01a299aa-3615-709b-acc4-c4a3bea8be21) measured a scripted 500 ms stream at 0.8 ms with virtual time versus 502.8 ms with real time in a private sample. This measures the stream alone, not the whole suite. Its control timed out when the test waited for a sleep before advancing the clock.

[`@effect/vitest` 4.2.1](https://www.npmjs.com/package/@effect/vitest/v/4.2.1) requires Vitest 5. The root test project uses Vitest 5.1.2 and the same Effect 4.2.1 as the application. The [scripted reply test](../../tests/unit/replies.test.ts) provides the real scripted Layer, observes the first chunk, interrupts the fiber and checks that no second chunk arrives. It makes no claim about a remote provider stopping or billing.

## Three decisions need application evidence

| Study | Evidence | Next check |
|---|---|---|
| [Application architecture](https://ampcode.com/threads/T-01a299aa-452f-709a-bc4b-e1ed153dfd4f) | Six public applications gave examples of stable Effect 4 usage. None established that this small chat needs a package or repository interface per capability. | Keep browser-safe contracts and compose Layers at the application boundary. Before splitting packages, show that a turn can outlive the HTTP connection and still accept an explicit Stop. |
| [Local observability](https://ampcode.com/threads/T-01a299aa-4e0f-7331-9b38-ce0266dea864) | The current span has no exporter. An offline OTLP probe showed that errors can carry private messages and stacks. | Correlate one synthetic turn across response, logs and span with a run ID. Force provider and database failures and verify no prompt, credentials or SQL values escape before enabling export. |
| [React and Atom](https://ampcode.com/threads/T-01a299aa-598b-75aa-9a76-702fc9afc562) | A Node probe decoded eight ordered server-sent events. The sample composer was 179 KB gzipped versus 70 KB for the scaffold. Multiple dependencies changed together. | Measure the same composer with typed HttpApi and server-sent events first, then add Atom separately. Reload mid-stream, reconnect without repeating inference and stop only the chosen turn. |
