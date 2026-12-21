import { Effect, Fiber, Option, Ref, Stream } from "effect";
import type { ChatFailure, Conversation, Snapshot } from "./service.js";

/**
 * Driver-side observation of a consumer's view: one subscription fiber and the
 * snapshots it has seen. This is the reader the case programs use; it is not
 * part of the service.
 */
export type Reader = {
	readonly snapshots: Ref.Ref<Snapshot>;
	readonly revisions: Ref.Ref<ReadonlyArray<string>>;
	readonly frames: Ref.Ref<number>;
	readonly fiber: Fiber.Fiber<void, ChatFailure>;
};

export const attach = (conversation: Conversation): Effect.Effect<Reader> =>
	Effect.gen(function*() {
		const snapshots = yield* Ref.make<Snapshot>({ text: "", live: false, entries: [] });
		const revisions = yield* Ref.make<ReadonlyArray<string>>([]);
		const frames = yield* Ref.make(0);
		const fiber = yield* Effect.forkChild(
			Stream.runForEach(conversation.snapshots.pipe(Stream.scoped), (snapshot) =>
				Effect.gen(function*() {
					yield* Ref.set(snapshots, snapshot);
					yield* Ref.update(frames, (count) => count + 1);
					yield* Ref.update(revisions, (all) => [...all, snapshot.text]);
				}),
			),
		);
		return { snapshots, revisions, frames, fiber };
	});

export const current = (reader: Reader): Effect.Effect<Snapshot> => Ref.get(reader.snapshots);

/** Wait until the subscription has delivered at least `count` frames, then read it. */
export const waitFrames = (reader: Reader, count: number): Effect.Effect<Snapshot> =>
	Effect.gen(function*() {
		let frames = 0;
		while (frames < count) {
			frames = yield* Ref.get(reader.frames);
			if (frames < count) yield* Effect.sleep("10 millis");
		}
		return yield* Ref.get(reader.snapshots);
	});

/** Bounded wait on an observed text; the caller supplies the bound. */
export const waitText = (reader: Reader, expected: string): Effect.Effect<string> =>
	Effect.gen(function*() {
		let text = "";
		while (text !== expected) {
			text = (yield* Ref.get(reader.snapshots)).text;
			if (text !== expected) yield* Effect.sleep("20 millis");
		}
		return text;
	});

/** The same, but only for the in-flight generation's text. */
export const waitLive = (reader: Reader, expected: string): Effect.Effect<string> =>
	Effect.gen(function*() {
		let text = "";
		while (text !== expected) {
			const snapshot = yield* Ref.get(reader.snapshots);
			text = snapshot.live ? snapshot.text : "";
			if (text !== expected) yield* Effect.sleep("20 millis");
		}
		return text;
	});

/** A timeout is a finding, never a pass. */
export const withTimeout = <A, E, R>(
	label: string,
	effect: Effect.Effect<A, E, R>,
	duration: Parameters<typeof Effect.timeoutOption>[1] = "20 seconds",
): Effect.Effect<A, E, R> =>
	effect.pipe(
		Effect.timeoutOption(duration),
		Effect.flatMap(
			Option.match({
				onNone: () => Effect.die(new Error(`timeout waiting for ${label}`)),
				onSome: Effect.succeed,
			}),
		),
	);

export const interrupt = (reader: Reader): Effect.Effect<void> => Fiber.interrupt(reader.fiber);
