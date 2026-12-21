import { spawn } from "node:child_process";
import { join } from "node:path";
import { sleep, run } from "./exec.js";
import type { CaseDef } from "./cases.js";

export type ProcessSample = { readonly pid: number; readonly rssKb: number; readonly name: string };

type Proc = ProcessSample & { readonly ppid: number; readonly pgid: number };

export type PeakMemory = {
	readonly totalKb: number;
	readonly nodeKb: number;
	readonly engineKb: number | null;
	readonly otherKb: number;
	readonly processes: number;
	readonly atMs: number;
	readonly top: readonly ProcessSample[];
	readonly samples: number;
};

export type ProbeRun = {
	readonly round: number;
	readonly order: number;
	readonly ok: boolean;
	readonly timedOut: boolean;
	readonly milestoneMs: number | null;
	readonly phases: Readonly<Record<string, number>>;
	readonly totalWallMs: number;
	readonly checks: ReadonlyArray<{ readonly label: string; readonly ok: boolean; readonly detail?: unknown }>;
	readonly peak: PeakMemory;
	readonly leftoversKilled: number;
	readonly failure?: string;
};

const SAMPLE_INTERVAL_MS = 100;

type Class = "node" | "engine" | "other";

const classify = (name: string): Class => {
	if (/rivet|engine/i.test(name)) return "engine";
	const base = name.slice(name.lastIndexOf("/") + 1).replaceAll("(", "").replaceAll(")", "");
	if (base === "node" || base.startsWith("node")) return "node";
	return "other";
};

async function snapshot(): Promise<Proc[]> {
	const result = await run("ps", ["-Ao", "pid=,ppid=,pgid=,rss=,comm="], {
		cwd: "/",
		timeoutMs: 5_000,
		maxOutputBytes: 8_388_608,
	});
	if (result.code !== 0) return [];
	const procs: Proc[] = [];
	for (const line of result.stdout.split("\n")) {
		const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/.exec(line);
		if (match === null) continue;
		procs.push({
			pid: Number(match[1]),
			ppid: Number(match[2]),
			pgid: Number(match[3]),
			rssKb: Number(match[4]),
			name: match[5]?.trim() ?? "",
		});
	}
	return procs;
}

/**
 * The probe and everything it started. RivetKit spawns its engine detached, so
 * the engine has its own process group and must be found through the parent
 * chain, then its group added.
 */
function tracked(all: readonly Proc[], root: number): Proc[] {
	const selected = new Set<number>();
	for (const proc of all) if (proc.pgid === root) selected.add(proc.pid);
	let grew = true;
	while (grew) {
		grew = false;
		for (const proc of all) {
			if (selected.has(proc.pid)) continue;
			if (selected.has(proc.ppid)) {
				selected.add(proc.pid);
				grew = true;
			}
		}
	}
	const groups = new Set(all.filter((proc) => selected.has(proc.pid)).map((proc) => proc.pgid));
	for (const proc of all) if (groups.has(proc.pgid)) selected.add(proc.pid);
	return all.filter((proc) => selected.has(proc.pid));
}

/** Kill only processes this run started, matched by pid and command name. */
async function stopTracked(seen: ReadonlyMap<number, string>): Promise<number> {
	if (seen.size === 0) return 0;
	const live = (await snapshot()).filter((proc) => seen.get(proc.pid) === proc.name);
	if (live.length === 0) return 0;
	for (const proc of live) {
		try {
			if (proc.pgid === proc.pid) process.kill(-proc.pid, "SIGKILL");
			else process.kill(proc.pid, "SIGKILL");
		} catch {
			// Already gone.
		}
	}
	for (let attempt = 0; attempt < 50; attempt += 1) {
		await sleep(100);
		const now = await snapshot();
		if (!now.some((proc) => seen.get(proc.pid) === proc.name)) break;
	}
	return live.length;
}

const emptyPeak = (): PeakMemory => ({
	totalKb: 0,
	nodeKb: 0,
	engineKb: null,
	otherKb: 0,
	processes: 0,
	atMs: 0,
	top: [],
	samples: 0,
});

/**
 * Run one probe process and sample every process it started, so a detached
 * child engine is counted. Kills only those processes on timeout or exit.
 */
