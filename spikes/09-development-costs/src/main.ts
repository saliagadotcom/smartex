import { cpus, loadavg, release } from "node:os";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { CASES, RESULTS, SPIKE_ROOT, WORK, rotate, type CaseDef } from "./cases.js";
import { describeFailure, hashSource, prepareCase, INSTALL_ARGS, type Prepared } from "./prepare.js";
import { run } from "./exec.js";
import { runProbe } from "./probe.js";
import { buildCase, printSummary, type CaseEvidence, type Evidence, type TypeCheckRun } from "./report.js";

const log = (message: string): void => {
	process.stderr.write(`[s09] ${message}\n`);
};

const ROUNDS = 3;
const HOLD_AFTER_MILESTONE_MS = 1_500;
const REPO_ROOT = resolve(join(SPIKE_ROOT, "..", ".."));

async function clean(): Promise<void> {
	await rm(WORK, { recursive: true, force: true });
	await rm(RESULTS, { recursive: true, force: true });
	console.log("removed work/ and results/");
}

async function environment(): Promise<Record<string, string | number>> {
	const npm = await run("npm", ["--version"], { cwd: SPIKE_ROOT, timeoutMs: 20_000 });
	const base: Record<string, string | number> = {
		measuredAt: new Date().toISOString(),
		node: process.version,
		npm: npm.stdout.trim(),
		platform: process.platform,
		osRelease: release(),
		arch: process.arch,
		cpus: cpus().length,
	};
	if (process.platform === "darwin") {
		const version = await run("sw_vers", ["-productVersion"], { cwd: SPIKE_ROOT, timeoutMs: 20_000 });
		base.macos = version.stdout.trim();
	}
	return base;
}

async function prepareAll(): Promise<Map<string, Prepared>> {
	const prepared = new Map<string, Prepared>();
	for (const def of CASES) {
		const copyDir = join(WORK, def.id);
		log(`${def.id}: copying ${def.label} and installing ${INSTALL_ARGS.join(" ")}`);
		const item = await prepareCase(def, copyDir);
		log(
			`${def.id}: install ${item.install.ok ? "ok" : "FAILED"} in ${item.install.wallMs} ms, ` +
				`${Math.round(item.footprint.bytes / 1024 / 1024)} MiB, ${item.footprint.files} files`,
		);
		if (!item.install.ok) log(`${def.id}: ${item.install.detail}`);
		prepared.set(def.id, item);
	}
	return prepared;
}

async function typeCheckRounds(prepared: Map<string, Prepared>): Promise<Map<string, TypeCheckRun[]>> {
	const runs = new Map<string, TypeCheckRun[]>(CASES.map((def) => [def.id, []]));
	for (let round = 0; round < ROUNDS; round += 1) {
		for (const [order, def] of rotate(CASES, round).entries()) {
			const item = prepared.get(def.id);
			if (item === undefined) continue;
			const result = await run(join(item.copyDir, "node_modules", ".bin", "tsc"), ["--noEmit"], {
				cwd: item.copyDir,
				timeoutMs: 120_000,
			});
			const ok = result.code === 0 && !result.timedOut;
			runs.get(def.id)?.push({ round, order, wallMs: result.wallMs, ok, detail: describeFailure(result) });
			log(`${def.id}: type check round ${round + 1} ${ok ? `${result.wallMs} ms` : `FAILED (${describeFailure(result)})`}`);
		}
	}
	return runs;
}

async function startupRounds(prepared: Map<string, Prepared>): Promise<Map<string, Awaited<ReturnType<typeof runProbe>>[]>> {
	const runs = new Map<string, Awaited<ReturnType<typeof runProbe>>[]>(CASES.map((def) => [def.id, []]));
	for (let round = 0; round < ROUNDS; round += 1) {
		for (const [order, def] of rotate(CASES, round).entries()) {
			const item = prepared.get(def.id);
			if (item === undefined) continue;
			const runsDir = join(item.copyDir, "runs");
			await rm(runsDir, { recursive: true, force: true });
			await mkdir(join(runsDir, `run-${round}`), { recursive: true });
			log(`${def.id}: startup round ${round + 1} (order ${order + 1})`);
			const record = await runProbe(def, item.copyDir, round, order);
			await rm(runsDir, { recursive: true, force: true });
			runs.get(def.id)?.push(record);
			const detail =
				record.failure ??
				`${record.milestoneMs ?? "—"} ms, peak ${Math.round(record.peak.totalKb / 1024)} MiB, ${record.peak.processes} processes`;
			log(`${def.id}: startup round ${round + 1} ${record.ok ? "ok" : "FAILED"}: ${detail}`);
		}
	}
	return runs;
}

