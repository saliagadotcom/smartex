import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, rm, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { COPY_ENTRIES, type CaseDef } from "./cases.js";
import { run, type ExecResult } from "./exec.js";

/** The pinned install command. Offline from the local npm cache, no package scripts. */
export const INSTALL_ARGS = ["ci", "--offline", "--no-audit", "--no-fund", "--ignore-scripts"] as const;

export type LockfileStats = {
	readonly lockfileVersion: number;
	readonly entries: number;
	readonly prod: number;
	readonly dev: number;
	readonly optional: number;
	readonly uniqueNames: number;
	readonly platformBins: readonly string[];
};

export type Footprint = {
	readonly bytes: number;
	readonly files: number;
	readonly top: ReadonlyArray<{ readonly name: string; readonly bytes: number }>;
};

export type InstallResult = {
	readonly command: string;
	readonly wallMs: number;
	readonly ok: boolean;
	readonly detail: string;
};

export type Prepared = {
	readonly def: CaseDef;
	readonly copyDir: string;
	readonly directDependencies: Record<string, string>;
	readonly lockfile: LockfileStats;
	readonly install: InstallResult;
	readonly footprint: Footprint;
};

const isScoped = (name: string): boolean => name.startsWith("@");

const packageNameOf = (entry: string): string => {
	const marker = "node_modules/";
	const index = entry.lastIndexOf(marker);
	const rest = index === -1 ? entry : entry.slice(index + marker.length);
	const parts = rest.split("/");
	return isScoped(parts[0] ?? "") ? `${parts[0]}/${parts[1] ?? ""}` : parts[0] ?? "";
};

export async function lockfileStats(lockPath: string): Promise<LockfileStats> {
	const lock = JSON.parse(await readFile(lockPath, "utf8")) as {
		lockfileVersion: number;
		packages: Record<string, { name?: string; dev?: boolean; optional?: boolean }>;
	};
	const entries = Object.keys(lock.packages).filter((key) => key !== "");
	const names = new Set(entries.map((key) => lock.packages[key]?.name ?? packageNameOf(key)));
	const platformBins = [...names]
		.filter((name) => /(darwin|linux|win32|freebsd|android)[-/](arm64|x64|ia32|armv7|arm)/.test(name))
		.sort();
	return {
		lockfileVersion: lock.lockfileVersion,
		entries: entries.length,
		prod: entries.filter((key) => lock.packages[key]?.dev !== true).length,
		dev: entries.filter((key) => lock.packages[key]?.dev === true).length,
		optional: entries.filter((key) => lock.packages[key]?.optional === true).length,
		uniqueNames: names.size,
		platformBins,
	};
}

/** Copy only the package's own files. The source package is never written to. */
export async function copyCase(def: CaseDef, copyDir: string): Promise<void> {
	await rm(copyDir, { recursive: true, force: true });
	await mkdir(copyDir, { recursive: true });
	for (const entry of COPY_ENTRIES) {
		await cp(join(def.sourceDir, entry), join(copyDir, entry), { recursive: true });
	}
	await cp(def.probeSource, join(copyDir, def.probeName));
}

export async function install(copyDir: string): Promise<InstallResult> {
	const env = { ...process.env, NO_COLOR: "1", npm_config_update_notifier: "false", npm_config_loglevel: "warn" };
	const offline = await run("npm", INSTALL_ARGS, { cwd: copyDir, env, timeoutMs: 300_000 });
	if (offline.code === 0 && !offline.timedOut) {
		return { command: `npm ${INSTALL_ARGS.join(" ")}`, wallMs: offline.wallMs, ok: true, detail: "ok" };
	}
	// A cold npm cache needs one online install; it is recorded, so a timed run
	// cannot pass off network time as cache time.
	const online = await run("npm", ["ci", "--no-audit", "--no-fund", "--ignore-scripts"], {
		cwd: copyDir,
		env,
		timeoutMs: 300_000,
	});
	if (online.code === 0 && !online.timedOut) {
		return {
			command: "npm ci --no-audit --no-fund --ignore-scripts (network fallback)",
			wallMs: offline.wallMs + online.wallMs,
			ok: true,
			detail: "offline install failed; used the network fallback",
		};
	}
	return {
		command: `npm ${INSTALL_ARGS.join(" ")}`,
		wallMs: offline.wallMs + online.wallMs,
		ok: false,
		detail: describeFailure(online),
	};
}

