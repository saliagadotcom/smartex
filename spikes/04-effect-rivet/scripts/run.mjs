import { execFile, spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdir, open, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const results = join(root, "results");
const tsx = join(root, "node_modules", ".bin", "tsx");

const CASES = ["A", "B", "C", "E", "F"];
const MEETING = "When is the club meeting?";
const liveChildren = new Set();
const execFileAsync = promisify(execFile);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const stamp = () => new Date().toISOString();

async function freePort() {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const { port } = server.address();
			server.close(() => resolve(port));
		});
	});
}

async function portFree(port) {
	return new Promise((resolve) => {
		const server = createServer();
		server.once("error", () => resolve(false));
		server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
	});
}

async function waitForPortFree(port, timeoutMs = 15_000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (await portFree(port)) return true;
		await sleep(100);
	}
	return false;
}

/** The local engine outlives the killed node, so the parent has to stop it. */
async function killEngineOnPort(port) {
	try {
		const { stdout } = await execFileAsync("lsof", ["-ti", `tcp:${port}`, "-sTCP:LISTEN"]);
		for (const pid of stdout.trim().split("\n").filter(Boolean)) {
			try {
				process.kill(Number(pid), "SIGKILL");
			} catch {
				// already gone
			}
		}
	} catch {
		// nothing listening
	}
	return waitForPortFree(port, 10_000);
}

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

async function waitForReport(path, predicate, timeoutMs, child, errPath) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		try {
			const value = JSON.parse(await readFile(path, "utf8"));
			if (predicate(value)) return value;
		} catch {
			// not written yet
		}
		if (child.exitCode !== null || child.signalCode !== null) {
			throw new Error(
				`child exited (${child.exitCode ?? child.signalCode}) before ${path}\n${await tail(errPath)}`,
			);
		}
		await sleep(100);
	}
	throw new Error(`timeout after ${timeoutMs} ms waiting for ${path}\n${await tail(errPath)}`);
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

function attemptsFor(calls, prompt) {
	const seen = new Set();
	const grouped = {};
	for (const call of calls) {
		if (call.prompt !== prompt || call.stage === "end") continue;
		const key = `${call.pid}:${call.call}`;
		if (seen.has(key)) continue;
		seen.add(key);
		grouped[call.pid] = (grouped[call.pid] ?? 0) + 1;
	}
	return { total: seen.size, byPid: grouped };
}

function mergeCalls(calls) {
	const merged = new Map();
	for (const call of calls) {
		const key = `${call.pid}:${call.call}`;
		const { stage, ...rest } = call;
		merged.set(key, { ...(merged.get(key) ?? {}), ...rest });
	}
	return [...merged.values()];
}

async function readCalls(path) {
	try {
		const text = await readFile(path, "utf8");
		return text
			.split("\n")
			.filter((line) => line.trim().length > 0)
			.map((line) => JSON.parse(line));
	} catch {
		return [];
	}
}

