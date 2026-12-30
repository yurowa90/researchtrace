// Public, test-only candidate contract. Missing module/API is premise RED.
// VM evaluates only marked diagnostic insertions, never the bridge module.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const bridgePath = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
const source = await readFile(bridgePath, "utf8");
const pinned = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const sha = (s) => createHash("sha256").update(s).digest("hex");
let api = {};
try {
  api = await import("../scripts/p8-single-fill-counter-candidate.mjs");
} catch (error) {
  if (
    error.code !== "ERR_MODULE_NOT_FOUND" ||
    !error.message.includes("p8-single-fill-counter-candidate.mjs")
  )
    throw error;
}
function needApi() {
  assert.equal(
    typeof api.createSingleFillCounterCandidate,
    "function",
    "API_ABSENT: createSingleFillCounterCandidate",
  );
  assert.equal(sha(source), pinned, "PUBLIC_BRIDGE_PREMISE");
}
const parse = (text) => ts.createSourceFile("public.ts", text, ts.ScriptTarget.Latest, true);
function all(node, predicate) {
  const result = [];
  const walk = (part) => {
    if (predicate(part)) result.push(part);
    ts.forEachChild(part, walk);
  };
  walk(node);
  return result;
}
const identifier = (node, name) => !!node && ts.isIdentifier(node) && node.text === name;
function only(nodes, label) {
  assert.equal(nodes.length, 1, label);
  return nodes[0];
}
const labels = ["state", "marker", "eligible", "selected", "contributed"];
function blocks(code) {
  const found = [];
  for (const label of labels) {
    const begin = `/* P8_SINGLE_FILL_COUNTER:BEGIN:${label} */`;
    const end = `/* P8_SINGLE_FILL_COUNTER:END:${label} */`;
    assert.equal(code.split(begin).length, 2, `unique ${label} begin`);
    assert.equal(code.split(end).length, 2, `unique ${label} end`);
    const start = code.indexOf(begin),
      bodyStart = start + begin.length,
      bodyEnd = code.indexOf(end);
    assert.ok(bodyEnd >= bodyStart);
    found.push({ label, start, end: bodyEnd + end.length, body: code.slice(bodyStart, bodyEnd) });
  }
  found.sort((a, b) => a.start - b.start);
  for (let i = 1; i < found.length; i++) assert.ok(found[i - 1].end <= found[i].start);
  let removed = 0;
  for (const b of found) {
    b.originalOffset = b.start - removed;
    removed += b.end - b.start;
  }
  let restored = code;
  for (const b of [...found].reverse())
    restored = restored.slice(0, b.start) + restored.slice(b.end);
  assert.equal(restored, source, "INDEPENDENT_INSERTION_REMOVAL_RESTORES_ORIGINAL_BYTES");
  return Object.fromEntries(found.map((b) => [b.label, b]));
}
async function candidate(options = { enabled: true }) {
  needApi();
  const plugin = await api.createSingleFillCounterCandidate(root, options);
  assert.equal(typeof plugin.name, "string");
  assert.equal(plugin.enforce, "pre");
  assert.equal(typeof plugin.transform, "function");
  assert.equal(typeof plugin.assertApplied, "function");
  return plugin;
}
async function transformed() {
  const plugin = await candidate();
  const result = await plugin.transform(source, bridgePath);
  const code = typeof result === "string" ? result : result?.code;
  assert.equal(typeof code, "string");
  await plugin.assertApplied();
  return { plugin, code, parts: blocks(code) };
}
function diagnosticVM(parts) {
  const stateAst = parse(parts.state.body);
  const read = only(
    stateAst.statements.filter(
      (n) => ts.isFunctionDeclaration(n) && identifier(n.name, "readSingleFillCounterDiagnostic"),
    ),
    "one diagnostic read function",
  );
  assert.ok(read.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
  const variables = stateAst.statements.filter(ts.isVariableStatement);
  assert.ok(variables.every((n) => (n.declarationList.flags & ts.NodeFlags.Let) !== 0));
  const declarations = variables.flatMap((n) => [...n.declarationList.declarations]);
  assert.equal(declarations.length, 6, "exactly four numeric and two boolean private lets");
  assert.ok(declarations.every((n) => ts.isIdentifier(n.name)));
  assert.equal(
    declarations.filter(
      (n) => n.initializer && ts.isNumericLiteral(n.initializer) && n.initializer.text === "0",
    ).length,
    4,
  );
  const valid = only(
    declarations.filter((n) => n.initializer?.kind === ts.SyntaxKind.TrueKeyword),
    "valid true",
  ).name.text;
  const sealed = only(
    declarations.filter((n) => n.initializer?.kind === ts.SyntaxKind.FalseKeyword),
    "sealed false",
  ).name.text;
  assert.equal(
    stateAst.statements.length,
    variables.length + 1,
    "no extra module helpers or effects",
  );
  const body = parts.state.body.replace(
    /\bexport\s+(?=function\s+readSingleFillCounterDiagnostic\b)/,
    "",
  );
  const code = ts.transpileModule(body, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  const context = vm.createContext(Object.create(null));
  vm.runInContext(code, context, { timeout: 1000 });
  return {
    context,
    valid,
    sealed,
    step(label, values = {}) {
      Object.assign(
        context,
        { singleFillObservations: undefined, eligibleCount: 0, count: 0 },
        values,
      );
      vm.runInContext(parts[label].body, context, { timeout: 1000 });
    },
    read() {
      const value = vm.runInContext("readSingleFillCounterDiagnostic()", context, {
        timeout: 1000,
      });
      assert.ok(Object.isFrozen(value));
      assert.deepEqual(Object.keys(value).sort(), [
        "contributed",
        "eligible",
        "markerPages",
        "selected",
        "valid",
      ]);
      assert.equal(typeof value.valid, "boolean");
      for (const name of ["markerPages", "eligible", "selected", "contributed"])
        assert.ok(Number.isSafeInteger(value[name]) && value[name] >= 0 && value[name] <= 10000000);
      return JSON.parse(JSON.stringify(value));
    },
  };
}
const expected = (markerPages, eligible, selected, contributed, valid = true) => ({
  markerPages,
  eligible,
  selected,
  contributed,
  valid,
});

test("counter candidate: default/explicit off never transforms or requires application", async () => {
  needApi();
  for (const options of [undefined, { enabled: false }]) {
    const plugin =
      options === undefined
        ? await api.createSingleFillCounterCandidate(root)
        : await candidate(options);
    assert.equal(await plugin.transform(source, bridgePath), undefined);
    assert.equal(await plugin.transform("untrusted ignored off bytes", bridgePath), undefined);
    await plugin.assertApplied();
  }
});
test("counter candidate: enabled rejects each incompatible marker option before transform", async () => {
  needApi();
  for (const key of [
    "markerDetails",
    "markerCauseDetails",
    "markerGlyphDetails",
    "markerGlyphRelations",
  ])
    await assert.rejects(() =>
      api.createSingleFillCounterCandidate(root, { enabled: true, [key]: true }),
    );
});
test("counter candidate: exact resolved ID only and mandatory application", async () => {
  const plugin = await candidate();
  await assert.rejects(async () => plugin.assertApplied());
  for (const id of [
    bridgePath + "?v=1",
    bridgePath + "?raw",
    bridgePath + ".other",
    "lib/trace/record-extract/two-pass-pixel-bridge.ts",
  ])
    assert.equal(await plugin.transform(source, id), undefined);
  await assert.rejects(async () => plugin.assertApplied());
  await plugin.transform(source, bridgePath);
  await plugin.assertApplied();
});
test("counter candidate: whole-source drift and identifier collisions fail closed", async () => {
  assert.ok(
    !source.includes("readSingleFillCounterDiagnostic") &&
      !source.includes("P8_SINGLE_FILL_COUNTER"),
  );
  for (const mutation of [
    source + "\n",
    source.replace("if (markerGroups.size) {", "if (markerGroups.size > 0) {"),
    source + "\nexport function readSingleFillCounterDiagnostic() {}",
    source + "\nconst P8_SINGLE_FILL_COUNTER = 0;",
  ]) {
    assert.notEqual(mutation, source);
    const plugin = await candidate();
    await assert.rejects(async () => plugin.transform(mutation, bridgePath));
  }
});
test("counter candidate: five insertions restore exact original and independently match four AST sites", async () => {
  const { parts, code } = await transformed();
  const generated = parse(code);
  assert.equal(generated.parseDiagnostics.length, 0);
  only(
    generated.statements.filter(
      (n) => ts.isFunctionDeclaration(n) && identifier(n.name, "readSingleFillCounterDiagnostic"),
    ),
    "module-level diagnostic read",
  );
  const file = parse(source);
  const marker = only(
    all(
      file,
      (n) =>
        ts.isIfStatement(n) &&
        ts.isBlock(n.thenStatement) &&
        ts.isPropertyAccessExpression(n.expression) &&
        identifier(n.expression.expression, "markerGroups") &&
        n.expression.name.text === "size",
    ),
    "selection marker block",
  );
  const eligible = only(
    all(
      marker,
      (n) =>
        ts.isIfStatement(n) &&
        ts.isBinaryExpression(n.expression) &&
        identifier(n.expression.left, "eligibleCount"),
    ),
    "eligible guard",
  );
  const scan = only(
    all(marker, (n) => ts.isForOfStatement(n) && identifier(n.expression, "eligible")),
    "eligible scan",
  );
  let selectionTry = eligible.parent;
  while (selectionTry && !ts.isTryStatement(selectionTry)) selectionTry = selectionTry.parent;
  assert.ok(selectionTry?.finallyBlock);
  const contribution = only(
    all(file, (n) => ts.isIfStatement(n) && identifier(n.expression, "count")),
    "contribution guard",
  );
  const countLoop = only(
    contribution.parent.statements.filter(
      (n) => ts.isForOfStatement(n) && identifier(n.expression, "singleFillObservations"),
    ),
    "original count loop",
  );
  const inside = (label, lo, hi) =>
    assert.ok(parts[label].originalOffset >= lo && parts[label].originalOffset <= hi, label);
  inside(
    "marker",
    marker.thenStatement.getStart(file) + 1,
    marker.thenStatement.statements[0].getStart(file),
  );
  inside("eligible", scan.end, eligible.getStart(file));
  inside("selected", selectionTry.tryBlock.statements.at(-1).end, selectionTry.tryBlock.end - 1);
  inside("contributed", countLoop.end, contribution.getStart(file));
  for (const label of labels.filter((n) => n !== "state")) {
    const insert = parse(parts[label].body);
    assert.equal(insert.parseDiagnostics.length, 0);
    assert.equal(
      all(
        insert,
        (n) =>
          ts.isCallExpression(n) ||
          ts.isNewExpression(n) ||
          ts.isForStatement(n) ||
          ts.isForOfStatement(n) ||
          ts.isForInStatement(n) ||
          ts.isWhileStatement(n) ||
          ts.isDoStatement(n) ||
          ts.isFunctionDeclaration(n) ||
          ts.isArrowFunction(n) ||
          ts.isFunctionExpression(n) ||
          ts.isArrayLiteralExpression(n) ||
          ts.isObjectLiteralExpression(n),
      ).length,
      0,
      "insert has no calls, allocation or loops",
    );
  }
  diagnosticVM(parts);
});
test("counter diagnostic VM: normal accumulation is numeric, frozen and contributed is existing count", async () => {
  const { parts } = await transformed(),
    d = diagnosticVM(parts);
  for (const [eligible, selected, contributed] of [
    [4, 2, 1],
    [3, 1, 0],
  ]) {
    d.step("marker");
    d.step("eligible", { eligibleCount: eligible });
    d.step("selected", { singleFillObservations: Array(selected).fill(null) });
    d.step("contributed", { count: contributed });
  }
  assert.deepEqual(d.read(), expected(2, 7, 3, 1));
});
test("counter diagnostic VM: zero stages and fresh module independence", async () => {
  const { parts } = await transformed(),
    a = diagnosticVM(parts),
    b = diagnosticVM(parts);
  a.step("marker");
  a.step("eligible");
  a.step("selected");
  assert.deepEqual(a.read(), expected(1, 0, 0, 0));
  assert.deepEqual(b.read(), expected(0, 0, 0, 0));
});
test("counter diagnostic VM: second read and late update invalidate without changing counts", async () => {
  const { parts } = await transformed(),
    d = diagnosticVM(parts);
  d.step("marker");
  d.step("eligible", { eligibleCount: 2 });
  const first = d.read();
  assert.deepEqual(first, expected(1, 2, 0, 0));
  d.step("eligible", { eligibleCount: 9 });
  d.step("marker");
  assert.deepEqual(d.read(), expected(1, 2, 0, 0, false));
  assert.deepEqual(first, expected(1, 2, 0, 0));
  const second = diagnosticVM(parts);
  second.read();
  assert.deepEqual(second.read(), expected(0, 0, 0, 0, false));
});
test("counter diagnostic VM: invalid bool and residual observations fail closed", async () => {
  const { parts } = await transformed();
  for (const key of ["valid", "sealed"]) {
    const d = diagnosticVM(parts);
    vm.runInContext(d[key] + " = 0", d.context);
    d.step("marker");
    d.step("eligible", { eligibleCount: 2 });
    assert.deepEqual(d.read(), expected(0, 0, 0, 0, false));
  }
  const d = diagnosticVM(parts);
  d.step("marker", { singleFillObservations: [] });
  d.step("eligible", { eligibleCount: 2 });
  assert.deepEqual(d.read(), expected(0, 0, 0, 0, false));
});
test("counter diagnostic VM: cap and malformed existing counts freeze prior numeric state", async () => {
  const { parts } = await transformed();
  for (const value of [-1, 0.5, NaN, Infinity, true, "2", 10000001]) {
    const d = diagnosticVM(parts);
    d.step("eligible", { eligibleCount: 2 });
    d.step("eligible", { eligibleCount: value });
    d.step("contributed", { count: 1 });
    assert.deepEqual(d.read(), expected(0, 2, 0, 0, false));
  }
  const d = diagnosticVM(parts);
  d.step("eligible", { eligibleCount: 10000000 });
  d.step("eligible", { eligibleCount: 1 });
  d.step("marker");
  assert.deepEqual(d.read(), expected(0, 10000000, 0, 0, false));
});
