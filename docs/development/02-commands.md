# Run `just` to list commands

| Goal | Command |
|---|---|
| Check prerequisites or install | `just doctor`, `just setup` |
| Run everything or one process | `just dev`, `just dev-server`, `just dev-web` |
| Stop the development database or follow its logs | `just stop`, `just logs` |
| Format or apply safe lint fixes and format | `just fmt`, `just fix` |
| Check formatting, lint, types and boundaries | `just check` |
| Run one check | `just fmt-check`, `just lint`, `just typecheck`, `just effect-lint`, `just arch` |
| Print the dependency graph | `just graph` |
| Run or watch unit tests | `just test`, `just watch` |
| Exercise PostgreSQL or the browser | `just integration`, `just e2e`, `just e2e-ui` |
| Verify without paid inference | `just verify` |
| Run the paid [Fireworks smoke test](03-testing.md) | `just e2e-live` |
| Add a workspace dependency | `just pnpm --filter @smartex/server add package-name` |

Use [database commands](05-database.md) only for local development. Tests own their infrastructure.