async function runRestart(runIndex) {
	const tag = `d-${runIndex}`;
	const dataDir = join(results, "data", `d-restart-${runIndex}`);
	const logPath = join(results, `calls-d-${runIndex}.jsonl`);
	const dir = join(results, tag);
	await rm(dataDir, { recursive: true, force: true });
	await rm(dir, { recursive: true, force: true });
	await rm(logPath, { force: true });
	await mkdir(dir, { recursive: true });
	const port = await freePort();
	const startReportPath = join(dir, "start.json");
	const resumeReportPath = join(dir, "resume.json");
	const verifyReportPath = join(dir, "verify.json");
	const startedAt = Date.now();

	const common = ["--data-dir", dataDir, "--port", String(port), "--log", logPath];
	const start = await run(`${tag}-start`, [
		"src/restart.ts",
		"--phase",
		"start",
		"--report",
		startReportPath,
		...common,
	]);
	const blocked = await waitForReport(
		startReportPath,
		(report) => report.phase === "blocked",
		60_000,
		start.child,
		start.errPath,
	);
	await sleep(1_500);
	const killedAt = Date.now();
	killGroup(start.child);
	const startExit = await waitForExit(start.child, 10_000, "start child");
	const portClosed = await waitForPortFree(port);

	const resume = await run(`${tag}-resume`, [
		"src/restart.ts",
		"--phase",
		"resume",
		"--report",
		resumeReportPath,
		"--start-report",
		startReportPath,
		...common,
	]);
	let resumed;
	let resumeError;
	try {
		resumed = await waitForReport(
			resumeReportPath,
			(report) => report.phase === "resumed" || report.phase === "resume-timeout",
			120_000,
			resume.child,
			resume.errPath,
		);
		await waitForExit(resume.child, 20_000, "resume child");
	} catch (error) {
		resumeError = String(error);
		await waitForExit(resume.child, 5_000, "resume child").catch(() => undefined);
	}

	let verified;
	let verifyError;
	if (resumed?.phase === "resumed") {
		const verify = await run(`${tag}-verify`, [
			"src/restart.ts",
			"--phase",
			"verify",
			"--report",
			verifyReportPath,
			...common,
		]);
		try {
			verified = await waitForReport(
				verifyReportPath,
				(report) => report.phase === "verified",
				60_000,
				verify.child,
				verify.errPath,
			);
			await waitForExit(verify.child, 20_000, "verify child");
		} catch (error) {
			verifyError = String(error);
		}
	}

	const calls = mergeCalls(await readCalls(logPath));
	const meeting = attemptsFor(await readCalls(logPath), MEETING);
	const finalMessages = resumed?.final?.entries ?? [];
	const complete = finalMessages.filter(
		(message) =>
			message.role === "assistant" &&
			message.stopReason === "stop" &&
			message.text === "Tuesday at seven.",
	);
	const aborted = finalMessages.filter(
		(message) => message.role === "assistant" && message.stopReason === "aborted",
	);
	const meetingUsers = finalMessages.filter((message) => message.role === "user" && message.text === MEETING);
	const engineCleanup = await killEngineOnPort(port);
	const checks = [
		{ label: "blocked prefix is Tuesday", ok: blocked.prefix === "Tuesday", detail: blocked.prefix },
		{ label: "one meeting attempt before the kill", ok: blocked.attempts === 1, detail: blocked.attempts },
		{
			label: "a persisted prefix was confirmed before the kill",
			ok: blocked.persistedPrefix === true && JSON.stringify(blocked.persistedLiveDoc ?? {}).includes("Tuesday"),
			detail: blocked.persistedLiveDoc,
		},
		{ label: "the killed child was SIGKILLed", ok: startExit.signal === "SIGKILL", detail: startExit },
		{ label: "resume completed", ok: resumed?.phase === "resumed", detail: resumed?.phase ?? resumeError },
		{ label: "resume did not resubmit", ok: resumed?.submitted === false },
		{
			label: "same submission settled done",
			ok:
				resumed?.submission?.status === "done" &&
				String(resumed?.submission?.submissionId) === String(blocked.submissionId),
			detail: resumed?.submission,
		},
		{
			label: "one complete recovered answer",
			ok: resumed?.final?.visibleText === "Tuesday at seven." && complete.length === 1,
			detail: { text: resumed?.final?.visibleText, complete: complete.length },
		},
		{ label: "one user meeting message", ok: meetingUsers.length === 1, detail: meetingUsers.length },
		{ label: "at most one aborted fragment", ok: aborted.length <= 1, detail: aborted },
		{
			label: "two model attempts across processes",
			ok: meeting.total === 2 && Object.keys(meeting.byPid).length === 2,
			detail: { total: meeting.total, processes: Object.keys(meeting.byPid).length },
		},
		{
			label: "the retried call reached the gate",
			ok: calls.some((call) => call.prompt === MEETING && call.releasedAt !== undefined),
			detail: calls.filter((call) => call.prompt === MEETING),
		},
		{ label: "second reopen made no model call", ok: verified?.calls === 0, detail: verified?.calls },
		{ label: "second reopen changed nothing", ok: verified?.changed === false, detail: verifyError },
	];
	return {
		case: "D",
		name: "Restart",
		wallMs: Date.now() - startedAt,
		ok: checks.every((check) => check.ok),
		checks,
		observed: {
			port,
			killedAt,
			startExit,
			portClosed,
			engineCleanup,
			blocked,
			resumePhase: resumed?.phase,
			preRelease: resumed?.preRelease,
			final: resumed?.final,
			submission: resumed?.submission,
			attempts: { total: meeting.total, processes: Object.keys(meeting.byPid).length },
			lostText: "",
			streamedBeforeKill: blocked.prefix,
			persistedBeforeKill: blocked.persistedPrefix === true ? "Tuesday" : null,
			calls,
			verified,
			resumeError,
			verifyError,
			startStderr: sanitize(await tail(start.errPath, 30)),
			resumeStderr: sanitize(await tail(resume.errPath, 30)),
		},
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
	process.stderr.write(`run ${runIndex} case D\n`);
	cases.push(await runRestart(runIndex));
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
		const observed = entry.result?.observed ?? entry.observed ?? {};
		return {
			case: entry.case,
			ok: entry.ok,
			checks: (entry.result?.checks ?? entry.checks ?? []).map((check) => [check.label, check.ok]),
			observed: {
				prefix: observed.beforeRelease?.prefix ?? observed.blocked?.prefix ?? null,
				text:
					observed.settled?.text ??
					observed.final?.visibleText ??
					observed.report?.visible ??
					null,
				attempts:
					observed.attempts?.total ??
					(observed.calls ?? []).filter((call) => call.prompt === MEETING && call.stage !== "end").length,
			},
		};
	});
}

async function lineCounts() {
	const files = [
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
	const counts = {};
	for (const file of files) {
		const text = await readFile(join(root, file), "utf8");
		counts[file] = text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
	}
	return counts;
}

/** The consumer and the fake must not reach for Rivet or Pi. */
async function leakCheck() {
	const files = ["src/consumer.ts", "src/fake.ts", "src/fake-runner.ts"];
	const leaks = [];
	for (const file of files) {
		const text = await readFile(join(root, file), "utf8");
		if (/@earendil-works|@rivet-dev|rivetkit/.test(text)) leaks.push(file);
	}
	return { files, leaks, ok: leaks.length === 0 };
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
	console.error("watchdog: matrix exceeded 12 minutes");
	process.exit(2);
}, 12 * 60_000);
watchdog.unref();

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
	spike: "S04",
	generatedAt: stamp(),
	node: process.version,
	platform: `${process.platform}/${process.arch}`,
	versions: installed,
	leakCheck: await leakCheck(),
	lines: await lineCounts(),
	reproducible,
	runs,
	comparison: { first, second },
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
clearTimeout(watchdog);
console.log(lines.join("\n"));
process.exitCode = runs.every((entry) => entry.ok) && reproducible ? 0 : 1;
process.exit(process.exitCode ?? 0);
