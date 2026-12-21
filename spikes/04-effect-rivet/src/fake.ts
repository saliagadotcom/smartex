import { Effect, Layer, Stream } from "effect";
import {
	Chat,
	type ChatFailure,
	type ChatShape,
	type Conversation,
	type EntryView,
	type Settled,
	type Snapshot,
} from "./service.js";

/** An in-memory Chat for consumer tests: no engine, no SDK, no network. */
export type FakeCall = { readonly method: string; readonly text?: string };

const message = (
	id: number,
	role: string,
	text: string,
	stopReason?: string,
): EntryView => ({
	id: String(id),
	kind: "message",
	role,
	text,
	...(stopReason === undefined ? {} : { stopReason }),
});

export const makeFake = (
	answers: Readonly<Record<string, string>>,
	calls: FakeCall[] = [],
): ChatShape => {
	const entries: EntryView[] = [];
	let next = 1;

	const snapshot = (): Snapshot => {
		const assistant = [...entries].reverse().find((entry) => entry.role === "assistant");
		return { text: assistant?.text ?? "", live: false, entries: [...entries] };
	};

	const conversation: Conversation = {
		snapshots: Stream.fromEffect(Effect.sync(snapshot)),
		ask: (text: string) =>
			Effect.sync(() => {
				calls.push({ method: "ask", text });
				const answer = answers[text] ?? "";
				entries.push(message(next++, "user", text), message(next++, "assistant", answer, "stop"));
				return {
					submissionId: String(next),
					status: "done",
					text: answer,
					entries: [...entries],
				} satisfies Settled;
			}),
		settle: (submissionId: string) =>
			Effect.sync(() => {
				calls.push({ method: "settle", text: submissionId });
				const assistant = [...entries].reverse().find((entry) => entry.role === "assistant");
				return {
					submissionId,
					status: "done",
					text: assistant?.text ?? "",
					entries: [...entries],
				} satisfies Settled;
			}),
		stop: Effect.sync(() => {
			calls.push({ method: "stop" });
		}),
		entries: Effect.sync(() => {
			calls.push({ method: "entries" });
			return [...entries];
		}),
		history: Effect.sync(() => {
			calls.push({ method: "history" });
			return entries.map((entry) => ({
				role: entry.role,
				text: entry.text,
				...(entry.stopReason === undefined ? {} : { stopReason: entry.stopReason }),
			}));
		}),
	};

	return {
		main: conversation,
		fork: (label: string) =>
			Effect.sync(() => {
				calls.push({ method: "fork", text: label });
				return conversation;
			}),
	};
};

export const layer = (chat: ChatShape): Layer.Layer<Chat> => Layer.succeed(Chat, chat);

export type { ChatFailure };
