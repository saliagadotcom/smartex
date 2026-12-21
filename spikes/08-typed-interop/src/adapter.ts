import type { ConversationId } from "@earendil-works/pi-durable";
import { Cause, Effect, Layer, Queue, type Scope, Stream } from "effect";
import type { ActorAccessor, ActorHandle } from "rivetkit/client";
import type { makeAgent } from "./agent.js";
import {
	Chat,
	silent,
	type ChatFailure,
	type ChatShape,
	type Conversation,
	type Recorder,
	type Settled,
	type Snapshot,
} from "./chat.js";
import { decodeEntries, decodeHistory, lastAssistant, lift, stepFrame, type View } from "./view.js";

/** The actor definition `pi()` returns; deriving the client types keeps every action, event and id type. */
export type AgentActor = ReturnType<typeof makeAgent>;
export type AgentHandle = ActorHandle<AgentActor>;
export type AgentAccessor = ActorAccessor<AgentActor>;

/**
 * The Effect boundary over the native Rivet client. It owns one conversation id
 * and makes the SDK calls the chat needs; it does not keep a transcript, a turn
 * record, a scheduler or a retry policy of its own.
 */

const detailOf = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : String(error));
const sdkFailure = (method: string, error: unknown): ChatFailure => ({ _tag: "SdkCall", method, detail: detailOf(error) });

/** One SDK call: recorded before it starts, and a rejection becomes `SdkCall`. */
const recorded = <A>(record: Recorder, method: string, run: () => Promise<A>): Effect.Effect<A, ChatFailure> =>
	Effect.gen(function*() {
		record({ event: "sdk.call", method });
		return yield* Effect.tryPromise<A, ChatFailure>({ try: run, catch: (error) => sdkFailure(method, error) });
	});

export const conversation = (handle: AgentHandle, id: ConversationId, record: Recorder): Conversation => {
	const call = <A>(method: string, run: () => Promise<A>) => recorded(record, method, run);

	const readEntries = call("conversation.entries", () =>
		handle.conversation.entries(id, { order: "ascending" }, 100),
	).pipe(Effect.flatMap((page) => lift(decodeEntries(page.items))));

	const history = call("conversation.context", () =>
		handle.conversation.context(id),
	).pipe(Effect.flatMap((view) => lift(decodeHistory(view.messages))));

	const snapshots: Stream.Stream<Snapshot, ChatFailure, Scope.Scope> = Stream.callback<Snapshot, ChatFailure>(
		(queue) =>
			Effect.gen(function*() {
				let current: View | undefined;
				let closed = false;
				const listener = yield* Effect.acquireRelease(
					Effect.sync(() => {
						record({ event: "listener.open", conversationId: String(id) });
						const conn = handle.connect();
						const off = conn.on("pi.view", (frame) => {
							if (closed) return;
							const step = stepFrame(current, frame);
							if (!step.ok) {
								closed = true;
								off();
								Queue.failCauseUnsafe(queue, Cause.fail(step.failure));
								return;
							}
							if (step.conversationId !== id) return;
							current = step.view;
							Queue.offerUnsafe(queue, step.snapshot);
						});
						return { conn, off };
					}),
					(listener) =>
						Effect.gen(function*() {
							closed = true;
							listener.off();
							yield* Effect.promise(() => listener.conn.dispose());
							record({
								event: "listener.close",
								conversationId: String(id),
								connStatus: String(listener.conn.connStatus),
							});
						}),
				);
				const watched = yield* call("conversation.watch", () => listener.conn.conversation.watch(id));
				const first = stepFrame(undefined, { conversationId: id, seq: 0, value: watched.value });
				if (!first.ok) return yield* Effect.fail(first.failure);
				current = first.view;
				Queue.offerUnsafe(queue, first.snapshot);
			}),
	);

	return {
		snapshots,
		ask: (text: string) =>
			Effect.gen(function*() {
				const submission = yield* call("conversation.submit", () =>
					handle.conversation.submit(id, { type: "input", content: text }),
				);
				record({ event: "submitted", conversationId: String(id), submissionId: String(submission.id) });
				const settled = yield* call("submission.wait", () => handle.submission.wait(submission.id));
				const entries = yield* readEntries;
				return {
					submissionId: String(settled.id),
					status: settled.status,
					...(settled.status === "unanswered" ? { reason: settled.reason } : {}),
					text: lastAssistant(entries),
				} satisfies Settled;
			}),
		stop: Effect.gen(function*() {
			record({ event: "stop.sent", conversationId: String(id) });
			yield* call("conversation.abort", () => handle.conversation.abort(id));
		}),
		entries: readEntries,
		history,
	};
};

export interface ChatOptions {
	readonly handle: AgentHandle;
	readonly accessor: AgentAccessor;
	readonly rootId: ConversationId;
	readonly record?: Recorder;
}

export const makeChat = (options: ChatOptions): ChatShape => {
	const record = options.record ?? silent;
	return {
		main: conversation(options.handle, options.rootId, record),
		fork: (label: string) =>
			Effect.gen(function*() {
				const actorId = yield* recorded(record, "agent.resolve", () => options.handle.resolve());
				const side = yield* recorded(record, "agent.fork", () =>
					options.accessor.fork(actorId, { input: { kind: label } }),
				);
				const root = yield* recorded(record, "harness.root", () => side.harness.root());
				return conversation(side, root.id, record);
			}),
	};
};

export const layer = (options: ChatOptions): Layer.Layer<Chat> => Layer.succeed(Chat, makeChat(options));
