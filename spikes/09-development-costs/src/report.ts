import type { Footprint, InstallResult, LockfileStats } from "./prepare.js";
import type { ProbeRun } from "./probe.js";

export type TypeCheckRun = {
	readonly round: number;
	readonly order: number;
	readonly wallMs: number;
	readonly ok: boolean;
	readonly detail: string;
};

export type CaseEvidence = {
	readonly id: string;
	readonly name: string;
	readonly package: string;
	readonly directDependencies: Record<string, string>;
	readonly lockfile: LockfileStats;
	readonly install: InstallResult;
	readonly footprint: Footprint;
	readonly typeCheck: { readonly command: string; readonly runs: readonly TypeCheckRun[]; readonly medianMs: number | null };
	readonly startup: {
		readonly probe: string;
		readonly runs: readonly ProbeRun[];
		readonly medianMilestoneMs: number | null;
		readonly medianPhases: Record<string, number | null>;
		readonly medianPeakTotalKb: number | null;
		readonly medianPeakEngineKb: number | null;
		readonly ok: boolean;
	};
};

export type Evidence = {
	readonly spike: string;
	readonly measuredAt: string;
	readonly environment: Record<string, string | number>;
	readonly protocol: Record<string, string | number>;
	readonly milestone: string;
	readonly sourceIntegrity: { readonly files: number; readonly unchanged: boolean; readonly hash: string };
	readonly loadAverage1m: {
		readonly start: number;
		readonly afterPrepare: number;
		readonly afterTypeCheck: number;
		readonly afterStartup: number;
	};
	readonly cases: readonly CaseEvidence[];
	readonly ok: boolean;
};

export const median = (values: readonly number[]): number | null => {
	if (values.length === 0) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1 ? (sorted[middle] ?? null) : Math.round(((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2);
};

const medianOfNullable = (values: readonly (number | null)[]): number | null =>
	median(values.filter((value): value is number => value !== null));

const pad = (text: string, width: number): string => text.padEnd(width);
const num = (value: number): string => value.toLocaleString("en-US");

export const formatMs = (ms: number | null): string => (ms === null ? "—" : `${num(ms)} ms`);
export const formatMiB = (kb: number | null): string => (kb === null ? "—" : `${num(Math.round(kb / 1024))} MiB`);
export const formatBytes = (bytes: number | null): string => (bytes === null ? "—" : `${num(Math.round(bytes / 1024 / 1024))} MiB`);

const row = (cells: readonly string[], widths: readonly number[]): string =>
	cells.map((cell, index) => pad(cell, widths[index] ?? 0)).join("  ");

export function printSummary(evidence: Evidence): void {
	const cases = evidence.cases;
	const widths = [4, 34, 6, 8, 9, 7, 6, 12, 10, 7];
	const header = row(["case", "package", "direct", "entries", "prod/dev", "unique", "bins", "install", "footprint", "files"], widths);
	console.log("dependencies and installed footprint");
	console.log(header);
	console.log("-".repeat(header.length));
	for (const item of cases) {
		console.log(
			row(
				[
					item.id,
					item.package,
					String(Object.keys(item.directDependencies).length),
					String(item.lockfile.entries),
					`${item.lockfile.prod}/${item.lockfile.dev}`,
					String(item.lockfile.uniqueNames),
					String(item.lockfile.platformBins.length),
					`${num(item.install.wallMs)} ms`,
					formatBytes(item.footprint.bytes),
					num(item.footprint.files),
				],
				widths,
			),
		);
	}

	console.log("\ntype check: node_modules/.bin/tsc --noEmit, ms, in run order");
	console.log(row(["case", "round 1", "round 2", "round 3", "median"], [4, 9, 9, 9, 9]));
	for (const item of cases) {
		const byRound = [...item.typeCheck.runs].sort((a, b) => a.round - b.round).map((runItem) => formatMs(runItem.wallMs));
		console.log(row([item.id, ...byRound, formatMs(item.typeCheck.medianMs)], [4, 9, 9, 9, 9]));
	}

	console.log("\nstartup to the milestone: process start -> seed exchange readable, ms, in run order");
	console.log(row(["case", "round 1", "round 2", "round 3", "median", "engine ready", "peak RSS", "peak engine"], [4, 9, 9, 9, 9, 13, 10, 12]));
	for (const item of cases) {
		const byRound = [...item.startup.runs].sort((a, b) => a.round - b.round).map((runItem) => formatMs(runItem.milestoneMs));
		console.log(
			row(
				[
					item.id,
					...byRound,
					formatMs(item.startup.medianMilestoneMs),
					formatMs(item.startup.medianPhases.engineHealthy ?? null),
					formatMiB(item.startup.medianPeakTotalKb),
					formatMiB(item.startup.medianPeakEngineKb),
				],
				[4, 9, 9, 9, 9, 13, 10, 12],
			),
		);
	}

	const failed = cases.filter((item) => !item.startup.ok || item.typeCheck.medianMs === null || !item.install.ok);
	if (failed.length > 0) {
		console.log(`\nfailed or unmeasured: ${failed.map((item) => item.id).join(", ")}`);
		for (const item of failed) {
			for (const runItem of item.startup.runs) if (runItem.failure !== undefined) console.log(`  ${item.id} round ${runItem.round + 1}: ${runItem.failure}`);
			if (!item.install.ok) console.log(`  ${item.id} install: ${item.install.detail}`);
		}
	}
}

export function buildCase(
	base: {
		readonly def: { readonly id: string; readonly name: string; readonly label: string; readonly probeName: string };
		readonly directDependencies: Record<string, string>;
		readonly lockfile: LockfileStats;
		readonly install: InstallResult;
		readonly footprint: Footprint;
	},
	typeCheckRuns: readonly TypeCheckRun[],
	startupRuns: readonly ProbeRun[],
): CaseEvidence {
	const phaseKeys = [...new Set(startupRuns.flatMap((runItem) => Object.keys(runItem.phases)))];
	const medianPhases: Record<string, number | null> = {};
	for (const key of phaseKeys) medianPhases[key] = medianOfNullable(startupRuns.map((runItem) => runItem.phases[key] ?? null));
	const passing = startupRuns.filter((runItem) => runItem.ok);
	return {
		id: base.def.id,
		name: base.def.name,
		package: base.def.label,
		directDependencies: base.directDependencies,
		lockfile: base.lockfile,
		install: base.install,
		footprint: base.footprint,
		typeCheck: {
			command: "node_modules/.bin/tsc --noEmit",
			runs: typeCheckRuns,
			medianMs: typeCheckRuns.every((runItem) => runItem.ok) ? median(typeCheckRuns.map((runItem) => runItem.wallMs)) : null,
		},
		startup: {
			probe: base.def.probeName,
			runs: startupRuns,
			medianMilestoneMs: passing.length === startupRuns.length ? median(passing.map((runItem) => runItem.milestoneMs ?? 0)) : null,
			medianPhases,
			medianPeakTotalKb: median(startupRuns.map((runItem) => runItem.peak.totalKb)),
			medianPeakEngineKb: medianOfNullable(startupRuns.map((runItem) => runItem.peak.engineKb)),
			ok: startupRuns.every((runItem) => runItem.ok) && startupRuns.length === 3,
		},
	};
}
