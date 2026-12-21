import { execFile, spawn } from "node:child_process";
import { mkdir, open, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const baseline = join(root, "..", "04-effect-rivet");
const results = join(root, "results");
const tsx = join(root, "node_modules", ".bin", "tsx");

const CASES = ["A", "B", "C", "E", "F"];
const MEETING = "When is the club meeting?";
const liveChildren = new Set();
const execFileAsync = promisify(execFile);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const stamp = () => new Date().toISOString();

/** Keep recorded evidence free of machine-specific paths. */
function sanitize(text) {
	return text.split(root).join("<spike>").replace(/\/Users\/[^\s"']+/g, "<path>");
}

async function tail(path, lines = 20) {
	try {
		const text = await readFile(path, "utf8");
		return text.trim().split("\n").slice(-lines).join("\n");
	} catch {
		return "";
	}
}

async function run(name, args, options = {}) {
	const outPath = options.out ?? join(results, `log-${name}.out`);
	const errPath = options.err ?? join(results, `log-${name}.err`);
	const out = await open(outPath, "w");
	const err = await open(errPath, "w");
	const child = spawn(tsx, args, {
		cwd: root,
		detached: true,
		stdio: ["ignore", out.fd, err.fd],
		env: { ...process.env, ...(options.env ?? {}) },
	});
	await out.close();
	await err.close();
	liveChildren.add(child);
	child.once("exit", () => liveChildren.delete(child));
	return { child, outPath, errPath };
}

function exited(child) {
	return new Promise((resolve) => {
		if (child.exitCode !== null || child.signalCode !== null) {
			resolve({ code: child.exitCode, signal: child.signalCode });
			return;
		}
		child.once("exit", (code, signal) => resolve({ code, signal }));
	});
}

function killGroup(child) {
	try {
		process.kill(-child.pid, "SIGKILL");
	} catch {
		try {
			child.kill("SIGKILL");
		} catch {
			// already gone
		}
	}
}

async function waitForExit(child, timeoutMs, label) {
	const timeout = new Promise((resolve) => setTimeout(() => resolve("timeout"), timeoutMs));
	const outcome = await Promise.race([exited(child), timeout]);
	if (outcome === "timeout") {
		killGroup(child);
		await Promise.race([exited(child), sleep(2_000)]);
		throw new Error(`${label} did not exit within ${timeoutMs} ms; killed`);
	}
	return outcome;
}

async function runCase(name) {
	const startedAt = Date.now();
	const { child, errPath } = await run(name, ["src/case-runner.ts", name]);
	const outcome = await waitForExit(child, 180_000, `case ${name}`);
	let result;
	try {
		result = JSON.parse(await readFile(join(results, `case-${name}.json`), "utf8"));
	} catch {
		result = undefined;
	}
	return {
		case: name,
		exit: outcome,
		wallMs: Date.now() - startedAt,
		ok: result?.ok === true && outcome.code === 0,
		result,
		stderr: sanitize(await tail(errPath, 40)),
	};
}

/** G runs a consumer program against an in-memory layer, with no engine. */
async function runFake() {
	const startedAt = Date.now();
	const { child, errPath } = await run("G", ["src/fake-runner.ts"]);
	const outcome = await waitForExit(child, 60_000, "fake layer consumer");
	let result;
	try {
		result = JSON.parse(await readFile(join(results, "case-G.json"), "utf8"));
	} catch {
		result = undefined;
	}
	return {
		case: "G",
		exit: outcome,
		wallMs: Date.now() - startedAt,
		ok: result?.ok === true && outcome.code === 0,
		result,
		stderr: sanitize(await tail(errPath, 40)),
	};
}

async function runMatrix(runIndex) {
	const startedAt = Date.now();
	const cases = [];
	for (const name of CASES) {
		process.stderr.write(`run ${runIndex} case ${name}\n`);
		cases.push(await runCase(name));
	}
	process.stderr.write(`run ${runIndex} case G\n`);
	cases.push(await runFake());
	return {
		run: runIndex,
		startedAt,
		wallMs: Date.now() - startedAt,
		ok: cases.every((entry) => entry.ok),
		cases,
	};
}

function comparable(run) {
	return run.cases.map((entry) => {
		const observed = entry.result?.observed ?? {};
		return {
			case: entry.case,
			ok: entry.ok,
			checks: (entry.result?.checks ?? []).map((check) => [check.label, check.ok]),
			observed: {
				prefix: observed.beforeRelease?.prefix ?? null,
				text: observed.settled?.text ?? observed.final?.visibleText ?? observed.report?.visible ?? null,
				attempts:
					observed.attempts?.total ??
					(observed.calls ?? []).filter((call) => call.prompt === MEETING && call.stage !== "end").length,
			},
		};
	});
}

async function lineCounts() {
	const files = [
		"src/chat.ts",
		"src/view.ts",
		"src/adapter.ts",
		"src/consumer.ts",
		"src/fake.ts",
		"src/fixture.ts",
		"src/agent.ts",
		"src/engine.ts",
		"src/observe.ts",
		"src/cases.ts",
		"src/case-runner.ts",
		"src/fake-runner.ts",
		"scripts/run.mjs",
		"scripts/guard.mjs",
		"scripts/negative.mjs",
		"negative/invalid-sdk-call.ts",
		"negative/valid-sdk-call.ts",
		"negative/sdk-gap.ts",
	];
	const baselineFiles = [
		"src/service.ts",
		"src/consumer.ts",
		"src/fake.ts",
		"src/fixture.ts",
		"src/agent.ts",
		"src/engine.ts",
		"src/observe.ts",
		"src/cases.ts",
		"src/case-runner.ts",
		"src/restart.ts",
		"src/fake-runner.ts",
		"scripts/run.mjs",
	];
	const count = async (base, file) => {
		try {
			const text = await readFile(join(base, file), "utf8");
			return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
		} catch {
			return null;
		}
	};
	const s08 = {};
	for (const file of files) s08[file] = await count(root, file);
	const s04 = {};
	for (const file of baselineFiles) s04[file] = await count(baseline, file);
	const sum = (counts, names) => names.reduce((total, name) => total + (counts[name] ?? 0), 0);
	return {
		s08,
		s04,
		scope: {
			"adapter (S04 service.ts)": sum(s04, ["src/service.ts"]),
			"adapter (S08 chat+view+adapter)": sum(s08, [
				"src/chat.ts",
				"src/sdk.ts",
				"src/view.ts",
				"src/adapter.ts",
			]),
			"consumer + fake (S04)": sum(s04, ["src/consumer.ts", "src/fake.ts"]),
			"consumer + fake (S08)": sum(s08, ["src/consumer.ts", "src/fake.ts"]),
			"fixture (S04)": sum(s04, ["src/fixture.ts", "src/agent.ts"]),
			"fixture (S08)": sum(s08, ["src/fixture.ts", "src/agent.ts"]),
			"driver incl. D (S04)": sum(s04, [
				"src/engine.ts",
				"src/observe.ts",
				"src/cases.ts",
				"src/case-runner.ts",
				"src/restart.ts",
				"src/fake-runner.ts",
				"scripts/run.mjs",
			]),
			"driver without D (S08)": sum(s08, [
				"src/engine.ts",
				"src/observe.ts",
				"src/cases.ts",
				"src/case-runner.ts",
				"src/fake-runner.ts",
				"scripts/run.mjs",
			]),
		},
	};
}

/** The consumer, the fake and the contract must not reach for Rivet or Pi. */
async function leakCheck() {
	const files = ["src/chat.ts", "src/consumer.ts", "src/fake.ts", "src/fake-runner.ts"];
	const leaks = [];
	for (const file of files) {
		const text = await readFile(join(root, file), "utf8");
		if (/@earendil-works|@rivet-dev|rivetkit/.test(text)) leaks.push(file);
	}
	return { files, leaks, ok: leaks.length === 0 };
}

async function checkScript(name) {
	try {
		const { stdout } = await execFileAsync(process.execPath, [join(root, "scripts", name)], {
			cwd: root,
			timeout: 120_000,
		});
		return { ok: true, result: JSON.parse(stdout) };
	} catch (error) {
		const stdout = typeof error.stdout === "string" ? error.stdout : "";
		let result;
		try {
			result = JSON.parse(stdout);
		} catch {
			result = undefined;
		}
		return { ok: false, result, error: sanitize(String(error.stderr ?? error)) };
	}
}

async function clean() {
	await rm(results, { recursive: true, force: true });
	await mkdir(results, { recursive: true });
}

if (process.argv.includes("--clean")) {
	await clean();
	console.log("results removed");
	process.exit(0);
}

await mkdir(results, { recursive: true });
await clean();

const watchdog = setTimeout(() => {
	for (const child of liveChildren) killGroup(child);
	console.error("watchdog: matrix exceeded 10 minutes");
	process.exit(2);
}, 10 * 60_000);
watchdog.unref();

const guard = await checkScript("guard.mjs");
const negative = await checkScript("negative.mjs");

const runs = [];
for (const runIndex of [1, 2]) {
	runs.push(await runMatrix(runIndex));
}

const first = comparable(runs[0]);
const second = comparable(runs[1]);
const reproducible = JSON.stringify(first) === JSON.stringify(second);
const lock = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8"));
const installed = {};
for (const [path, value] of Object.entries(lock.packages ?? {})) {
	if (!path.startsWith("node_modules/")) continue;
	if (
		path === "node_modules/effect" ||
		path === "node_modules/rivetkit" ||
		path === "node_modules/@rivet-dev/pi" ||
		path === "node_modules/@earendil-works/pi-durable" ||
		path === "node_modules/@earendil-works/pi-ai" ||
		path === "node_modules/@earendil-works/chord"
	) {
		installed[path.slice("node_modules/".length)] = value.version;
	}
}

const evidence = {
	spike: "S08",
	baseline: "spikes/04-effect-rivet (read only)",
	generatedAt: stamp(),
	node: process.version,
	platform: `${process.platform}/${process.arch}`,
	versions: installed,
	leakCheck: await leakCheck(),
	lines: await lineCounts(),
	guard,
	negative,
	reproducible,
	runs,
	comparison: { first, second },
	notRetested: [
		"D (restart across processes): S04's result stands, not reproduced here",
		"settle()/resume of an existing submission: removed with D",
		"a malformed frame arriving over the wire: F injects it into the same decoder",
		"more than one concurrent subscriber, stop racing a fork, steering, tools, compaction",
	],
};
await writeFile(join(results, "evidence.json"), `${JSON.stringify(evidence, null, 2)}\n`);

const lines = [];
for (const entry of runs) {
	for (const item of entry.cases) {
		lines.push(`run ${entry.run} ${item.case} ${item.ok ? "pass" : "FAIL"} ${Math.round((item.wallMs ?? 0) / 1000)}s`);
	}
}
lines.push(`reproducible: ${reproducible}`);
lines.push(`consumer imports: ${evidence.leakCheck.ok ? "clean" : `LEAK ${evidence.leakCheck.leaks}`}`);
lines.push(`any guard: ${guard.ok ? "clean" : "FINDINGS"}`);
lines.push(`negative control: ${negative.ok ? "as expected" : "UNEXPECTED"}`);
clearTimeout(watchdog);
console.log(lines.join("\n"));
process.exitCode = runs.every((entry) => entry.ok) && reproducible && guard.ok && negative.ok ? 0 : 1;
process.exit(process.exitCode ?? 0);
