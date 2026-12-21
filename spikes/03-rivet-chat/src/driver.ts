import { mkdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ConversationId } from "@earendil-works/pi-durable";
import { setupTest } from "rivetkit/test";
import { makeRegistry } from "./agent.js";
import { createScriptedModel, type ScriptedModel } from "./scripted-model.js";

type Handle = any;

export const RESULTS = fileURLToPath(new URL("../results/", import.meta.url));
export const DATA = join(RESULTS, "data");

export function log(message: string): void {
	process.stderr.write(`[spike03] ${message}\n`);
}

export function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Bounded wait on an explicit signal. A timeout is a finding, not a pass. */
export async function waitFor<T>(
	label: string,
	probe: () => T | Promise<T | undefined> | undefined,
	timeoutMs = 20_000,
	intervalMs = 50,
): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	let lastError: unknown;
	while (Date.now() < deadline) {
		try {
			const value = await probe();
			if (value !== undefined && value !== false) return value as T;
		} catch (error) {
			lastError = error;
		}
		await sleep(intervalMs);
	}
	const detail = lastError === undefined ? "" : `; last error: ${String(lastError)}`;
	throw new Error(`timeout after ${timeoutMs} ms waiting for ${label}${detail}`);
}

export async function freePort(): Promise<number> {
	return new Promise((resolve, reject) => {
		const server = createServer();
		server.once("error", reject);
		server.listen(0, "127.0.0.1", () => {
			const address = server.address();
			const port = typeof address === "object" && address !== null ? address.port : 0;
			server.close(() => resolve(port));
		});
	});
}

export type MessageView = { role: string; text: string; stopReason?: string };

export function messageViews(messages: readonly unknown[]): MessageView[] {
	return messages.map((raw) => {
		const message = raw as { role: string; content?: unknown; stopReason?: string };
		let text = "";
		if (typeof message.content === "string") text = message.content;
		else if (Array.isArray(message.content)) {
			text = message.content
				.map((block) => {
					const value = block as { type?: string; text?: string };
					return value.type === "text" ? (value.text ?? "") : "";
				})
				.join("");
		}
		return {
			role: message.role,
			text,
			...(message.role === "assistant" ? { stopReason: message.stopReason } : {}),
		};
	});
}

export type CaseContext = {
	name: string;
	dataDir: string;
	port: number;
	model: ScriptedModel;
	registry: ReturnType<typeof makeRegistry>;
	client: any;
	handle: Handle;
	rootId: ConversationId;
	startedAt: number;
};

/**
 * Fresh data directory, fresh local engine, fresh actor. The engine is the
 * real `rivetkit` binary at 3.1.4, spawned on a free port.
 */
export async function startCase(
	name: string,
	options: { logPath?: string; dataDir?: string; keepData?: boolean; port?: number } = {},
): Promise<CaseContext> {
	const startedAt = Date.now();
	const dataDir = options.dataDir ?? join(DATA, name);
	if (options.keepData !== true) await rm(dataDir, { recursive: true, force: true });
	await mkdir(dataDir, { recursive: true });
	await mkdir(dirname(options.logPath ?? join(RESULTS, "calls.jsonl")), { recursive: true });

	const port = options.port ?? (await freePort());
	process.env.RIVETKIT_STORAGE_PATH = dataDir;
	process.env.RIVET_RUN_ENGINE = "1";
	process.env.RIVET_RUN_ENGINE_PORT = String(port);
	process.env.RIVET_RUN_SERVICES = "0";
	log(`${name}: data=${dataDir} enginePort=${port}`);
	const model = createScriptedModel({ logPath: options.logPath });
	const registry = makeRegistry(model);
	registry.start();
	log(`${name}: registry started`);
	await waitFor(
		"local engine health",
		async () => {
			const response = await registry.routes.health();
			return response.ok ? true : undefined;
		},
		60_000,
		100,
	);

	log(`${name}: engine healthy`);
	const { client } = await setupTest({ onTestFinished() {} } as any, registry);
	const handle = client.agent.getOrCreate([name]);
	log(`${name}: actor handle created`);
	const root = await handle.harness.root();
	log(`${name}: root ${String(root.id)}`);

	return {
		name,
		dataDir,
		port,
		model,
		registry,
		client,
		handle,
		rootId: root.id,
		startedAt,
	};
}

export async function stopCase(context: CaseContext): Promise<void> {
	await context.client.dispose();
	await context.registry.shutdown();
}

export async function submitOn(
	handle: Handle,
	conversationId: ConversationId,
	content: string,
): Promise<string> {
	const result = await handle.conversation.submit(conversationId, {
		type: "input",
		content,
	});
	log(`submit result: ${JSON.stringify(result)}`);
	return result.submissionId ?? result.id;
}

export async function submit(context: CaseContext, content: string): Promise<string> {
	return submitOn(context.handle, context.rootId, content);
}

export async function waitForSettled(
	handle: Handle,
	submissionId: string,
	timeoutMs = 20_000,
): Promise<any> {
	return waitFor(
		`submission ${submissionId}`,
		async () => {
			const record = await handle.submission.status(submissionId);
			return record.status === "done" || record.status === "unanswered" ? record : undefined;
		},
		timeoutMs,
		100,
	);
}

export async function waitForSubmission(
	context: CaseContext,
	submissionId: string,
	timeoutMs = 20_000,
): Promise<any> {
	return waitForSettled(context.handle, submissionId, timeoutMs);
}

export async function seed(context: CaseContext): Promise<any> {
	const submissionId = await submit(context, "Which book?");
	const record = await waitForSubmission(context, submissionId, 15_000);
	if (record.status !== "done") {
		throw new Error(`seed did not answer: ${JSON.stringify(record)}`);
	}
	return { submissionId, record };
}

export async function contextMessages(context: CaseContext): Promise<MessageView[]> {
	const view = await context.handle.conversation.context(context.rootId);
	return messageViews(view.messages);
}

export async function entries(context: CaseContext): Promise<any[]> {
	const page = await context.handle.conversation.entries(
		context.rootId,
		{ order: "ascending" },
		100,
	);
	return [...page.items];
}
