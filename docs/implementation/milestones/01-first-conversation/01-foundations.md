# 1A · Agree on identities before connecting the layers

[M1 review](README.md) · [Prerequisites](../../03-feature-dependencies.md) · [Application boundaries](../../../architecture/01-application.md)

## M1.01 · Domain vocabulary

Own `packages/domain/src` and domain unit cases. Extend the current [question validator](../../../../packages/domain/src/index.ts). Define distinct conversation, submission, message, turn and attempt identities, receipt and state variants. Separate delivery uncertainty from generation status. Include attempt attribution, missing versus reported usage and safe failure categories. Keep HTTP routing, SQL types and provider SDKs out.

Exercise trimmed empty input, 2,000 and 2,001 characters, invalid identifiers and impossible status combinations. Decode a receipt without any answer text and two attempts for one turn. Verify a missing usage record cannot decode as measured zero. Keep simulator consumers building until the coordinated switch.

Run `just test` and `just arch`. Hand off public exports and synthetic examples for accepted, interrupted and completed turns. Use the [persistence decisions](../../../architecture/03-persistence.md) to resolve identity questions.

## M1.02 · Shell and routes

Own `apps/web/src/app`, shared UI, styles and the assigned web entry change. Implement the approved [frontend direction](../../../architecture/05-frontend.md) with React, TanStack Router and theme tokens. Support new chat, direct conversation URLs and a provider setup destination. Mount the existing simulator until the feature handoff. Reserve a readable transcript and keyboard-accessible composer. Defer workspace management and unfinished navigation items.

Check back, forward, direct reload, unknown route, long titles, focus after drawer dismissal and keyboard access at 390, 768 and desktop widths. A setup warning must not cover Send. Run `just e2e` and `just arch`. Hand off route parameters, view slots and inspected captures. Compare the [shell measurements](../../../research/15-application-shell.md).

## M1.03 · Provider configuration and catalog

Own `packages/ai/src` configuration and model metadata. Supply scripted and Fireworks Layers with a server-only configuration boundary. Describe provider readiness, selected model, capabilities and known limits through a safe projection. Separate missing configuration from invalid selection. Never turn an unavailable remote choice into a silent simulator fallback. No browser secret storage, network discovery or paid validation.

Use synthetic configuration to check absent, blank and present credentials, unknown model, unsupported capability and changed default with a pinned conversation. Serialize the projection and failures and assert the synthetic credential is absent. Run `just test` and `just effect-lint`. Give M1.06 and M1.07 the model-resolution cases and safe status shape. Follow [AI selection](../../../architecture/06-ai.md).

## M1.04 · Diagnostics

Own `apps/server/src` diagnostics and its capture tests. Attach a server run ID to each attempt. Correlate acceptance, dispatch, first commit and terminal outcome. Log only approved stage metadata, elapsed time, reason and counts. Distinguish a reader leaving from Stop. Do not enable an exporter or retain raw span data.

Inject unique synthetic markers in a prompt, credential, SQL value and error cause. Verify the scanner detects a deliberately unsafe control, then find none in projected success and failure logs. Distinguish two attempts on one turn. Run `just test` and `just effect-lint`. Supply a sanitized trace example and stage names to the worker owner. See the [observability checks](../../../research/17-observability.md).
