import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
export const root = resolve(
  process.env.P8_REPO_ROOT ?? fileURLToPath(new URL("../../", import.meta.url)),
);
export const requireRepo = createRequire(resolve(root, "package.json"));
export const ts = requireRepo("typescript");
export const mode = process.env.P8_PROFILE_MODE ?? "baseline";
assert.ok(["baseline", "candidate"].includes(mode), "P8_PROFILE_MODE is baseline or candidate");
export const sourcePath = (name) => resolve(root, "lib/trace/record-extract", name);
export const original = (name) => readFileSync(sourcePath(name), "utf8");
export async function profileFactory() {
  if (mode === "baseline") return null;
  assert.ok(process.env.P8_PROFILE_PLUGIN, "candidate requires P8_PROFILE_PLUGIN; no fallback");
  const profileModule = await import(pathToFileURL(resolve(process.env.P8_PROFILE_PLUGIN)).href);
  assert.equal(
    typeof profileModule.createLocalCompletionProfile,
    "function",
    "explicit createLocalCompletionProfile factory",
  );
  const profile = await profileModule.createLocalCompletionProfile({ root });
  assert.equal(profile.plugin.enforce, "pre");
  assert.equal(typeof profile.transformSource, "function");
  return profile;
}
export async function profilePlugin() {
  return (await profileFactory())?.plugin ?? null;
}
export async function selectedSource(name) {
  const code = original(name),
    profile = await profileFactory();
  if (!profile) return code;
  const result = await profile.transformSource(`lib/trace/record-extract/${name}`, code);
  assert.ok(result && typeof result.code === "string", `candidate transform missing: ${name}`);
  return result.code;
}
export function tree(code, name = "source.ts") {
  return ts.createSourceFile(name, code, ts.ScriptTarget.Latest, true);
}
export function find(node, predicate) {
  const results = [];
  function visit(n) {
    if (predicate(n)) results.push(n);
    ts.forEachChild(n, visit);
  }
  visit(node);
  return results;
}
export function unique(rows, name) {
  assert.equal(rows.length, 1, `unique ${name}`);
  return rows[0];
}
export function declaration(t, name) {
  return unique(
    find(t, (n) => ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name),
    name,
  ).initializer;
}
export function prop(obj, key) {
  assert.ok(ts.isObjectLiteralExpression(obj));
  return unique(
    obj.properties.filter((p) => p.name?.getText() === key),
    key,
  ).initializer;
}
export function lifetime(t) {
  return unique(
    find(t, (n) => ts.isPropertyAssignment(n) && n.name.getText() === "nativeTransformLifetime"),
    "nativeTransformLifetime",
  ).initializer;
}
export function integerCap(t, name) {
  const n = declaration(t, name);
  assert.ok(ts.isCallExpression(n));
  assert.equal(n.expression.getText(), "integer");
  return n.arguments.at(-1);
}
export function js(code) {
  return ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
}
// Only original AST expressions/method bodies are evaluated; ledger state and
// error factory are test closures. This is numeric fault injection, not CPU work.
export function bridgeLedger(code, initialReads = 0, initialVisits = 0) {
  const t = tree(code);
  const constants = ["READ_LIMIT", "LOCAL_READ_LIMIT", "PEAK_LIMIT", "COMPOSITION_VISIT_LIMIT"]
    .map((name) => `const ${name} = ${declaration(t, name).getText(t)};`)
    .join("\n");
  const functions = ["charge", "readAllowance", "visitComposition", "reserve", "release"]
    .map((name) => `const ${name} = ${declaration(t, name).getText(t)};`)
    .join("\n");
  const accounting = prop(lifetime(t), "accounting");
  const consume = unique(
    accounting.properties.filter((p) => p.name?.getText(t) === "consumeVisits"),
    "native accounting.consumeVisits",
  );
  assert.ok(ts.isMethodDeclaration(consume));
  return new Function(
    "initialReads",
    "initialVisits",
    js(`${constants}
    let reads = initialReads, compositionVisits = initialVisits;
    let resident = 0, peak = 0, measuringPrelude = false, preludePeak = 0;
    const maxPeak = PEAK_LIMIT;
    const resourceError = () => new Error('PDF_RASTER_LIMIT');
    ${functions}
    const accounting = { ${consume.getText(t)} };
    return { charge, readAllowance, visitComposition, reserve, release,
      consumeVisits: accounting.consumeVisits,
      state: () => ({ reads, compositionVisits, resident, peak }),
      limits: { read: READ_LIMIT, local: LOCAL_READ_LIMIT, shared: COMPOSITION_VISIT_LIMIT, peak: PEAK_LIMIT } };
  `),
  )(initialReads, initialVisits);
}