export async function runProbe(def: CaseDef, copyDir: string, round: number, order: number): Promise<ProbeRun> {
	const args = def.args(copyDir, round);
	const startedAt = Date.now();
	const child = spawn(join(copyDir, "node_modules", ".bin", "tsx"), [def.probeName, ...args], {
		cwd: copyDir,
		detached: true,
		stdio: ["ignore", "pipe", "pipe"],
		env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
	});
	const pgid = child.pid;
	let stdout = "";
	let stderr = "";
	let timedOut = false;
	let peak = emptyPeak();
	let samples = 0;
	const seen = new Map<number, string>();
	let sampling = true;

	const sampleLoop = (async () => {
		while (sampling && pgid !== undefined) {
			const procs = tracked(await snapshot(), pgid);
			samples += 1;
			for (const proc of procs) seen.set(proc.pid, proc.name);
			if (procs.length > 0) {
				const total = procs.reduce((sum, proc) => sum + proc.rssKb, 0);
				if (total > peak.totalKb) {
					const byClass = { node: 0, engine: 0, other: 0 };
					for (const proc of procs) byClass[classify(proc.name)] += proc.rssKb;
					peak = {
						totalKb: total,
						nodeKb: byClass.node,
						engineKb: procs.some((proc) => classify(proc.name) === "engine") ? byClass.engine : null,
						otherKb: byClass.other,
						processes: procs.length,
						atMs: Date.now() - startedAt,
						top: [...procs].sort((a, b) => b.rssKb - a.rssKb).slice(0, 5).map((proc) => ({ pid: proc.pid, rssKb: proc.rssKb, name: proc.name })),
						samples,
					};
				}
			}
			await sleep(SAMPLE_INTERVAL_MS);
		}
	})();

	child.stdout?.on("data", (chunk: Buffer) => {
		if (stdout.length < 65_536) stdout += chunk.toString();
		// The marker is printed after the steady-state hold; teardown is not a
		// startup cost, so the peak stops here.
		if (stdout.includes("S09PROBE ")) sampling = false;
	});
	child.stderr?.on("data", (chunk: Buffer) => {
		if (stderr.length < 65_536) stderr += chunk.toString();
	});

	const timer = setTimeout(() => {
		timedOut = true;
		if (pgid !== undefined) {
			try {
				process.kill(-pgid, "SIGKILL");
			} catch {
				// Already gone.
			}
		}
	}, def.timeoutMs);

	const exit = await new Promise<{ code: number | null; signal: NodeJS.Signals | null; error?: string }>((resolve) => {
		child.once("error", (error) => resolve({ code: null, signal: null, error: String(error) }));
		child.once("exit", (code, signal) => resolve({ code, signal }));
	});
	clearTimeout(timer);
	const totalWallMs = Date.now() - startedAt;
	sampling = false;
	await sampleLoop;

	const leftoversKilled = await stopTracked(seen);

	const marker = stdout.split("\n").find((line) => line.startsWith("S09PROBE "));
	let parsed: { milestoneMs?: number; phases?: Record<string, number>; checks?: ProbeRun["checks"]; ok?: boolean } | undefined;
	if (marker !== undefined) {
		try {
			parsed = JSON.parse(marker.slice("S09PROBE ".length));
		} catch {
			parsed = undefined;
		}
	}

	const stdoutTail = stdout.replaceAll(copyDir, "<work>").split("\n").filter((line) => line !== "").slice(-6).join(" | ");
	const stderrTail = stderr.replaceAll(copyDir, "<work>").split("\n").filter((line) => line !== "").slice(-10).join(" | ");
	const failure =
		parsed === undefined
			? timedOut
				? `probe timed out after ${def.timeoutMs} ms`
				: `no probe result (exit ${String(exit.code)}${exit.error === undefined ? "" : `, ${exit.error}`}); stdout: ${stdoutTail}; stderr: ${stderrTail}`
			: undefined;

	return {
		round,
		order,
		ok: failure === undefined && parsed?.ok === true && exit.code === 0,
		timedOut,
		milestoneMs: parsed?.milestoneMs ?? null,
		phases: parsed?.phases ?? {},
		totalWallMs,
		checks: parsed?.checks ?? [],
		peak,
		leftoversKilled,
		...(failure === undefined ? {} : { failure }),
	};
}
