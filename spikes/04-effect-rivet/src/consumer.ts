import { Effect, Option, Stream } from "effect";
import { Chat, type ChatFailure } from "./service.js";

export type TurnReport = { readonly status: string; readonly reason?: string; readonly text: string };

export type ConsumerReport = {
	readonly turns: ReadonlyArray<TurnReport>;
	readonly visible: string;
	readonly live: boolean;
};

/**
 * A chat consumer written only against `Chat`. It names no Rivet, Pi or wire
 * type, so an in-memory Layer can run it without starting an engine.
 */
export const converse = (
	prompts: ReadonlyArray<string>,
): Effect.Effect<ConsumerReport, ChatFailure, Chat> =>
	Effect.gen(function*() {
		const chat = yield* Chat;
		const turns: TurnReport[] = [];
		for (const prompt of prompts) {
			const settled = yield* chat.main.ask(prompt);
			turns.push({
				status: settled.status,
				...(settled.reason === undefined ? {} : { reason: settled.reason }),
				text: settled.text,
			});
		}
		const head = yield* chat.main.snapshots.pipe(Stream.take(1), Stream.scoped, Stream.runHead);
		const snapshot = Option.getOrNull(head);
		return { turns, visible: snapshot?.text ?? "", live: snapshot?.live ?? false };
	});
