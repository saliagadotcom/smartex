import {
	contextMessages,
	entries,
	messageViews,
	seed,
	sleep,
	startCase,
	stopCase,
	submit,
	submitOn,
	waitFor,
	waitForSettled,
	waitForSubmission,
	type CaseContext,
} from "./driver.js";
import { fileURLToPath } from "node:url";
import { Reader } from "./reader.js";

export const SEED = "Which book?";
export const MEETING = "When is the club meeting?";
export const SIDE = "What is the title?";
export const FOLLOW_UP = "Still there?";
export const SEED_ANSWER = "The Glass Orchard.";
export const MEETING_ANSWER = "Tuesday at seven.";
export const SIDE_ANSWER = "Side: The Glass Orchard.";
export const FOLLOW_UP_ANSWER = "Yes.";

export type Check = { label: string; ok: boolean; detail?: unknown };

export type CaseResult = {
	case: string;
	name: string;
	wallMs: number;
	ok: boolean;
	checks: Check[];
	observed: Record<string, unknown>;
};

function verdict(checks: Check[]): boolean {
	return checks.every((check) => check.ok);
}

function historyOf(records: readonly any[]): unknown[] {
	return records.map((entry) => ({
		id: entry.id,
		kind: entry.kind,
		messages: messageViews(entry.model ?? []),
	}));
}

function assistantOf(records: readonly any[]): { entryId: string; text: string; stopReason?: string }[] {
	return records.flatMap((entry) =>
		messageViews(entry.model ?? [])
			.filter((message) => message.role === "assistant")
			.map((message) => ({
				entryId: entry.id,
				text: message.text,
				stopReason: message.stopReason,
			})),
	);
}

function userTexts(messages: readonly { role: string; text: string }[]): string[] {
	return messages.filter((message) => message.role === "user").map((message) => message.text);
}

function lastCallFor(context: CaseContext, prompt: string) {
	const calls = context.model.calls.filter((call) => call.prompt === prompt);
	const call = calls[calls.length - 1];
	if (call === undefined) throw new Error(`no provider call for ${JSON.stringify(prompt)}`);
	return call;
}

/** A. Release the blocked stream normally. */
export async function runComplete(): Promise<CaseResult> {
	const startedAt = Date.now();
	const context = await startCase("a-complete", { logPath: contextLog("a") });
	try {
		await seed(context);
		const seedHistory = historyOf(await entries(context));
		const reader = await Reader.attach(context.handle, context.rootId);
		const submissionId = await submit(context, MEETING);
		await waitFor("the prefix Tuesday", () => reader.text() === "Tuesday", 20_000);
		const beforeRelease = {
			prefix: reader.text(),
			revisions: [...reader.revisions],
			attempts: context.model.attempts(MEETING),
		};
		context.model.gate.open();
		const submission = await waitForSubmission(context, submissionId, 20_000);
		await waitFor("the complete answer", () => (reader.text() === MEETING_ANSWER ? true : undefined), 10_000);
		const finalEntries = await entries(context);
		const finalHistory = historyOf(finalEntries);
		const finalContext = await contextMessages(context);
		const assistants = assistantOf(finalEntries);
		const checks: Check[] = [
			{ label: "prefix is exactly Tuesday", ok: beforeRelease.prefix === "Tuesday", detail: beforeRelease.prefix },
			{
				label: "no suffix before release",
				ok: beforeRelease.revisions.every((revision) => !revision.text.includes(" at ")),
			},
			{ label: "one meeting attempt before release", ok: beforeRelease.attempts === 1 },
			{ label: "submission done", ok: submission.status === "done", detail: submission.status },
			{ label: "one ordered answer", ok: reader.text() === MEETING_ANSWER, detail: reader.text() },
			{
				label: "one complete assistant entry",
				ok:
					assistants.filter((entry) => entry.text === MEETING_ANSWER && entry.stopReason === "stop").length === 1,
			},
			{ label: "exactly one meeting attempt", ok: context.model.attempts(MEETING) === 1 },
			{
				label: "meeting question appears once in history",
				ok: userTexts(finalContext).filter((text) => text === MEETING).length === 1,
			},
		];
		return {
			case: "A",
			name: "Complete",
			wallMs: Date.now() - startedAt,
			ok: verdict(checks),
			checks,
			observed: {
				seedHistory,
				beforeRelease,
				finalText: reader.text(),
				finalHistory,
				finalContext,
				revisions: reader.revisions,
				calls: context.model.calls,
			},
		};
	} finally {
		await stopCase(context);
	}
}

