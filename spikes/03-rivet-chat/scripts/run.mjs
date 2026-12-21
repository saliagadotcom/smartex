import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { createServer } from "node:net";
import { mkdir, open, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const results = join(root, "results");
const tsx = join(root, "node_modules", ".bin", "tsx");

const CASES = ["A", "B", "C", "E"];
const liveChildren = new Set();
const MEETING = "When is the club meeting?";

const execFileAsync = promisify(execFile);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function stamp() {
	return new Date().toISOString();
}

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

function sanitize(text) {
	return text.split(root).join("<spike>");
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
	const { child, outPath, errPath } = await run(name, ["src/case-runner.ts", name]);
	const outcome = await waitForExit(child, 120_000, `case ${name}`);
	let result;
	try {
		result = JSON.parse(await readFile(join(results, `case-${name}.json`), "utf8"));
	} catch {
		result = undefined;
	}
	return {
		case: name,
		exit: outcome,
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
		"src/restart-child.ts",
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
		"src/restart-child.ts",
		"--phase",
		"resume",
		"--report",
		resumeReportPath,
		"--start-report",
		startReportPath,
		...common,
	]);
	let resumed;
	let resumeExit;
	let resumeError;
	try {
		resumed = await waitForReport(
			resumeReportPath,
			(report) => report.phase === "resumed" || report.phase === "resume-timeout",
			120_000,
			resume.child,
			resume.errPath,
		);
		resumeExit = await waitForExit(resume.child, 20_000, "resume child");
	} catch (error) {
		resumeError = sanitize(String(error));
		resumeExit = await waitForExit(resume.child, 5_000, "resume child").catch(() => undefined);
	}

	let verified;
	let verifyError;
	if (resumed?.phase === "resumed") {
		const verify = await run(`${tag}-verify`, [
			"src/restart-child.ts",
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
			verifyError = sanitize(String(error));
		}
	}

	const calls = mergeCalls(await readCalls(logPath));
	const meeting = attemptsFor(await readCalls(logPath), MEETING);
	const startAssistant = (blocked.entries ?? []).flatMap((entry) => entry.messages ?? []);
	const preAssistant = (resumed?.preRelease?.entries ?? []).flatMap((entry) => entry.messages ?? []);
	const finalMessages = (resumed?.final?.entries ?? []).flatMap((entry) => entry.messages ?? []);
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
		{
			label: "the killed child was SIGKILLed",
			ok: startExit.signal === "SIGKILL",
			detail: startExit,
		},
		{
			label: "resume completed",
			ok: resumed?.phase === "resumed",
			detail: resumed?.phase ?? resumeError,
		},
		{ label: "resume did not resubmit", ok: resumed?.submitted === false },
		{
			label: "same submission settled done",
			ok: resumed?.submission?.status === "done" && resumed?.submission?.id === blocked.submissionId,
			detail: resumed?.submission,
		},
		{
			label: "one complete recovered answer",
			ok: resumed?.final?.visibleText === "Tuesday at seven." && complete.length === 1,
			detail: { text: resumed?.final?.visibleText, complete: complete.length },
		},
		{
			label: "one user meeting message",
			ok: meetingUsers.length === 1,
			detail: meetingUsers.length,
		},
		{
			label: "at most one aborted fragment",
			ok: aborted.length <= 1,
			detail: aborted,
		},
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
		ok: checks.every((check) => check.ok),
		wallMs: Date.now() - startedAt,
		checks,
		observed: {
			port,
			killedAt,
			startExit,
			portClosed,
			engineSurvivedAfterKill: portClosed === false,
			engineCleanup,
			blocked,
			resumePhase: resumed?.phase,
			preRelease: resumed?.preRelease,
			final: resumed?.final,
			submission: resumed?.submission,
			attempts: { total: meeting.total, processes: Object.keys(meeting.byPid).length },
			replay: {
				resubmitted: resumed?.submitted === true,
				startSubmissionId: blocked.submissionId,
				resumeSubmissionId: resumed?.submission?.id,
				userMeetingMessages: meetingUsers.length,
			},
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
		const calls = observed.calls ?? [];
		const attempts =
			observed.attempts?.total ??
			calls.filter((call) => call.prompt === MEETING && call.stage !== "end").length;
		return {
			case: entry.case,
			ok: entry.ok,
			checks: (entry.result?.checks ?? entry.checks ?? []).map((check) => [check.label, check.ok]),
			observed: {
				prefix: observed.beforeRelease?.prefix ?? observed.blocked?.prefix,
				text:
					observed.finalText ??
					observed.finalTextForNewReader ??
					observed.final?.visibleText,
				attempts,
			},
		};
	});
}

async function clean() {
	await rm(join(root, "results"), { recursive: true, force: true });
	await mkdir(join(root, "results"), { recursive: true });
	console.log("results removed");
}

if (process.argv.includes("--clean")) {
	await clean();
	process.exit(0);
}

await mkdir(results, { recursive: true });
await clean();

// Hard bound: a hung engine must not leave the experiment running forever.
const watchdog = setTimeout(() => {
	for (const child of liveChildren) killGroup(child);
	console.error("watchdog: matrix exceeded 8 minutes");
	process.exit(2);
}, 8 * 60_000);
watchdog.unref();

const runs = [];
for (const runIndex of [1, 2]) {
	runs.push(await runMatrix(runIndex));
}

const first = comparable(runs[0]);
const second = comparable(runs[1]);
const reproducible = JSON.stringify(first) === JSON.stringify(second);
const versions = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8"));
const installed = {};
for (const [path, value] of Object.entries(versions.packages ?? {})) {
	if (path === "" || !path.startsWith("node_modules/")) continue;
	if (
		path === "node_modules/rivetkit" ||
		path === "node_modules/@rivet-dev/pi" ||
		path === "node_modules/@earendil-works/pi-durable" ||
		path === "node_modules/@earendil-works/pi-ai" ||
		path === "node_modules/@earendil-works/chord"
	) {
		installed[path.slice("node_modules/".length)] = value.version;
	}
}

const { DEFAULT_RETRY_POLICY } = await import("@earendil-works/pi-durable");

const evidence = {
	spike: "S03",
	retryPolicy: DEFAULT_RETRY_POLICY,
	generatedAt: stamp(),
	node: process.version,
	platform: `${process.platform}/${process.arch}`,
	versions: installed,
	reproducible,
	runs,
	comparison: { first, second },
};
await writeFile(join(results, "evidence.json"), `${JSON.stringify(evidence, null, 2)}\n`);
// The engine depots are disposable runtime state; the reports and call logs are the evidence.
await rm(join(results, "data"), { recursive: true, force: true });

const lines = [];
for (const entry of runs) {
	for (const item of entry.cases) {
		lines.push(
			`run ${entry.run} ${item.case} ${item.ok ? "pass" : "FAIL"} ${Math.round((item.wallMs ?? item.result?.wallMs ?? 0) / 1000)}s`,
		);
	}
}
lines.push(`reproducible: ${reproducible}`);
clearTimeout(watchdog);
console.log(lines.join("\n"));
process.exitCode = runs.every((entry) => entry.ok) && reproducible ? 0 : 1;
process.exitCode = process.exitCode ?? 0;
process.exit(process.exitCode);