export function describeFailure(result: ExecResult): string {
	if (result.timedOut) return `timed out after ${result.wallMs} ms`;
	if (result.error !== undefined) return result.error;
	if (result.code === 0) return "ok";
	const tail = (result.stderr.trim() || result.stdout.trim()).split("\n").slice(-4).join("\n");
	return `exit ${String(result.code)}${tail === "" ? "" : `: ${tail}`}`;
}

async function walk(dir: string): Promise<{ bytes: number; files: number }> {
	let bytes = 0;
	let files = 0;
	const entries = await readdir(dir, { withFileTypes: true });
	for (const entry of entries) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			const inner = await walk(path);
			bytes += inner.bytes;
			files += inner.files;
		} else if (entry.isSymbolicLink()) {
			files += 1;
		} else if (entry.isFile()) {
			const info = await stat(path);
			// Disk usage in 512-byte blocks, so many small files are not undercounted.
			bytes += (info.blocks ?? Math.ceil(info.size / 512)) * 512;
			files += 1;
		}
	}
	return { bytes, files };
}

export async function footprint(nodeModules: string): Promise<Footprint> {
	const total = await walk(nodeModules);
	const packages: { name: string; bytes: number }[] = [];
	for (const entry of await readdir(nodeModules, { withFileTypes: true })) {
		if (!entry.isDirectory() || entry.name === ".bin") continue;
		if (isScoped(entry.name)) {
			for (const inner of await readdir(join(nodeModules, entry.name), { withFileTypes: true })) {
				if (!inner.isDirectory()) continue;
				const size = await walk(join(nodeModules, entry.name, inner.name));
				packages.push({ name: `${entry.name}/${inner.name}`, bytes: size.bytes });
			}
		} else {
			const size = await walk(join(nodeModules, entry.name));
			packages.push({ name: entry.name, bytes: size.bytes });
		}
	}
	packages.sort((a, b) => b.bytes - a.bytes);
	return { bytes: total.bytes, files: total.files, top: packages.slice(0, 6) };
}

/** A hash of the source package's own files, to prove the run only read them. */
export async function hashSource(sourceDir: string): Promise<{ hash: string; files: number }> {
	const hash = createHash("sha256");
	let files = 0;
	const visit = async (path: string): Promise<void> => {
		const info = await stat(path);
		if (info.isDirectory()) {
			const entries = (await readdir(path)).sort();
			for (const entry of entries) await visit(join(path, entry));
			return;
		}
		files += 1;
		hash.update(relative(sourceDir, path));
		hash.update("\0");
		hash.update(await readFile(path));
		hash.update("\0");
	};
	for (const entry of COPY_ENTRIES) await visit(join(sourceDir, entry));
	return { hash: hash.digest("hex"), files };
}

export async function prepareCase(def: CaseDef, copyDir: string): Promise<Prepared> {
	await copyCase(def, copyDir);
	const installResult = await install(copyDir);
	const packageJson = JSON.parse(await readFile(join(def.sourceDir, "package.json"), "utf8")) as {
		dependencies?: Record<string, string>;
		devDependencies?: Record<string, string>;
	};
	return {
		def,
		copyDir,
		directDependencies: { ...packageJson.dependencies, ...packageJson.devDependencies },
		lockfile: await lockfileStats(join(def.sourceDir, "package-lock.json")),
		install: installResult,
		footprint: await footprint(join(copyDir, "node_modules")),
	};
}
