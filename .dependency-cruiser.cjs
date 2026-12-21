const { globSync, readFileSync } = require("node:fs");

const allowed = {
  server: ["domain", "api", "database", "ai"],
  web: ["domain", "api"],
  domain: [],
  database: ["domain"],
  ai: ["domain"],
  api: ["domain"],
};
const forbidden = [
  { name: "no-cycles", from: {}, to: { circular: true } },
  { name: "resolve-imports", from: {}, to: { couldNotResolve: true } },
  { name: "no-research", from: {}, to: { path: "^(ARTEX|spikes)/" } },
  {
    name: "no-test-code",
    from: { path: "^(apps|packages)/" },
    to: { path: "^(tests|scripts)/|\\.(test|spec)\\." },
  },
  {
    name: "no-undeclared",
    from: { path: "^(apps|packages)/" },
    to: { dependencyTypes: ["npm-no-pkg", "npm-unknown"] },
  },
];
const graph = new Map();
for (const file of globSync(["apps/*/package.json", "packages/*/package.json"])) {
  const [group, name] = file.split("/");
  const manifest = JSON.parse(readFileSync(file, "utf8"));
  const deps = Object.keys({
    ...manifest.dependencies,
    ...manifest.devDependencies,
    ...manifest.peerDependencies,
    ...manifest.optionalDependencies,
  })
    .filter((d) => d.startsWith("@smartex/"))
    .map((d) => d.slice(9));
  if (!Object.hasOwn(allowed, name) || manifest.name !== `@smartex/${name}`)
    throw Error(`Define workspace boundaries for ${file}`);
  graph.set(name, deps);
  const targets = allowed[name]
    .filter((d) => manifest.dependencies?.[`@smartex/${d}`] === "workspace:*")
    .map((d) => `packages/${d}/src/index\\.ts$`);
  forbidden.push({
    name: `${name}-public-dependencies`,
    from: { path: `^${group}/${name}/` },
    to: { path: "^(apps|packages)/", pathNot: `^(${[`${group}/${name}/`, ...targets].join("|")})` },
  });
}
function visit(name, path) {
  if (path.includes(name)) throw Error(`Workspace cycle: ${[...path, name].join(" -> ")}`);
  if (!graph.has(name)) throw Error(`Missing workspace: ${name}`);
  for (const dep of graph.get(name)) visit(dep, [...path, name]);
}
for (const name of graph.keys()) visit(name, []);
for (const [name, deps] of graph)
  for (const dep of deps)
    if (!allowed[name].includes(dep))
      throw Error(`Forbidden workspace dependency: ${name} -> ${dep}`);

module.exports = {
  forbidden: forbidden.map((rule) => ({ ...rule, severity: "error" })),
  options: {
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
    doNotFollow: { path: "node_modules|^(ARTEX|spikes)/" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "node", "default"],
    },
  },
};
