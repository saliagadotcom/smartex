import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

/**
 * Compile-time negative control: the invalid file must fail with exactly the
 * expected diagnostics, and the valid file must compile. The two runs share the
 * project's compiler options, so the only difference is the call arguments.
 */

const root = new URL("..", import.meta.url).pathname;
const tsc = join(root, "node_modules", "typescript", "bin", "tsc");
const execFileAsync = promisify(execFile);

const options = [
	"--noEmit",
	"--strict",
	"--target",
	"ES2022",
	"--module",
	"NodeNext",
	"--moduleResolution",
	"NodeNext",
	"--skipLibCheck",
	"--types",
	"node",
];

const sanitize = (text) => text.split(root).join("<spike>").replace(/\/Users\/[^\s"']+/g, "<path>");

function parse(output) {
	return output
		.split("\n")
		.map((line) => line.match(/^(.*?)\((\d+),(\d+)\): error (TS\d+): (.*)$/))
		.filter((match) => match !== null)
		.map((match) => ({
			file: sanitize(match[1]),
			line: Number(match[2]),
			column: Number(match[3]),
			code: match[4],
			message: sanitize(match[5]),
		}));
}

async function compile(file) {
	try {
		const { stdout, stderr } = await execFileAsync(process.execPath, [tsc, ...options, file], {
			cwd: root,
			timeout: 120_000,
		});
		return { exit: 0, diagnostics: parse(`${stdout}\n${stderr}`) };
	} catch (error) {
		return {
			exit: typeof error.code === "number" ? error.code : 1,
			diagnostics: parse(`${error.stdout ?? ""}\n${error.stderr ?? ""}`),
		};
	}
}

const invalidFile = join(root, "negative", "invalid-sdk-call.ts");
const source = await readFile(invalidFile, "utf8");
const expected = source
	.split("\n")
	.map((line, index) => {
		const marker = line.match(/expect (TS\d+)/);
		return marker === null ? null : { line: index + 1, code: marker[1] };
	})
	.filter((entry) => entry !== null);

const invalid = await compile(invalidFile);
const valid = await compile(join(root, "negative", "valid-sdk-call.ts"));
// Canary for the remaining SDK gap: the `pi.view` callback parameter is `unknown`.
const sdkGap = await compile(join(root, "negative", "sdk-gap.ts"));

const actual = invalid.diagnostics.filter((diagnostic) => diagnostic.file.endsWith("invalid-sdk-call.ts"));
const matched = expected.every((entry) =>
	actual.some((diagnostic) => diagnostic.line === entry.line && diagnostic.code === entry.code),
);
const unexpected = actual.filter(
	(diagnostic) => !expected.some((entry) => entry.line === diagnostic.line && entry.code === diagnostic.code),
);
const ok =
	invalid.exit !== 0 &&
	actual.length === expected.length &&
	matched &&
	unexpected.length === 0 &&
	valid.exit === 0 &&
	sdkGap.exit === 0;

console.log(
	JSON.stringify(
		{
			expected,
			invalid: { exit: invalid.exit, diagnostics: actual },
			valid: { exit: valid.exit, diagnostics: valid.diagnostics },
			sdkGap: { exit: sdkGap.exit, diagnostics: sdkGap.diagnostics },
			unexpected,
			ok,
		},
		null,
		2,
	),
);
process.exitCode = ok ? 0 : 1;
