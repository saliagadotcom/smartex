import type { ConversationId } from "@earendil-works/pi-durable";
import { Cause, Effect, Exit, Fiber, Ref, Stream } from "effect";
import {
	FOLLOW_UP,
	FOLLOW_UP_ANSWER,
	MEETING,
	MEETING_ANSWER,
	SEED,
	SEED_ANSWER,
	SIDE,
	SIDE_ANSWER,
} from "./bookclub.js";
import type { EngineContext } from "./engine.js";
import type { ScriptedModel } from "./fixture.js";
import { attach, current, interrupt, waitText, withTimeout, type Reader } from "./observe.js";
import { Chat, makeChat, snapshotFromFrame, type ChatFailure, type Event, type Recorder } from "./service.js";

export type Check = { label: string; ok: boolean; detail?: unknown };
export type CaseResult = {
	case: string;
	name: string;
	wallMs: number;
	ok: boolean;
	checks: Check[];
	observed: Record<string, unknown>;
};
export type Deps = { engine: EngineContext; events: Event[]; record: Recorder };

const verdict = (checks: Check[]): boolean => checks.every((check) => check.ok);

const userTexts = (messages: ReadonlyArray<{ role: string; text: string }>): string[] =>
	messages.filter((message) => message.role === "user").map((message) => message.text);

const lastCallFor = (model: ScriptedModel, prompt: string) => {
	const calls = model.calls.filter((call) => call.prompt === prompt);
	const call = calls[calls.length - 1];
	if (call === undefined) throw new Error(`no provider call for ${JSON.stringify(prompt)}`);
	return call;
};

const submittedIds = (events: ReadonlyArray<Event>): string[] =>
	events.filter((event) => event.event === "submitted").map((event) => String(event.submissionId));

/** A typed failure, or a marker when the effect unexpectedly succeeded. */
const failureOf = <A>(
	effect: Effect.Effect<A, ChatFailure>,
): Effect.Effect<ChatFailure | { readonly _tag: "UnexpectedSuccess"; readonly detail: string }> =>
	effect.pipe(
		Effect.match({
			onFailure: (failure) => failure,
			onSuccess: () => ({ _tag: "UnexpectedSuccess" as const, detail: "the effect succeeded" }),
		}),
	);

const typedFailures = (cause: Cause.Cause<unknown>): number =>
	cause.reasons.filter((reason) => reason._tag === "Fail").length;

const visible = (reader: Reader): Effect.Effect<string> => current(reader).pipe(Effect.map((snapshot) => snapshot.text));

/** A. Release the blocked stream normally. */
export const complete = (deps: Deps): Effect.Effect<CaseResult, ChatFailure, Chat> =>
	Effect.gen(function*() {
		const startedAt = Date.now();
		const chat = yield* Chat;
		const seeded = yield* chat.main.ask(SEED);
		const seedHistory = yield* chat.main.history;
		const reader = yield* attach(chat.main);
		const askFiber = yield* Effect.forkChild(chat.main.ask(MEETING));
		yield* withTimeout("the prefix Tuesday", waitText(reader, "Tuesday"));
		const beforeRelease = {
			prefix: yield* visible(reader),
			revisions: yield* Ref.get(reader.revisions),
			attempts: deps.engine.model.attempts(MEETING),
		};
		deps.engine.model.gate.open();
		const settled = yield* withTimeout("the meeting submission", Fiber.join(askFiber));
		yield* withTimeout("the complete answer", waitText(reader, MEETING_ANSWER));
		const finalHistory = yield* chat.main.history;
		const entries = yield* chat.main.entries;
		yield* interrupt(reader);
		const closes = deps.events.filter((event) => event.event === "listener.close");
		const stops = deps.events.filter((event) => event.event === "stop.sent");
		const assistants = entries.filter((entry) => entry.role === "assistant");
		const checks: Check[] = [
			{ label: "seed answered", ok: seeded.status === "done" && seeded.text === SEED_ANSWER, detail: seeded },
			{
				label: "prefix is exactly Tuesday",
				ok: beforeRelease.prefix === "Tuesday",
				detail: beforeRelease.prefix,
			},
			{
				label: "no suffix before release",
				ok: beforeRelease.revisions.every((text) => !text.includes(" at ")),
				detail: beforeRelease.revisions,
			},
			{ label: "one meeting attempt before release", ok: beforeRelease.attempts === 1 },
			{ label: "submission done", ok: settled.status === "done", detail: settled.status },
			{ label: "one ordered answer", ok: settled.text === MEETING_ANSWER, detail: settled.text },
			{ label: "reader shows the answer", ok: (yield* visible(reader)) === MEETING_ANSWER },
			{
				label: "one complete assistant entry",
				ok:
					assistants.filter((entry) => entry.text === MEETING_ANSWER && entry.stopReason === "stop")
						.length === 1,
				detail: assistants,
			},
			{ label: "exactly one meeting attempt", ok: deps.engine.model.attempts(MEETING) === 1 },
			{
				label: "meeting question appears once in history",
				ok: userTexts(finalHistory).filter((text) => text === MEETING).length === 1,
				detail: finalHistory,
			},
			{
				label: "reader finalizer closed the listener",
				ok: closes.length === 1 && stops.length === 0,
				detail: { closes, stops },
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
				settled,
				finalHistory,
				entries,
				events: deps.events,
			},
		};
	});

