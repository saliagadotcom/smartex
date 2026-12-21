import { apply, type Op } from "@earendil-works/chord/delta";
import type { ConversationId } from "@earendil-works/pi-durable";
import type { PiViewFrame } from "@rivet-dev/pi";
import { Cause, Context, Effect, Layer, Queue, Schema, Scope, Stream } from "effect";

/**
 * The Effect boundary over the native Rivet client. It owns one conversation id
 * and makes the SDK calls the chat needs; it does not keep a transcript, a turn
 * record, a scheduler or a retry policy of its own.
 */

/** One recorder line: what the adapter did, in order. */
export type Event = Readonly<Record<string, unknown>>;

/** Evidence of what the adapter did, kept outside the consumer's interface. */
export type Recorder = (event: Event) => void;

export const silent: Recorder = () => {};

/** The two ways an SDK call fails at this boundary. Interruption is not one of them. */
export type ChatFailure =
	| { readonly _tag: "MalformedView"; readonly detail: string }
	| { readonly _tag: "SdkCall"; readonly method: string; readonly detail: string };

export interface MessageView {
	readonly role: string;
	readonly text: string;
	readonly stopReason?: string;
}

export interface EntryView {
	readonly id: string;
	readonly kind: string;
	readonly role: string;
	readonly text: string;
	readonly stopReason?: string;
}

export interface Snapshot {
	/** What a chat UI renders: the in-flight partial while one exists, else the newest answer. */
	readonly text: string;
	readonly live: boolean;
	readonly entries: ReadonlyArray<EntryView>;
}

export interface Settled {
	readonly submissionId: string;
	readonly status: "done" | "unanswered";
	readonly reason?: string;
	/** Assistant text at settle time, aborted fragment included. */
	readonly text: string;
	readonly entries: ReadonlyArray<EntryView>;
}

const MessageSchema = Schema.Struct({
	role: Schema.String,
	content: Schema.Union([Schema.String, Schema.Array(Schema.Unknown)]),
	stopReason: Schema.optional(Schema.String),
});
const EntrySchema = Schema.Struct({
	id: Schema.Number,
	kind: Schema.String,
	model: Schema.optional(Schema.Array(MessageSchema)),
});
const ViewSchema = Schema.Struct({
	entries: Schema.Array(EntrySchema),
	docs: Schema.Record(Schema.String, Schema.Unknown),
});
const FrameSchema = Schema.Struct({
	conversationId: Schema.Number,
	seq: Schema.Number,
	value: Schema.optional(ViewSchema),
	ops: Schema.optional(Schema.Array(Schema.Unknown)),
});
const MessagesSchema = Schema.Array(MessageSchema);
const EntriesSchema = Schema.Array(EntrySchema);

type DecodedMessage = typeof MessageSchema.Type;
type DecodedEntry = typeof EntrySchema.Type;
type DecodedView = typeof ViewSchema.Type;

type Decoded<A> =
	| { readonly ok: true; readonly value: A }
	| { readonly ok: false; readonly failure: ChatFailure };

const detailOf = (error: unknown): string =>
	error instanceof Error ? `${error.name}: ${error.message}` : String(error);

/** Every payload the SDK hands the adapter crosses this one decode. */
const attempt = <A>(label: string, run: () => A): Decoded<A> => {
	try {
		return { ok: true, value: run() };
	} catch (error) {
		return { ok: false, failure: { _tag: "MalformedView", detail: `${label}: ${detailOf(error)}` } };
	}
};

const sdkFailure = (method: string, error: unknown): ChatFailure => ({
	_tag: "SdkCall",
	method,
	detail: detailOf(error),
});

const blockText = (block: unknown): string => {
	if (typeof block !== "object" || block === null) return "";
	const value = block as { type?: string; text?: string };
	return value.type === "text" ? value.text ?? "" : "";
};

export const textOf = (content: unknown): string =>
	typeof content === "string"
		? content
		: Array.isArray(content)
			? content.map(blockText).join("")
			: "";

const messageView = (message: DecodedMessage): MessageView => ({
	role: message.role,
	text: textOf(message.content),
	...(message.role === "assistant" && message.stopReason !== undefined
		? { stopReason: message.stopReason }
		: {}),
});

