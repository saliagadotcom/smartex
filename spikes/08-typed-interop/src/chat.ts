import { Context, type Effect, type Scope, type Stream } from "effect";

/**
 * The consumer-facing chat contract. This module names no Rivet, Pi or wire
 * type, so an in-memory Layer can implement it and a consumer test needs no engine.
 */

/** One recorder line: what the adapter did, in order. */
export type Event = Readonly<Record<string, unknown>>;

/** Evidence of what the adapter did, kept outside the consumer's interface. */
export type Recorder = (event: Event) => void;

export const silent: Recorder = () => {};

/** The two ways an SDK call fails at this boundary. An interruption is not one of them. */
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
}
export interface Conversation {
	/**
	 * A scoped subscription to the conversation view. Interrupting the consumer
	 * closes the SDK connection in the stream's finalizer; it never sends Stop.
	 */
	readonly snapshots: Stream.Stream<Snapshot, ChatFailure, Scope.Scope>;
	/** Submit one user message and wait for its submission to settle. */
	readonly ask: (text: string) => Effect.Effect<Settled, ChatFailure>;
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

export class Chat extends Context.Service<Chat, ChatShape>()("spike08/Chat") {}
