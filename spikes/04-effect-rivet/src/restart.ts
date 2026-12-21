import { readFile, rename, writeFile } from "node:fs/promises";
import { Effect, Option } from "effect";
import { MEETING, MEETING_ANSWER, SEED } from "./bookclub.js";
import { log, startCase, stopCase, type EngineContext } from "./engine.js";
import {
	attach,
	current,
	interrupt,
	waitFrames,
	waitLive,
	waitText,
	withTimeout,
	type Reader,
} from "./observe.js";
import { makeChat, type ChatFailure, type ChatShape, type Event, type Recorder } from "./service.js";

/**
 * D. Kill only the disposable child process during the blocked turn, then
 * reopen the same store through the same service in a new process.
 */

type Report = Record<string, unknown>;

function arg(name: string): string | undefined {
	const index = process.argv.indexOf(`--${name}`);
	return index === -1 ? undefined : process.argv[index + 1];
}

function required(name: string): string {
	const value = arg(name);
	if (value === undefined) throw new Error(`missing --${name}`);
	return value;
}

async function writeReport(path: string, value: Report): Promise<void> {
	await writeFile(`${path}.tmp`, `${JSON.stringify(value, null, 2)}\n`);
	await rename(`${path}.tmp`, path);
}

const liveDocText = (doc: unknown): string => {
	const generation = (doc as { generation?: { message?: { content?: unknown } } } | null)?.generation;
	const content = generation?.message?.content;
	if (!Array.isArray(content)) return "";
	return content
		.map((block) =>
			(block as { type?: string; text?: string }).type === "text"
				? ((block as { text?: string }).text ?? "")
				: "",
		)
		.join("");
};

const snapshot = (chat: ChatShape, reader: Reader) =>
	Effect.gen(function*() {
		const visible = yield* withTimeout("the first snapshot", waitFrames(reader, 1), "10 seconds");
		return {
			visibleText: visible.text,
			liveText: visible.live ? visible.text : null,
			entries: yield* chat.main.entries,
			context: yield* chat.main.history,
		};
	});

type Deps = { engine: EngineContext; chat: ChatShape; events: Event[] };

const start = (deps: Deps): Effect.Effect<Report, ChatFailure, never> =>
	Effect.gen(function*() {
		yield* deps.chat.main.ask(SEED);
		const reader = yield* attach(deps.chat.main);
		const askFiber = yield* Effect.forkChild(deps.chat.main.ask(MEETING));
		yield* withTimeout("the blocked prefix Tuesday", waitLive(reader, "Tuesday"), "30 seconds");
		// Pi commits progress every 100 ms but stores it within about one second.
		// Read the live document until it holds the prefix, so the kill lands after
		// a persisted prefix rather than only after a visible one.
		const persisted = yield* Effect.gen(function*() {
			let doc: unknown = null;
			const deadline = Date.now() + 5_000;
			while (Date.now() < deadline) {
				doc = yield* Effect.promise(() =>
					deps.engine.handle.harness
						.snapshot("pi.live", deps.engine.rootId)
						.catch(() => null),
				);
				if (liveDocText(doc) === "Tuesday") return { ok: true, doc };
				yield* Effect.sleep("100 millis");
			}
			return { ok: false, doc };
		});
		const submissionId = deps.events
			.filter((event) => event.event === "submitted")
			.map((event) => String(event.submissionId))
			.at(-1);
		const report: Report = {
			phase: "blocked",
			at: Date.now(),
			pid: process.pid,
			rootId: String(deps.engine.rootId),
			submissionId,
			prefix: (yield* current(reader)).text,
			persistedPrefix: persisted.ok,
			persistedLiveDoc: persisted.doc,
			attempts: deps.engine.model.attempts(MEETING),
			...(yield* snapshot(deps.chat, reader)),
		};
		yield* Effect.sync(() => log("blocked report written; waiting to be killed"));
		return report;
	});

const resume = (deps: Deps, startReport: Report): Effect.Effect<Report, ChatFailure, never> =>
	Effect.gen(function*() {
		const reader = yield* attach(deps.chat.main);
		const timedOut = yield* waitLive(reader, "Tuesday").pipe(
			Effect.timeoutOption("90 seconds"),
			Effect.map(Option.isNone),
		);
		const preRelease = {
			...(yield* snapshot(deps.chat, reader)),
			attempts: deps.engine.model.attempts(MEETING),
			timedOut,
		};
		if (timedOut) {
			return {
				phase: "resume-timeout",
				at: Date.now(),
				pid: process.pid,
				preRelease,
				calls: deps.engine.model.calls,
			};
		}
		deps.engine.model.gate.open();
		const submission = yield* withTimeout(
			"the recovered submission",
			deps.chat.main.settle(String(startReport.submissionId)),
			"60 seconds",
		);
		yield* withTimeout("the recovered answer", waitText(reader, MEETING_ANSWER), "15 seconds");
		const final = yield* snapshot(deps.chat, reader);
		yield* interrupt(reader);
		return {
			phase: "resumed",
			at: Date.now(),
			pid: process.pid,
			rootId: String(deps.engine.rootId),
			submitted: false,
			submission,
			preRelease,
			final,
			calls: deps.engine.model.calls,
		};
	});

const verify = (deps: Deps): Effect.Effect<Report, ChatFailure, never> =>
	Effect.gen(function*() {
		const reader = yield* attach(deps.chat.main);
		const before = yield* snapshot(deps.chat, reader);
		yield* Effect.sleep("2 seconds");
		const after = yield* snapshot(deps.chat, reader);
		yield* interrupt(reader);
		return {
			phase: "verified",
			at: Date.now(),
			pid: process.pid,
			rootId: String(deps.engine.rootId),
			calls: deps.engine.model.calls.length,
			before,
			after,
			changed: JSON.stringify(before) !== JSON.stringify(after),
		};
	});

const phase = required("phase");
const dataDir = required("data-dir");
const reportPath = required("report");
const port = Number(required("port"));
const startReportPath = arg("start-report");
const startReport =
	startReportPath === undefined
		? undefined
		: (JSON.parse(await readFile(startReportPath, "utf8")) as Report);

const engine = await startCase("d-restart", {
	dataDir,
	port,
	keepData: phase !== "start",
	logPath: required("log"),
});
const events: Event[] = [];
const record: Recorder = (event) => {
	events.push({ ...event, at: Date.now() });
};
const chat = makeChat({ client: engine.client, handle: engine.handle, rootId: engine.rootId, record });

try {
	const program =
		phase === "start"
			? start({ engine, chat, events })
			: phase === "resume"
				? resume({ engine, chat, events }, startReport ?? {})
				: phase === "verify"
					? verify({ engine, chat, events })
					: Effect.die(new Error(`unknown phase ${phase}`));
	const report = await Effect.runPromise(program);
	await writeReport(reportPath, report);
	log(`${phase} report written`);
	// The start phase waits here for the parent to SIGKILL this process.
	if (phase === "start") await new Promise(() => {});
} catch (error) {
	console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
	process.exitCode = 1;
} finally {
	await stopCase(engine);
}
await new Promise((resolve) => process.stdout.write("", resolve));
process.exit(process.exitCode ?? 0);