const entryViews = (entries: ReadonlyArray<DecodedEntry>): ReadonlyArray<EntryView> =>
	entries.flatMap((entry) =>
		(entry.model ?? []).map((message) => ({
			id: String(entry.id),
			kind: entry.kind,
			...messageView(message),
		})),
	);

/** The live document's partial, when the SDK is streaming one. */
const liveText = (docs: Readonly<Record<string, unknown>>): string => {
	const live = docs["pi.live"];
	if (typeof live !== "object" || live === null) return "";
	const generation = (live as { generation?: unknown }).generation;
	if (typeof generation !== "object" || generation === null) return "";
	const message = (generation as { message?: { content?: unknown } }).message;
	return message === undefined ? "" : textOf(message.content);
};

const lastAssistant = (entries: ReadonlyArray<EntryView>): string => {
	for (let index = entries.length - 1; index >= 0; index--) {
		if (entries[index].role === "assistant") return entries[index].text;
	}
	return "";
};

const snapshotOf = (view: DecodedView): Snapshot => {
	const entries = entryViews(view.entries);
	const live = liveText(view.docs);
	return { text: live.length > 0 ? live : lastAssistant(entries), live: live.length > 0, entries };
};

export type FrameStep =
	| { readonly ok: true; readonly view: DecodedView; readonly snapshot: Snapshot }
	| { readonly ok: false; readonly failure: ChatFailure };

/**
 * One view frame against the view it updates. Frame `seq` 0 replaces the view;
 * later frames carry Chord operations, which the SDK's own delta module applies.
 */
export const stepFrame = (current: unknown, frame: unknown): FrameStep => {
	const decoded = attempt("frame", () => Schema.decodeUnknownSync(FrameSchema)(frame));
	if (!decoded.ok) return decoded;
	const next = decoded.value;
	if (next.seq === 0) {
		if (next.value === undefined) {
			return { ok: false, failure: { _tag: "MalformedView", detail: "frame 0 without a value" } };
		}
		return { ok: true, view: next.value, snapshot: snapshotOf(next.value) };
	}
	const base = attempt("base view", () => Schema.decodeUnknownSync(ViewSchema)(current));
	if (!base.ok) return base;
	const patched = attempt("ops", () => apply(base.value, (next.ops ?? []) as readonly Op[]));
	if (!patched.ok) return patched;
	const view = attempt("view", () => Schema.decodeUnknownSync(ViewSchema)(patched.value));
	if (!view.ok) return view;
	return { ok: true, view: view.value, snapshot: snapshotOf(view.value) };
};

/** A single payload through the same decode, so a consumer sees a typed failure. */
export const snapshotFromFrame = (frame: unknown): Effect.Effect<Snapshot, ChatFailure> => {
	const step = stepFrame(undefined, frame);
	return step.ok ? Effect.succeed(step.snapshot) : Effect.fail(step.failure);
};

export interface Conversation {
	/**
	 * A scoped subscription to the conversation view. Interrupting the consumer
	 * closes the SDK connection in the stream's finalizer; it never sends Stop.
	 */
	readonly snapshots: Stream.Stream<Snapshot, ChatFailure, Scope.Scope>;
	/** Submit one user message and wait for its submission to settle. */
	readonly ask: (text: string) => Effect.Effect<Settled, ChatFailure>;
	/** Wait for an existing submission to settle without submitting again. */
	readonly settle: (submissionId: string) => Effect.Effect<Settled, ChatFailure>;
	/** Explicit Stop: `Conversation.abort()`. */
	readonly stop: Effect.Effect<void, ChatFailure>;
	readonly entries: Effect.Effect<ReadonlyArray<EntryView>, ChatFailure>;
	/** The model-facing history of the next provider request. */
	readonly history: Effect.Effect<ReadonlyArray<MessageView>, ChatFailure>;
}

export interface ChatShape {
	readonly main: Conversation;
	/** Rivet's actor fork after the seed: a separate actor with its own transcript. */
	readonly fork: (label: string) => Effect.Effect<Conversation, ChatFailure>;
}

export class Chat extends Context.Service<Chat, ChatShape>()("spike04/Chat") {}

type Handle = any;

