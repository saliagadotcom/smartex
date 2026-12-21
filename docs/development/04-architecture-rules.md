# Run `just arch` after moving imports

Dependency-cruiser checks TypeScript imports, including type-only edges. The [configuration](../../.dependency-cruiser.cjs) also walks package manifests, so unused workspace dependencies can still form a cycle.

| Workspace | Allowed internal dependencies |
|---|---|
| `domain` | None |
| `ai`, `database` | `domain` |
| `web` | `domain`, future `api` |
| `server` | `domain`, `ai`, `database`, future `api` |

Keep code under each workspace’s `src/`. Declare runtime workspace edges with `workspace:*` and expose shared code through `src/index.ts`. Applications own composition. Packages never depend on applications. Keep tests under `tests/` and development orchestration under `scripts/`.

**Break a cycle:** use `just graph` to inspect the path. Move the shared contract down or pass an implementation in through an Effect Layer. Changing to `import type` alone will still fail.

When adding a package, update the allowlist, add a boundary case in [the architecture test](../../tests/unit/architecture.test.ts), and run `just verify`. Don’t baseline violations.
