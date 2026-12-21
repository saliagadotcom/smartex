import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test, expect } from "vitest";

test("the architecture gate rejects type cycles, invalid imports and manifest cycles", () => {
  const cwd = mkdtempSync(join(tmpdir(), "smartex-arch-"));
  const config = ".dependency-cruiser.cjs";
  const manifest = (dir: string, name: string, dependencies: Record<string, string>) => {
    mkdirSync(join(cwd, dir, "src"), { recursive: true });
    writeFileSync(
      join(cwd, dir, "package.json"),
      JSON.stringify({ name: `@smartex/${name}`, dependencies }),
    );
  };
  try {
    copyFileSync(config, join(cwd, config));
    copyFileSync("tsconfig.json", join(cwd, "tsconfig.json"));
    manifest("apps/web", "web", {});
    manifest("packages/domain", "domain", {});
    manifest("packages/database", "database", { "@smartex/domain": "workspace:*" });
    writeFileSync(join(cwd, "packages/database/src/index.ts"), "export const value = 1");
    writeFileSync(
      join(cwd, "apps/web/src/a.ts"),
      `import type { B } from './b.ts'; export type A = B`,
    );
    writeFileSync(
      join(cwd, "apps/web/src/b.ts"),
      `import type { A } from './a.ts'; import '../../../packages/database/src/index.ts'; export type B = { a: A }`,
    );
    const check = () => {
      const result = spawnSync(
        resolve("node_modules/.bin/depcruise"),
        ["--config", config, "apps", "packages"],
        { cwd, encoding: "utf8" },
      );
      expect(result.status).toBeGreaterThan(0);
      return result.stdout + result.stderr;
    };
    const violations = check();
    expect(violations).toContain("no-cycles");
    expect(violations).toContain("web-public-dependencies");
    manifest("packages/domain", "domain", { "@smartex/database": "workspace:*" });
    expect(check()).toContain("Workspace cycle");
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}, 15000);
