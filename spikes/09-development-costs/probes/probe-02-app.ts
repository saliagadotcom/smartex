// S09 probe, copied into a disposable copy of spikes/02-effect-chat.
// Measures process start -> app store open -> seed exchange persisted in app rows.
import { Effect, Layer } from "effect";
import { SqliteClient } from "@effect/sql-sqlite-node";
import { layer as AppArmLayer } from "./src/app/appArm.js";
import { Arm } from "./src/app/arm.js";
import { Store } from "./src/app/store.js";
import { makeControl, makeLayer } from "./src/model.js";

const uptimeMs = (): number => Math.round(process.uptime() * 1000);
const phases: Record<string, number> = { moduleLoad: uptimeMs() };

const filename = process.argv[2];
if (filename === undefined) {
	console.error("usage: s09-probe.ts <sqlite-file>");
	process.exit(2);
}

// The same app arm and scripted provider the S02 matrix uses. No release file:
// the seed is answered with generateText, so no simulated pause is involved.
const model = makeLayer(makeControl(""));
const layer = AppArmLayer.pipe(Layer.provide(Store.layer), Layer.provide(model)).pipe(
	Layer.provide(SqliteClient.layer({ filename, busyTimeout: "1 second" })),
);

const program = Effect.gen(function* () {
	const arm = yield* Arm;
	const chat = yield* arm.open;
	phases.storeOpen = uptimeMs();
	yield* arm.seed(chat);
	const history = yield* arm.history(chat);
	const turns = yield* arm.turns;
	phases.seedPersisted = uptimeMs();
	return { history, turns };
});

try {
	const result = await Effect.runPromise(program.pipe(Effect.provide(layer)));
	const checks = [
		{
			label: "seed history is the scripted exchange",
			ok:
				result.history.length === 2 &&
				result.history[0]?.role === "user" &&
				result.history[0]?.text === "Which book?" &&
				result.history[1]?.role === "assistant" &&
				result.history[1]?.text === "The Glass Orchard.",
			detail: result.history,
		},
		{
			label: "one complete seed turn with one attempt",
			ok:
				result.turns.length === 1 &&
				result.turns[0]?.status === "complete" &&
				result.turns[0]?.providerAttempts === 1,
			detail: result.turns,
		},
	];
	// Keep the store open briefly so the peak memory sample covers steady state.
	await new Promise((resolve) => setTimeout(resolve, 1_500));
	console.log(
		`S09PROBE ${JSON.stringify({ milestoneMs: phases.seedPersisted, phases, checks, ok: checks.every((check) => check.ok) })}`,
	);
} catch (error) {
	console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
	process.exitCode = 1;
}
// The store can hold handles after the run; flush the marker, then leave.
await new Promise((resolve) => process.stdout.write("", resolve));
process.exit(process.exitCode ?? 0);
