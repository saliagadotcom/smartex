import { mkdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ConversationId } from "@earendil-works/pi-durable";
import type { Client } from "rivetkit";
import { setupTest } from "rivetkit/test";
import { makeRegistry } from "./agent.js";
import { createScriptedModel, type ScriptedModel } from "./fixture.js";
import type { AgentHandle } from "./adapter.js";

/** The native client setup: a real local Rivet engine and one Pi actor. */

export const RESULTS = fileURLToPath(new URL("../results/", import.meta.url));
export const DATA = join(RESULTS, "data");

function log(message: string): void {
	process.stderr.write(`[spike08] ${message}\n`);
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Bounded wait on an explicit signal. A timeout is a finding, not a pass. */
async function waitFor<T>(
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

async function freePort(): Promise<number> {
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

export type EngineContext = {
	name: string;
	dataDir: string;
	port: number;
	model: ScriptedModel;
	registry: ReturnType<typeof makeRegistry>;
	client: Client<ReturnType<typeof makeRegistry>>;
	handle: AgentHandle;
	rootId: ConversationId;
};

/**
 * Fresh data directory, fresh local engine, fresh actor. The engine is the real
 * `rivetkit` binary at 3.1.4, spawned on a free port, exactly as in S03 and S04.
 */
export async function startCase(
	name: string,
	options: { logPath?: string; dataDir?: string } = {},
): Promise<EngineContext> {
	const dataDir = options.dataDir ?? join(DATA, name);
	await rm(dataDir, { recursive: true, force: true });
	await mkdir(dataDir, { recursive: true });
	if (options.logPath !== undefined) await mkdir(dirname(options.logPath), { recursive: true });

	const port = await freePort();
	process.env.RIVETKIT_STORAGE_PATH = dataDir;
	process.env.RIVET_RUN_ENGINE = "1";
	process.env.RIVET_RUN_ENGINE_PORT = String(port);
	process.env.RIVET_RUN_SERVICES = "0";
	log(`${name}: data=${dataDir} enginePort=${port}`);
	const model = createScriptedModel({ logPath: options.logPath });
	const registry = makeRegistry(model);
	registry.config.test = { enabled: true };
	registry.start();
	await waitFor(
		"local engine health",
		async () => {
			const response = await registry.routes.health();
			return response.ok ? true : undefined;
		},
		120_000,
		100,
	);

	// `setupTest` wants a vitest context it never uses here; this driver is not vitest.
	const { client } = await setupTest({ onTestFinished() {} } as any, registry);
	const handle = client.agent.getOrCreate([name]);
	const root = await handle.harness.root();
	log(`${name}: actor ready, root ${String(root.id)}`);

	return { name, dataDir, port, model, registry, client, handle, rootId: root.id };
}

export async function stopCase(context: EngineContext): Promise<void> {
	await context.client.dispose();
	await context.registry.shutdown();
}
