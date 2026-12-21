import { appendFileSync } from "node:fs";
import {
	createAssistantMessageEventStream,
	type Api,
	type AssistantMessage,
	type AssistantMessageEventStream,
	type Model,
	type SimpleStreamOptions,
	type TranscriptContext,
} from "@earendil-works/pi-ai";
import type { PiProviderConfig } from "@rivet-dev/pi";

export const MODEL = "mock/mock-model";

/** The scripted prompts. Any other prompt fails loudly instead of returning a canned answer. */
export const SCRIPTS = {
	"Which book?": ["The Glass Orchard."],
	"When is the club meeting?": ["Tuesday", " at ", "seven."],
	"What is the title?": ["Side: The Glass Orchard."],
	"Still there?": ["Yes."],
} as const;

/** The prompt whose stream the driver holds after its first chunk. */
export const GATED_PROMPT = "When is the club meeting?";

export type MessageView = {
	role: string;
	text: string;
	stopReason?: string;
};

export type CallRecord = {
	pid: number;
	call: number;
	prompt: string;
	chunks: string[];
	at: number;
	/** Set only when the provider observed the abort signal. */
	abortedAt?: number;
	/** When the gate released the remaining chunks. */
	releasedAt?: number;
	/** What Pi sent as model context, flattened to role and text. */
	messages: MessageView[];
};

export type Gate = {
	readonly isOpen: boolean;
	open(): void;
	wait(signal?: AbortSignal): Promise<"released" | "aborted">;
};

function makeGate(): Gate {
	let opened = false;
	const waiters = new Set<() => void>();
	return {
		get isOpen() {
			return opened;
		},
		open() {
			if (opened) return;
			opened = true;
			for (const wake of [...waiters]) wake();
			waiters.clear();
		},
		wait(signal) {
			if (opened) return Promise.resolve("released");
			if (signal?.aborted) return Promise.resolve("aborted");
			return new Promise((resolve) => {
				const finish = (outcome: "released" | "aborted") => {
					waiters.delete(onOpen);
					signal?.removeEventListener("abort", onAbort);
					resolve(outcome);
				};
				const onOpen = () => finish("released");
				const onAbort = () => finish("aborted");
				waiters.add(onOpen);
				signal?.addEventListener("abort", onAbort, { once: true });
			});
		},
	};
}

function blockText(block: unknown): string {
	if (typeof block !== "object" || block === null) return "";
	const value = block as { type?: string; text?: string; thinking?: string; name?: string };
	if (value.type === "text") return value.text ?? "";
	if (value.type === "thinking") return value.thinking ?? "";
	if (value.type === "toolCall") return `[tool ${value.name ?? "?"}]`;
	return "";
}

function messageText(message: TranscriptContext["messages"][number]): string {
	const content = (message as { content?: unknown }).content;
	if (typeof content === "string") return content;
	if (Array.isArray(content)) return content.map(blockText).join("");
	return "";
}

function toView(message: TranscriptContext["messages"][number]): MessageView {
	const text = messageText(message);
	const view: MessageView = {
		role: message.role,
		text: message.role === "system" ? `<system prompt: ${text.length} chars>` : text,
	};
	const stopReason = (message as { stopReason?: string }).stopReason;
	if (message.role === "assistant" && stopReason !== undefined) view.stopReason = stopReason;
	return view;
}

function promptOf(context: TranscriptContext): string {
	for (let index = context.messages.length - 1; index >= 0; index--) {
		const message = context.messages[index];
		if (message.role === "user") return messageText(message);
	}
	throw new Error("scripted model received a request without a user message");
}

function zeroUsage(): AssistantMessage["usage"] {
	return {
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		totalTokens: 0,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	};
}

function assistantMessage(text: string, stopReason: AssistantMessage["stopReason"]): AssistantMessage {
	return {
		role: "assistant",
		content: [{ type: "text", text }],
		api: "mock",
		provider: "mock",
		model: "mock-model",
		usage: zeroUsage(),
		stopReason,
		timestamp: Date.now(),
	};
}

