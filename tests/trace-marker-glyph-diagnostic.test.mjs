// Public Node pretests only. Missing glyph exports are API_ABSENT, not product RED.
// V8 block-scope availability, getters, prototype pollution and native off/on/off
// require the separately owned browser suite. Pure getters are outside this proof.
// Fake CDP does not establish executable V8 locations, native reachability,
// page-target ownership, glyph support, or the grouped/split PDF premise.
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import ts from "typescript";
import * as api from "../scripts/p8-parser-breakpoint-diagnostic.mjs";

const read = (name) =>
  readFile(new URL("../lib/trace/record-extract/" + name, import.meta.url), "utf8");
const [source, observedSource, bridgeSource, rectClipSource, pdfStructureSource] =
  await Promise.all([
    read("neis-parser.ts"),
    read("observed-read.ts"),
    read("two-pass-pixel-bridge.ts"),
    read("rect-clip-observer.ts"),
    read("pdf-structure.ts"),
  ]);
const REASONS = Object.freeze([
  "unsupported-source-diagonal",
  "native-group-not-verified",
  "actual-marker-clip",
  "actual-marker-body-not-present",
  "source-boundary-not-closed",
  "member-clipped-or-page-boundary",
  "native-member-color-mismatch",
  "native-final-reference-missing",
  "source-corners-do-not-match-tiles",
  "tiles-not-exact-rectangle-union",
  "tile-source-boundary-not-closed",
  "global-glyph-support-contact",
  "source-text-in-target-tiles",
  "glyph-contribution-not-verified",
  "native-marker-outside-fixed-observation",
]);
const SITE_REASONS = [[0], [1, 2, 3, 4, 5, 6], [7], [8], [9], [10], [11], [12], [13], [14]];
const sha = (s) => createHash("sha256").update(s).digest("hex");
const zeros = (n) => Array(n).fill(0);
const tick = () => new Promise((resolve) => setImmediate(resolve));
const range = (node, file) => ({ start: node.getStart(file), end: node.end });
function needApi() {
  assert.equal(
    typeof api.markerGlyphExpression,
    "string",
    "API_ABSENT: markerGlyphExpression; not behavioral RED",
  );
  assert.equal(
    typeof api.markerGlyphPlan,
    "function",
    "API_ABSENT: markerGlyphPlan; not behavioral RED",
  );
  for (const name of ["markerPagePlan", "markerTextBreakPlan", "markerReplyPlan"])
    assert.equal(typeof api[name], "function", "API_ABSENT: " + name + "; not behavioral RED");
  for (const name of ["markerTextExpression", "markerReplyExpression"])
    assert.equal(typeof api[name], "string", "API_ABSENT: " + name + "; not behavioral RED");
  assert.ok(Array.isArray(api.MARKER_CAUSE_REASONS), "API_ABSENT: MARKER_CAUSE_REASONS");
}
function parsed(code) {
  const file = ts.createSourceFile(
    "public.ts",
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  assert.equal(file.parseDiagnostics.length, 0, "PUBLIC_SOURCE_SYNTAX");
  return file;
}
function all(root, predicate) {
  const found = [];
  const walk = (node) => {
    if (predicate(node)) found.push(node);
    ts.forEachChild(node, walk);
  };
  walk(root);
  return found;
}
function only(rows) {
  assert.equal(rows.length, 1, "INDEPENDENT_ORACLE_UNIQUE");
  return rows[0];
}
const compact = (node, file) => node.getText(file).replace(/\s+/gu, "");
function observedOracle(code) {
  const file = parsed(code);
  const declaration = only(
    all(file, (n) => ts.isVariableDeclaration(n) && n.name.getText(file) === "prepareMarkers"),
  );
  const body = declaration.initializer.body;
  const breaks = all(body, ts.isBreakStatement);
  assert.equal(breaks.length, 2);
  const textBreak = only(
    breaks.filter((n) => n.parent.statements?.some((s) => compact(s, file) === "sourceText=true;")),
  );
  const caller = only(
    all(
      body,
      (n) =>
        ts.isCallExpression(n) && compact(n.expression, file) === "output.pixels.inspectMarker",
    ),
  );
  const sourceContinue = only(
    all(
      body,
      (n) =>
        ts.isContinueStatement(n) &&
        ts.isIfStatement(n.parent) &&
        compact(n.parent.expression, file) === "sourceText",
    ),
  );
  const inspectionContinue = only(
    all(
      body,
      (n) =>
        ts.isContinueStatement(n) &&
        ts.isIfStatement(n.parent) &&
        compact(n.parent.expression, file).startsWith('inspection.status!=="verified"'),
    ),
  );
  const gates = all(body, ts.isContinueStatement).slice(1);
  return {
    file,
    text: range(textBreak, file),
    caller: range(caller, file),
    sourceOrdinal: gates.indexOf(sourceContinue),
    inspectionOrdinal: gates.indexOf(inspectionContinue),
  };
}
function bridgeOracle(code) {
  const file = parsed(code);
  const inspect = only(
    all(file, (n) => ts.isMethodDeclaration(n) && n.name.getText(file) === "inspectMarker"),
  );
  const reply = only(
    all(inspect, (n) => ts.isVariableDeclaration(n) && n.name.getText(file) === "reply"),
  );
  const arrow = reply.initializer,
    object = arrow.body.arguments[0];
  assert.ok(ts.isObjectLiteralExpression(object));
  const calls = all(
    inspect,
    (n) => ts.isCallExpression(n) && n.expression.getText(file) === "reply",
  );
  assert.equal(calls.length, 10);
  const writes = all(
    file,
    (n) =>
      ts.isBinaryExpression(n) &&
      ts.isPropertyAccessExpression(n.left) &&
      n.left.name.text === "reason" &&
      n.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      n.operatorToken.kind <= ts.SyntaxKind.LastAssignment,
  );
  assert.ok(
    writes.every(
      (n) => n.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isStringLiteral(n.right),
    ),
  );
  const groupReasons = [...new Set(writes.map((n) => n.right.text))];
  return {
    file,
    entry: { start: arrow.body.getStart(file), end: object.getStart(file) },
    calls: calls.map((n, i) => ({
      ...range(n, file),
      status: n.arguments[0].text,
      reasonIndices: SITE_REASONS[i],
    })),
    groupReasons,
    getter: range(object.properties[0].body, file),
  };
}
const transpile = (code) =>
  ts.transpileModule(code, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
const glyphTest = (name, fn) =>
  test(name, { timeout: 15000 }, async () => {
    needApi();
    await fn();
  });
function glyphOracle(code) {
  const file = parsed(code);
  const call = only(
    all(
      file,
      (n) =>
        ts.isCallExpression(n) &&
        n.expression.getText(file) === "reply" &&
        n.arguments.length === 2 &&
        ts.isStringLiteral(n.arguments[1]) &&
        n.arguments[1].text === "glyph-contribution-not-verified",
    ),
  );
  const guard = call.parent.parent;
  assert.ok(ts.isIfStatement(guard));
  const body = guard.parent,
    loop = body.parent;
  assert.ok(ts.isBlock(body) && ts.isForOfStatement(loop));
  assert.equal(body.statements.length, 4, "independent four-statement fixture premise");
  return { file, call, guard, body, loop };
}
function replaceRange(code, node, file, text) {
  return code.slice(0, node.getStart(file)) + text + code.slice(node.end);
}
function scopeFor(mask, kind = "text-fill") {
  return {
    composed: false,
    row: {
      source: { kind },
      verified: !(mask & 1),
      clipLoss: mask & 2 ? 2 : 0,
      occludedSameColor: mask & 4 ? 3 : 0,
      boundaryContact: !!(mask & 8),
      disturbedAt: mask & 16 ? 0 : null,
    },
  };
}
const evaluate = (scope) => vm.runInNewContext(api.markerGlyphExpression, scope);

glyphTest("B1-B3: TS and compiled JS match the independent reason13 span and reply plan", () => {
  for (const code of [bridgeSource, transpile(bridgeSource)]) {
    const o = glyphOracle(code),
      plan = api.markerGlyphPlan(code);
    const wanted = range(o.call, o.file);
    assert.deepEqual(Object.keys(plan).sort(), ["call", "location", "offset"]);
    assert.deepEqual(plan.call, wanted);
    const reply = only(
      api.markerReplyPlan(code).calls.filter((r) => JSON.stringify(r.reasonIndices) === "[13]"),
    );
    assert.deepEqual({ start: reply.start, end: reply.end }, wanted);
    for (const offset of [wanted.start, wanted.end - 1, wanted.end]) {
      const p = o.file.getLineAndCharacterOfPosition(offset);
      assert.deepEqual(plan.location(offset), { line: p.line, character: p.character });
      assert.equal(plan.offset({ lineNumber: p.line, columnNumber: p.character }), offset);
    }
  }
});

glyphTest(
  "B1: four statements reject missing visit, reorder, added statement and changed guards",
  () => {
    for (const code of [bridgeSource, transpile(bridgeSource)]) {
      const o = glyphOracle(code),
        statements = [...o.body.statements].map((n) => n.getText(o.file));
      const variants = [
        statements.slice(1),
        [statements[1], statements[0], ...statements.slice(2)],
        [statements[0], "0;", ...statements.slice(1)],
        ["visitMarker(0);", ...statements.slice(1)],
        statements.map((s, i) => (i === 1 ? s.replace('"text-stroke"', '"geometry-stroke"') : s)),
        statements.map((s, i) => (i === 2 ? s.replace("=== 1", "=== 0") : s)),
        statements.map((s, i) => (i === 3 ? s.replace("row.clipLoss", "false") : s)),
      ];
      for (const v of variants) {
        const mutant = replaceRange(code, o.body, o.file, "{\n" + v.join("\n") + "\n}");
        assert.notEqual(mutant, code);
        assert.throws(() => api.markerGlyphPlan(mutant));
      }
    }
  },
);

glyphTest(
  "B1-B2: producer names are unique, unassigned and bound through the original scope",
  () => {
    for (const code of [bridgeSource, transpile(bridgeSource)]) {
      const o = glyphOracle(code),
        loopText = o.loop.getText(o.file);
      for (const name of ["row", "composed", "assessments"]) {
        const mutant = replaceRange(
          code,
          o.loop,
          o.file,
          loopText.replace(new RegExp("\\b" + name + "\\b", "gu"), name + "2"),
        );
        assert.throws(() => api.markerGlyphPlan(mutant), name + " rename");
      }
      for (const name of ["assessments", "row", "composed", "copyOwned", "owned", "visitMarker"]) {
        const mutant = replaceRange(
          code,
          o.loop,
          o.file,
          "{ const " + name + " = null;\n" + loopText + "\n}",
        );
        assert.throws(() => api.markerGlyphPlan(mutant), name + " shadow");
      }
      for (const name of ["copyOwned", "owned", "visitMarker"]) {
        assert.throws(
          () => api.markerGlyphPlan("const " + name + " = null;\n" + code),
          name + " duplicate",
        );
        assert.throws(
          () => api.markerGlyphPlan(code + "\n" + name + " = " + name + ";"),
          name + " assignment",
        );
      }
      const initializer = only(
        all(
          o.file,
          (n) =>
            ts.isVariableDeclaration(n) &&
            n.name.getText(o.file) === "assessments" &&
            n.initializer &&
            compact(n.initializer, o.file) === "copyOwned(provenance.paints)",
        ),
      );
      assert.throws(() =>
        api.markerGlyphPlan(
          replaceRange(code, initializer.initializer, o.file, "provenance.paints"),
        ),
      );
    }
  },
);

glyphTest("B3: moved, duplicate or changed reason13 call cannot select another reply site", () => {
  const o = glyphOracle(bridgeSource);
  for (const replacement of [
    'reply("unknown", "glyph-contribution-not-verified")',
    'reply("refuse", "source-text-in-target-tiles")',
    'reply("refuse", reason)',
  ])
    assert.throws(() =>
      api.markerGlyphPlan(replaceRange(bridgeSource, o.call, o.file, replacement)),
    );
  const extra = 'if (false) return reply("refuse", "glyph-contribution-not-verified");\n';
  assert.throws(() =>
    api.markerGlyphPlan(replaceRange(bridgeSource, o.loop, o.file, extra + o.loop.getText(o.file))),
  );
  const moved = replaceRange(
    bridgeSource,
    o.loop,
    o.file,
    '{ const row = {}; const composed = false; return reply("refuse", "glyph-contribution-not-verified"); }',
  );
  assert.throws(() => api.markerGlyphPlan(moved));
});

glyphTest(
  "B5: scalar expression forbids calls, writes, construction and unrelated identifiers",
  () => {
    const file = parsed("(" + api.markerGlyphExpression + ");");
    assert.equal(file.statements.length, 1);
    const props = new Set([
      "source",
      "kind",
      "verified",
      "clipLoss",
      "occludedSameColor",
      "boundaryContact",
      "disturbedAt",
    ]);
    for (const n of all(file, () => true)) {
      assert.ok(
        !ts.isCallExpression(n) &&
          !ts.isNewExpression(n) &&
          !ts.isTaggedTemplateExpression(n) &&
          !ts.isDeleteExpression(n) &&
          !ts.isAwaitExpression(n) &&
          !ts.isYieldExpression(n) &&
          !ts.isArrowFunction(n) &&
          !ts.isFunctionExpression(n) &&
          !ts.isArrayLiteralExpression(n) &&
          !ts.isObjectLiteralExpression(n),
      );
      if (ts.isBinaryExpression(n))
        assert.ok(
          n.operatorToken.kind < ts.SyntaxKind.FirstAssignment ||
            n.operatorToken.kind > ts.SyntaxKind.LastAssignment,
        );
      if (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n))
        assert.ok(
          n.operator !== ts.SyntaxKind.PlusPlusToken &&
            n.operator !== ts.SyntaxKind.MinusMinusToken,
        );
      if (ts.isIdentifier(n)) {
        if (ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)
          assert.ok(props.has(n.text));
        else assert.ok(["row", "composed"].includes(n.text), n.text);
      }
    }
  },
);

glyphTest(
  "all 32 shape-valid masks use numeric pixel counts and null-or-integer disturbance",
  () => {
    for (const kind of ["text-fill", "text-stroke"])
      for (let mask = 0; mask < 32; mask++) assert.equal(evaluate(scopeFor(mask, kind)), mask);
  },
);

glyphTest("composed suppresses only bits 1 and 16, retaining clip/same-color/boundary bits", () => {
  for (let mask = 0; mask < 32; mask++) {
    const scope = scopeFor(mask);
    scope.composed = true;
    assert.equal(evaluate(scope), mask & 14);
  }
});

glyphTest("safe-integer zero, large counts and paint IDs obey original producer types", () => {
  for (const key of ["clipLoss", "occludedSameColor", "disturbedAt"])
    for (const value of [0, 1, 2, 9007199254740991]) {
      const scope = scopeFor(0);
      scope.row[key] = value;
      assert.equal(
        evaluate(scope),
        key === "disturbedAt" ? 16 : value === 0 ? 0 : key === "clipLoss" ? 2 : 4,
      );
    }
});

glyphTest(
  "B5-B6: each scalar type error is unknown, including missing disturbance and numeric booleans",
  () => {
    for (const key of ["clipLoss", "occludedSameColor", "disturbedAt"])
      for (const value of [
        undefined,
        -1,
        1.5,
        NaN,
        Infinity,
        -Infinity,
        9007199254740992,
        true,
        false,
        "1",
        {},
        [],
      ]) {
        const scope = scopeFor(31);
        scope.row[key] = value;
        assert.equal(evaluate(scope), -1, key + " invalid numeric shape");
      }
    for (const key of ["verified", "boundaryContact", "composed"])
      for (const value of [undefined, null, 0, 1, "false", {}, []]) {
        const scope = scopeFor(31);
        if (key === "composed") scope.composed = value;
        else scope.row[key] = value;
        assert.equal(evaluate(scope), -1, key);
      }
  },
);

glyphTest("B6: source object and text kind are mandatory and absent bindings fail closed", () => {
  for (const value of [undefined, null, false, 0, "source", []]) {
    const scope = scopeFor(31);
    scope.row.source = value;
    assert.equal(evaluate(scope), -1);
  }
  for (const kind of [undefined, null, 1, false, {}, "geometry-fill", "text", "text-fill "]) {
    const scope = scopeFor(31);
    scope.row.source.kind = kind;
    assert.equal(evaluate(scope), -1);
  }
  for (const row of [undefined, null, false, 0, "row"])
    assert.equal(evaluate({ row, composed: false }), -1);
  for (const scope of [{}, { row: scopeFor(1).row }, { composed: false }]) {
    try {
      assert.equal(evaluate(scope), -1);
    } catch (error) {
      assert.equal(error.name, "ReferenceError");
    }
  }
});

const origin = "http://127.0.0.1:32201";
const parserId = "public-parser",
  observedId = "public-observed",
  bridgeId = "public-bridge";
const served = { [parserId]: source, [observedId]: observedSource, [bridgeId]: bridgeSource };
const bo = bridgeOracle(bridgeSource),
  ao = observedOracle(observedSource);
class FakeSession extends EventEmitter {
  calls = [];
  breakpoints = new Map();
  detaches = 0;
  reason = 13;
  glyphResponse = { result: { value: 31 } };
  async send(method, params = {}) {
    this.calls.push({ method, params });
    if (this.fault === method) throw Error("PUBLIC_PROTOCOL_SECRET");
    if (method === "Debugger.getScriptSource") return { scriptSource: served[params.scriptId] };
    if (method === "Debugger.getPossibleBreakpoints") return { locations: [params.start] };
    if (method === "Debugger.setBreakpoint") {
      const id = "bp-" + this.breakpoints.size;
      this.breakpoints.set(id, params.location);
      return { breakpointId: id, actualLocation: params.location };
    }
    if (method === "Debugger.evaluateOnCallFrame") {
      if (params.callFrameId === "INSPECT_FRAME") {
        if (this.glyphHook) return this.glyphHook();
        return this.glyphResponse;
      }
      return { result: { value: params.callFrameId === "REPLY_FRAME" ? this.reason : 0 } };
    }
    return {};
  }
  async detach() {
    this.detaches++;
    if (this.detachHook) await this.detachHook();
  }
}
function location(scriptId, offset) {
  const p = parsed(served[scriptId]).getLineAndCharacterOfPosition(offset);
  return { scriptId, lineNumber: p.line, columnNumber: p.character };
}
function frame(scriptId, offset, id) {
  return { callFrameId: id, location: location(scriptId, offset) };
}
async function attach(options = {}) {
  const session = new FakeSession();
  const page = { url: () => origin + "/", context: () => ({ newCDPSession: async () => session }) };
  const diagnostic = await api.attachParserDiagnostic(page, {
    source,
    observedSource,
    bridgeSource,
    rectClipSource,
    pdfStructureSource,
    markerDetails: true,
    markerCauseDetails: true,
    markerGlyphDetails: true,
    ...options,
  });
  for (const [scriptId, name] of [
    [parserId, "neis-parser.ts"],
    [observedId, "observed-read.ts"],
    [bridgeId, "two-pass-pixel-bridge.ts"],
  ])
    session.emit("Debugger.scriptParsed", {
      scriptId,
      url: origin + "/lib/trace/record-extract/" + name,
    });
  return { session, diagnostic };
}
async function start(options = {}) {
  const h = await attach(options);
  try {
    await h.diagnostic.start({
      expectedCompiled: source,
      expectedObserved: observedSource,
      expectedBridge: bridgeSource,
    });
    return h;
  } catch (e) {
    await h.diagnostic.stop();
    throw e;
  }
}
async function using(options, fn) {
  const h = await start(options);
  try {
    return await fn(h);
  } finally {
    await h.diagnostic.stop();
  }
}
function breakpoint(h, scriptId, offset) {
  const loc = location(scriptId, offset);
  return only(
    [...h.session.breakpoints].filter(([, p]) => JSON.stringify(p) === JSON.stringify(loc)),
  )[0];
}
function replyEvent(h, site = 8) {
  return {
    hitBreakpoints: [breakpoint(h, bridgeId, bo.entry.start)],
    callFrames: [
      frame(bridgeId, bo.entry.start, "REPLY_FRAME"),
      frame(bridgeId, bo.calls[site].start, "INSPECT_FRAME"),
      frame(observedId, ao.caller.start, "READER_FRAME"),
    ],
  };
}
function gateEvent(h) {
  // Derive the failed inspection continue from source, not candidate plan output.
  const n = only(
    all(
      ao.file,
      (n) =>
        ts.isContinueStatement(n) &&
        ts.isIfStatement(n.parent) &&
        compact(n.parent.expression, ao.file).startsWith('inspection.status!=="verified"'),
    ),
  );
  const start = n.getStart(ao.file);
  return {
    hitBreakpoints: [breakpoint(h, observedId, start)],
    callFrames: [frame(observedId, start, "GATE_FRAME")],
  };
}
async function emit(h, event) {
  h.session.emit("Debugger.paused", event);
  await tick();
}
async function pair(h, reason = 13, mask = 31) {
  h.session.reason = reason;
  h.session.glyphResponse = { result: { value: mask } };
  await emit(
    h,
    replyEvent(
      h,
      SITE_REASONS.findIndex((r) => r.includes(reason)),
    ),
  );
  await emit(h, gateEvent(h));
}
function glyphEvals(h) {
  return h.session.calls.filter(
    (c) => c.method === "Debugger.evaluateOnCallFrame" && c.params.callFrameId === "INSPECT_FRAME",
  );
}
function sum(values) {
  return values.reduce((a, b) => a + b, 0);
}
function consistent(report) {
  assert.equal(report.markerGlyphs.masks.length, 32);
  assert.equal(report.markerGlyphs.masks[0], 0);
  assert.ok(report.markerGlyphs.masks.every((v) => Number.isSafeInteger(v) && v >= 0));
  assert.equal(sum(report.markerGlyphs.masks), report.markerCauses.inspect[13]);
}
function noCount(report) {
  assert.equal(report.valid, false);
  assert.equal(report.markerCauses.inspect[13], 0);
  assert.ok(report.errors.length > 0);
  if (report.markerGlyphs) {
    assert.deepEqual(report.markerGlyphs, { masks: zeros(32) });
    consistent(report);
  }
  assert.equal(JSON.stringify(report).includes("PUBLIC_PROTOCOL_SECRET"), false);
}

glyphTest(
  "B3-B4: every positive mask evaluates exactly frame1 and increments both counters once",
  async () => {
    await using({}, async (h) => {
      for (let mask = 1; mask < 32; mask++) await pair(h, 13, mask);
      await h.diagnostic.stop();
      const r = h.diagnostic.report();
      assert.equal(r.valid, true);
      assert.deepEqual(r.markerGlyphs, { masks: [0, ...Array(31).fill(1)] });
      consistent(r);
      assert.equal(glyphEvals(h).length, 31);
      for (const e of glyphEvals(h))
        assert.deepEqual(e.params, {
          callFrameId: "INSPECT_FRAME",
          expression: api.markerGlyphExpression,
          returnByValue: true,
          throwOnSideEffect: true,
          silent: true,
        });
      assert.equal(
        h.session.calls.filter((c) => c.method === "Debugger.evaluateOnCallFrame").length,
        62,
      );
      assert.equal(h.session.breakpoints.size, 18, "no added glyph breakpoint");
    });
  },
);

glyphTest("other fourteen reply reasons never evaluate row or composed", async () => {
  await using({}, async (h) => {
    for (let reason = 0; reason < REASONS.length; reason++)
      if (reason !== 13) await pair(h, reason);
    await h.diagnostic.stop();
    const r = h.diagnostic.report();
    assert.equal(r.valid, true);
    assert.equal(glyphEvals(h).length, 0);
    assert.deepEqual(r.markerGlyphs, { masks: zeros(32) });
    assert.deepEqual(
      r.markerCauses.inspect,
      REASONS.map((_, i) => (i === 13 ? 0 : 1)),
    );
    consistent(r);
  });
});

glyphTest(
  "B3: wrong reason site, missing frame, wrong script and exclusive ends cannot read glyphs",
  async () => {
    const changes = [
      (e) => {
        e.callFrames.length = 2;
      },
      (e) => {
        e.callFrames[1] = frame(bridgeId, bo.calls[7].start, "INSPECT_FRAME");
      },
      (e) => {
        e.callFrames[1] = frame(bridgeId, bo.calls[8].end, "INSPECT_FRAME");
      },
      (e) => {
        e.callFrames[1] = frame(observedId, ao.caller.start, "INSPECT_FRAME");
      },
      (e) => {
        e.callFrames[2] = frame(observedId, ao.caller.end, "READER_FRAME");
      },
      (e) => {
        e.callFrames[0] = frame(bridgeId, bo.getter.start, "REPLY_FRAME");
      },
    ];
    for (const change of changes)
      await using({}, async (h) => {
        const e = replyEvent(h);
        change(e);
        await emit(h, e);
        await h.diagnostic.stop();
        noCount(h.diagnostic.report());
        assert.equal(glyphEvals(h).length, 0);
      });
    await using({}, async (h) => {
      h.session.reason = 12;
      await emit(h, replyEvent(h));
      await h.diagnostic.stop();
      noCount(h.diagnostic.report());
      assert.equal(glyphEvals(h).length, 0);
    });
  },
);

glyphTest("B4: invalid second values never increment reply13 or histogram", async () => {
  for (const value of [-1, 0, 32, 999, 1.5, NaN, Infinity, undefined, null, true, "1", [1], {}])
    await using({}, async (h) => {
      h.session.glyphResponse = { result: { value } };
      await emit(h, replyEvent(h));
      await h.diagnostic.stop();
      noCount(h.diagnostic.report());
      assert.equal(glyphEvals(h).length, 1);
      assert.ok(h.session.calls.some((c) => c.method === "Debugger.resume"));
    });
});

glyphTest(
  "B4: unavailable block scope and side-effect exceptions stay private and atomic",
  async () => {
    await using({}, async (h) => {
      // Fake exception is protocol behavior only; it does not prove V8 getter rejection.
      h.session.glyphResponse = {
        result: { value: 31 },
        exceptionDetails: {
          text: "PUBLIC_PROTOCOL_SECRET",
          exception: { description: "PUBLIC_PROTOCOL_SECRET" },
        },
      };
      await emit(h, replyEvent(h));
      await h.diagnostic.stop();
      noCount(h.diagnostic.report());
      assert.ok(h.session.calls.some((c) => c.method === "Debugger.resume"));
    });
    await using({}, async (h) => {
      h.session.glyphHook = () => {
        throw Error("PUBLIC_PROTOCOL_SECRET");
      };
      await emit(h, replyEvent(h));
      await h.diagnostic.stop();
      noCount(h.diagnostic.report());
    });
  },
);

glyphTest(
  "B4: pending glyph evaluation uses the existing two-second timeout without partial count",
  async () => {
    await using({}, async (h) => {
      h.session.glyphHook = () => new Promise(() => {});
      await emit(h, replyEvent(h));
      await h.diagnostic.stop();
      noCount(h.diagnostic.report());
      assert.equal(h.session.detaches, 1);
      assert.ok(h.session.calls.some((c) => c.method === "Debugger.resume"));
    });
  },
);

glyphTest(
  "B7: glyph disabled preserves cause baseline shape, counts and installed breakpoints",
  async () => {
    for (const options of [{ markerGlyphDetails: false }, { markerGlyphDetails: undefined }])
      await using(options, async (h) => {
        await pair(h, 13);
        await h.diagnostic.stop();
        const r = h.diagnostic.report();
        const counts = zeros(13);
        counts[ao.inspectionOrdinal] = 1;
        const inspect = zeros(15);
        inspect[13] = 1;
        assert.deepEqual(r, {
          compiledSha256: sha(source),
          observedCompiledSha256: sha(observedSource),
          ready: true,
          valid: true,
          stopped: true,
          events: 2,
          errors: [],
          sites: [],
          snapshots: [],
          conditions: [],
          anchorSites: [],
          markers: { counts, filteredOutOfScope: 0 },
          bridgeCompiledSha256: sha(bridgeSource),
          markerCauses: { sourceText: zeros(4), inspect },
        });
        assert.equal("markerGlyphs" in r, false);
        assert.equal(glyphEvals(h).length, 0);
        assert.equal(h.session.breakpoints.size, 18);
      });
  },
);

glyphTest("glyph option is boolean and requires cause option before a CDP session", async () => {
  for (const options of [
    { markerGlyphDetails: true, markerCauseDetails: false },
    { markerGlyphDetails: true, markerDetails: false },
    ...[null, 0, 1, "true", {}].map((markerGlyphDetails) => ({ markerGlyphDetails })),
  ]) {
    let created = 0;
    const page = {
      context: () => ({
        newCDPSession: async () => {
          created++;
          return new FakeSession();
        },
      }),
    };
    await assert.rejects(
      api.attachParserDiagnostic(page, {
        source,
        observedSource,
        bridgeSource,
        rectClipSource,
        pdfStructureSource,
        markerDetails: true,
        markerCauseDetails: true,
        ...options,
      }),
    );
    assert.equal(created, 0);
  }
});

glyphTest(
  "B7: 65 glyph observations use fixed counters, not legacy condition or snapshot caps",
  async () => {
    await using({}, async (h) => {
      for (let i = 0; i < 65; i++) await pair(h, 13, 2);
      await h.diagnostic.stop();
      const r = h.diagnostic.report();
      assert.equal(r.valid, true);
      assert.equal(r.markerGlyphs.masks[2], 65);
      assert.deepEqual(r.conditions, []);
      assert.deepEqual(r.snapshots, []);
      consistent(r);
      r.markerGlyphs.masks[2] = 999;
      assert.equal(h.diagnostic.report().markerGlyphs.masks[2], 65, "report is a copy");
    });
  },
);

glyphTest(
  "event-limit invalidates and detaches without accepting another glyph observation",
  async () => {
    await using({ maxEvents: 2 }, async (h) => {
      await pair(h);
      await emit(h, replyEvent(h));
      await h.diagnostic.stop();
      const r = h.diagnostic.report();
      assert.equal(r.valid, false);
      assert.ok(r.errors.includes("EVENT_LIMIT"));
      assert.equal(r.markerCauses.inspect[13], 1);
      if (r.markerGlyphs) {
        consistent(r);
        assert.equal(r.markerGlyphs.masks[31], 1);
      }
      assert.equal(glyphEvals(h).length, 1);
      assert.equal(h.session.detaches, 1);
    });
  },
);

glyphTest(
  "resume failure disables and detaches with an invalid, never authoritative mask report",
  async () => {
    await using({}, async (h) => {
      h.session.fault = "Debugger.resume";
      await emit(h, replyEvent(h));
      await h.diagnostic.stop();
      const r = h.diagnostic.report();
      assert.equal(r.valid, false);
      assert.ok(r.errors.includes("RESUME_FAILED"));
      if (r.markerGlyphs) consistent(r);
      assert.equal(h.session.detaches, 1);
      assert.equal(JSON.stringify(r).includes("PUBLIC_PROTOCOL_SECRET"), false);
    });
  },
);

glyphTest(
  "B7: stop drains accepted glyph work and detached late events cannot mutate the report",
  async () => {
    await using({}, async (h) => {
      let release, entered;
      const ready = new Promise((resolve) => {
        entered = resolve;
      });
      h.session.glyphHook = () => {
        entered();
        return new Promise((resolve) => {
          release = resolve;
        });
      };
      h.session.emit("Debugger.paused", replyEvent(h));
      h.session.emit("Debugger.paused", gateEvent(h));
      await ready;
      let ended = false;
      const stopping = h.diagnostic.stop().then(() => {
        ended = true;
      });
      await tick();
      assert.equal(ended, false);
      release({ result: { value: 17 } });
      await stopping;
      const before = h.diagnostic.report();
      assert.equal(before.valid, true);
      assert.equal(before.markerGlyphs.masks[17], 1);
      consistent(before);
      await emit(h, replyEvent(h));
      assert.deepEqual(h.diagnostic.report(), before);
    });
  },
);

glyphTest(
  "B7: pause during detach is drained through a delayed second evaluation before stop resolves",
  async () => {
    await using({}, async (h) => {
      let release, entered;
      const ready = new Promise((resolve) => {
        entered = resolve;
      });
      h.session.glyphHook = () => {
        entered();
        return new Promise((resolve) => {
          release = resolve;
        });
      };
      h.session.detachHook = async () => {
        h.session.emit("Debugger.paused", replyEvent(h));
        h.session.emit("Debugger.paused", gateEvent(h));
        await ready;
      };
      let ended = false;
      const stopping = h.diagnostic.stop().then(() => {
        ended = true;
      });
      await ready;
      await tick();
      assert.equal(ended, false);
      release({ result: { value: 6 } });
      await stopping;
      const before = h.diagnostic.report();
      // Gate work may be ignored after detach. Validity may be false, but no
      // final report may change after stop; any retained histogram stays paired.
      if (before.markerGlyphs) consistent(before);
      assert.equal(before.markerCauses.inspect[13], 1);
      await emit(h, replyEvent(h));
      assert.deepEqual(h.diagnostic.report(), before);
    });
  },
);

glyphTest("B1: literal-internal whitespace is significant in TS and served JS", () => {
  const altered = [
    bridgeSource.replace(
      'row.source.kind !== "text-fill" && row.source.kind !== "text-stroke"',
      'row.source.kind !== "text- fill" && row.source.kind !== "text-stroke"',
    ),
    bridgeSource.replace(
      '(row.source.kind === "text-fill" && composedFlags?.[row.paintId] === 1)',
      '(row.source.kind === "text- fill" && composedFlags?.[row.paintId] === 1)',
    ),
  ];
  for (const raw of altered) {
    assert.notEqual(raw, bridgeSource, "PUBLIC_MUTATION_ANCHOR");
    const js = ts.transpileModule(raw, {
      compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
    }).outputText;
    for (const text of [raw, js])
      assert.throws(() => api.markerGlyphPlan(text), /PARSER_DIAGNOSTIC_PREMISE/);
  }
});

glyphTest(
  "B1: redundant expression parentheses removed by Vite retain the exact guard tree",
  () => {
    const guard =
      "(!row.verified && !composed) ||\n                  row.clipLoss ||\n                  row.occludedSameColor ||\n                  row.boundaryContact ||\n                  (row.disturbedAt !== null && !composed)";
    const without =
      "!row.verified && !composed || row.clipLoss || row.occludedSameColor || row.boundaryContact || row.disturbedAt !== null && !composed";
    const composed =
      '(row.source.kind === "text-fill" && composedFlags?.[row.paintId] === 1) ||\n                  (row.source.kind === "text-fill" &&\n                    row.disturbedAt !== null &&\n                    singleFillProofs?.has(row.paintId) === true &&\n                    singleFillProofs.get(row.paintId) === row.disturbedAt) ||\n                  ((!row.verified || row.disturbedAt !== null) &&\n                    glyphGroupFlags?.[row.source.paintId] === 1)';
    const cWithout =
      'row.source.kind === "text-fill" && composedFlags?.[row.paintId] === 1 || row.source.kind === "text-fill" && row.disturbedAt !== null && singleFillProofs?.has(row.paintId) === true && singleFillProofs.get(row.paintId) === row.disturbedAt || (!row.verified || row.disturbedAt !== null) && glyphGroupFlags?.[row.source.paintId] === 1';
    assert.equal(bridgeSource.split(guard).length, 2);
    assert.equal(bridgeSource.split(composed).length, 2);
    const changed = bridgeSource.replace(guard, without).replace(composed, cWithout);
    const got = api.markerGlyphPlan(changed);
    const expected = bridgeOracle(changed).calls[8];
    assert.deepEqual(got.call, { start: expected.start, end: expected.end });
    const regrouped = changed.replace(
      without,
      "!row.verified && (!composed || row.clipLoss) || row.occludedSameColor || row.boundaryContact || row.disturbedAt !== null && !composed",
    );
    assert.throws(() => api.markerGlyphPlan(regrouped), /PARSER_DIAGNOSTIC_PREMISE/);
    // Final review: composed grouping and optional access must remain semantic.
    for (const replacement of [
      'row.source.kind === "text-fill" && (composedFlags?.[row.paintId] === 1 || !row.verified || row.disturbedAt !== null) && glyphGroupFlags?.[row.source.paintId] === 1',
      cWithout.replaceAll("?.[", "["),
    ]) {
      const altered = changed.replace(cWithout, replacement);
      assert.notEqual(altered, changed, "PUBLIC_MUTATION_ANCHOR");
      const js = ts.transpileModule(altered, {
        compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
      }).outputText;
      for (const text of [altered, js])
        assert.throws(() => api.markerGlyphPlan(text), /PARSER_DIAGNOSTIC_PREMISE/);
    }
  },
);
