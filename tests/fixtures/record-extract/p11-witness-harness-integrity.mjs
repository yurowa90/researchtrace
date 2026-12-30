// Public, static-only guard for extracting the frozen native harness.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import ts from "typescript";
const marker =
  'test("P11 witness grouping preserves authenticated oracle and reduces eligible leaf reads"';
const sha = (text) => createHash("sha256").update(text).digest("hex");
export async function checkP11HarnessExtraction(root, historicalHash) {
  const baseline = JSON.parse(
    await readFile(
      resolve(root, "tests/fixtures/record-extract/p11-witness-harness-baseline.json"),
      "utf8",
    ),
  );
  assert.equal(baseline.originalSourceSHA256, historicalHash);
  assert.equal(ts.version, baseline.typescriptVersion);
  const p11 = await readFile(resolve(root, baseline.originalPath), "utf8");
  const index = p11.indexOf(marker);
  assert.ok(index >= 0 && p11.indexOf(marker, index + 1) === -1, "one original P11 body");
  assert.equal(sha(p11.slice(index)), baseline.testBodySHA256, "original P11 body unchanged");
  const helper = await readFile(
    resolve(root, "tests/fixtures/record-extract/p11-witness-browser-harness.mjs"),
    "utf8",
  );
  const parsed = ts.createSourceFile(
    "harness.mjs",
    helper,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  );
  assert.deepEqual(parsed.parseDiagnostics, []);
  const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
  const functions = new Map();
  function walk(node) {
    if (
      ts.isFunctionDeclaration(node) &&
      ["run", "positive", "start", "close"].includes(node.name?.text)
    ) {
      assert.ok(!functions.has(node.name.text), "unique harness function");
      functions.set(node.name.text, node);
    }
    ts.forEachChild(node, walk);
  }
  walk(parsed);
  for (const [expectedName, functionName, bodyOnly] of [
    ["run", "run", false],
    ["positive", "positive", false],
    ["startBody", "start", true],
    ["closeBody", "close", true],
  ]) {
    const fn = functions.get(functionName);
    assert.ok(fn, functionName);
    const node = bodyOnly ? fn.body : fn;
    assert.equal(
      sha(printer.printNode(ts.EmitHint.Unspecified, node, parsed)),
      baseline.functions[expectedName],
      expectedName + " preserves baseline AST",
    );
  }
  return { p11, helper, extraFilesChecked: 2, nativeExecuted: false };
}
