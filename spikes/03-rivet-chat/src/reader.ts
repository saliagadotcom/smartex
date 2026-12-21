import { apply } from "@earendil-works/chord/delta";
import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { ConversationId, ConversationView } from "@earendil-works/pi-durable";
import type { PiViewFrame } from "@rivet-dev/pi";

type Handle = any;
type Conn = any;

export type EntryView = {
	id: string;
	kind: string;
	role: string;
	text: string;
	stopReason?: string;
};

export type Revision = {
	at: number;
	seq: number;
	text: string;
};

function blockText(block: unknown): string {
	if (typeof block !== "object" || block === null) return "";
	const value = block as { type?: string; text?: string };
	return value.type === "text" ? (value.text ?? "") : "";
}

function contentText(message: { content?: unknown }): string {
	if (typeof message.content === "string") return message.content;
	if (Array.isArray(message.content)) return message.content.map(blockText).join("");
	return "";
}

/** The text a chat UI renders: the live partial while one exists, otherwise the newest assistant entry. */
export function visibleText(view: ConversationView): string {
	const live = view.docs["pi.live"] as
		| { generation?: { message?: AssistantMessage } }
		| undefined;
	const partial = live?.generation?.message;
	if (partial !== undefined) {
		const text = contentText(partial);
		if (text.length > 0) return text;
	}
	for (let index = view.entries.length - 1; index >= 0; index--) {
		const messages = view.entries[index].model ?? [];
		for (let inner = messages.length - 1; inner >= 0; inner--) {
			const message = messages[inner];
			if (message.role === "assistant") return contentText(message);
		}
	}
	return "";
}

/** Visible entries, oldest first, with the model-facing text of each message. */
export function entryViews(view: ConversationView): EntryView[] {
	const views: EntryView[] = [];
	for (const entry of view.entries) {
		const messages = entry.model ?? [];
		if (messages.length === 0) {
			views.push({ id: String(entry.id), kind: entry.kind, role: "-", text: "" });
			continue;
		}
		for (const message of messages) {
			views.push({
				id: String(entry.id),
				kind: entry.kind,
				role: message.role,
				text: contentText(message),
				...(message.role === "assistant"
					? { stopReason: (message as { stopReason?: string }).stopReason }
					: {}),
			});
		}
	}
	return views;
}

export class Reader {
	readonly conn: Conn;
	view: ConversationView;
	readonly revisions: Revision[] = [];
	frames = 0;
	private readonly off: () => void;

	private constructor(conn: Conn, view: ConversationView, off: () => void) {
		this.conn = conn;
		this.view = view;
		this.off = off;
		this.revisions.push({ at: Date.now(), seq: 0, text: visibleText(view) });
	}

	/** Attach a fresh connection, subscribe before watching, and return its first full view. */
	static async attach(handle: Handle, conversationId: ConversationId): Promise<Reader> {
		const conn: Conn = handle.connect();
		let reader: Reader | undefined;
		const off = conn.on("pi.view", (frame: PiViewFrame) => {
			if (frame.conversationId !== conversationId) return;
			if (reader === undefined) return;
			reader.frames += 1;
			reader.view =
				frame.seq === 0
					? (frame.value as ConversationView)
					: (apply(reader.view, frame.ops ?? []) as ConversationView);
			reader.revisions.push({
				at: Date.now(),
				seq: frame.seq,
				text: visibleText(reader.view),
			});
		});
		const initial = await conn.conversation.watch(conversationId);
		reader = new Reader(conn, initial.value as ConversationView, off);
		return reader;
	}

	text(): string {
		return visibleText(this.view);
	}

	/** Only the live generation's text, not a persisted partial. */
	liveText(): string {
		const live = this.view.docs["pi.live"] as
			| { generation?: { message?: AssistantMessage } }
			| undefined;
		const partial = live?.generation?.message;
		return partial === undefined ? "" : contentText(partial);
	}

	entries(): EntryView[] {
		return entryViews(this.view);
	}

	/**
	 * End the subscription and prove it ended: no frame may arrive after
	 * dispose. A frame that lands during dispose is counted before the
	 * snapshot, so the check compares two quiet reads.
	 */
	async detach(): Promise<{
		framesAtDispose: number;
		framesAfterQuiet: number;
		stopped: boolean;
		status: string;
	}> {
		this.off();
		await this.conn.dispose();
		await new Promise((resolve) => setTimeout(resolve, 100));
		const framesAtDispose = this.frames;
		await new Promise((resolve) => setTimeout(resolve, 500));
		return {
			framesAtDispose,
			framesAfterQuiet: this.frames,
			stopped: this.frames === framesAtDispose,
			status: String(this.conn.connStatus),
		};
	}
}
