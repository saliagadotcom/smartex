import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  appendFileSync,
  rmSync,
  mkdtempSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { Redacted } from "effect";
import { createServer } from "vite";
import { start } from "../apps/server/src/index.ts";

const [mode, ...args] = process.argv.slice(2);
const live = mode === "live";
const key =
  live && existsSync(".env")
    ? parseEnv(readFileSync(".env", "utf8")).FIREWORKS_KEY?.trim()
    : undefined;
if (live && !key)
  throw new Error("Set FIREWORKS_KEY in .env for just e2e-live. Use just e2e for offline testing.");
const test = live || mode === "e2e" || mode === "integration";
const project = test ? `smartex-${crypto.randomUUID()}` : "smartex-dev";
const output = resolve(".test-results", project);
const compose = (...args: string[]) =>
  execFileSync(
    "docker",
    [
      "compose",
      "--progress",
      "quiet",
      "--env-file",
      "/dev/null",
      "-p",
      project,
      "-f",
      "infra/compose.yaml",
      ...args,
    ],
    { stdio: ["inherit", "pipe", "inherit"], encoding: "utf8" },
  );
let api: Awaited<ReturnType<typeof start>> | undefined;
let operatorDir: string | undefined;
let web: Awaited<ReturnType<typeof createServer>> | undefined;
let child: ReturnType<typeof spawn> | undefined;
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    stop.abort();
    child?.kill();
  });
async function run(command: string, ...args: string[]) {
  child = spawn(command, args, { stdio: "inherit" });
  const [code] = await once(child, "exit");
  child = undefined;
  process.exitCode = code ?? 1;
}
try {
  if (test) {
    mkdirSync(output, { recursive: true });
    console.log("Diagnostics:", output);
    for (const level of ["info", "error"] as const) {
      const log = console[level];
      console[level] = (...values: unknown[]) => {
        appendFileSync(`${output}/server.log`, values.join(" ") + "\n");
        log(...values);
      };
    }
    process.env.RUN_DIR = output;
  }
  if (mode !== "web") {
    compose("up", "-d", "--wait", "--wait-timeout", "60");
    process.env.DB_PORT = compose("port", "db", "5432").trim().split(":").at(-1);
  }
  if (mode === "integration") await run("vitest", "run", "--dir", "tests/integration", ...args);
  else if (mode === "migrate" || mode === "seed")
    await run("node", "packages/database/src/cli.ts", mode);
  else {
    if (mode !== "web") {
      // Playwright records form actions in reports, even with tracing disabled.
      const token = Redacted.make(
        test ? "synthetic-disposable-setup" : randomBytes(32).toString("base64url"),
      );
      api = await start(Number(process.env.DB_PORT), test ? 0 : 4100, token, key);
      if (api.fresh) {
        operatorDir = mkdtempSync(resolve(tmpdir(), "smartex-setup-"));
        const path = resolve(operatorDir, "token");
        writeFileSync(path, Redacted.value(token), { mode: 0o600, flag: "wx" });
        if (test) process.env.SMARTEX_TEST_TOKEN_FILE = path;
        else console.info("Setup token file (local operator only):", path);
      }
    }
    const target = api?.url ?? "http://127.0.0.1:4100";
    console.info("API", target);
    if (mode !== "server") {
      web = await createServer({
        root: "apps/web",
        cacheDir: test ? `${output}/vite` : undefined,
        server: {
          host: "127.0.0.1",
          port: 5173,
          strictPort: !test,
          // Preserve the browser-facing Host for the access API's Origin check.
          proxy: { "/api": { target, changeOrigin: false } },
        },
      });
      await web.listen();
      process.env.BASE_URL = web.resolvedUrls!.local[0]!;
      console.info("Browser", process.env.BASE_URL);
      console.info("Simulator", new URL("/simulator.html", process.env.BASE_URL).href);
    }
    if (test) {
      process.env.LIVE = live ? "1" : "0";
      if (live) args.push("--grep", "@provider-smoke");
      await run("playwright", "test", "-c", "tests/e2e/playwright.config.ts", ...args);
    } else if (!stop.signal.aborted) await once(stop.signal, "abort");
  }
} finally {
  try {
    try {
      if (operatorDir) rmSync(operatorDir, { recursive: true, force: true });
    } finally {
      try {
        await web?.close();
      } finally {
        await api?.close();
      }
    }
  } finally {
    if (test) {
      compose("down", "-v");
      rmSync(`${output}/vite`, { recursive: true, force: true });
    }
  }
}