function sourceIntegrity(
	before: readonly { hash: string; files: number }[],
	after: readonly { hash: string; files: number }[],
): Evidence["sourceIntegrity"] {
	const unchanged = before.length === after.length && before.every((item, index) => item.hash === after[index]?.hash);
	return {
		files: after.reduce((sum, item) => sum + item.files, 0),
		unchanged,
		hash: before.map((item) => item.hash.slice(0, 12)).join(" "),
	};
}

async function main(): Promise<void> {
	if (process.argv.includes("--clean")) {
		await clean();
		return;
	}
	await mkdir(WORK, { recursive: true });
	await mkdir(RESULTS, { recursive: true });
	// Keep Spotlight off the disposable copies: indexing a gigabyte of node_modules
	// during a timing run would measure the indexer, not the spikes.
	await writeFile(join(WORK, ".metadata_never_index"), "");

	const env = await environment();
	log(`environment: ${String(env.node)} on ${String(env.platform)} ${String(env.arch)}`);
	const loadStart = Math.round(loadavg()[0] * 100) / 100;
	const hashesBefore = await Promise.all(CASES.map((def: CaseDef) => hashSource(def.sourceDir)));
	const prepared = await prepareAll();
	const loadAfterPrepare = Math.round(loadavg()[0] * 100) / 100;
	const typeRuns = await typeCheckRounds(prepared);
	const loadAfterTypeCheck = Math.round(loadavg()[0] * 100) / 100;
	const startupRuns = await startupRounds(prepared);
	const loadAfterStartup = Math.round(loadavg()[0] * 100) / 100;
	const hashesAfter = await Promise.all(CASES.map((def: CaseDef) => hashSource(def.sourceDir)));
	const integrity = sourceIntegrity(hashesBefore, hashesAfter);

	const cases: CaseEvidence[] = CASES.map((def) => {
		const item = prepared.get(def.id);
		if (item === undefined) throw new Error(`missing prepared case ${def.id}`);
		return buildCase(
			{
				def: { id: def.id, name: def.name, label: def.label, probeName: def.probeName },
				directDependencies: item.directDependencies,
				lockfile: item.lockfile,
				install: item.install,
				footprint: item.footprint,
			},
			typeRuns.get(def.id) ?? [],
			startupRuns.get(def.id) ?? [],
		);
	});

	const evidence: Evidence = {
		spike: "S09 local development costs for S02, S03 and S04",
		measuredAt: String(env.measuredAt),
		environment: env,
		protocol: {
			rounds: ROUNDS,
			order: "rotated each round: 02,03,04 then 03,04,02 then 04,02,03",
			install: `npm ${INSTALL_ARGS.join(" ")}`,
			typeCheck: "node_modules/.bin/tsc --noEmit, fresh process, wall clock",
			startup: "node_modules/.bin/tsx s09-probe.ts, process uptime at the milestone",
			holdAfterMilestoneMs: HOLD_AFTER_MILESTONE_MS,
			memorySampleIntervalMs: 100,
			memory:
				"sum of RSS for every process the probe started, including the detached Rivet engine, sampled every 100 ms; peak from process start through the steady-state hold",
			cleanup: "SIGKILL of the probe's own process tree only, matched by pid and command name",
		},
		milestone:
			"fresh disposable store: the seed exchange Which book? / The Glass Orchard. is persisted and readable, ready for the meeting turn",
		sourceIntegrity: integrity,
		loadAverage1m: {
			start: loadStart,
			afterPrepare: loadAfterPrepare,
			afterTypeCheck: loadAfterTypeCheck,
			afterStartup: loadAfterStartup,
		},
		cases,
		ok: integrity.unchanged && cases.every((item) => item.install.ok && item.typeCheck.medianMs !== null && item.startup.ok),
	};

	const serialized = JSON.stringify(evidence, null, 2).replaceAll(WORK, "<work>").replaceAll(REPO_ROOT, "<repo>");
	await writeFile(join(RESULTS, "evidence.json"), `${serialized}\n`);
	printSummary(evidence);
	console.log(`\nevidence: results/evidence.json`);
	if (!evidence.ok) {
		console.error("\n[s09] one or more measurements failed or the source packages changed; see evidence.json");
		process.exitCode = 1;
	}
}

await main();
