// Additional compact-candidate validation. The original 200-seed frozen test
// remains unchanged, including its original stats expectations and separate result.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import vm from "node:vm";
import ts from "typescript";
import { createPlannerCompactCandidate } from "../scripts/p8-planner-compact-candidate.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const modulePath = "lib/trace/record-extract/text-composition-plan.ts";
const generatorPath = "tests/trace-extract-p8-planner-banded-history.test.mjs";
const fixturePath = "tests/fixtures/record-extract/planner-banded-dense-oracle.json";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const [raw, generator, bytes] = await Promise.all([
  readFile(resolve(root, modulePath), "utf8"),
  readFile(resolve(root, generatorPath), "utf8"),
  readFile(resolve(root, fixturePath)),
]);
assert.equal(hash(raw), "f21324781cb0bfb04a416f78aea99bf7fc481ee028abc7e5d772dec455583771");
assert.equal(
  hash(generator),
  "d4aac649c1591f40153aaeddb8fb11123a0489308b519d4281f6c4cd9252c47b",
  "FROZEN_GENERATOR_TEST_PIN",
);
assert.equal(
  hash(bytes),
  "b62014d5018cb6fb8116a2248ac632913e43eddefbed912832266a7e4d5af06b",
  "FROZEN_DENSE_ORACLE_PIN",
);
const oracle = JSON.parse(bytes);
const ast = ts.createSourceFile(
  generatorPath,
  generator,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.JS,
);
assert.equal(ast.parseDiagnostics.length, 0);
const names = new Set([
  "BIG",
  "FIELDS",
  "state",
  "text",
  "geom",
  "strip",
  "lcg",
  "randomCase",
  "input",
]);
const declarations = ast.statements.filter((node) => {
  if (ts.isFunctionDeclaration(node)) return names.has(node.name?.text);
  return (
    ts.isVariableStatement(node) &&
    node.declarationList.declarations.some(
      (decl) => ts.isIdentifier(decl.name) && names.has(decl.name.text),
    )
  );
});
for (const name of names)
  assert.equal(
    declarations.filter((node) =>
      ts.isFunctionDeclaration(node)
        ? node.name?.text === name
        : node.declarationList.declarations.some(
            (decl) => ts.isIdentifier(decl.name) && decl.name.text === name,
          ),
    ).length,
    1,
    "UNIQUE_ORIGINAL_GENERATOR_DECLARATION_" + name,
  );
const originalGenerator = declarations.map((node) => node.getText(ast)).join("\n");

function load(source) {
  // Insert numeric branch witnesses only; all product predicates remain intact.
  for (const [anchor, event] of [
    ["  if (!hasCandidate) {", "early"],
    ["  if (area * 13 <= available) {", "dense"],
  ]) {
    assert.equal(source.split(anchor).length, 2, "UNIQUE_BRANCH_WITNESS");
    source = source.replace(anchor, anchor + `\n    globalThis.__branches.${event}++;`);
  }
  const band = "    // Only owned, validated projections enter this fallback.";
  assert.equal(source.split(band).length, 2);
  source = source.replace(band, "    globalThis.__branches.band++;\n" + band);
  const compiled = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  assert.equal(compiled.diagnostics.length, 0);
  const scope = vm.createContext({ exports: {}, __branches: { dense: 0, early: 0, band: 0 } });
  vm.runInContext(compiled.outputText + "\n" + originalGenerator, scope);
  return scope;
}
const plugin = await createPlannerCompactCandidate({ root, enabled: true });
plugin.configResolved({ server: { hmr: false } });
const transformed = plugin.transform(raw, resolve(root, modulePath));
assert.equal(typeof transformed.code, "string");
plugin.assertApplied();
const rawScope = load(raw),
  candidateScope = load(transformed.code);

function runSeed(scope, seed) {
  return structuredClone(
    vm.runInContext(
      `(()=>{
    __branches.dense=0;__branches.early=0;__branches.band=0;
    const width=${oracle.width},height=${oracle.height};
    const paints=randomCase(${seed},width,height),parameters=input(width,height,paints,BIG);
    const inputBytes=JSON.stringify(parameters);
    // D depends only on generated input geometry and four input list lengths.
    // Headers remain128 vs32, owned elements4 vs8: delta=4L-96 per eligible list.
    const lengths=paints.flatMap(paint=>FIELDS.map(field=>paint[field].length));
    const saving=width*height<=2**24?lengths.reduce((sum,length)=>sum+(length>=64?4*length-96:0),0):0;
    const result=exports.planTextCompositions(parameters);
    const frozen=[result,result.pairs,result.eligiblePaintIds,result.stats,...result.pairs,...result.pairs.map(pair=>pair.pixels)].every(Object.isFrozen);
    return {result,frozen,saving,lengths,inputBytes,branches:{...__branches}};
  })()`,
      scope,
      { timeout: 5000 },
    ),
  );
}

test("200 frozen dense seeds: raw entire oracle, candidate entire output with independently reduced peak", (t) => {
  assert.equal(oracle.rows.length, 200);
  assert.equal(oracle.nonEmpty, 16);
  assert.deepEqual(
    oracle.rows.map((row) => row.seed),
    Array.from({ length: 200 }, (_, index) => index + 1),
  );
  let nonEmpty = 0,
    dense = 0,
    early = 0,
    reduced = 0,
    totalSaving = 0;
  for (const row of oracle.rows) {
    const original = runSeed(rawScope, row.seed),
      candidate = runSeed(candidateScope, row.seed);
    assert.deepEqual(
      original.result,
      row.result,
      "UNCHANGED_FROZEN_RAW_ENTIRE_RESULT_SEED_" + row.seed,
    );
    assert.equal(original.frozen, true);
    assert.equal(candidate.inputBytes, original.inputBytes, "IDENTICAL_ORIGINAL_GENERATOR_INPUT");
    assert.deepEqual(candidate.branches, original.branches, "BIG_CAP_SAME_DENSE_OR_EARLY_PATH");
    assert.equal(original.branches.band, 0, "BIG_CAP_MUST_NEVER_SELECT_BAND");
    assert.equal(original.branches.dense + original.branches.early, 1);
    assert.equal(candidate.frozen, true);
    const saving = original.lengths.reduce(
      (sum, length) => sum + (length >= 64 ? 4 * length - 96 : 0),
      0,
    );
    assert.equal(original.saving, saving);
    assert.deepEqual(
      candidate.result,
      {
        ...row.result,
        stats: { ...row.result.stats, peakBytes: row.result.stats.peakBytes - saving },
      },
      "COMPACT_RESULT_AND_VISITS_WITH_INPUT_DERIVED_D_SEED_" + row.seed,
    );
    if (row.result.pairs.length) nonEmpty++;
    dense += original.branches.dense;
    early += original.branches.early;
    if (saving) reduced++;
    totalSaving += saving;
  }
  assert.equal(nonEmpty, 16, "NONVACUOUS_FROZEN_SEMANTIC_ORACLE");
  assert.ok(dense > 0 && reduced > 0);
  t.diagnostic(JSON.stringify({ seeds: 200, nonEmpty, dense, early, reduced, totalSaving }));
});
