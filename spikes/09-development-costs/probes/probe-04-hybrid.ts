// S09 probe, copied into a disposable copy of spikes/04-effect-rivet.
// Measures process start -> engine healthy -> actor ready -> seed settled through
// the Effect service.
import { Effect } from "effect";
import { SEED, SEED_ANSWER } from "./src/bookclub.js";
import { freePort, sleep, startCase, stopCase } from "./src/engine.js";
import { Chat, layer, silent } from "./src/service.js";

const uptimeMs = (): number => Math.round(process.uptime() * 1000);
const phases: Record<string, number> = { moduleLoad: uptimeMs() };

const [, , dataDir, logPath] = process.argv;
if (dataDir === undefined || logPath === undefined) {
	console.error("usage: s09-probe.ts <data-dir> <call-log>");
	process.exit(2);
}

const port = await freePort();
let watching = true;
const healthWatch = (async () => {
	while (watching && phases.engineHealthy === undefined) {
		try {
			const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(250) });
			if (response.ok) {
				phases.engineHealthy = uptimeMs();
				return;
			}
		} catch {
			// Not listening yet.
		}
		await sleep(100);
	}
})();

const engine = await startCase("s09", { dataDir, logPath, port });
watching = false;
await healthWatch;
phases.actorReady = uptimeMs();

try {
	const program = Effect.gen(function* () {
		const chat = yield* Chat;
		const seeded = yield* chat.main.ask(SEED);
		const history = yield* chat.main.history;
		phases.seedPersisted = uptimeMs();
		return { seeded, history };
	});
	const result = await Effect.runPromise(
		program.pipe(
			Effect.provide(layer({ client: engine.client, handle: engine.handle, rootId: engine.rootId, record: silent })),
		),
	);
	const checks = [
		{
			label: "seed settled done with the scripted answer",
			ok: result.seeded.status === "done" && result.seeded.text === SEED_ANSWER,
			detail: result.seeded,
		},
		{
			label: "history holds the scripted exchange",
			ok:
				result.history.length === 2 &&
				result.history[0]?.role === "user" &&
				result.history[0]?.text === SEED &&
				result.history[1]?.role === "assistant" &&
				result.history[1]?.text === SEED_ANSWER,
			detail: result.history,
		},
	];
	await new Promise((resolve) => setTimeout(resolve, 1_500));
	console.log(
		`S09PROBE ${JSON.stringify({ milestoneMs: phases.seedPersisted, phases, checks, ok: checks.every((check) => check.ok) })}`,
	);
} finally {
	await stopCase(engine);
}
// Rivet's native runtime can leave idle handles behind; the run is over, so leave.
await new Promise((resolve) => process.stdout.write("", resolve));
process.exit(0);