/** B. Interrupt the whole Effect consumer at the prefix, then attach a new one. */
export const leave = (deps: Deps): Effect.Effect<CaseResult, ChatFailure, Chat> =>
	Effect.gen(function*() {
		const startedAt = Date.now();
		const chat = yield* Chat;
		yield* chat.main.ask(SEED);
		const reader1 = yield* attach(chat.main);
		const askFiber = yield* Effect.forkChild(chat.main.ask(MEETING));
		yield* withTimeout("the prefix Tuesday", waitText(reader1, "Tuesday"));
		const attemptsAtPrefix = deps.engine.model.attempts(MEETING);
		const revisionsAtInterrupt = yield* Ref.get(reader1.revisions);
		const framesAtInterrupt = yield* Ref.get(reader1.frames);
		yield* Fiber.interrupt(askFiber);
		const askExit = yield* Fiber.await(askFiber);
		yield* interrupt(reader1);
		const framesAfterClose = yield* Ref.get(reader1.frames);
		yield* Effect.sleep("500 millis");
		const framesAfterQuiet = yield* Ref.get(reader1.frames);
		const closes = deps.events.filter((event) => event.event === "listener.close");
		const stops = deps.events.filter((event) => event.event === "stop.sent");
		const submissionId = submittedIds(deps.events).at(-1) ?? "";
		deps.engine.model.gate.open();
		const settled = yield* withTimeout("the resumed submission", chat.main.settle(submissionId));
		const reader2 = yield* attach(chat.main);
		yield* withTimeout("the answer for the new reader", waitText(reader2, MEETING_ANSWER));
		const history = yield* chat.main.history;
		const entries = yield* chat.main.entries;
		const assistants = entries.filter((entry) => entry.role === "assistant");
		const attempts = deps.engine.model.attempts(MEETING);
		const checks: Check[] = [
			{
				label: "ask fiber ended by interruption only",
				ok: !Exit.isSuccess(askExit) && Cause.hasInterruptsOnly(askExit.cause),
				detail: askExit,
			},
			{
				label: "interruption is not a typed failure",
				ok: !Exit.isSuccess(askExit) && typedFailures(askExit.cause) === 0,
				detail: !Exit.isSuccess(askExit) ? askExit.cause.reasons : "success",
			},
			{
				label: "first subscription closed its listener",
				ok: closes.length === 1 && closes[0]?.connStatus === "idle",
				detail: closes,
			},
			{
				label: "no frames after the subscription ended",
				ok: framesAfterQuiet === framesAfterClose,
				detail: { framesAtInterrupt, framesAfterClose, framesAfterQuiet },
			},
			{ label: "no Stop was sent", ok: stops.length === 0, detail: stops },
			{
				label: "provider saw no abort",
				ok: deps.engine.model.abortedCalls().length === 0,
				detail: deps.engine.model.abortedCalls(),
			},
			{ label: "one meeting attempt at the prefix", ok: attemptsAtPrefix === 1 },
			{ label: "submission done without resubmitting", ok: settled.status === "done", detail: settled },
			{ label: "new reader sees the whole answer", ok: (yield* visible(reader2)) === MEETING_ANSWER },
			{
				label: "one complete assistant entry",
				ok:
					assistants.filter((entry) => entry.text === MEETING_ANSWER && entry.stopReason === "stop")
						.length === 1,
				detail: assistants,
			},
			{ label: "exactly one meeting attempt after reattach", ok: attempts === 1, detail: attempts },
			{
				label: "meeting question appears once",
				ok: userTexts(history).filter((text) => text === MEETING).length === 1,
			},
			{
				label: "detached reader saw no later frames",
				ok: revisionsAtInterrupt.every((text) => !text.includes(" at ")),
				detail: revisionsAtInterrupt,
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
				submissionId,
				askExit: Exit.isSuccess(askExit) ? "success" : { reasons: askExit.cause.reasons },
				closes,
				stops,
				settled,
				history,
				entries,
				events: deps.events,
			},
		};
	});