export const conversation = (handle: Handle, id: ConversationId, record: Recorder): Conversation => {
	const call = <A>(method: string, run: () => Promise<A>): Effect.Effect<A, ChatFailure> =>
		Effect.gen(function*() {
			record({ event: "sdk.call", method });
			return yield* Effect.tryPromise<A, ChatFailure>({ try: run, catch: (error) => sdkFailure(method, error) });
		});

	const readEntries = call<{ items: ReadonlyArray<unknown> }>("conversation.entries", () =>
		handle.conversation.entries(id, { order: "ascending" }, 100),
	).pipe(
		Effect.flatMap((page) => {
			const decoded = attempt("entries", () => Schema.decodeUnknownSync(EntriesSchema)(page.items));
			return decoded.ok ? Effect.succeed(entryViews(decoded.value)) : Effect.fail(decoded.failure);
		}),
	);

	const settle = (submissionId: string) =>
		Effect.gen(function*() {
			const settled = yield* call<{ status: string; reason?: unknown }>(
				"submission.wait",
				() => handle.submission.wait(Number(submissionId)),
			);
			const entries = yield* readEntries;
			return {
				submissionId,
				status: settled.status as "done" | "unanswered",
				...(settled.reason === undefined ? {} : { reason: String(settled.reason) }),
				text: lastAssistant(entries),
				entries,
			} satisfies Settled;
		});

	const snapshots: Stream.Stream<Snapshot, ChatFailure, Scope.Scope> = Stream.callback<
		Snapshot,
		ChatFailure
	>((queue) =>
		Effect.gen(function*() {
			let current: unknown;
			let closed = false;
			const listener = yield* Effect.acquireRelease(
				Effect.sync(() => {
					record({ event: "listener.open", conversationId: String(id) });
					const conn = handle.connect();
					const off = conn.on("pi.view", (frame: PiViewFrame) => {
						if (closed || frame.conversationId !== id) return;
						const step = stepFrame(current, frame);
						if (!step.ok) {
							closed = true;
							off();
							Queue.failCauseUnsafe(queue, Cause.fail(step.failure));
							return;
						}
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
			const watched = yield* call<{ value: unknown }>("conversation.watch", () =>
				listener.conn.conversation.watch(id),
			);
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
				const submitted = yield* call<{ submissionId?: unknown; id?: unknown }>(
					"conversation.submit",
					() => handle.conversation.submit(id, { type: "input", content: text }),
				);
				const submissionId = String(submitted.submissionId ?? submitted.id);
				record({ event: "submitted", conversationId: String(id), submissionId });
				return yield* settle(submissionId);
			}),
		settle,
		stop: Effect.gen(function*() {
			record({ event: "stop.sent", conversationId: String(id) });
			yield* call("conversation.abort", () => handle.conversation.abort(id));
		}),
		entries: readEntries,
		history: call<{ messages: ReadonlyArray<unknown> }>("conversation.context", () =>
			handle.conversation.context(id),
		).pipe(
			Effect.flatMap((view) => {
				const decoded = attempt("context", () => Schema.decodeUnknownSync(MessagesSchema)(view.messages));
				return decoded.ok
					? Effect.succeed(decoded.value.map(messageView))
					: Effect.fail(decoded.failure);
			}),
		),
	};
};

export const makeChat = (options: {
	readonly client: Handle;
	readonly handle: Handle;
	readonly rootId: ConversationId;
	readonly record?: Recorder;
}): ChatShape => {
	const record = options.record ?? silent;
	return {
		main: conversation(options.handle, options.rootId, record),
		fork: (label: string) =>
			Effect.gen(function*() {
				record({ event: "sdk.call", method: "agent.resolve" });
				const actorId = yield* Effect.tryPromise<any, ChatFailure>({
					try: () => options.handle.resolve(),
					catch: (error) => sdkFailure("agent.resolve", error),
				});
				record({ event: "sdk.call", method: "agent.fork" });
				const side = yield* Effect.tryPromise<any, ChatFailure>({
					try: () => options.client.agent.fork(actorId, { input: { kind: label } }),
					catch: (error) => sdkFailure("agent.fork", error),
				});
				record({ event: "sdk.call", method: "harness.root" });
				const root = yield* Effect.tryPromise<{ id: number }, ChatFailure>({
					try: () => side.harness.root(),
					catch: (error) => sdkFailure("harness.root", error),
				});
				return conversation(side, root.id as ConversationId, record);
			}),
	};
};

export const layer = (options: Parameters<typeof makeChat>[0]): Layer.Layer<Chat> =>
	Layer.succeed(Chat, makeChat(options));
