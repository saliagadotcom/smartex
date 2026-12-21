import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const SPIKE_ROOT = fileURLToPath(new URL("../", import.meta.url));
export const WORK = join(SPIKE_ROOT, "work");
export const RESULTS = join(SPIKE_ROOT, "results");

/**
 * One comparable case: a read-only source package, the probe copied into a
 * disposable copy of it, and the paths a fresh run needs.
 */
export type CaseDef = {
	readonly id: "02" | "03" | "04";
	readonly name: string;
	readonly label: string;
	readonly sourceDir: string;
	readonly probeSource: string;
	readonly probeName: string;
	readonly timeoutMs: number;
	/** Fresh per-run paths inside the copy. The harness empties `runs/` around each run. */
	readonly args: (copyDir: string, round: number) => string[];
};

const spike = (name: string): string => join(SPIKE_ROOT, "..", name);

export const CASES: readonly CaseDef[] = [
	{
		id: "02",
		name: "S02 Effect Chat, app-owned turn record",
		label: "spikes/02-effect-chat",
		sourceDir: spike("02-effect-chat"),
		probeSource: join(SPIKE_ROOT, "probes", "probe-02-app.ts"),
		probeName: "s09-probe.ts",
		timeoutMs: 60_000,
		args: (copyDir, round) => [join(copyDir, "runs", `run-${round}`, "store.sqlite")],
	},
	{
		id: "03",
		name: "S03 Rivet Agents, native client",
		label: "spikes/03-rivet-chat",
		sourceDir: spike("03-rivet-chat"),
		probeSource: join(SPIKE_ROOT, "probes", "probe-03-rivet.ts"),
		probeName: "s09-probe.ts",
		timeoutMs: 180_000,
		args: (copyDir, round) => [
			join(copyDir, "runs", `run-${round}`, "data"),
			join(copyDir, "runs", `run-${round}`, "calls.jsonl"),
		],
	},
	{
		id: "04",
		name: "S04 Effect service over Rivet",
		label: "spikes/04-effect-rivet",
		sourceDir: spike("04-effect-rivet"),
		probeSource: join(SPIKE_ROOT, "probes", "probe-04-hybrid.ts"),
		probeName: "s09-probe.ts",
		timeoutMs: 180_000,
		args: (copyDir, round) => [
			join(copyDir, "runs", `run-${round}`, "data"),
			join(copyDir, "runs", `run-${round}`, "calls.jsonl"),
		],
	},
];

/** Files copied from a source package. Everything else, including node_modules and results, stays out. */
export const COPY_ENTRIES = ["package.json", "package-lock.json", "tsconfig.json", "src"] as const;

/** Rotate the order each round so no case always runs first or last. */
export function rotate<T>(items: readonly T[], round: number): T[] {
	const offset = round % items.length;
	return [...items.slice(offset), ...items.slice(0, offset)];
}
