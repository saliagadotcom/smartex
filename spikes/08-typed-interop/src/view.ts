import { applyImmutable, decoder } from "@earendil-works/chord/delta";
import { Effect, Schema } from "effect";
import type { ChatFailure, EntryView, MessageView, Snapshot } from "./chat.js";

/**
 * Projection from Pi's payloads to what a chat UI renders, plus the one runtime
 * gate for the view that arrives over the wire. The SDK types say what a payload
 * should be; the Schema says what the adapter can actually read.
 */

const TextBlockSchema = Schema.Struct({ type: Schema.String, text: Schema.optional(Schema.String) });
const MessageSchema = Schema.Struct({
	role: Schema.String,
	content: Schema.Union([Schema.String, Schema.Array(TextBlockSchema)]),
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
const LiveSchema = Schema.Struct({
	generation: Schema.optional(Schema.Struct({ message: Schema.optional(MessageSchema) })),
});
const FrameSchema = Schema.Struct({
	conversationId: Schema.Number,
	seq: Schema.Number,
	value: Schema.optional(Schema.Unknown),
	ops: Schema.optional(Schema.Array(Schema.Unknown)),
});

type DecodedMessage = typeof MessageSchema.Type;
type DecodedEntry = typeof EntrySchema.Type;
export type View = typeof ViewSchema.Type;

export type Decoded<A> = { readonly ok: true; readonly value: A } | { readonly ok: false; readonly failure: ChatFailure };
const detailOf = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : String(error));
const malformed = (detail: string): ChatFailure => ({ _tag: "MalformedView", detail });

/** Every payload the adapter reads crosses this one decode. */
const attempt = <A>(label: string, run: () => A): Decoded<A> => {
	try {
		return { ok: true, value: run() };
	} catch (error) {
		return { ok: false, failure: malformed(`${label}: ${detailOf(error)}`) };
	}
};

export const textOf = (content: DecodedMessage["content"]): string =>
	typeof content === "string"
		? content
		: content.map((block) => (block.type === "text" ? block.text ?? "" : "")).join("");

export const messageView = (message: DecodedMessage): MessageView => ({
	role: message.role,
	text: textOf(message.content),
	...(message.role === "assistant" && message.stopReason !== undefined
		? { stopReason: message.stopReason }
		: {}),
});

export const entryViews = (entries: ReadonlyArray<DecodedEntry>): ReadonlyArray<EntryView> =>
	entries.flatMap((entry) =>
		(entry.model ?? []).map((message) => ({ id: String(entry.id), kind: entry.kind, ...messageView(message) })),
	);

/** The live document's partial, when Pi is streaming one. */
const liveText = (docs: Readonly<Record<string, unknown>>): string => {
	const decoded = attempt("live", () => Schema.decodeUnknownSync(LiveSchema)(docs["pi.live"]));
	const message = decoded.ok ? decoded.value.generation?.message : undefined;
	return message === undefined ? "" : textOf(message.content);
};

export const lastAssistant = (entries: ReadonlyArray<EntryView>): string => {
	for (let index = entries.length - 1; index >= 0; index--) {
		if (entries[index].role === "assistant") return entries[index].text;
	}
	return "";
};

export const snapshotOf = (view: View): Snapshot => {
	const entries = entryViews(view.entries);
	const live = liveText(view.docs);
	return { text: live.length > 0 ? live : lastAssistant(entries), live: live.length > 0, entries };
};

export const decodeView = (value: unknown): Decoded<View> =>
	attempt("view", () => Schema.decodeUnknownSync(ViewSchema)(value));

/** The entries page, through the same gate as the view. */
export const decodeEntries = (items: unknown): Decoded<ReadonlyArray<EntryView>> => {
	const decoded = attempt("entries", () => Schema.decodeUnknownSync(Schema.Array(EntrySchema))(items));
	return decoded.ok ? { ok: true, value: entryViews(decoded.value) } : decoded;
};

/** The model-facing history, through the same gate as the view. */
export const decodeHistory = (messages: unknown): Decoded<ReadonlyArray<MessageView>> => {
	const decoded = attempt("context", () => Schema.decodeUnknownSync(Schema.Array(MessageSchema))(messages));
	return decoded.ok ? { ok: true, value: decoded.value.map(messageView) } : decoded;
};

export type ViewStep =
	| { readonly ok: true; readonly conversationId: number; readonly view: View; readonly snapshot: Snapshot }
	| { readonly ok: false; readonly failure: ChatFailure };

/**
 * One `pi.view` frame against the view it updates. The SDK's event callback is
 * `unknown` at 3.1.4, so the frame, its view and its ops all cross this gate.
 * `seq` 0 starts a view; later frames carry Chord operations, which the SDK's
 * own decoder validates before `applyImmutable` folds them in.
 */
export const stepFrame = (current: View | undefined, frame: unknown): ViewStep => {
	const envelope = attempt("frame", () => Schema.decodeUnknownSync(FrameSchema)(frame));
	if (!envelope.ok) return envelope;
	const { conversationId, seq, value, ops } = envelope.value;
	if (seq === 0) {
		if (value === undefined) return { ok: false, failure: malformed("frame 0 without a value") };
		const decoded = decodeView(value);
		return decoded.ok
			? { ok: true, conversationId, view: decoded.value, snapshot: snapshotOf(decoded.value) }
			: decoded;
	}
	if (current === undefined) return { ok: false, failure: malformed("delta frame without a base view") };
	const decodedOps = attempt("ops", () => decoder().decode(ops ?? []));
	if (!decodedOps.ok) return decodedOps;
	const decoded = decodeView(applyImmutable(current, decodedOps.value));
	return decoded.ok
		? { ok: true, conversationId, view: decoded.value, snapshot: snapshotOf(decoded.value) }
		: decoded;
};

/** A decoded result as an Effect, so a consumer sees a typed failure. */
export const lift = <A>(decoded: Decoded<A>): Effect.Effect<A, ChatFailure> =>
	decoded.ok ? Effect.succeed(decoded.value) : Effect.fail(decoded.failure);

export const snapshotFromFrame = (frame: unknown): Effect.Effect<Snapshot, ChatFailure> => {
	const step = stepFrame(undefined, frame);
	return lift(step.ok ? { ok: true, value: step.snapshot } : step);
};