/** B. Detach the reader at the prefix, release, attach a new reader. */
export async function runLeave(): Promise<CaseResult> {
	const startedAt = Date.now();
	const context = await startCase("b-leave", { logPath: contextLog("b") });
	try {
		await seed(context);
		const reader1 = await Reader.attach(context.handle, context.rootId);
		const submissionId = await submit(context, MEETING);
		await waitFor("the prefix Tuesday", () => reader1.text() === "Tuesday", 20_000);
		const attemptsAtPrefix = context.model.attempts(MEETING);
		const detach = await reader1.detach();
		const revisionsAtDetach = [...reader1.revisions];
		const framesAtDetach = reader1.frames;
		context.model.gate.open();
		const submission = await waitForSubmission(context, submissionId, 20_000);
		const reader2 = await Reader.attach(context.handle, context.rootId);
		await waitFor("the complete answer for the new reader", () =>
			reader2.text() === MEETING_ANSWER ? true : undefined,
		);
		const finalEntries = await entries(context);
		const history = historyOf(finalEntries);
		const assistants = assistantOf(finalEntries);
		const attempts = context.model.attempts(MEETING);
		const checks: Check[] = [
			{ label: "first subscription stopped", ok: detach.stopped, detail: detach },
			{ label: "first connection idle", ok: detach.status === "idle", detail: detach.status },
			{ label: "one meeting attempt at the prefix", ok: attemptsAtPrefix === 1 },
			{ label: "submission done", ok: submission.status === "done", detail: submission.status },
			{ label: "new reader sees the whole answer", ok: reader2.text() === MEETING_ANSWER, detail: reader2.text() },
			{
				label: "exactly one meeting attempt after reattach",
				ok: attempts === 1,
				detail: attempts,
			},
			{
				label: "one complete assistant entry",
				ok:
					assistants.filter((entry) => entry.text === MEETING_ANSWER && entry.stopReason === "stop").length === 1,
			},
			{
				label: "meeting question appears once",
				ok: userTexts(await contextMessages(context)).filter((text) => text === MEETING).length === 1,
			},
			{
				label: "detached reader saw no later frames",
				ok: reader1.frames === framesAtDetach,
				detail: { framesAtDetach, framesNow: reader1.frames },
			},
		];
		return {
			case: "B",
			name: "Leave",
			wallMs: Date.now() - startedAt,
			ok: verdict(checks),
			checks,
			observed: {
				attemptsAtPrefix,
				detach,
				revisionsAtDetach,
				finalTextForNewReader: reader2.text(),
				history,
				calls: context.model.calls,
			},
		};
	} finally {
		await stopCase(context);
	}
}

/** C. Stop at the prefix, then use the same conversation. */
export async function runStop(): Promise<CaseResult> {
	const startedAt = Date.now();
	const context = await startCase("c-stop", { logPath: contextLog("c") });
	try {
		await seed(context);
		const reader = await Reader.attach(context.handle, context.rootId);
		const submissionId = await submit(context, MEETING);
		await waitFor("the prefix Tuesday", () => reader.text() === "Tuesday", 20_000);
		const attemptsAtPrefix = context.model.attempts(MEETING);
		const abortStartedAt = Date.now();
		await context.handle.conversation.abort(context.rootId);
		const abortMs = Date.now() - abortStartedAt;
		const submission = await waitForSubmission(context, submissionId, 15_000);
		const abortedCall = context.model.abortedCalls().find((call) => call.prompt === MEETING);
		await sleep(1_000);
		const textAfterAbort = reader.text();
		context.model.gate.open();
		await sleep(500);
		const textAfterRelease = reader.text();
		const afterAbort = await entries(context);
		const abortedHistory = historyOf(afterAbort);
		const assistants = assistantOf(afterAbort);
		const abortedEntries = assistants.filter((entry) => entry.stopReason === "aborted");
		const contextAfterAbort = await contextMessages(context);
		const nextId = await submit(context, FOLLOW_UP);
		const nextSubmission = await waitForSubmission(context, nextId, 15_000);
		await waitFor("the follow-up answer", () => (reader.text() === FOLLOW_UP_ANSWER ? true : undefined));
		const nextCall = lastCallFor(context, FOLLOW_UP);
		const checks: Check[] = [
			{ label: "one meeting attempt at the prefix", ok: attemptsAtPrefix === 1 },
			{
				label: "submission unanswered by abort",
				ok: submission.status === "unanswered" && submission.reason === "aborted",
				detail: { status: submission.status, reason: submission.reason },
			},
			{ label: "provider observed the abort", ok: abortedCall !== undefined, detail: abortedCall?.abortedAt },
			{ label: "partial remains Tuesday", ok: textAfterAbort === "Tuesday", detail: textAfterAbort },
			{ label: "no late suffix after release", ok: textAfterRelease === "Tuesday", detail: textAfterRelease },
			{
				label: "one labeled aborted entry",
				ok: abortedEntries.length === 1 && abortedEntries[0]?.text === "Tuesday",
				detail: abortedEntries,
			},
			{
				label: "aborted fragment excluded from model context",
				ok: !contextAfterAbort.some((message) => message.stopReason === "aborted"),
				detail: contextAfterAbort,
			},
			{
				label: "meeting question still in model context once",
				ok: userTexts(contextAfterAbort).filter((text) => text === MEETING).length === 1,
			},
			{ label: "follow-up answered", ok: nextSubmission.status === "done", detail: nextSubmission.status },
			{ label: "follow-up visible", ok: reader.text() === FOLLOW_UP_ANSWER, detail: reader.text() },
			{
				label: "next model input has no aborted text",
				ok: !nextCall.messages.some((message) => message.role === "assistant" && message.text === "Tuesday"),
				detail: nextCall.messages,
			},
		];
		return {
			case: "C",
			name: "Stop",
			wallMs: Date.now() - startedAt,
			ok: verdict(checks),
			checks,
			observed: {
				attemptsAtPrefix,
				abortMs,
				submission,
				abortedCall,
				textAfterAbort,
				textAfterRelease,
				abortedHistory,
				contextAfterAbort,
				nextSubmission,
				nextCall,
				calls: context.model.calls,
			},
		};
	} finally {
		await stopCase(context);
	}
}

