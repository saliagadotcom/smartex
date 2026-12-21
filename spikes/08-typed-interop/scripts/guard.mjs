import { readFile } from "node:fs/promises";
import { join } from "node:path";
import ts from "typescript";

/**
 * Guards the typed seam. `handle: any` used to switch off every SDK call check;
 * this fails the build if an adapter expression becomes `any`, or if a source
 * file gains an explicit `any` / `as unknown` escape. The one driver-side cast
 * for `setupTest` is listed as allowed, not hidden.
 */

const root = new URL("..", import.meta.url).pathname;
const configPath = join(root, "tsconfig.json");
const config = ts.readConfigFile(configPath, ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
const program = ts.createProgram(parsed.fileNames, parsed.options);
const checker = program.getTypeChecker();

const adapterScope = [
	"src/chat.ts",
	"src/sdk.ts",
	"src/view.ts",
	"src/adapter.ts",
	"src/consumer.ts",
	"src/fake.ts",
];
const sourceFiles = parsed.fileNames.map((file) => file.slice(root.length));

const diagnostics = [];
for (const source of program.getSourceFiles()) {
	if (!adapterScope.some((file) => source.fileName.endsWith(file))) continue;
	// An unchecked handle shows up here first: a call or property read becomes `any`.
	const interesting = (node) =>
		ts.isCallExpression(node) ||
		ts.isPropertyAccessExpression(node) ||
		ts.isElementAccessExpression(node);
	const visit = (node) => {
		if (interesting(node)) {
			let type;
			try {
				type = checker.getTypeAtLocation(node);
			} catch {
				type = undefined;
			}
			if (type !== undefined && (type.flags & ts.TypeFlags.Any) !== 0) {
				const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
				diagnostics.push({
					file: source.fileName.slice(root.length),
					line: line + 1,
					kind: ts.SyntaxKind[node.kind],
					text: node.getText(source).slice(0, 80),
				});
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
}

const escapePattern = /\bas\s+any\b|\bas\s+unknown\s+as\b|:\s*any\b|<any>|Array<any>/;
const escapes = [];
const allowed = [];
for (const file of sourceFiles) {
	const text = await readFile(join(root, file), "utf8");
	text.split("\n").forEach((line, index) => {
		if (!escapePattern.test(line)) return;
		const entry = { file, line: index + 1, text: line.trim().slice(0, 100) };
		if (file === "src/engine.ts" && line.includes("setupTest(")) allowed.push(entry);
		else escapes.push(entry);
	});
}

const result = {
	scope: adapterScope,
	checked: sourceFiles.length,
	inferred: diagnostics,
	explicit: { findings: escapes, allowed },
	ok: diagnostics.length === 0 && escapes.length === 0,
};
console.log(JSON.stringify(result, null, 2));
process.exitCode = result.ok ? 0 : 1;
