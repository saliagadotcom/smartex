# Start with `just doctor`

| Symptom | Next step |
|---|---|
| pnpm missing or Volta shim fails | `just setup`, then `just pnpm --version`. No global install needed. |
| Docker unavailable | Start Docker and check the active context points to your local engine. |
| Lockfile mismatch after editing a manifest | `just pnpm install`, inspect the lockfile diff, then rerun setup. |
| Port 4100 or 5173 in use | Reuse the existing development session or run `just e2e` for isolated ports. |
| Database startup fails | Check `just db-logs`. Stop the app before `just stop`. Don’t reset shared development data. |
| Browser test fails | Inspect the [run directory](03-testing.md), then rerun with `just e2e --grep 'test title'`. |
| No Fireworks key | Use `just verify`. The default suite never needs a provider key. |

After a forced termination, check `docker compose ls -a`. Only clean up a test project whose exact `smartex-<uuid>` matches your failed run directory and whose runner has exited. Use `docker compose -p <project> -f infra/compose.yaml down -v`. Never prune the entire Docker engine.