/** C. Explicit Stop at the prefix, then use the same conversation. */
export const stop = (deps: Deps): Effect.Effect<CaseResult, ChatFailure, Chat> =>
	Effect.gen(function*() {
		const startedAt = Date.now();
		const chat = yield* Chat;
		yield* chat.main.ask(SEED);
		const reader = yield* attach(chat.main);
		const askFiber = yield* Effect.forkChild(chat.main.ask(MEETING));
		yield* withTimeout("the prefix Tuesday", waitText(reader, "Tuesday"));
		const attemptsAtPrefix = deps.engine.model.attempts(MEETING);
		const stopStartedAt = Date.now();
		yield* chat.main.stop;
		const stopMs = Date.now() - stopStartedAt;
		const settled = yield* withTimeout("the stopped submission", Fiber.join(askFiber));
		const abortedCall = deps.engine.model.abortedCalls().find((call) => call.prompt === MEETING);
		yield* Effect.sleep("1 second");
		const textAfterStop = yield* visible(reader);
		deps.engine.model.gate.open();
		yield* Effect.sleep("500 millis");
		const textAfterRelease = yield* visible(reader);
		const entries = yield* chat.main.entries;
		const abortedEntries = entries.filter(
			(entry) => entry.role === "assistant" && entry.stopReason === "aborted",
		);
		const contextAfterStop = yield* chat.main.history;
		const followUp = yield* withTimeout("the follow-up answer", chat.main.ask(FOLLOW_UP));
		const nextCall = lastCallFor(deps.engine.model, FOLLOW_UP);
		const stops = deps.events.filter((event) => event.event === "stop.sent");
		const checks: Check[] = [
			{ label: "one meeting attempt at the prefix", ok: attemptsAtPrefix === 1 },
			{
				label: "submission unanswered by abort",
				ok: settled.status === "unanswered" && settled.reason === "aborted",
				detail: settled,
			},
			{ label: "provider observed the abort", ok: abortedCall !== undefined, detail: abortedCall },
			{ label: "partial remains Tuesday", ok: textAfterStop === "Tuesday", detail: textAfterStop },
			{ label: "no late suffix after release", ok: textAfterRelease === "Tuesday", detail: textAfterRelease },
			{
				label: "one labeled aborted entry",
				ok: abortedEntries.length === 1 && abortedEntries[0]?.text === "Tuesday",
				detail: abortedEntries,
			},
			{
				label: "aborted fragment excluded from model context",
				ok: !contextAfterStop.some((message) => message.stopReason === "aborted"),
				detail: contextAfterStop,
			},
			{
				label: "meeting question still in model context once",
				ok: userTexts(contextAfterStop).filter((text) => text === MEETING).length === 1,
			},
			{ label: "follow-up answered", ok: followUp.status === "done" && followUp.text === FOLLOW_UP_ANSWER, detail: followUp },
			{ label: "follow-up visible", ok: (yield* visible(reader)) === FOLLOW_UP_ANSWER },
			{
				label: "next model input has no aborted text",
				ok: !nextCall.messages.some(
					(message) => message.role === "assistant" && message.text === "Tuesday",
				),
				detail: nextCall.messages,
			},
			{ label: "one explicit Stop reached the SDK", ok: stops.length === 1, detail: stops },
		];
		return {
			case: "C",
			name: "Stop",
			wallMs: Date.now() - startedAt,
			ok: verdict(checks),
			checks,
			observed: {
				attemptsAtPrefix,
				stopMs,
				settled,
				abortedCall,
				textAfterStop,
				textAfterRelease,
				entries,
				contextAfterStop,
				followUp,
				nextCall,
				stops,
				events: deps.events,
			},
		};
	});

