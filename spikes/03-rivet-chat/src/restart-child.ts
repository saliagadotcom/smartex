import { readFile, rename, writeFile } from "node:fs/promises";
import { MEETING, MEETING_ANSWER } from "./cases.js";
import {
	contextMessages,
	entries,
	log,
	messageViews,
	seed,
	sleep,
	startCase,
	stopCase,
	submit,
	waitFor,
	waitForSettled,
	type CaseContext,
} from "./driver.js";
import { Reader } from "./reader.js";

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

function history(records: readonly any[]): unknown[] {
	return records.map((entry) => ({
		id: entry.id,
		kind: entry.kind,
		messages: messageViews(entry.model ?? []),
	}));
}

async function snapshot(context: CaseContext, reader?: Reader): Promise<Report> {
	const records = await entries(context);
	return {
		entries: history(records),
		context: await contextMessages(context),
		visibleText: reader?.text() ?? null,
		liveText: reader?.liveText() ?? null,
	};
}

function liveDocText(doc: unknown): string {
	const generation = (doc as { generation?: { message?: { content?: unknown } } } | null)?.generation;
	const content = generation?.message?.content;
	if (!Array.isArray(content)) return "";
	return content
		.map((block) => (block as { type?: string; text?: string }).type === "text" ? ((block as { text?: string }).text ?? "") : "")
		.join("");
}

async function start(context: CaseContext, reportPath: string): Promise<void> {
	await seed(context);
	const reader = await Reader.attach(context.handle, context.rootId);
	const submissionId = await submit(context, MEETING);
	await waitFor("the blocked prefix Tuesday", () => (reader.liveText() === "Tuesday" ? true : undefined), 30_000);
	// Pi commits progress every 100 ms but stores it within about one second.
	// Read the live document until it holds the prefix, so the kill lands after
	// a persisted prefix rather than only after a visible one.
	const persisted = await waitFor(
		"the persisted live prefix Tuesday",
		async () => {
			const doc = await context.handle.harness.snapshot("pi.live", context.rootId);
			return liveDocText(doc) === "Tuesday" ? doc : undefined;
		},
		5_000,
	)
		.then((doc) => ({ ok: true, doc }))
		.catch(() => ({ ok: false, doc: null }));
	const report = {
		phase: "blocked",
		at: Date.now(),
		pid: process.pid,
		rootId: String(context.rootId),
		submissionId,
		prefix: reader.liveText(),
		persistedPrefix: persisted.ok,
		persistedLiveDoc: persisted.doc,
		attempts: context.model.attempts(MEETING),
		...(await snapshot(context, reader)),
	};
	await writeReport(reportPath, report);
	log("blocked report written; waiting to be killed");
	// The parent kills this process and its engine. Nothing else should run.
	await new Promise(() => {});
}

async function resume(context: CaseContext, reportPath: string, startReport: Report): Promise<void> {
	const reader = await Reader.attach(context.handle, context.rootId);
	const timedOut = await waitFor(
		"the retried live prefix Tuesday",
		() => (reader.liveText() === "Tuesday" ? true : undefined),
		90_000,
	)
		.then(() => false)
		.catch(() => true);
	const preRelease = {
		...(await snapshot(context, reader)),
		attempts: context.model.attempts(MEETING),
		timedOut,
	};
	if (timedOut) {
		await writeReport(reportPath, {
			phase: "resume-timeout",
			at: Date.now(),
			pid: process.pid,
			preRelease,
			calls: context.model.calls,
		});
		return;
	}
	context.model.gate.open();
	const submission = await waitForSettled(context.handle, String(startReport.submissionId), 60_000);
	await waitFor("the recovered answer", () => (reader.text() === MEETING_ANSWER ? true : undefined), 15_000);
	const final = await snapshot(context, reader);
	await writeReport(reportPath, {
		phase: "resumed",
		at: Date.now(),
		pid: process.pid,
		rootId: String(context.rootId),
		submitted: false,
		submission,
		preRelease,
		final,
		calls: context.model.calls,
	});
	log("resume report written");
}

async function verify(context: CaseContext, reportPath: string): Promise<void> {
	const reader = await Reader.attach(context.handle, context.rootId);
	const before = await snapshot(context, reader);
	await sleep(2_000);
	const after = await snapshot(context, reader);
	await writeReport(reportPath, {
		phase: "verified",
		at: Date.now(),
		pid: process.pid,
		rootId: String(context.rootId),
		calls: context.model.calls.length,
		before,
		after,
		changed: JSON.stringify(before) !== JSON.stringify(after),
	});
	log("verify report written");
}

const phase = required("phase");
const dataDir = required("data-dir");
const reportPath = required("report");
const port = Number(required("port"));
const startReportPath = arg("start-report");
const startReport =
	startReportPath === undefined ? undefined : (JSON.parse(await readFile(startReportPath, "utf8")) as Report);

const context = await startCase("d-restart", {
	dataDir,
	port,
	keepData: phase !== "start",
	logPath: required("log"),
});
log(`${phase}: root ${String(context.rootId)}`);
try {
	if (phase === "start") await start(context, reportPath);
	else if (phase === "resume") {
		if (startReport === undefined) throw new Error("resume needs --start-report");
		await resume(context, reportPath, startReport);
	} else if (phase === "verify") await verify(context, reportPath);
	else throw new Error(`unknown phase ${phase}`);
} finally {
	await stopCase(context);
}
// Rivet's native runtime can leave idle handles behind; the report is written, so leave now.
await new Promise((resolve) => process.stdout.write("", resolve));
process.exit(0);
