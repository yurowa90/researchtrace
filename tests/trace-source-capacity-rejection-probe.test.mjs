// Pure public diagnostic-expression tests. No native/source admission proof.
// The observer callback is assumed nonthrowing; its return grants no authority.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { addSourceCapacityRejectionProbe } from "./fixtures/record-extract/source-capacity-rejection-probe.mjs";
import { createMarkerByteCandidate } from "../scripts/p8-marker-byte-candidate.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PARSER = "lib/trace/record-extract/neis-parser.ts";
const READER = "lib/trace/record-extract/observed-read.ts";
const raw = Object.fromEntries(
  await Promise.all(
    [PARSER, READER].map(async (path) => [path, await readFile(resolve(ROOT, path), "utf8")]),
  ),
);
function nodes(root, predicate) {
  const found = [];
  (function walk(node) {
    if (predicate(node)) found.push(node);
    ts.forEachChild(node, walk);
  })(root);
  return found;
}
function one(rows) {
  assert.equal(rows.length, 1, "UNIQUE_ORIGINAL_AST_EXPRESSION");
  return rows[0];
}
function parse(code) {
  const ast = ts.createSourceFile("public.ts", code, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0);
  return ast;
}
function evaluate(expression, scope) {
  const js = ts.transpileModule(`globalThis.value = ${expression};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
  });
  assert.equal(js.diagnostics.length, 0);
  runInNewContext(js.outputText, scope);
  return scope.value;
}
function capture(fn) {
  try {
    return { threw: false, value: fn() };
  } catch (error) {
    return { threw: true, error };
  }
}
function unsupportedFail(node) {
  return (
    ts.isCallExpression(node) &&
    ts.isIdentifier(node.expression) &&
    node.expression.text === "fail" &&
    ts.isStringLiteral(node.arguments[0]) &&
    node.arguments[0].text === "UNSUPPORTED_CONTENT"
  );
}
function bindingScope(ast, name) {
  return one(
    nodes(
      ast,
      (node) =>
        ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === name,
    ),
  ).initializer.body;
}
function method(ast) {
  return one(
    nodes(
      ast,
      (node) =>
        ts.isMethodDeclaration(node) && node.name.getText(ast) === "hasUnsupportedSemanticAnchor",
    ),
  );
}
function prepared(path) {
  const result = addSourceCapacityRejectionProbe(raw[path], path);
  return { ...result, ast: parse(result.code) };
}
function collector(events, returned) {
  return (...args) => {
    assert.ok(
      args.every((value, index) =>
        (args[0] === 24 && index >= 7 && index <= 10) ||
        (args[0] === 25 && index >= 5 && index <= 8)
          ? Number.isFinite(value)
          : Number.isSafeInteger(value),
      ),
      "NUMERIC_DIAGNOSTIC_PAYLOAD_ONLY",
    );
    events.push(args);
    return returned;
  };
}

test("both raw modules and prior line shifts reverse exactly and remain valid TypeScript", () => {
  for (const path of [PARSER, READER])
    for (const prefix of ["", "// earlier local transform\n\n"]) {
      const source = prefix + raw[path],
        result = addSourceCapacityRejectionProbe(source, path);
      assert.ok(result.insertions.length > 0);
      assert.notEqual(result.code, source);
      parse(result.code);
      let recovered = result.code;
      for (const insertion of [...result.insertions].reverse()) {
        assert.equal(typeof insertion, "string");
        assert.equal(recovered.split(insertion).length, 2);
        recovered = recovered.replace(insertion, "");
      }
      assert.equal(recovered, source, "ENTIRE_INPUT_INCLUDING_PRIOR_TRANSFORM_RECOVERED");
      assert.throws(() => addSourceCapacityRejectionProbe(result.code, path));
    }
  assert.deepEqual(addSourceCapacityRejectionProbe("public untouched", "lib/unrelated.ts"), {
    code: "public untouched",
    insertions: [],
  });
});

test("each literal fail expression calls original once, preserves result and original thrown values", () => {
  const original = parse(raw[PARSER]),
    changed = prepared(PARSER);
  const before = nodes(original, unsupportedFail),
    after = nodes(changed.ast, unsupportedFail);
  assert.equal(before.length, 18);
  assert.equal(after.length, before.length);
  const result = Object.freeze({ public: "original-return" });
  for (let index = 0; index < before.length; index++) {
    const call = after[index],
      comma = call.parent;
    assert.ok(
      ts.isBinaryExpression(comma) &&
        comma.operatorToken.kind === ts.SyntaxKind.CommaToken &&
        comma.right === call,
    );
    assert.ok(ts.isParenthesizedExpression(comma.parent));
    assert.equal(call.getText(changed.ast), before[index].getText(original));
    const line = original.getLineAndCharacterOfPosition(before[index].getStart(original)).line + 1;
    for (const outcome of [
      { threw: false, value: result },
      { threw: true, error: undefined },
      { threw: true, error: Object.freeze({ public: "fail-sentinel" }) },
    ]) {
      for (const expression of [
        before[index].getText(original),
        comma.parent.getText(changed.ast),
      ]) {
        const events = [],
          calls = [];
        const scope = {
          page: { page: 3 },
          fail(...args) {
            calls.push(args);
            if (outcome.threw) throw outcome.error;
            return outcome.value;
          },
          __CAPACITY_REJECTION__: collector(events, false),
        };
        const actual = capture(() => evaluate(expression, scope));
        assert.equal(calls.length, 1);
        assert.equal(calls[0][0], "UNSUPPORTED_CONTENT");
        assert.equal(actual.threw, outcome.threw);
        assert.equal(
          Object.is(
            actual.threw ? actual.error : actual.value,
            outcome.threw ? outcome.error : outcome.value,
          ),
          true,
        );
        assert.deepEqual(
          events,
          expression === before[index].getText(original)
            ? []
            : line === 1852
              ? [
                  [1, line],
                  [33, 3],
                ]
              : [[1, line]],
        );
      }
    }
  }
});

test("all semantic/pixels true expressions stay true regardless of nonthrow callback return", () => {
  const original = parse(raw[READER]),
    changed = prepared(READER);
  for (const [name, event, count] of [
    ["unsupportedSemanticAnchor", 11, 5],
    ["unsupportedPixels", 12, 8],
  ]) {
    const before = nodes(
      bindingScope(original, name),
      (node) => ts.isReturnStatement(node) && node.expression?.kind === ts.SyntaxKind.TrueKeyword,
    );
    const after = nodes(
      bindingScope(changed.ast, name),
      (node) =>
        ts.isReturnStatement(node) &&
        node.expression?.getText(changed.ast).includes("__CAPACITY_REJECTION__"),
    );
    assert.equal(before.length, count);
    assert.equal(after.length, count);
    for (let index = 0; index < count; index++)
      for (const returned of [false, true, undefined, Object.freeze({ public: "ignored" })]) {
        const events = [],
          line =
            original.getLineAndCharacterOfPosition(before[index].expression.getStart(original))
              .line + 1;
        const scope = {
          number: 2,
          row: {
            paintId: 363,
            verified: true,
            disturbedAt: null,
            clipLoss: 0,
            occludedSameColor: 0,
            boundaryContact: false,
          },
          contributes: false,
          composed: false,
          blank: false,
          glyph: { operatorOrder: 291, glyphOrdinal: 4 },
          paint: { callOrdinal: 0, kind: "fill" },
          expectedOwner: undefined,
          expectedCell: undefined,
          boxes: [],
          __CAPACITY_REJECTION__: collector(events, returned),
        };
        assert.equal(evaluate(before[index].expression.getText(original), {}), true);
        assert.equal(evaluate(after[index].expression.getText(changed.ast), scope), true);
        assert.deepEqual(events[0], [event, line, 2]);
        const expression = after[index].expression.getText(changed.ast);
        const extra = expression.includes("?.(21,")
          ? 21
          : expression.includes("?.(22,")
            ? 22
            : null;
        assert.equal(events.length, extra === null ? 1 : extra === 22 ? 8 : 2);
        if (extra !== null) assert.equal(events[1][0], extra);
      }
  }
});

test("event22 preserves the original pixel-row predicate and reports only its executed branch flags", () => {
  const original = parse(raw[READER]),
    changed = prepared(READER);
  const branch = (ast) =>
    one(
      nodes(
        bindingScope(ast, "unsupportedPixels"),
        (node) =>
          ts.isIfStatement(node) &&
          ts.isReturnStatement(node.thenStatement) &&
          node.expression.getText(ast).includes("composed") &&
          node.expression.getText(ast).includes("glyph.unicode"),
      ),
    );
  const before = branch(original),
    after = branch(changed.ast);
  assert.equal(after.expression.getText(changed.ast), before.expression.getText(original));
  const line =
    original.getLineAndCharacterOfPosition(before.thenStatement.getStart(original)).line + 1;
  // `return` is on the next line after the multiline predicate, at raw line 1508.
  assert.equal(line, 1508);
  const row = (extra = {}) => ({
    paintId: 363,
    verified: true,
    disturbedAt: null,
    clipLoss: 0,
    occludedSameColor: 0,
    boundaryContact: false,
    ...extra,
  });
  const cases = [
    { row: row(), composed: false, blank: false, expected: false },
    { row: undefined, composed: false, blank: false, expected: true, mask: 0, clip: -1, same: -1 },
    {
      row: row({ verified: false }),
      composed: false,
      blank: false,
      expected: true,
      mask: 1,
      clip: 0,
      same: 0,
    },
    { row: row({ verified: false }), composed: true, blank: false, expected: false },
    {
      row: row({ verified: false, disturbedAt: 7 }),
      composed: false,
      blank: false,
      expected: true,
      mask: 9,
      clip: 0,
      same: 0,
    },
    {
      row: row({ disturbedAt: 7 }),
      composed: false,
      blank: false,
      expected: true,
      mask: 11,
      clip: 0,
      same: 0,
    },
    {
      row: row({ clipLoss: 2 }),
      composed: false,
      blank: false,
      expected: true,
      mask: 19,
      clip: 2,
      same: 0,
    },
    {
      row: row({
        verified: false,
        disturbedAt: 7,
        clipLoss: 2,
        occludedSameColor: 3,
        boundaryContact: true,
      }),
      composed: true,
      blank: true,
      expected: true,
      mask: 253,
      clip: 2,
      same: 3,
    },
    { row: row({ verified: false }), composed: false, blank: true, unicode: " ", expected: false },
  ];
  for (const value of cases)
    for (const returned of [false, true, Object.freeze({ public: "ignored-event22-return" })]) {
      for (const [ast, node] of [
        [original, before],
        [changed.ast, after],
      ]) {
        const events = [];
        const actual = evaluate(`(()=>{${node.getText(ast)};return false;})()`, {
          number: 2,
          row: value.row,
          composed: value.composed,
          blank: value.blank,
          glyph: { operatorOrder: 291, glyphOrdinal: 4, unicode: value.unicode ?? "가상" },
          paint: { callOrdinal: 0, kind: "fill" },
          expectedOwner: undefined,
          expectedCell: undefined,
          boxes: [],
          __CAPACITY_REJECTION__: collector(events, returned),
        });
        assert.equal(actual, value.expected);
        assert.deepEqual(
          events.slice(0, 2),
          ast === original || !value.expected
            ? []
            : [
                [12, line, 2],
                [22, line, 2, value.mask, value.clip, value.same],
              ],
        );
        if (ast !== original && value.expected)
          assert.deepEqual(
            events.slice(2).map((event) => event[0]),
            [23, 24, 25, 25, 25, 25],
          );
      }
    }
});

test("rejecting tuple/owner/query scalars preserve true, cap query observations at four, and never replay predicates", () => {
  const original = parse(raw[READER]),
    changed = prepared(READER);
  const branch = (ast) =>
    one(
      nodes(
        bindingScope(ast, "unsupportedPixels"),
        (node) =>
          ts.isIfStatement(node) &&
          ts.isReturnStatement(node.thenStatement) &&
          node.expression.getText(ast).includes("composed") &&
          node.expression.getText(ast).includes("glyph.unicode"),
      ),
    );
  const before = branch(original),
    after = branch(changed.ast);
  const line =
    original.getLineAndCharacterOfPosition(before.thenStatement.getStart(original)).line + 1;
  assert.equal(line, 1508);
  const boxes = [
    [0.04, 0.085, 0.92, 0.81],
    [0.05, 0.1, 0.1, 0.2],
    [0.1, 0.2, 0.1, 0.1],
    [0.2, 0.3, 0.2, 0.1],
    [0.3, 0.4, 0.1, 0.1],
  ];
  for (const testCase of [
    {
      row: {
        paintId: 363,
        verified: false,
        disturbedAt: 364,
        clipLoss: 0,
        occludedSameColor: 0,
        boundaryContact: false,
      },
      kind: "fill",
      owner: { owner: 2, ambiguous: false },
      cell: { x0: 0.04, y0: 0.085, x1: 0.96, y1: 0.895 },
      boxes,
      tuple: [23, line, 3, 291, 4, 0, 1, 363, 364],
      ownership: [24, line, 3, 1, 2, 0, 1, 0.04, 0.085, 0.96, 0.895, 0, 5],
    },
    {
      row: undefined,
      kind: "stroke",
      owner: undefined,
      cell: undefined,
      boxes: [],
      tuple: [23, line, 3, 291, 4, 0, 2, -1, -1],
      ownership: [24, line, 3, 0, -1, -1, 0, -1, -1, -1, -1, 0, 0],
    },
    {
      row: {
        paintId: 7,
        verified: true,
        disturbedAt: null,
        clipLoss: 1,
        occludedSameColor: 0,
        boundaryContact: false,
      },
      kind: "fill",
      owner: { ambiguous: true },
      cell: undefined,
      boxes: boxes.slice(0, 1),
      tuple: [23, line, 3, 291, 4, 0, 1, 7, -1],
      ownership: [24, line, 3, 1, -1, 1, 0, -1, -1, -1, -1, 0, 1],
    },
  ])
    for (const returned of [false, true, undefined, Object.freeze({ ignored: true })]) {
      for (const [ast, node] of [
        [original, before],
        [changed.ast, after],
      ]) {
        const events = [];
        let trims = 0;
        const scope = {
          number: 3,
          row: testCase.row,
          composed: false,
          blank: false,
          glyph: {
            operatorOrder: 291,
            glyphOrdinal: 4,
            unicode: {
              trim() {
                trims++;
                return "synthetic";
              },
            },
          },
          paint: { callOrdinal: 0, kind: testCase.kind },
          expectedOwner: testCase.owner,
          expectedCell: testCase.cell,
          boxes: testCase.boxes,
          __CAPACITY_REJECTION__: collector(events, returned),
        };
        assert.equal(evaluate(`(()=>{${node.getText(ast)};return false;})()`, scope), true);
        assert.equal(trims, testCase.row?.verified === false ? 1 : 0, "NO_EXTRA_UNICODE_TRIM");
        if (ast === original) assert.deepEqual(events, []);
        else {
          assert.deepEqual(events[2], testCase.tuple);
          assert.deepEqual(events[3], testCase.ownership);
          assert.equal(events.length, 8);
          for (let index = 0; index < 4; index++)
            assert.deepEqual(
              events[index + 4],
              testCase.boxes[index]
                ? [25, line, 3, index, 1, ...testCase.boxes[index]]
                : [25, line, 3, index, 0, -1, -1, -1, -1],
            );
        }
      }
    }
  for (const error of [undefined, Object.freeze({ first: "unicode-failure" })]) {
    for (const [ast, node] of [
      [original, before],
      [changed.ast, after],
    ]) {
      const events = [];
      const result = capture(() =>
        evaluate(`(()=>{${node.getText(ast)};return false;})()`, {
          row: { verified: false },
          glyph: {
            unicode: {
              trim() {
                throw error;
              },
            },
          },
          composed: false,
          __CAPACITY_REJECTION__: collector(events, false),
        }),
      );
      assert.equal(result.threw, true);
      assert.ok(Object.is(result.error, error));
      assert.deepEqual(events, []);
    }
  }
  // Without the callback, metadata operands must not be read at all.
  const glyph = Object.defineProperty({}, "operatorOrder", {
    get() {
      throw Error("METADATA_READ");
    },
  });
  assert.equal(
    evaluate(after.thenStatement.expression.getText(changed.ast), { glyph, number: 3 }),
    true,
  );
});

test("actual B8 then existing capacity probes reverse exactly before and after the rejection layer", async () => {
  const candidate = await createMarkerByteCandidate({ root: ROOT, enabled: true });
  candidate.configResolved({ server: { hmr: false } });
  const b8 = await candidate.transform(raw[READER], resolve(ROOT, READER));
  assert.ok(b8 && b8.code !== raw[READER]);
  const browserSource = await readFile(
    resolve(ROOT, "tests/browser/source-reservation-practical.red.mjs"),
    "utf8",
  );
  const browserAST = parse(browserSource);
  const probe = one(
    nodes(browserAST, (node) => ts.isFunctionDeclaration(node) && node.name.text === "probe"),
  );
  const instrument = runInNewContext(`(${probe.getText(browserAST)})`, { assert });
  const prior = instrument(b8.code, READER);
  const rejected = addSourceCapacityRejectionProbe(prior.code, READER);
  parse(rejected.code);
  let recovered = rejected.code;
  for (const insertion of [...rejected.insertions].reverse()) {
    assert.equal(recovered.split(insertion).length, 2);
    recovered = recovered.replace(insertion, "");
  }
  assert.equal(recovered, prior.code);
  for (const insertion of [...prior.insertions].reverse()) {
    assert.equal(recovered.split(insertion).length, 2);
    recovered = recovered.replace(insertion, "");
  }
  assert.equal(recovered, b8.code);
  for (const layer of [...candidate.manifest.layers]
    .reverse()
    .filter((layer) => layer.module === READER))
    for (const { before, after } of [...layer.edits].reverse()) {
      assert.equal(recovered.split(after).length, 2);
      recovered = recovered.replace(after, () => before);
    }
  assert.equal(recovered, raw[READER]);
});

test("actual public method preserves true/false, guard schedule and underlying exceptions", () => {
  const original = parse(raw[READER]),
    changed = prepared(READER),
    items = Object.freeze([]),
    accounting = Object.freeze({ public: "accounting" });
  for (const value of [false, true])
    for (const source of [original, changed.ast]) {
      const events = [];
      let guards = 0,
        queries = 0,
        guardedCalls = 0;
      const scope = {
        number: 10,
        items,
        sourceFontAccounting: accounting,
        guarded(fn) {
          guardedCalls++;
          return fn();
        },
        output: {
          pixels: {
            assertCurrentSourceFonts(arg) {
              assert.equal(arg, accounting);
              guards++;
            },
          },
        },
        unsupportedSemanticAnchor(arg) {
          assert.equal(arg, items);
          queries++;
          return value;
        },
        __CAPACITY_REJECTION__: collector(events, !value),
      };
      const fn = evaluate(
        `({${method(source).getText(source)}}).hasUnsupportedSemanticAnchor`,
        scope,
      );
      assert.equal(fn(items), value);
      assert.equal(guardedCalls, 1);
      assert.equal(guards, 2);
      assert.equal(queries, 1);
      assert.deepEqual(events, source === original ? [] : [[30, 10, Number(value)]]);
    }
  for (const needle of [undefined, Object.freeze({ public: "query-sentinel" })])
    for (const source of [original, changed.ast]) {
      const events = [];
      let guards = 0,
        queries = 0;
      const fn = evaluate(`({${method(source).getText(source)}}).hasUnsupportedSemanticAnchor`, {
        number: 2,
        sourceFontAccounting: accounting,
        guarded: (fn) => fn(),
        output: {
          pixels: {
            assertCurrentSourceFonts() {
              guards++;
            },
          },
        },
        unsupportedSemanticAnchor() {
          queries++;
          throw needle;
        },
        __CAPACITY_REJECTION__: collector(events, true),
      });
      const result = capture(() => fn(items));
      assert.equal(result.threw, true);
      assert.equal(Object.is(result.error, needle), true);
      assert.equal(guards, 1);
      assert.equal(queries, 1);
      assert.deepEqual(events, []);
    }
});

test("final parser preclear observes numeric original lengths and preserves original clearing/fail", () => {
  const find = (ast) =>
    one(
      nodes(
        ast,
        (node) =>
          ts.isBlock(node) &&
          node.statements.length >= 4 &&
          node.statements.some(
            (s) => ts.isReturnStatement(s) && nodes(s, unsupportedFail).length === 1,
          ) &&
          node.statements.some((s) => s.getText(ast) === "result.data.grades = [];"),
      ),
    );
  const original = parse(raw[PARSER]),
    changed = prepared(PARSER);
  for (const ast of [original, changed.ast]) {
    const result = {
      data: {
        grades: Array(14).fill(0),
        attendance: Array(2).fill(0),
        activities: Array(19).fill(0),
      },
    };
    const events = [];
    let calls = 0;
    const value = evaluate(`(()=>${find(ast).getText(ast)})()`, {
      result,
      fail() {
        calls++;
        return result;
      },
      __CAPACITY_REJECTION__: collector(events, false),
    });
    assert.equal(value, result);
    assert.equal(calls, 1);
    assert.deepEqual(
      Object.values(result.data).map((v) => v.length),
      [0, 0, 0],
    );
    if (ast === original) assert.deepEqual(events, []);
    else {
      assert.deepEqual(
        events[0].filter((_, i) => i !== 1),
        [2, 14, 2, 19],
      );
      assert.equal(events[1][0], 1);
      assert.equal(events.length, 2);
    }
  }
});

test("parser events31–33 preserve exact OR order, short circuit and the first original exception", () => {
  const original = parse(raw[PARSER]),
    changed = prepared(PARSER);
  const branch = (ast) =>
    one(
      nodes(
        ast,
        (node) =>
          ts.isIfStatement(node) &&
          node.expression.getText(ast).includes("structure.hazards.some") &&
          node.expression.getText(ast).includes("unsupportedProtectedPaint"),
      ),
    );
  const before = branch(original),
    after = branch(changed.ast);
  const failLine =
    original.getLineAndCharacterOfPosition(before.thenStatement.getStart(original)).line + 1;
  assert.equal(failLine, 1852);
  const operands = (node) =>
    ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.BarBarToken
      ? [...operands(node.left), ...operands(node.right)]
      : [node];
  const rawOperands = operands(before.expression),
    wrapped = operands(after.expression);
  assert.equal(rawOperands.length, 3);
  assert.equal(wrapped.length, 3);
  wrapped.forEach((wrappedNode, index) => {
    let node = wrappedNode;
    while (ts.isParenthesizedExpression(node)) node = node.expression;
    assert.ok(ts.isCallExpression(node));
    assert.equal(node.arguments.length, 1);
    assert.equal(node.arguments[0].getText(changed.ast), rawOperands[index].getText(original));
  });
  const fragment = (ast, node) => {
    const declaration = one(
      nodes(
        ast,
        (entry) =>
          ts.isVariableDeclaration(entry) &&
          ts.isIdentifier(entry.name) &&
          entry.name.text === "unsupportedProtectedPaint",
      ),
    );
    return ast.text.slice(declaration.parent.parent.getStart(ast), node.end);
  };
  const snippets = [fragment(original, before), fragment(changed.ast, after)];
  const rejected = Object.freeze({ public: "original-fail-return" });
  function run(source, index, mask, returned, throwFirst = false, needle) {
    const events = [],
      calls = [];
    let geometry = 0,
      failCalls = 0;
    const hazard = { bbox: [1] },
      text = { bbox: [2], order: 0 };
    Object.defineProperty(text, "visible", {
      get() {
        calls.push("second");
        return !mask[1];
      },
    });
    const scope = {
      page: { page: 10 },
      permitted: [[0]],
      structure: { hazards: [hazard], textPaints: [text], paints: [] },
      intersects() {
        geometry++;
        return true;
      },
      pageInk: {
        hasUnsupportedProtectedPaint() {
          calls.push("protected");
          return mask[2];
        },
        hasUnsupportedSourceHazard(value) {
          assert.equal(value, hazard);
          calls.push("first");
          if (throwFirst) throw needle;
          return mask[0];
        },
      },
      fail(code) {
        failCalls++;
        assert.equal(code, "UNSUPPORTED_CONTENT");
        return rejected;
      },
      __CAPACITY_REJECTION__: collector(events, returned),
    };
    const result = capture(() => evaluate(`(()=>{${source};return false;})()`, scope));
    return { result, events, calls, geometry, failCalls, index };
  }
  const cases = [
    {
      mask: [false, false, true],
      indices: [0, 1, 2],
      values: [0, 0, 1],
      calls: ["protected", "first", "second"],
    },
    { mask: [true, false, false], indices: [0], values: [1], calls: ["protected", "first"] },
    {
      mask: [false, true, false],
      indices: [0, 1],
      values: [0, 1],
      calls: ["protected", "first", "second"],
    },
    {
      mask: [false, false, false],
      indices: [0, 1, 2],
      values: [0, 0, 0],
      calls: ["protected", "first", "second"],
    },
  ];
  for (const value of cases)
    for (const returned of [false, true, Object.freeze({ public: "ignored-OR-recorder" })]) {
      const selected = value.mask.some(Boolean);
      for (const [index, source] of snippets.entries()) {
        const actual = run(source, index, value.mask, returned);
        assert.equal(actual.result.threw, false);
        assert.equal(actual.result.value, selected ? rejected : false);
        assert.deepEqual(actual.calls, value.calls);
        assert.equal(actual.geometry, value.indices.length === 1 ? 1 : 2);
        assert.equal(actual.failCalls, selected ? 1 : 0);
        const expected = [
          [32, 10, Number(value.mask[2])],
          ...value.indices.map((operand, i) => [31, 10, operand, value.values[i]]),
          ...(selected
            ? [
                [1, failLine],
                [33, 10],
              ]
            : []),
        ];
        assert.deepEqual(actual.events, index === 0 ? [] : expected);
      }
    }
  for (const needle of [undefined, Object.freeze({ public: "first-OR-sentinel" })])
    for (const [index, source] of snippets.entries()) {
      const actual = run(source, index, [false, false, false], true, true, needle);
      assert.equal(actual.result.threw, true);
      assert.equal(Object.is(actual.result.error, needle), true);
      assert.deepEqual(actual.calls, ["protected", "first"]);
      assert.equal(actual.geometry, 1);
      assert.equal(actual.failCalls, 0);
      assert.deepEqual(actual.events, index === 0 ? [] : [[32, 10, 0]]);
    }
});

test("changed target inventory, predicate, query return and preclear shape fail closed", () => {
  for (const [path, from, to] of [
    [PARSER, 'fail("UNSUPPORTED_CONTENT")', 'fail("UNKNOWN_LAYOUT")'],
    [
      PARSER,
      'result.data.grades = [];\n    result.data.attendance = [];\n    result.data.activities = [];\n    return fail("UNSUPPORTED_CONTENT");',
      'result.data.grades.length = 0;\n    result.data.attendance = [];\n    result.data.activities = [];\n    return fail("UNSUPPORTED_CONTENT");',
    ],
    [READER, "(!row.verified && !contributes)", "(!row.verified || !contributes)"],
    [
      READER,
      "const expectedOwner = expectedOwners.get(glyph.operatorOrder);",
      "const expectedOwner = expectedOwners.get(glyph.glyphOrdinal);",
    ],
    [
      READER,
      "expectedOwner?.owner === undefined ? undefined : sourceCells[expectedOwner.owner];",
      "expectedOwner?.owner === undefined ? undefined : sourceCells[0];",
    ],
    [
      READER,
      "if (!Array.isArray(boxes) || boxes.length > 4000) reject();",
      "const number = 7; if (!Array.isArray(boxes) || boxes.length > 4000) reject();",
    ],
    [
      READER,
      "const result = unsupportedSemanticAnchor(items);\n              output.pixels.assertCurrentSourceFonts(sourceFontAccounting);\n              return result;",
      "const result = unsupportedSemanticAnchor(items);\n              output.pixels.assertCurrentSourceFonts(sourceFontAccounting);\n              return !result;",
    ],
  ]) {
    assert.ok(raw[path].includes(from));
    const changed = raw[path].replace(from, () => to);
    assert.notEqual(changed, raw[path]);
    assert.throws(() => addSourceCapacityRejectionProbe(changed, path));
  }
});
