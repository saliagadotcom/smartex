// S09 probe, copied into a disposable copy of spikes/03-rivet-chat.
// Measures process start -> engine healthy -> actor ready -> seed settled.
import { contextMessages, freePort, seed, sleep, startCase, stopCase } from "./src/driver.js";

const uptimeMs = (): number => Math.round(process.uptime() * 1000);
const phases: Record<string, number> = { moduleLoad: uptimeMs() };

const [, , dataDir, logPath] = process.argv;
if (dataDir === undefined || logPath === undefined) {
	console.error("usage: s09-probe.ts <data-dir> <call-log>");
	process.exit(2);
}

// Watch the engine's own HTTP health route so engine boot is timed separately
// from the actor. The driver picks the same port it is given.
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

let engine: Awaited<ReturnType<typeof startCase>>;
try {
	engine = await startCase("s09", { dataDir, logPath, port });
} finally {
	watching = false;
}
await healthWatch;
phases.actorReady = uptimeMs();

try {
	const settled = await seed(engine);
	const messages = await contextMessages(engine);
	phases.seedPersisted = uptimeMs();
	const checks = [
		{ label: "seed submission settled done", ok: settled.record.status === "done", detail: settled.record.status },
		{
			label: "context holds the scripted exchange",
			ok:
				messages.length === 2 &&
				messages[0]?.role === "user" &&
				messages[0]?.text === "Which book?" &&
				messages[1]?.role === "assistant" &&
				messages[1]?.text === "The Glass Orchard.",
			detail: messages,
		},
	];
	// Keep the engine alive briefly so the peak sample covers its steady state.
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
