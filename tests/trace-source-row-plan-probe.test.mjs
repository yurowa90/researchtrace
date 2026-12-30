// Numeric probe preservation tests; these do not authorize a native glyph.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { addSourceRowPlanProbe } from "./fixtures/record-extract/source-row-plan-probe.mjs";
import { createMarkerByteCandidate } from "../scripts/p8-marker-byte-candidate.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const BRIDGE = "lib/trace/record-extract/two-pass-pixel-bridge.ts";
const raw = await readFile(resolve(ROOT, BRIDGE), "utf8");
const parse = (code) => {
  const ast = ts.createSourceFile(BRIDGE, code, ts.ScriptTarget.Latest, true);
  assert.equal(ast.parseDiagnostics.length, 0);
  return ast;
};
const changed = addSourceRowPlanProbe(raw, BRIDGE),
  original = parse(raw),
  observed = parse(changed.code);
function nodes(root, predicate) {
  const out = [];
  (function walk(node) {
    if (predicate(node)) out.push(node);
    ts.forEachChild(node, walk);
  })(root);
  return out;
}
function one(rows) {
  assert.equal(rows.length, 1);
  return rows[0];
}
function execute(code, scope = {}) {
  const js = ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
  });
  assert.equal(js.diagnostics.length, 0);
  runInNewContext(js.outputText, scope);
  return scope;
}
function outcome(action) {
  try {
    return { threw: false, value: action() };
  } catch (error) {
    return { threw: true, error };
  }
}
function callback(events, returned) {
  return (...values) => {
    assert.ok(values.every(Number.isSafeInteger));
    events.push(values);
    return returned;
  };
}
const id = (node, name) => ts.isIdentifier(node) && node.text === name;

test("raw and actual B8 insertions reverse exactly through the raw frozen bridge", async () => {
  const candidate = await createMarkerByteCandidate({ root: ROOT, enabled: true });
  candidate.configResolved({ server: { hmr: false } });
  const b8 = await candidate.transform(raw, resolve(ROOT, BRIDGE));
  for (const input of [raw, "// prior generated lines\n" + raw, b8.code]) {
    const result = addSourceRowPlanProbe(input, BRIDGE);
    parse(result.code);
    let restored = result.code;
    for (const insertion of [...result.insertions].reverse()) {
      assert.equal(restored.split(insertion).length, 2);
      assert.match(insertion, /P8_SOURCE_ROW_PLAN:.*raw-line=\d+/u);
      restored = restored.replace(insertion, "");
    }
    assert.equal(restored, input);
    assert.throws(() => addSourceRowPlanProbe(result.code, BRIDGE), /ALREADY_APPLIED/u);
  }
  let restored = b8.code;
  for (const layer of [...candidate.manifest.layers]
    .reverse()
    .filter((layer) => layer.module === BRIDGE))
    for (const { before, after } of [...layer.edits].reverse()) {
      assert.equal(restored.split(after).length, 2);
      restored = restored.replace(after, () => before);
    }
  assert.equal(restored, raw);
  assert.deepEqual(addSourceRowPlanProbe("unrelated", "lib/other.ts"), {
    code: "unrelated",
    insertions: [],
  });
});