/** E. Fork after the seed, answer in the branch, then ask the meeting question on main. */
export const sideQuestion = (deps: Deps): Effect.Effect<CaseResult, ChatFailure, Chat> =>
	Effect.gen(function*() {
		const startedAt = Date.now();
		const chat = yield* Chat;
		yield* chat.main.ask(SEED);
		const side = yield* chat.fork("e-side");
		const sideSettled = yield* withTimeout("the side answer", side.ask(SIDE));
		const sideEntries = yield* side.entries;
		const sideHistory = yield* side.history;
		const sideCall = lastCallFor(deps.engine.model, SIDE);
		const reader = yield* attach(chat.main);
		const askFiber = yield* Effect.forkChild(chat.main.ask(MEETING));
		yield* withTimeout("the main prefix Tuesday", waitText(reader, "Tuesday"));
		deps.engine.model.gate.open();
		const mainSettled = yield* withTimeout("the main submission", Fiber.join(askFiber));
		yield* withTimeout("the main answer", waitText(reader, MEETING_ANSWER));
		const mainEntries = yield* chat.main.entries;
		const mainHistory = yield* chat.main.history;
		const mainCall = lastCallFor(deps.engine.model, MEETING);
		const sideText = JSON.stringify(sideHistory);
		const mainText = JSON.stringify(mainHistory);
		const checks: Check[] = [
			{ label: "side submission done", ok: sideSettled.status === "done", detail: sideSettled.status },
			{ label: "side answer exact", ok: sideSettled.text === SIDE_ANSWER, detail: sideSettled.text },
			{
				label: "branch sees the seed exchange",
				ok:
					sideCall.messages.some((message) => message.role === "user" && message.text === SEED) &&
					sideCall.messages.some(
						(message) => message.role === "assistant" && message.text === SEED_ANSWER,
					),
				detail: sideCall.messages,
			},
			{ label: "branch input has no meeting question", ok: !sideText.includes(MEETING) },
			{
				label: "main answer exact",
				ok: mainSettled.status === "done" && mainSettled.text === MEETING_ANSWER,
				detail: mainSettled.text,
			},
			{
				label: "main history excludes the side answer",
				ok: !mainText.includes(SIDE) && !mainText.includes(SIDE_ANSWER),
				detail: mainText,
			},
			{
				label: "main model input excludes the side answer",
				ok: !mainCall.messages.some(
					(message) => message.text.includes(SIDE) || message.text.includes(SIDE_ANSWER),
				),
				detail: mainCall.messages,
			},
			{
				label: "main model input still has the seed",
				ok:
					mainCall.messages.some((message) => message.role === "user" && message.text === SEED) &&
					mainCall.messages.some(
						(message) => message.role === "assistant" && message.text === SEED_ANSWER,
					),
			},
			{ label: "exactly one meeting attempt", ok: deps.engine.model.attempts(MEETING) === 1 },
		];
		return {
			case: "E",
			name: "Side question",
			wallMs: Date.now() - startedAt,
			ok: verdict(checks),
			checks,
			observed: {
				sideSettled,
				sideEntries,
				sideHistory,
				sideCall,
				mainSettled,
				mainEntries,
				mainHistory,
				mainCall,
				events: deps.events,
			},
		};
	});

/**
 * F. The boundary itself: a malformed payload, a rejected SDK call and an
 * interruption, through the same service the cases use.
 */
export const boundary = (deps: Deps): Effect.Effect<CaseResult, ChatFailure, Chat> =>
	Effect.gen(function*() {
		const startedAt = Date.now();
		const chat = yield* Chat;
		const malformed = yield* failureOf(
			snapshotFromFrame({ conversationId: 1, seq: 0, value: { entries: "not an array", docs: {} } }),
		);
		const badChat = makeChat({
			client: deps.engine.client,
			handle: deps.engine.handle,
			rootId: 999_999 as ConversationId,
			record: deps.record,
		});
		const rejected = yield* failureOf(badChat.main.ask(MEETING));
		const subscriber = yield* Effect.forkChild(
			Stream.runForEach(chat.main.snapshots.pipe(Stream.scoped), () => Effect.void),
		);
		yield* Effect.sleep("500 millis");
		yield* Fiber.interrupt(subscriber);
		const interrupted = yield* Fiber.await(subscriber);
		const closes = deps.events.filter((event) => event.event === "listener.close");
		const stops = deps.events.filter((event) => event.event === "stop.sent");
		const calls = deps.events.filter((event) => event.event === "sdk.call");
		const checks: Check[] = [
			{
				label: "malformed payload is a typed failure",
				ok: malformed._tag === "MalformedView",
				detail: malformed,
			},
			{
				label: "rejected SDK call is a typed failure",
				ok: rejected._tag === "SdkCall" && rejected.method === "conversation.submit",
				detail: rejected,
			},
			{
				label: "interruption is not a typed failure",
				ok: !Exit.isSuccess(interrupted) && Cause.hasInterruptsOnly(interrupted.cause),
				detail: !Exit.isSuccess(interrupted) ? interrupted.cause.reasons : "success",
			},
			{
				label: "interrupting the subscriber sent no Stop",
				ok: stops.length === 0 && closes.length === 1,
				detail: { stops, closes },
			},
			{
				label: "no turn was submitted by the boundary case",
				ok: deps.engine.model.attempts(MEETING) === 0,
				detail: deps.engine.model.attempts(MEETING),
			},
		];
		return {
			case: "F",
			name: "Boundary",
			wallMs: Date.now() - startedAt,
			ok: verdict(checks),
			checks,
			observed: {
				malformed,
				rejected,
				interrupted: Exit.isSuccess(interrupted) ? "success" : { reasons: interrupted.cause.reasons },
				closes,
				stops,
				sdkCalls: calls.map((call) => call.method),
				events: deps.events,
			},
		};
	});