function snapshot(message: AssistantMessage): AssistantMessage {
	return { ...message, content: message.content.map((block) => ({ ...block })) };
}

export type ScriptedModel = {
	provider: PiProviderConfig;
	gate: Gate;
	calls: CallRecord[];
	/** Provider attempts for one prompt, excluding the seed and every other prompt. */
	attempts(prompt: string): number;
	abortedCalls(): CallRecord[];
};

/**
 * A three-chunk scripted text model. The meeting answer holds after `Tuesday`
 * until `gate.open()`, and an abort signal ends the stream with an `error`
 * event and a record of when the provider saw it.
 */
export function createScriptedModel(options: { logPath?: string } = {}): ScriptedModel {
	const gate = makeGate();
	const calls: CallRecord[] = [];
	let nextCall = 1;

	const streamSimple = (
		model: Model<Api>,
		context: TranscriptContext,
		streamOptions?: SimpleStreamOptions,
	): AssistantMessageEventStream => {
		const prompt = promptOf(context);
		const script = SCRIPTS[prompt as keyof typeof SCRIPTS];
		if (script === undefined) {
			throw new Error(`scripted model has no answer for ${JSON.stringify(prompt)}`);
		}
		const record: CallRecord = {
			pid: process.pid,
			call: nextCall++,
			prompt,
			chunks: [...script],
			at: Date.now(),
			messages: context.messages.map(toView),
		};
		calls.push(record);
		const write = (stage: "start" | "end") => {
			if (options.logPath === undefined) return;
			appendFileSync(options.logPath, `${JSON.stringify({ ...record, stage })}\n`);
		};
		write("start");

		const stream = createAssistantMessageEventStream();
		const partial = assistantMessage("", "pending");
		const signal = streamOptions?.signal;

		void (async () => {
			const abort = () => {
				record.abortedAt = Date.now();
				write("end");
				const aborted = { ...snapshot(partial), stopReason: "aborted" as const };
				stream.push({ type: "error", reason: "aborted", error: aborted });
				stream.end(aborted);
			};
			try {
				stream.push({ type: "start", partial: snapshot(partial) });
				partial.content = [{ type: "text", text: "" }];
				stream.push({ type: "text_start", contentIndex: 0, partial: snapshot(partial) });
				for (let index = 0; index < script.length; index++) {
					if (index === 1 && prompt === GATED_PROMPT) {
						const outcome = await gate.wait(signal);
						if (outcome === "aborted") {
							abort();
							return;
						}
						record.releasedAt = Date.now();
					}
					if (signal?.aborted) {
						abort();
						return;
					}
					const block = partial.content[0];
					if (block.type !== "text") throw new Error("scripted text block went missing");
					block.text += script[index];
					stream.push({
						type: "text_delta",
						contentIndex: 0,
						delta: script[index],
						partial: snapshot(partial),
					});
				}
				const done = { ...snapshot(partial), stopReason: "stop" as const };
				stream.push({
					type: "text_end",
					contentIndex: 0,
					content: blockText(done.content[0]),
					partial: snapshot(done),
				});
				stream.push({ type: "done", reason: "stop", message: done });
				write("end");
				stream.end(done);
			} catch (error) {
				write("end");
				const message = {
					...snapshot(partial),
					stopReason: "error" as const,
					errorMessage: error instanceof Error ? error.message : String(error),
				};
				stream.push({ type: "error", reason: "error", error: message });
				stream.end(message);
			}
		})();

		return stream;
	};

	const provider: PiProviderConfig = {
		name: "Scripted book club model",
		baseUrl: "http://localhost:0",
		api: "mock",
		apiKey: "mock",
		models: [
			{
				id: "mock-model",
				name: "mock-model",
				reasoning: false,
				input: ["text"],
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				contextWindow: 1_000_000,
				maxTokens: 4096,
			},
		],
		streamSimple,
	};

	return {
		provider,
		gate,
		calls,
		attempts: (prompt) => calls.filter((call) => call.prompt === prompt).length,
		abortedCalls: () => calls.filter((call) => call.abortedAt !== undefined),
	};
}
