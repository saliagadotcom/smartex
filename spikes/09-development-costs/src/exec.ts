import { spawn } from "node:child_process";

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export type ExecResult = {
	readonly code: number | null;
	readonly signal: NodeJS.Signals | null;
	readonly wallMs: number;
	readonly stdout: string;
	readonly stderr: string;
	readonly timedOut: boolean;
	readonly error?: string;
};

/** One bounded child command. A timeout is a failure, never a pass. */
export async function run(
	command: string,
	args: readonly string[],
	options: { cwd: string; env?: NodeJS.ProcessEnv; timeoutMs: number; maxOutputBytes?: number },
): Promise<ExecResult> {
	const cap = options.maxOutputBytes ?? 65_536;
	const startedAt = Date.now();
	return new Promise((resolve) => {
		let stdout = "";
		let stderr = "";
		let timedOut = false;
		let settled = false;
		const child = spawn(command, [...args], {
			cwd: options.cwd,
			env: options.env ?? process.env,
			stdio: ["ignore", "pipe", "pipe"],
		});
		const finish = (code: number | null, signal: NodeJS.Signals | null, error?: string): void => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			resolve({ code, signal, wallMs: Date.now() - startedAt, stdout, stderr, timedOut, ...(error === undefined ? {} : { error }) });
		};
		const timer = setTimeout(() => {
			timedOut = true;
			child.kill("SIGKILL");
		}, options.timeoutMs);
		child.stdout?.on("data", (chunk: Buffer) => {
			if (stdout.length < cap) stdout += chunk.toString();
		});
		child.stderr?.on("data", (chunk: Buffer) => {
			if (stderr.length < cap) stderr += chunk.toString();
		});
		child.once("error", (error) => finish(null, null, String(error)));
		child.once("exit", (code, signal) => finish(code, signal));
	});
}
