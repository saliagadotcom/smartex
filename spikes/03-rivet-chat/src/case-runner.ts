import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runComplete, runLeave, runSideQuestion, runStop, type CaseResult } from "./cases.js";
import { RESULTS } from "./driver.js";

const runners: Record<string, () => Promise<CaseResult>> = {
	A: runComplete,
	B: runLeave,
	C: runStop,
	E: runSideQuestion,
};

const name = process.argv[2];
const run = runners[name];
if (run === undefined) {
	console.error(`usage: case-runner.ts <${Object.keys(runners).join("|")}>`);
	process.exit(2);
}

await mkdir(RESULTS, { recursive: true });
try {
	const result = await run();
	await writeFile(join(RESULTS, `case-${name}.json`), `${JSON.stringify(result, null, 2)}\n`);
	const failed = result.checks.filter((check) => !check.ok);
	console.log(
		JSON.stringify(
			{
				case: result.case,
				ok: result.ok,
				wallMs: result.wallMs,
				failed: failed.map((check) => ({ label: check.label, detail: check.detail })),
			},
			null,
			2,
		),
	);
	process.exitCode = result.ok ? 0 : 1;
} catch (error) {
	console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
	process.exitCode = 1;
}
// Rivet's native runtime can leave idle handles behind; the run is over, so leave now.
await new Promise((resolve) => process.stdout.write("", resolve));
process.exit(process.exitCode ?? 0);
