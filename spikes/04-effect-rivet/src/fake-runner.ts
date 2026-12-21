import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import { MEETING, MEETING_ANSWER, SEED, SEED_ANSWER } from "./bookclub.js";
import { converse } from "./consumer.js";
import { makeFake, layer, type FakeCall } from "./fake.js";
import { RESULTS } from "./engine.js";

/**
 * G. The same consumer program against an in-memory service. This process
 * imports no engine, no actor and no Rivet package, and starts no engine.
 */
const calls: FakeCall[] = [];
const chat = makeFake({ [SEED]: SEED_ANSWER, [MEETING]: MEETING_ANSWER }, calls);

const report = await Effect.runPromise(converse([SEED, MEETING]).pipe(Effect.provide(layer(chat))));

const checks = [
	{ label: "seed answer from memory", ok: report.turns[0]?.text === SEED_ANSWER, detail: report.turns[0] },
	{ label: "meeting answer from memory", ok: report.turns[1]?.text === MEETING_ANSWER, detail: report.turns[1] },
	{ label: "consumer read the view", ok: report.visible === MEETING_ANSWER, detail: report.visible },
	{
		label: "consumer used only the service interface",
		ok: calls.length > 0 && calls.every((call) => call.method === "ask"),
		detail: calls,
	},
	{
		label: "no engine was started",
		ok: process.env.RIVETKIT_STORAGE_PATH === undefined && process.env.RIVET_RUN_ENGINE === undefined,
		detail: { storage: process.env.RIVETKIT_STORAGE_PATH ?? null, engine: process.env.RIVET_RUN_ENGINE ?? null },
	},
];

const result = {
	case: "G",
	name: "Fake layer",
	ok: checks.every((check) => check.ok),
	checks,
	observed: { report, calls },
};

await mkdir(RESULTS, { recursive: true });
await writeFile(join(RESULTS, "case-G.json"), `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify({ case: "G", ok: result.ok, failed: checks.filter((c) => !c.ok) }, null, 2));
process.exit(result.ok ? 0 : 1);
