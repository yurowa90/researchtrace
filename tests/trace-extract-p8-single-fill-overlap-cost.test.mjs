// B1-R public numeric pretests only. Missing helper is API_ABSENT premise RED.
// Sorted unique safe pixel ids are owned by the trusted producer.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const source = await readFile(
  new URL("../lib/trace/record-extract/two-pass-pixel-bridge.ts", import.meta.url),
  "utf8",
);
const ast = ts.createSourceFile("bridge.ts", source, ts.ScriptTarget.Latest, true);
function factory() {
  const declarations = ast.statements.filter(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === "singleFillSupportsOverlap",
  );
  assert.equal(declarations.length, 1, "API_ABSENT: private singleFillSupportsOverlap");
  assert.ok(!declarations[0].modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
  const js = ts.transpileModule(declarations[0].getText(ast), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return new vm.Script(js + "\nsingleFillSupportsOverlap").runInNewContext(Object.create(null), {
    timeout: 1000,
  });
}
// Independent exact oracle: no sorted merge, binary search or implementation output.
function oracle(a, b) {
  const values = new Set(a);
  return b.some((pixel) => values.has(pixel));
}
// Independent conservative work ceiling permits binary OR galloping probes,
// including outer-loop and fixed boundary checks. It does not prescribe an algorithm.
// Every actual comparison/probe must still be charged by the implementation.
function ceiling(aLength, bLength) {
  const shorter = Math.min(aLength, bLength);
  const longer = Math.max(aLength, bLength);
  return 8 + shorter * (2 * Math.ceil(Math.log2(longer + 1)) + 8);
}
function check(overlap, a, b) {
  const expected = oracle(a, b),
    beforeA = [...a],
    beforeB = [...b];
  const limit = ceiling(a.length, b.length);
  let visits = 0;
  const actual = overlap(a, b, () => {
    assert.ok(++visits <= limit, "B1_R_OVERLAP_VISIT_CEILING");
  });
  assert.equal(actual, expected);
  if (a.length && b.length) assert.ok(visits > 0, "nonempty work must be accounted");
  assert.deepEqual(a, beforeA);
  assert.deepEqual(b, beforeB);
  return visits;
}

test("B1-R overlap: empty, singleton, boundaries and exact mismatches", () => {
  const overlap = factory();
  for (const [a, b] of [
    [[], []],
    [[], [1]],
    [[1], []],
    [[1], [1]],
    [[1], [2]],
    [[0, 15, 16, 31, 32], [16]],
    [
      [0, 15, 16, 31, 32],
      [17, 30],
    ],
    [
      [2, 4, 6],
      [1, 3, 5, 7],
    ],
    [
      [2, 4, 6],
      [0, 6, 9],
    ],
    [[Number.MAX_SAFE_INTEGER - 2], [Number.MAX_SAFE_INTEGER - 1, Number.MAX_SAFE_INTEGER]],
    [[Number.MAX_SAFE_INTEGER], [0, Number.MAX_SAFE_INTEGER]],
  ]) {
    check(overlap, a, b);
    check(overlap, b, a);
  }
});

test("B1-R overlap: swapped long sparse arrays have identical exact results", () => {
  const overlap = factory();
  const long = Array.from({ length: 65536 }, (_, i) => i * 4);
  for (const short of [[1, 131073, 262141], [0], [262140], [131072]]) {
    check(overlap, long, short);
    check(overlap, short, long);
  }
});

test("B1-R overlap: large full support matches near its end within logarithmic cost", () => {
  const overlap = factory();
  const full = Array.from({ length: 262144 }, (_, i) => i);
  check(overlap, full, [262140, 262142, 262143]);
  check(overlap, [262140, 262142, 262143], full);
});

test("B1-R overlap: 308 late sparse fronts cannot rescan a large support prefix", () => {
  const overlap = factory();
  const long = Array.from({ length: 65536 }, (_, i) => i * 2);
  const fronts = Array.from({ length: 308 }, (_, i) => [
    120001 + i * 6,
    120003 + i * 6,
    120005 + i * 6,
  ]);
  // All are odd and strictly within the even long support's numeric bounds.
  const totalLimit = 308 * ceiling(3, 65536);
  assert.ok(totalLimit < 50000, "source-derived ceiling must exclude repeated full scans");
  let visits = 0;
  for (const front of fronts) {
    assert.equal(oracle(front, long), false);
    const before = [...front];
    assert.equal(
      overlap(front, long, () => {
        assert.ok(++visits <= totalLimit, "B1_R_DENSE_FRONT_VISIT_CEILING");
      }),
      false,
    );
    assert.deepEqual(front, before);
  }
  assert.ok(visits > 0);
  assert.deepEqual(
    long,
    Array.from({ length: 65536 }, (_, i) => i * 2),
  );
});

test("B1-R overlap: deterministic small sets match independent Set oracle", () => {
  const overlap = factory();
  let seed = 0x8b1;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const points = () =>
    [...new Set(Array.from({ length: next() % 45 }, () => next() % 300))].sort((a, b) => a - b);
  for (let i = 0; i < 80; i++) {
    const a = points(),
      b = points();
    check(overlap, a, b);
    check(overlap, b, a);
  }
});

test("B1-R overlap: visit failure preserves first error and borrowed inputs", () => {
  const overlap = factory();
  const a = Object.freeze([1, 501, 999]);
  const b = Object.freeze(Array.from({ length: 512 }, (_, i) => i * 2));
  for (const [left, right] of [
    [a, b],
    [b, a],
  ]) {
    const first = new Error("PUBLIC_FIRST_VISIT_FAILURE");
    let calls = 0;
    assert.throws(
      () =>
        overlap(left, right, () => {
          calls++;
          throw first;
        }),
      (e) => e === first,
    );
    assert.equal(calls, 1, "must not catch, retry, or replace accounting failure");
  }
  assert.deepEqual([...a], [1, 501, 999]);
  assert.deepEqual(
    [...b],
    Array.from({ length: 512 }, (_, i) => i * 2),
  );
});

test("B1-R structure only: counted eligible scan guards index construction and front selection", () => {
  // This checks source structure, not runtime correctness of all eligibility producers.
  const nodes = (root, predicate) => {
    const found = [];
    const walk = (node) => {
      if (predicate(node)) found.push(node);
      ts.forEachChild(node, walk);
    };
    walk(root);
    return found;
  };
  const id = (node, name) => !!node && ts.isIdentifier(node) && node.text === name;
  const calls = (root, name) =>
    nodes(root, (node) => ts.isCallExpression(node) && id(node.expression, name));
  const initializers = nodes(
    ast,
    (node) => ts.isVariableDeclaration(node) && id(node.name, "eligibleCount"),
  );
  assert.equal(initializers.length, 1, "STRUCTURE_ABSENT: unique eligibleCount initializer");
  assert.ok(ts.isNumericLiteral(initializers[0].initializer));
  assert.equal(initializers[0].initializer.text, "0");

  const scans = nodes(
    ast,
    (node) =>
      ts.isForOfStatement(node) &&
      id(node.expression, "eligible") &&
      nodes(
        node.statement,
        (child) =>
          ts.isBinaryExpression(child) &&
          id(child.left, "eligibleCount") &&
          child.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken,
      ).length > 0,
  );
  assert.equal(scans.length, 1, "one post-exclusion eligible scan required");
  const scan = scans[0];
  assert.ok(ts.isVariableDeclarationList(scan.initializer));
  assert.equal(scan.initializer.declarations.length, 1);
  const flag = scan.initializer.declarations[0].name;
  assert.ok(ts.isIdentifier(flag));
  assert.ok(ts.isBlock(scan.statement));
  const statements = scan.statement.statements;
  assert.equal(statements.length, 2, "scan visits then sums each eligible flag");
  assert.ok(ts.isExpressionStatement(statements[0]));
  assert.ok(ts.isCallExpression(statements[0].expression));
  assert.ok(id(statements[0].expression.expression, "visitMarker"));
  assert.equal(statements[0].expression.arguments.length, 0);
  assert.ok(ts.isExpressionStatement(statements[1]));
  const sum = statements[1].expression;
  assert.ok(ts.isBinaryExpression(sum));
  assert.ok(id(sum.left, "eligibleCount"));
  assert.equal(sum.operatorToken.kind, ts.SyntaxKind.PlusEqualsToken);
  assert.ok(id(sum.right, flag.text));
  assert.ok(initializers[0].end < scan.getStart(ast));

  const scope = scan.parent;
  assert.ok(ts.isBlock(scope));
  const exclusions = scope.statements.filter(
    (node) =>
      ts.isForOfStatement(node) &&
      (id(node.expression, "witnessGroups") ||
        (ts.isPropertyAccessExpression(node.expression) &&
          id(node.expression.expression, "plan") &&
          node.expression.name.text === "eligiblePaintIds")),
  );
  assert.equal(exclusions.length, 2, "both exclusion loops precede the counted scan");
  assert.ok(exclusions.every((node) => node.end < scan.getStart(ast)));

  const guards = scope.statements.filter(
    (node) =>
      ts.isIfStatement(node) &&
      ts.isBinaryExpression(node.expression) &&
      id(node.expression.left, "eligibleCount") &&
      node.expression.operatorToken.kind === ts.SyntaxKind.GreaterThanToken &&
      ts.isNumericLiteral(node.expression.right) &&
      node.expression.right.text === "0",
  );
  assert.equal(guards.length, 1, "one eligibleCount > 0 guard required");
  const guard = guards[0];
  assert.ok(scan.end < guard.getStart(ast));
  assert.equal(calls(ast, "createSingleFillTileCandidates").length, 1);
  const builds = calls(guard.thenStatement, "createSingleFillTileCandidates");
  assert.equal(builds.length, 1, "index construction must be inside the positive guard");
  const fronts = nodes(
    scope,
    (node) =>
      ts.isForOfStatement(node) &&
      id(node.expression, "paints") &&
      nodes(
        node.statement,
        (child) =>
          ts.isCallExpression(child) &&
          ts.isPropertyAccessExpression(child.expression) &&
          id(child.expression.expression, "tileCandidates") &&
          child.expression.name.text === "forEach",
      ).length > 0,
  );
  assert.equal(fronts.length, 1, "one indexed front-selection loop required");
  assert.ok(fronts[0].getStart(ast) > builds[0].end);
  assert.ok(
    fronts[0].getStart(ast) >= guard.thenStatement.getStart(ast) &&
      fronts[0].end <= guard.thenStatement.end,
    "front selection must share the positive guard with index construction",
  );
});

// Integration contract: execute the exact selection closure from the current source.
// Unlike API_ABSENT tests above, the pre-fix closure runs and exceeds a numeric budget.
test("B1-R selection closure: large shared-tile support uses bounded exact comparison", () => {
  const matches = [];
  const walk = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === "overlaps"
    )
      matches.push(node);
    ts.forEachChild(node, walk);
  };
  walk(ast);
  assert.equal(matches.length, 1, "unique singleton selection overlap closure");
  assert.ok(ts.isArrowFunction(matches[0].initializer));
  const helpers = ast.statements.filter(
    (n) => ts.isFunctionDeclaration(n) && n.name?.text === "singleFillSupportsOverlap",
  );
  assert.ok(helpers.length <= 1);
  const snippet =
    helpers.map((n) => n.getText(ast)).join("\n") +
    "\nfunction factory(visitMarker) { return " +
    matches[0].initializer.getText(ast) +
    "; }\nfactory";
  const js = ts.transpileModule(snippet, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  const create = new vm.Script(js).runInNewContext(Object.create(null), { timeout: 1000 });
  const long = Object.freeze(Array.from({ length: 65536 }, (_, i) => i * 2));
  const short = Object.freeze([120001, 120003, 120005]);
  assert.equal(oracle(short, long), false);
  const limit = ceiling(short.length, long.length);
  let visits = 0;
  const overlap = create(() => assert.ok(++visits <= limit, "B1_R_ACTUAL_SELECTION_COST_RED"));
  assert.equal(overlap(short, long), false);
  assert.ok(visits > 0);
});
