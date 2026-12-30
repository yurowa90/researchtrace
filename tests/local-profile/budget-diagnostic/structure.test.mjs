import assert from "node:assert/strict";
import { test } from "node:test";
import {
  files,
  sources,
  specs,
  names,
  initial,
  tree,
  find,
  locate,
  tokens,
  ts,
  manifest,
} from "./helpers.mjs";
function numberLiteral(node, value) {
  assert.equal(node.getText(), String(value));
}
function validateRecord(branch, spec) {
  assert.ok(ts.isBlock(branch), "diagnostic guard must have block");
  assert.equal(branch.statements.length, 2, "first-observation block then unchanged throw");
  const first = branch.statements[0],
    last = branch.statements[1];
  assert.ok(ts.isIfStatement(first));
  assert.equal(first.elseStatement, undefined);
  assert.deepEqual(tokens(first.expression.getText()), tokens("__p8DiagSeen === 0"));
  assert.ok(ts.isBlock(first.thenStatement));
  assert.equal(first.thenStatement.statements.length, 5, "only five scalar assignments");
  const assignments = new Map();
  for (const stmt of first.thenStatement.statements) {
    assert.ok(ts.isExpressionStatement(stmt) && ts.isBinaryExpression(stmt.expression));
    const e = stmt.expression;
    assert.equal(e.operatorToken.kind, ts.SyntaxKind.EqualsToken);
    assert.ok(ts.isIdentifier(e.left) && names.includes(e.left.text));
    assert.ok(!assignments.has(e.left.text), "no repeated diagnostic assignment");
    assignments.set(e.left.text, e.right);
  }
  numberLiteral(assignments.get(names[0]), 1);
  numberLiteral(assignments.get(names[1]), spec.id);
  const allowed = new Set([
    ...names,
    ...[spec.cap, spec.used, spec.request].flatMap((s) => s.match(/[A-Za-z_$][\w$]*/g) ?? []),
    "Infinity",
    "NaN",
  ]);
  for (const value of assignments.values()) {
    for (const n of find(value, () => true)) {
      assert.ok(
        !ts.isCallExpression(n) &&
          !ts.isNewExpression(n) &&
          !ts.isPropertyAccessExpression(n) &&
          !ts.isElementAccessExpression(n),
        "no call/property reread",
      );
      assert.ok(
        !ts.isObjectLiteralExpression(n) &&
          !ts.isArrayLiteralExpression(n) &&
          !ts.isFunctionExpression(n) &&
          !ts.isArrowFunction(n),
        "no payload/function allocation",
      );
      assert.ok(!ts.isAwaitExpression(n) && !ts.isYieldExpression(n) && !ts.isDeleteExpression(n));
      if (ts.isIdentifier(n)) assert.ok(allowed.has(n.text), "no external identifier " + n.text);
      if (ts.isBinaryExpression(n))
        assert.ok(n.operatorToken.kind !== ts.SyntaxKind.EqualsToken, "no nested mutation");
      if (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n))
        assert.ok(
          ![ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(n.operator),
          "no record-side counter mutation",
        );
    }
  }
  assert.ok(ts.isThrowStatement(last));
  return last.getText();
}
for (const file of files)
  test(`OBSERVATION_CONTRACT_RED: ${file} AST permits only five slots, export and guard-local records`, () => {
    const base = sources[file].base,
      selected = sources[file].selected,
      t = tree(selected),
      edits = [];
    const found = new Map(),
      exported = [];
    for (const statement of t.statements) {
      if (
        ts.isVariableStatement(statement) &&
        statement.declarationList.declarations.some((d) => names.includes(d.name.getText()))
      ) {
        assert.equal(
          statement.declarationList.flags & ts.NodeFlags.Let,
          ts.NodeFlags.Let,
          "mutable module lexical slots",
        );
        assert.ok(!statement.modifiers?.length, "use explicit numeric binding export statement");
        for (const d of statement.declarationList.declarations) {
          const name = d.name.getText();
          assert.ok(names.includes(name));
          assert.ok(!found.has(name));
          found.set(name, d);
          numberLiteral(d.initializer, initial[names.indexOf(name)]);
        }
        edits.push([statement.getStart(t), statement.end, ""]);
      }
      if (
        ts.isExportDeclaration(statement) &&
        statement.exportClause &&
        ts.isNamedExports(statement.exportClause) &&
        statement.exportClause.elements.some((e) => names.includes(e.name.text))
      ) {
        assert.equal(statement.moduleSpecifier, undefined);
        for (const e of statement.exportClause.elements) {
          assert.ok(names.includes(e.name.text));
          assert.equal(e.propertyName, undefined);
          exported.push(e.name.text);
        }
        edits.push([statement.getStart(t), statement.end, ""]);
      }
    }
    assert.deepEqual(
      [...found.keys()].sort(),
      [...names].sort(),
      "NEW_DIAGNOSTIC_CAPABILITY_RED: numeric bindings absent",
    );
    assert.deepEqual(exported.sort(), [...names].sort(), "only direct ESM numeric bindings");
    for (const spec of specs.filter((s) => s.file === file)) {
      const a = locate(base, spec),
        b = locate(selected, spec);
      assert.deepEqual(
        tokens(b.guard.expression.getText()),
        tokens(a.guard.expression.getText()),
        "original predicate unchanged " + spec.id,
      );
      assert.equal(b.guard.elseStatement, undefined);
      const originalThrow = validateRecord(b.guard.thenStatement, spec);
      assert.deepEqual(
        tokens(originalThrow),
        tokens(a.guard.thenStatement.getText()),
        "original throw expression unchanged " + spec.id,
      );
      edits.push([b.guard.thenStatement.getStart(), b.guard.thenStatement.end, originalThrow]);
    }
    let stripped = selected;
    for (const [start, end, replacement] of edits.sort((a, b) => b[0] - a[0]))
      stripped = stripped.slice(0, start) + replacement + stripped.slice(end);
    assert.deepEqual(
      tokens(stripped),
      tokens(base),
      "no other source token changes, including catch/finally",
    );
  });
test("OBSERVATION_CONTRACT_RED: manifest identifies label104 as post-increment", () => {
  const m = manifest();
  assert.ok(m, "diagnostic manifest required");
  const matches = [];
  const walk = (v, key) => {
    if (v && typeof v === "object") {
      if (v.label === 104 || v.id === 104 || key === "104") matches.push(v);
      for (const [k, x] of Object.entries(v)) walk(x, k);
    }
  };
  walk(m);
  assert.ok(
    matches.some((v) => v.usedPhase === "post-increment"),
    "label104 usedPhase must be post-increment",
  );
  assert.ok(!matches.some((v) => v.usedPhase === "pre-increment" || v.usedPhase === "pre-debt"));
});
