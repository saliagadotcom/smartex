import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import {
	boundary,
	complete,
	leave,
	sideQuestion,
	stop,
	type CaseResult,
	type Deps,
} from "./cases.js";
import { RESULTS, startCase, stopCase } from "./engine.js";
import { layer } from "./adapter.js";
import { Chat, type ChatFailure, type Event, type Recorder } from "./chat.js";

const runners: Record<string, (deps: Deps) => Effect.Effect<CaseResult, ChatFailure, Chat>> = {
	A: complete,
	B: leave,
	C: stop,
	E: sideQuestion,
	F: boundary,
};

const name = process.argv[2];
const run = runners[name];
if (run === undefined) {
	console.error(`usage: case-runner.ts <${Object.keys(runners).join("|")}>`);
	process.exit(2);
}

await mkdir(RESULTS, { recursive: true });
const events: Event[] = [];
const record: Recorder = (event) => {
	events.push({ ...event, at: Date.now() });
};

const engine = await startCase(`case-${name}`, { logPath: join(RESULTS, `calls-${name}.jsonl`) });
try {
	const program = run({ engine, events, record }).pipe(
		Effect.provide(
			layer({ handle: engine.handle, accessor: engine.client.agent, rootId: engine.rootId, record }),
		),
	);
	const result = await Effect.runPromise(program);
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
} finally {
	await stopCase(engine);
}
// Rivet's native runtime can leave idle handles behind; the run is over, so leave now.
await new Promise((resolve) => process.stdout.write("", resolve));
process.exit(process.exitCode ?? 0);