/** E. Fork a side question after the seed, then ask the meeting question on main. */
export async function runSideQuestion(): Promise<CaseResult> {
	const startedAt = Date.now();
	const context = await startCase("e-side", { logPath: contextLog("e") });
	try {
		await seed(context);
		const agentId = await context.handle.resolve();
		const side = await context.client.agent.fork(agentId, { input: { kind: "btw" } });
		const sideActorId = await side.resolve();
		const sideRoot = await side.harness.root();
		const sideReader = await Reader.attach(side, sideRoot.id);
		const sideId = await submitOn(side, sideRoot.id, SIDE);
		const sideSubmission = await waitForSettled(side, sideId, 15_000);
		await waitFor("the side answer", () => (sideReader.text() === SIDE_ANSWER ? true : undefined));
		const sideHistory = historyOf((await side.conversation.entries(sideRoot.id, { order: "ascending" }, 100)).items);

		const mainReader = await Reader.attach(context.handle, context.rootId);
		const mainId = await submit(context, MEETING);
		await waitFor("the main prefix Tuesday", () => mainReader.text() === "Tuesday", 20_000);
		context.model.gate.open();
		const mainSubmission = await waitForSubmission(context, mainId, 20_000);
		await waitFor("the main answer", () => (mainReader.text() === MEETING_ANSWER ? true : undefined));
		const mainHistory = historyOf(await entries(context));
		const mainContext = await contextMessages(context);
		const sideCall = lastCallFor(context, SIDE);
		const mainCall = lastCallFor(context, MEETING);

		let discardError: string | undefined;
		await side.discard();
		try {
			await side.conversation.entries(sideRoot.id, { order: "ascending" }, 10);
		} catch (error) {
			discardError = error instanceof Error ? error.name : String(error);
		}

		const sideText = JSON.stringify(sideHistory);
		const mainText = JSON.stringify(mainHistory);
		const checks: Check[] = [
			{ label: "side submission done", ok: sideSubmission.status === "done", detail: sideSubmission.status },
			{ label: "side answer exact", ok: sideReader.text() === SIDE_ANSWER, detail: sideReader.text() },
			{
				label: "branch sees the seed exchange",
				ok:
					sideCall.messages.some((message) => message.role === "user" && message.text === SEED) &&
					sideCall.messages.some((message) => message.role === "assistant" && message.text === SEED_ANSWER),
				detail: sideCall.messages,
			},
			{ label: "branch input has no meeting question", ok: !sideText.includes(MEETING) },
			{
				label: "main answer exact",
				ok: mainSubmission.status === "done" && mainReader.text() === MEETING_ANSWER,
				detail: mainReader.text(),
			},
			{
				label: "main history excludes the side answer",
				ok: !mainText.includes(SIDE) && !mainText.includes(SIDE_ANSWER),
				detail: mainText,
			},
			{
				label: "main model input excludes the side answer",
				ok:
					!mainCall.messages.some((message) => message.text.includes(SIDE) || message.text.includes(SIDE_ANSWER)),
				detail: mainCall.messages,
			},
			{
				label: "main model input still has the seed",
				ok:
					mainCall.messages.some((message) => message.role === "user" && message.text === SEED) &&
					mainCall.messages.some((message) => message.role === "assistant" && message.text === SEED_ANSWER),
			},
			{ label: "side answer is gone after discard", ok: discardError !== undefined, detail: discardError },
		];
		return {
			case: "E",
			name: "Side question",
			wallMs: Date.now() - startedAt,
			ok: verdict(checks),
			checks,
			observed: {
				mainActorId: agentId,
				sideActorId,
				sideRootId: sideRoot.id,
				sideHistory,
				sideCall,
				mainHistory,
				mainContext,
				mainCall,
				discardError,
				calls: context.model.calls,
			},
		};
	} finally {
		await stopCase(context);
	}
}

function contextLog(name: string): string {
	return fileURLToPath(new URL(`../results/calls-${name}.jsonl`, import.meta.url));
}