test("no new product calls, Map queries, allocation or original expression replacement", () => {
  const calls = (ast) =>
    nodes(
      ast,
      (node) =>
        ts.isCallExpression(node) &&
        node.expression.getText(ast) !== "globalThis.__SOURCE_ROW_PLAN__",
    ).map((node) => [node.expression.getText(ast), node.arguments.length]);
  assert.deepEqual(calls(observed), calls(original));
  const allocations = (ast) =>
    nodes(ast, ts.isNewExpression).map((node) => node.expression.getText(ast));
  assert.deepEqual(allocations(observed), allocations(original));
  for (const insertion of changed.insertions) {
    assert.doesNotMatch(
      insertion,
      /\.has\(|\.get\(|\.set\(|\bnew\b|\b(?:reserve|release|visitMarker|visitComposition|charge)\s*\(/u,
    );
    assert.doesNotMatch(insertion, /unicode|fontChar|fontRef|\.signature/u);
  }
  for (const from of [
    "pairs.push(pair);",
    "prior.success = result.preserved;",
    "return composedFlags?.[paintId] === 1;",
    "singleFillProofs.set(observation.front, observation.rear);",
  ]) {
    assert.equal(raw.split(from).length, 2);
    assert.throws(() => addSourceRowPlanProbe(raw.replace(from, "/* changed original */"), BRIDGE));
    assert.throws(() => addSourceRowPlanProbe(raw + "\n" + from, BRIDGE));
  }
});

test("absent callback does not evaluate any probe operand or filter", () => {
  const hooks = nodes(
    observed,
    (node) =>
      ts.isCallExpression(node) &&
      node.expression.getText(observed) === "globalThis.__SOURCE_ROW_PLAN__",
  );
  assert.ok(hooks.length >= 17);
  for (const call of hooks) {
    let statement = call.parent;
    assert.ok(ts.isExpressionStatement(statement));
    if (ts.isIfStatement(statement.parent)) statement = statement.parent;
    // Intentionally no paints/pair/id/Map/flag bindings. A single operand read fails.
    execute(statement.getText(observed), {});
  }
});

test("the actual browser recorder marks overflow/invalid payload incomplete and never reports a truncated success", async () => {
  const source = await readFile(
    resolve(ROOT, "tests/browser/source-row-contribution.test.mjs"),
    "utf8",
  );
  const ast = parse(source);
  const assignment = one(
    nodes(
      ast,
      (node) =>
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        node.left.getText(ast) === "globalThis.__SOURCE_ROW_PLAN__",
    ),
  );
  const create = () => {
    const report = {
      planObservation: { events: [], eventCount: 0, hookFault: false, complete: true },
    };
    const scope = execute(assignment.getText(ast) + ";", { report });
    return { report, record: scope.__SOURCE_ROW_PLAN__ };
  };
  const { report, record } = create();
  for (let n = 0; n < 64; n++) record(16, 363, 0);
  assert.equal(report.planObservation.events.length, 64);
  assert.equal(report.planObservation.hookFault, false);
  record(16, 364, 0);
  assert.equal(report.planObservation.eventCount, 65);
  assert.equal(report.planObservation.events.length, 64);
  assert.equal(report.planObservation.hookFault, true);
  assert.equal(report.planObservation.complete, false);
  const invalid = create();
  invalid.record(1, NaN);
  assert.equal(invalid.report.planObservation.events.length, 0);
  assert.equal(invalid.report.planObservation.hookFault, true);
  assert.equal(invalid.report.planObservation.complete, false);
});

test("numericProbe retains action/cleanup schedule and the exact first thrown value", () => {
  const declaration = (ast) =>
    one(nodes(ast, (node) => ts.isVariableDeclaration(node) && id(node.name, "numericProbe")));
  for (const failure of [
    null,
    undefined,
    Object.freeze({ first: true }),
    new Error("other"),
    new Error("PDF_PIXEL_INK_NOT_VERIFIED"),
  ]) {
    for (const returned of [false, true, Object.freeze({ ignored: true })]) {
      const runs = [];
      for (const [ast, node] of [
        [original, declaration(original)],
        [observed, declaration(observed)],
      ]) {
        const calls = [],
          events = [],
          pair = { earlierPaintId: 363, laterPaintId: 364 };
        const scope = {
          Error,
          closeProbe(value) {
            assert.equal(value, pair);
            calls.push("close");
          },
          pair,
          action() {
            calls.push("action");
            if (failure !== null) throw failure;
          },
          __SOURCE_ROW_PLAN__: callback(events, returned),
        };
        const result = outcome(() =>
          execute(`const ${node.getText(ast)}; numericProbe(pair, action);`, scope),
        );
        runs.push({ result, calls, events });
      }
      assert.deepEqual(runs[1].calls, runs[0].calls);
      assert.equal(runs[1].result.threw, runs[0].result.threw);
      if (runs[0].result.threw) assert.ok(Object.is(runs[1].result.error, runs[0].result.error));
      assert.deepEqual(runs[1].events, failure === null ? [] : [[6, 363, 364]]);
    }
  }
});

test("native preserved assignment reads finish/result once and ignores hook return", () => {
  const invocation = (ast) =>
    one(
      nodes(
        ast,
        (node) =>
          ts.isCallExpression(node) &&
          id(node.expression, "numericProbe") &&
          id(node.arguments[0], "prior") &&
          node.arguments[1].getText(ast).includes("prior.success = result.preserved"),
      ),
    );
  for (const preserved of [false, true])
    for (const returned of [false, true, { ignored: true }]) {
      for (const [ast, call] of [
        [original, invocation(original)],
        [observed, invocation(observed)],
      ]) {
        let finishes = 0,
          reads = 0;
        const events = [];
        const prior = {
          earlierPaintId: 363,
          laterPaintId: 364,
          success: false,
          probe: {
            finish() {
              finishes++;
              return {
                get preserved() {
                  reads++;
                  return preserved;
                },
              };
            },
          },
        };
        execute(call.getText(ast) + ";", {
          prior,
          event: { context: {} },
          numericProbe(_pair, action) {
            action();
          },
          __SOURCE_ROW_PLAN__: callback(events, returned),
        });
        assert.equal(prior.success, preserved);
        assert.equal(finishes, 1);
        assert.equal(reads, 1);
        assert.deepEqual(events, ast === original ? [] : [[5, 363, 364, preserved ? 1 : 0]]);
      }
    }
});

test("initial eligible flags, unsuccessful pairs and propagation retain original budget calls", () => {
  const block = (ast) => {
    const start = one(
      nodes(
        ast,
        (node) =>
          ts.isExpressionStatement(node) &&
          ts.isBinaryExpression(node.expression) &&
          id(node.expression.left, "composedFlags") &&
          ts.isNewExpression(node.expression.right),
      ),
    );
    const end = one(
      nodes(
        ast,
        (node) =>
          ts.isForOfStatement(node) &&
          id(node.expression, "pairs") &&
          node.statement.getText(ast).includes("pair.guardA = undefined"),
      ),
    );
    return ast.text.slice(start.getStart(ast), end.getStart(ast));
  };
  for (const pairs of [
    [{ earlierPaintId: 363, laterPaintId: 364, success: true }],
    [{ earlierPaintId: 363, laterPaintId: 364, success: false }],
    [
      { earlierPaintId: 362, laterPaintId: 363, success: false },
      { earlierPaintId: 363, laterPaintId: 364, success: true },
    ],
  ]) {
    const runs = [];
    for (const [ast, code] of [
      [original, block(original)],
      [observed, block(observed)],
    ]) {
      const calls = [],
        events = [],
        scope = {
          composedFlags: undefined,
          paints: Array(365),
          plan: { eligiblePaintIds: [362, 363, 364] },
          pairs,
          starts: new Map(pairs.map((pair) => [pair.earlierPaintId, pair])),
          ends: new Map(pairs.map((pair) => [pair.laterPaintId, pair])),
          reserve(n) {
            calls.push(["reserve", n]);
          },
          release(n) {
            calls.push(["release", n]);
          },
          visitComposition() {
            calls.push(["visit"]);
          },
          compositionVisits: 17,
          markerGroups: new Map(),
          singleFillProofs: undefined,
          glyphGroupFlags: undefined,
          __SOURCE_ROW_PLAN__: callback(events, true),
        };
      execute(code, scope);
      runs.push({ flags: Array.from(scope.composedFlags), calls, events });
      assert.equal(ast.parseDiagnostics.length, 0);
    }
    assert.deepEqual(runs[1].flags, runs[0].flags);
    assert.deepEqual(runs[1].calls, runs[0].calls);
    assert.deepEqual(
      runs[1].events.filter((event) => event[0] === 3),
      [
        [3, 363, 1],
        [3, 364, 1],
      ],
    );
    const final = runs[1].events.find((event) => event[0] === 15);
    assert.deepEqual(final.slice(1, 3), [runs[0].flags[363], runs[0].flags[364]]);
  }
});

test("single-fill final validity and actual Map issuance retain accounting and original set errors", () => {
  const selection = (ast) =>
    one(
      nodes(
        ast,
        (node) =>
          ts.isIfStatement(node) &&
          id(node.expression, "singleFillObservations") &&
          node.thenStatement.getText(ast).includes("let count = 0"),
      ),
    );
  for (const observations of [
    undefined,
    [],
    [{ front: 363, rear: 364, valid: false, contributed: true }],
    [{ front: 363, rear: 364, valid: true, contributed: false }],
    [{ front: 363, rear: 364, valid: true, contributed: true }],
  ]) {
    const runs = [];
    for (const [ast, node] of [
      [original, selection(original)],
      [observed, selection(observed)],
    ]) {
      const calls = [],
        events = [],
        scope = {
          singleFillObservations: observations,
          singleFillProofs: undefined,
          singleFillRetained: undefined,
          regionBudget: {},
          visitMarker() {
            calls.push(["visit"]);
          },
          reserve(n) {
            calls.push(["reserve", n]);
          },
          reservePixelRegionRetained(_budget, n) {
            calls.push(["retain", n]);
            return {};
          },
          closeSingleFillWork() {
            calls.push(["close"]);
          },
          __SOURCE_ROW_PLAN__: callback(events, false),
        };
      execute(node.getText(ast), scope);
      runs.push({
        calls,
        events,
        entries: scope.singleFillProofs
          ? Array.from(scope.singleFillProofs, (entry) => [entry[0], entry[1]])
          : [],
      });
    }
    assert.deepEqual(runs[1].calls, runs[0].calls);
    assert.deepEqual(runs[1].entries, runs[0].entries);
    assert.equal(runs[1].events.filter((event) => event[0] === 12).length, runs[0].entries.length);
  }
  for (const sentinel of [undefined, Object.freeze({ setFailure: true })]) {
    for (const [ast, node] of [
      [original, selection(original)],
      [observed, selection(observed)],
    ]) {
      const events = [],
        calls = [];
      class BrokenMap extends Map {
        set() {
          calls.push("set");
          throw sentinel;
        }
      }
      const result = outcome(() =>
        execute(node.getText(ast), {
          singleFillObservations: [{ front: 363, rear: 364, valid: true, contributed: true }],
          singleFillProofs: undefined,
          singleFillRetained: undefined,
          regionBudget: {},
          Map: BrokenMap,
          visitMarker() {},
          reserve() {},
          reservePixelRegionRetained() {
            return {};
          },
          closeSingleFillWork() {},
          __SOURCE_ROW_PLAN__: callback(events, false),
        }),
      );
      assert.equal(result.threw, true);
      assert.ok(Object.is(result.error, sentinel));
      assert.deepEqual(calls, ["set"]);
      assert.equal(
        events.some((event) => event[0] === 12),
        false,
      );
    }
  }
});

test("actual inspectMarker assessment scope emits event17 for its real paint ID without changing OR calls or reply", () => {
  const assessmentLoop = (ast) =>
    one(
      nodes(
        ast,
        (node) =>
          ts.isForOfStatement(node) &&
          id(node.expression, "assessments") &&
          node.statement
            .getText(ast)
            .includes('reply("refuse", "glyph-contribution-not-verified")'),
      ),
    );
  // Before this public scope is published, BOTH identifiers have been checked
  // against the same native paint ID. A source-only fake row is not its shape.
  assert.ok(raw.includes("assessment.paintId !== paint.source.paintId"));
  assert.ok(raw.includes("assessment.source.paintId !== paint.source.paintId"));
  const loop = assessmentLoop(original);
  assert.ok(loop.getText(original).includes("composedFlags?.[row.paintId] === 1"));
  assert.ok(
    loop.getText(original).includes("singleFillProofs.get(row.paintId) === row.disturbedAt"),
  );
  const returnedReply = Object.freeze({ originalReply: true });
  for (const scenario of [
    { paintId: 363, verified: false, disturbedAt: 364, composed: false },
    { paintId: 363, verified: false, disturbedAt: 364, flag: true, composed: true },
    { paintId: 363, verified: false, disturbedAt: 364, singleton: true, composed: true },
    { paintId: 363, verified: false, disturbedAt: 364, group: true, composed: true },
    { paintId: 364, verified: true, disturbedAt: null, composed: false },
    { paintId: 365, verified: false, disturbedAt: 366, composed: false },
  ])
    for (const returned of [undefined, false, true, Object.freeze({ ignored: true })]) {
      const runs = [];
      for (const ast of [original, observed]) {
        const events = [],
          calls = [],
          composedFlags = new Uint8Array(367),
          glyphGroupFlags = new Uint8Array(367);
        if (scenario.flag) composedFlags[scenario.paintId] = 1;
        if (scenario.group) glyphGroupFlags[scenario.paintId] = 1;
        const row = Object.freeze({
          paintId: scenario.paintId,
          source: Object.freeze({ paintId: scenario.paintId, kind: "text-fill" }),
          verified: scenario.verified,
          disturbedAt: scenario.disturbedAt,
          clipLoss: 0,
          occludedSameColor: 0,
          boundaryContact: false,
        });
        const scope = {
          assessments: [row],
          composedFlags,
          glyphGroupFlags,
          singleFillProofs: scenario.singleton
            ? {
                has(id) {
                  calls.push(["has", id]);
                  return true;
                },
                get(id) {
                  calls.push(["get", id]);
                  return scenario.disturbedAt;
                },
              }
            : undefined,
          visitMarker() {
            calls.push(["visit"]);
          },
          reply(...args) {
            calls.push(["reply", ...args]);
            return returnedReply;
          },
          __SOURCE_ROW_PLAN__: callback(events, returned),
        };
        execute(
          `globalThis.result = (() => { ${assessmentLoop(ast).getText(ast)} return "continued"; })();`,
          scope,
        );
        runs.push({ result: scope.result, calls, events });
      }
      assert.ok(Object.is(runs[1].result, runs[0].result));
      assert.deepEqual(runs[1].calls, runs[0].calls);
      assert.deepEqual(runs[0].events, []);
      assert.deepEqual(
        runs[1].events,
        scenario.paintId === 365
          ? []
          : [[17, scenario.paintId, scenario.disturbedAt ?? -1, scenario.composed ? 1 : 0]],
      );
      assert.equal(
        runs[0].result,
        scenario.composed || scenario.verified ? "continued" : returnedReply,
      );
    }
  for (const sentinel of [undefined, Object.freeze({ originalVisitFailure: true })])
    for (const ast of [original, observed]) {
      const events = [];
      const result = outcome(() =>
        execute(`(() => { ${assessmentLoop(ast).getText(ast)} })();`, {
          assessments: [Object.freeze({ paintId: 363, source: Object.freeze({ paintId: 363 }) })],
          visitMarker() {
            throw sentinel;
          },
          __SOURCE_ROW_PLAN__: callback(events, false),
        }),
      );
      assert.equal(result.threw, true);
      assert.ok(Object.is(result.error, sentinel));
      assert.deepEqual(events, []);
    }
});
