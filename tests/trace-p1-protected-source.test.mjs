import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import ts from "typescript";
const source = readFileSync(
  new URL("../lib/trace/record-extract/page-support.ts", import.meta.url),
  "utf8",
);
const sha = (value) => createHash("sha256").update(value).digest("hex");
test("general P1 preserves existing read helper byte for byte", () => {
  const start = source.indexOf("  const read = (\n    context: CanvasRenderingContext2D,");
  const end = source.indexOf("  visit();\n  const sortPixels", start);
  assert.ok(start >= 0 && end > start);
  assert.equal(
    sha(source.slice(start, end)),
    "48e48add0f57c9df7e14acb15bb2fc967307165a7f57d14e5ea8439adfb29222",
  );
});
test("general P1 preserves private clipped P11 condition and then body byte for byte", () => {
  const tree = ts.createSourceFile("page-support.ts", source, ts.ScriptTarget.Latest, true);
  const spans = [];
  function walk(node) {
    if (
      ts.isIfStatement(node) &&
      node.expression.getText(tree).startsWith("clippedOnly &&") &&
      node.expression.getText(tree).includes("readbackRows >= 2")
    )
      spans.push(source.slice(node.getStart(tree), node.thenStatement.end));
    ts.forEachChild(node, walk);
  }
  walk(tree);
  assert.equal(spans.length, 1);
  assert.equal(sha(spans[0]), "4731c5f998823f29955ac2071cb47e5684369305feac6fecb29e119e2c003cad");
});
