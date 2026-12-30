// Numeric source-contract pretests. No PDF, Canvas or physical reads are performed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import ts from "typescript";
import { createInternalResourceProducer } from "../lib/trace/record-extract/internal-resource-error.ts";
const source = readFileSync(
  new URL("../lib/trace/record-extract/two-pass-pixel-bridge.ts", import.meta.url),
  "utf8",
);
const tree = ts.createSourceFile("bridge.ts", source, ts.ScriptTarget.Latest, true);
function declarations(name) {
  const found = [];
  function visit(node) {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name)
      found.push(node);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  assert.equal(found.length, 1, `unique original declaration: ${name}`);
  return found[0].getText(tree);
}
function ledger() {
  // Evaluate the original implementations, not a second budget algorithm.
  const names = [
    "READ_LIMIT",
    ...(source.includes("const LOCAL_READ_LIMIT") || /\n\s*LOCAL_READ_LIMIT\s*=/.test(source)
      ? ["LOCAL_READ_LIMIT"]
      : []),
    "charge",
    "readAllowance",
  ];
  const code = `let reads=0;const LIMIT="PDF_RASTER_LIMIT";${names.map((n) => `const ${declarations(n)};`).join("\n")}globalThis.result={charge,readAllowance,spent:()=>reads,limit:READ_LIMIT,local:typeof LOCAL_READ_LIMIT==="undefined"?null:LOCAL_READ_LIMIT};`;
  const context = vm.createContext({ resourceError: createInternalResourceProducer().createError });
  vm.runInContext(
    ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText,
    context,
  );
  return context.result;
}
const MiB = 2 ** 20;
test("candidate original charge permits cumulative768MiB exact then rejects next1 without refund", () => {
  const l = ledger();
  l.charge(400 * MiB);
  l.charge(300 * MiB);
  assert.equal(l.spent(), 700 * MiB);
  assert.equal(l.limit, 768 * MiB);
  l.charge(68 * MiB);
  assert.throws(() => l.charge(1), /PDF_RASTER_LIMIT/);
  assert.equal(l.spent(), 768 * MiB);
});
test("candidate subordinate allowance caps512MiB and preserves original future floor and debt", () => {
  const l = ledger();
  assert.equal(l.readAllowance(2 * MiB), 512 * MiB);
  assert.equal(l.local, 512 * MiB);
  assert.equal(l.spent(), 0);
  l.charge(400 * MiB);
  assert.equal(l.readAllowance(2 * MiB), 366 * MiB);
  assert.equal(l.readAllowance(MiB), 367 * MiB);
  assert.equal(l.spent(), 400 * MiB);
  l.charge(366 * MiB);
  assert.equal(l.readAllowance(2 * MiB), 0);
  assert.throws(() => l.readAllowance(2 * MiB + 1), /PDF_RASTER_LIMIT/);
  for (const bad of [-1, NaN, Infinity, 0.5, Number.MAX_SAFE_INTEGER + 1])
    assert.throws(() => l.readAllowance(bad), /PDF_RASTER_LIMIT/);
  assert.equal(l.spent(), 766 * MiB);
});
test("candidate bridge retains producer-scoped floor wiring and sparse local ceiling", () => {
  function callArgument(name) {
    const found = [];
    function visit(node) {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === name &&
        (name !== "observePageSupport" ||
          (ts.isBinaryExpression(node.parent) && node.parent.left.getText(tree) === "support"))
      )
        found.push(node);
      ts.forEachChild(node, visit);
    }
    visit(tree);
    assert.equal(found.length, 1, `unique producer ${name}`);
    return found[0].arguments[0];
  }
  function property(object, name) {
    assert.ok(ts.isObjectLiteralExpression(object));
    const found = object.properties.filter((p) => p.name?.getText(tree) === name);
    assert.equal(found.length, 1, `unique property ${name}`);
    return found[0];
  }
  function allowance(name) {
    return property(
      property(callArgument(name), "limits").initializer,
      "readBytes",
    ).initializer.getText(tree);
  }
  assert.equal(allowance("observePageSupport"), "readAllowance(2 * pageBytes)");
  assert.equal(allowance("beginCapturedGroupWitnessObservation"), "readAllowance(pageBytes)");
  assert.equal(allowance("createSparsePixelProvenance"), "LOCAL_READ_LIMIT");
  const accounting = property(
    callArgument("beginCapturedGroupWitnessObservation"),
    "accounting",
  ).initializer;
  const selector = property(accounting, "selectReadAllowance");
  const returns = selector.body.statements.filter(ts.isReturnStatement);
  assert.equal(returns.length, 1);
  assert.equal(returns[0].expression.getText(tree), "readAllowance(pageBytes)");
});

test("candidate original witness admission rejects local+1 before pool reservation", () => {
  const guards = [];
  function visit(node) {
    if (
      ts.isIfStatement(node) &&
      node.expression.getText(tree).includes("witnessReadLimit > LOCAL_READ_LIMIT")
    )
      guards.push(node);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  assert.equal(guards.length, 1);
  const guard = guards[0];
  assert.ok(ts.isBlock(guard.parent));
  const statements = guard.parent.statements;
  const at = statements.indexOf(guard);
  const safe = statements[at - 1];
  const reservation = statements[at + 1];
  assert.ok(safe.getText(tree).includes("Number.isSafeInteger(witnessReadLimit)"));
  assert.equal(reservation.getText(tree), "reserve(witnessPeakLimit);");
  function attempt(minimum, spent = 0) {
    const context = vm.createContext({
      minimum,
      spent,
      resourceError: createInternalResourceProducer().createError,
    });
    const code = `const ${declarations("READ_LIMIT")};const ${declarations("LOCAL_READ_LIMIT")};const LIMIT="PDF_RASTER_LIMIT";let witnessReadLimit=minimum,reads=spent,witnessPeakLimit=64,reservations=0;const reserve=()=>{reservations++};try{${safe.getText(tree)}${guard.getText(tree)}${reservation.getText(tree)}globalThis.result={reservations,error:null}}catch(e){globalThis.result={reservations,error:e.message}}`;
    vm.runInContext(
      ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText,
      context,
    );
    return { ...context.result };
  }
  assert.deepEqual(attempt(512 * MiB), { reservations: 1, error: null });
  assert.deepEqual(attempt(512 * MiB + 1), { reservations: 0, error: "PDF_RASTER_LIMIT" });
  assert.deepEqual(attempt(MiB, 767 * MiB + 1), { reservations: 0, error: "PDF_RASTER_LIMIT" });
  assert.deepEqual(attempt(512 * MiB, 256 * MiB), { reservations: 1, error: null });
  assert.deepEqual(attempt(512 * MiB, 256 * MiB + 1), {
    reservations: 0,
    error: "PDF_RASTER_LIMIT",
  });
  assert.deepEqual(attempt(NaN), { reservations: 0, error: "PDF_RASTER_LIMIT" });
});
