// Public relation pretests only. Missing relation exports are API_ABSENT, not product RED.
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
    typeof api.markerGlyphRelationExpression,
    "string",
    "API_ABSENT: markerGlyphRelationExpression",
  );
  assert.equal(
    typeof api.markerGlyphRelationPlan,
    "function",
    "API_ABSENT: markerGlyphRelationPlan",
  );
  assert.equal(
    typeof api.decodeMarkerGlyphRelation,
    "function",
    "API_ABSENT: decodeMarkerGlyphRelation",
  );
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

const sparseSource = await read("sparse-pixel-provenance.ts");
const SPARSE_SHA = "7779dc9cca25d76f059940277f79aa915c2753d31390d10cb17aa8cd72be1025";
const relationTest = (name, fn) =>
  test(name, { timeout: 30000 }, async () => {
    needApi();
    await fn();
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
  glyphResponse = { result: { value: 17 } };
  relationResponse = { result: { value: 0 } };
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
      if (params.expression === api.markerGlyphRelationExpression) {
        if (this.relationHook) return this.relationHook();
        return this.relationResponse;
      }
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
    markerGlyphRelations: true,
    sparseSource,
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
async function pair(h, reason = 13, mask = 17) {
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

// Manual contract arithmetic. Never call candidate decode to compute expectations.
const encode = ({ own, pair, dc, adj, g, c }) =>
  ((((own * 2 + pair) * 7 + dc) * 2 + adj) * 2 + g) * 3 + c;
const evaluate = (scope) => vm.runInNewContext(api.markerGlyphRelationExpression, scope);
function fixture({ own = 0, pair = 0, dc = 1, adj = 0, g = 0, c = 0, i = 1 } = {}) {
  const makeRow = (id, kind, operatorOrder = 100 + id, glyphOrdinal = null) => ({
    paintId: id,
    source: { paintId: id, kind, operatorOrder, glyphOrdinal, callOrdinal: id },
    verified: true,
    clipLoss: 0,
    occludedSameColor: 0,
    disturbedAt: null,
    boundaryContact: false,
  });
  const assessments = Array.from({ length: 6 }, (_, id) => makeRow(id, "geometry-fill"));
  const row = makeRow(i, own ? "text-stroke" : "text-fill", 10, 2);
  row.verified = false;
  row.disturbedAt = adj ? i + 1 : 4;
  assessments[i] = row;
  if (pair)
    assessments[own ? i - 1 : i + 1] = makeRow(
      own ? i - 1 : i + 1,
      own ? "text-fill" : "text-stroke",
      10,
      2,
    );
  const kinds = [
    "text-fill",
    "text-stroke",
    "text-fill",
    "text-stroke",
    "geometry-fill",
    "geometry-stroke",
    "image",
  ];
  const d = row.disturbedAt;
  assessments[d] = makeRow(d, kinds[dc], dc < 4 ? 10 : 20, dc < 2 ? 2 : dc < 4 ? 3 : null);
  for (const value of assessments) {
    Object.freeze(value.source);
    Object.freeze(value);
  }
  Object.freeze(assessments);
  const composedFlags = c ? new Uint8Array(6) : undefined;
  if (c === 2) composedFlags[i] = 1;
  return {
    scope: {
      row,
      composed: false,
      assessments,
      glyphGroupFlags: g ? new Uint8Array(6) : undefined,
      composedFlags,
    },
    expected: { own, pair: !own && adj ? +(dc === 1) : pair, dc, adj, g, c },
  };
}
function mutable(input = fixture().scope) {
  const assessments = input.assessments.map((r) => ({ ...r, source: { ...r.source } }));
  return { ...input, assessments, row: assessments[input.row.paintId] };
}
const compactExpression = (node, file) => node.getText(file).replace(/\s+/gu, "");

relationTest("plan rejects non-null assignment targets that rebind either flag", () => {
  for (const name of ["composedFlags", "glyphGroupFlags"])
    assert.throws(
      () =>
        api.markerGlyphRelationPlan(bridgeSource + `\n${name}! = new Uint8Array(1);`, sparseSource),
      /PARSER_DIAGNOSTIC_PREMISE/,
    );
});
function altered(code, from, to) {
  assert.equal(code.split(from).length, 2, "UNIQUE_PUBLIC_MUTATION");
  return code.replace(from, to);
}

relationTest("decode follows the independent manual 336-class formula bijectively", () => {
  const seen = new Set();
  for (let own = 0; own < 2; own++)
    for (let pair = 0; pair < 2; pair++)
      for (let dc = 0; dc < 7; dc++)
        for (let adj = 0; adj < 2; adj++)
          for (let g = 0; g < 2; g++)
            for (let c = 0; c < 3; c++) {
              const expected = { own, pair, dc, adj, g, c },
                value = encode(expected);
              assert.deepEqual(api.decodeMarkerGlyphRelation(value), expected);
              seen.add(value);
            }
  assert.deepEqual(
    [...seen].sort((a, b) => a - b),
    Array.from({ length: 336 }, (_, i) => i),
  );
  for (const bad of [
    -1,
    336,
    1.5,
    NaN,
    Infinity,
    -Infinity,
    undefined,
    null,
    false,
    "17",
    {},
    [17],
  ])
    assert.throws(() => api.decodeMarkerGlyphRelation(bad));
});

relationTest(
  "expression classifies all seven disturber kinds and both own kinds without a PDF mode claim",
  () => {
    for (let own = 0; own < 2; own++)
      for (let pair = 0; pair < 2; pair++)
        for (let dc = 0; dc < 7; dc++)
          for (let adj = 0; adj < 2; adj++)
            for (let g = 0; g < 2; g++)
              for (let c = 0; c < (own ? 3 : 2); c++) {
                const { scope, expected } = fixture({ own, pair, dc, adj, g, c });
                assert.equal(evaluate(scope), encode(expected), JSON.stringify(expected));
              }
  },
);

relationTest(
  "pair requires both exact source keys, reverse kind and adjacency; page start is bounded",
  () => {
    const first = fixture({ i: 0, own: 0, pair: 1, dc: 6 });
    assert.equal(evaluate(first.scope), encode(first.expected));
    const strokeStart = fixture({ i: 0, own: 1, pair: 0, dc: 6 });
    assert.equal(evaluate(strokeStart.scope), encode(strokeStart.expected));
    for (const own of [0, 1])
      for (const key of ["operatorOrder", "glyphOrdinal"]) {
        const base = fixture({ own, pair: 1, dc: 6 });
        const scope = mutable(base.scope),
          neighbor = scope.assessments[own ? 0 : 2];
        neighbor.source[key]++;
        assert.equal(evaluate(scope), encode({ ...base.expected, pair: 0 }));
      }
    const last = mutable();
    last.row = last.assessments.at(-1);
    Object.assign(last.row, { verified: false, disturbedAt: 6 });
    last.row.source.kind = "text-fill";
    last.row.source.glyphOrdinal = 0;
    assert.equal(evaluate(last), -1, "last paint has no valid subsequent disturber");
  },
);

relationTest("mask17 precondition rejects other masks and inconsistent flags", () => {
  for (const [key, value] of [
    ["verified", true],
    ["clipLoss", 1],
    ["occludedSameColor", 1],
    ["boundaryContact", true],
    ["disturbedAt", null],
  ]) {
    const scope = mutable();
    scope.row[key] = value;
    assert.equal(evaluate(scope), -1, key);
  }
  const composed = mutable();
  composed.composed = true;
  assert.equal(evaluate(composed), -1);
  const group = mutable();
  group.glyphGroupFlags = new Uint8Array(6);
  group.glyphGroupFlags[1] = 1;
  assert.equal(evaluate(group), -1);
  assert.equal(evaluate(fixture({ own: 0, c: 2 }).scope), -1);
  const stroke = fixture({ own: 1, c: 2 });
  assert.equal(
    evaluate(stroke.scope),
    encode(stroke.expected),
    "stroke composed flag is observed, not consumed",
  );
});

relationTest("index identity and strictly subsequent disturbance are mandatory", () => {
  const mutations = [
    (s) => {
      s.row = { ...s.row };
    },
    (s) => {
      s.row.source.paintId = 0;
    },
    (s) => {
      s.row.paintId = 0;
    },
    (s) => {
      s.row.disturbedAt = 1;
    },
    (s) => {
      s.row.disturbedAt = 0;
    },
    (s) => {
      s.row.disturbedAt = 6;
    },
    (s) => {
      s.assessments[4].paintId = 3;
    },
    (s) => {
      s.assessments[4].source.paintId = 3;
    },
    (s) => {
      s.assessments[2].paintId = 5;
    },
    (s) => {
      s.assessments[2].source.paintId = 5;
    },
  ];
  for (const change of mutations) {
    const scope = mutable();
    change(scope);
    assert.equal(evaluate(scope), -1);
  }
  for (const key of ["paintId", "disturbedAt"])
    for (const value of [-1, 0.5, NaN, Infinity, undefined, "1", true, 9007199254740992]) {
      const scope = mutable();
      scope.row[key] = value;
      assert.equal(evaluate(scope), -1);
    }
});

relationTest(
  "row, neighbor and disturber shapes fail closed rather than becoming an other class",
  () => {
    for (const index of [0, 1, 2, 4]) {
      // Use a stroke row for the previous-neighbor checks, fill for the next.
      const base = fixture({ own: index === 0 ? 1 : 0 });
      for (const value of [null, undefined, false, "paint"])
        for (const key of ["row", "source"]) {
          const scope = mutable(base.scope);
          if (key === "row") scope.assessments[index] = value;
          else scope.assessments[index].source = value;
          assert.equal(evaluate(scope), -1);
        }
    }
    for (const index of [1, 2, 4]) {
      const scope = mutable();
      scope.assessments[index].source.kind = "PUBLIC_UNKNOWN_KIND";
      assert.equal(evaluate(scope), -1);
    }
    for (const key of ["operatorOrder", "glyphOrdinal"])
      for (const value of [-1, 0.5, NaN, Infinity, null, undefined, "2", 9007199254740992]) {
        const scope = mutable();
        scope.assessments[4].source[key] = value;
        assert.equal(evaluate(scope), -1);
      }
    const nontext = mutable(fixture({ dc: 4 }).scope);
    nontext.assessments[4].source.glyphOrdinal = undefined;
    assert.equal(evaluate(nontext), -1, "pinned nontext glyphOrdinal is null");
  },
);

relationTest(
  "flag absence differs from zero; malformed or out-of-range flag access is unknown",
  () => {
    for (const field of ["composedFlags", "glyphGroupFlags"])
      for (const value of [
        null,
        false,
        0,
        "0",
        new Uint8Array(0),
        new Uint8Array([0]),
        new Uint8Array([0, 2]),
      ]) {
        const scope = mutable();
        scope[field] = value;
        assert.equal(evaluate(scope), -1, field);
      }
    for (const field of ["row", "composed", "assessments"]) {
      const scope = mutable();
      delete scope[field];
      try {
        assert.equal(evaluate(scope), -1);
      } catch (e) {
        assert.equal(e.name, "ReferenceError");
      }
    }
  },
);

relationTest(
  "expression AST is scalar, call-free, getter-surface-limited and uses only retained names",
  () => {
    const file = parsed("(" + api.markerGlyphRelationExpression + ");");
    assert.equal(file.statements.length, 1);
    const variables = new Set([
      "row",
      "composed",
      "assessments",
      "composedFlags",
      "glyphGroupFlags",
    ]);
    const properties = new Set([
      "source",
      "kind",
      "paintId",
      "operatorOrder",
      "glyphOrdinal",
      "verified",
      "clipLoss",
      "occludedSameColor",
      "boundaryContact",
      "disturbedAt",
      "length",
    ]);
    for (const n of all(file, () => true)) {
      assert.ok(
        !ts.isCallExpression(n) &&
          !ts.isNewExpression(n) &&
          !ts.isTaggedTemplateExpression(n) &&
          !ts.isDeleteExpression(n) &&
          !ts.isArrayLiteralExpression(n) &&
          !ts.isObjectLiteralExpression(n) &&
          !ts.isArrowFunction(n) &&
          !ts.isFunctionExpression(n) &&
          !ts.isSpreadElement(n) &&
          !ts.isSpreadAssignment(n),
      );
      if (ts.isBinaryExpression(n)) {
        assert.ok(
          n.operatorToken.kind < ts.SyntaxKind.FirstAssignment ||
            n.operatorToken.kind > ts.SyntaxKind.LastAssignment,
        );
        assert.ok(
          ![
            ts.SyntaxKind.InKeyword,
            ts.SyntaxKind.InstanceOfKeyword,
            ts.SyntaxKind.CommaToken,
          ].includes(n.operatorToken.kind),
        );
      }
      if (ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n))
        assert.ok(
          ![ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(n.operator),
        );
      if (ts.isIdentifier(n)) {
        if (ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)
          assert.ok(properties.has(n.text), n.text);
        else assert.ok(variables.has(n.text), n.text);
      }
      if (ts.isPropertyAccessExpression(n) && n.name.text === "length")
        assert.equal(compactExpression(n.expression, file), "assessments");
      if (ts.isElementAccessExpression(n)) {
        assert.ok(
          ["assessments", "composedFlags", "glyphGroupFlags"].includes(
            compactExpression(n.expression, file),
          ),
        );
        assert.ok(
          [
            "row.paintId",
            "row.source.paintId",
            "row.disturbedAt",
            "row.paintId+1",
            "row.paintId-1",
          ].includes(compactExpression(n.argumentExpression, file)),
        );
      }
    }
  },
);

relationTest(
  "plan accepts pinned TS and served-style JS while requiring the sparse producer pin",
  () => {
    assert.equal(sha(sparseSource), SPARSE_SHA);
    assert.doesNotThrow(() => api.markerGlyphRelationPlan(bridgeSource, sparseSource));
    assert.doesNotThrow(() => api.markerGlyphRelationPlan(transpile(bridgeSource), sparseSource));
    for (const value of [undefined, null, "", sparseSource + "\n// PUBLIC_HASH_DRIFT\n"])
      assert.throws(
        () => api.markerGlyphRelationPlan(bridgeSource, value),
        /PARSER_DIAGNOSTIC_PREMISE/,
      );
  },
);

relationTest(
  "plan rejects flag declaration changes, shadowing and extra assignments in TS and compiled JS",
  () => {
    const o = bridgeOracle(bridgeSource),
      method = only(
        all(o.file, (n) => ts.isMethodDeclaration(n) && n.name.getText(o.file) === "inspectMarker"),
      );
    for (const name of ["composedFlags", "glyphGroupFlags"]) {
      const declaration = only(
        all(o.file, (n) => ts.isVariableDeclaration(n) && n.name.getText(o.file) === name),
      );
      const declStatement = declaration.parent.parent;
      const original = declStatement.getText(o.file);
      const variants = [
        altered(
          bridgeSource,
          original,
          original.replace(/^let\b/, "const").replace(/;$/, " = undefined;"),
        ),
        altered(bridgeSource, original, original.replace(/;$/, " = undefined;")),
        bridgeSource + "\nlet " + name + ";",
        bridgeSource + "\n" + name + " = new Uint8Array(1);",
        bridgeSource.slice(0, method.body.getStart(o.file) + 1) +
          "\nlet " +
          name +
          ";\n" +
          bridgeSource.slice(method.body.getStart(o.file) + 1),
        altered(
          bridgeSource,
          name + " = new Uint8Array(paints.length);",
          name + " = new Uint8Array(1);",
        ),
      ];
      for (const raw of variants)
        for (const text of [raw, transpile(raw)])
          assert.throws(
            () => api.markerGlyphRelationPlan(text, sparseSource),
            /PARSER_DIAGNOSTIC_PREMISE/,
          );
    }
  },
);

relationTest("plan rejects unknown Source kinds and changed nontext ordinal representation", () => {
  const file = parsed(bridgeSource);
  const type = only(all(file, (n) => ts.isTypeAliasDeclaration(n) && n.name.text === "Source"));
  const original = type.getText(file);
  for (const changed of [
    original.replace('"image"', '"PUBLIC_KIND"'),
    original.replace("number | null", "number | undefined"),
  ]) {
    assert.notEqual(changed, original);
    assert.throws(
      () => api.markerGlyphRelationPlan(altered(bridgeSource, original, changed), sparseSource),
      /PARSER_DIAGNOSTIC_PREMISE/,
    );
  }
});

relationTest(
  "sparse first-disturbance assignment, unique producer and text-prior guard are pinned",
  () => {
    const original = "assessments[prior].disturbedAt ??= row.paintId;";
    for (const changed of [
      altered(sparseSource, original, "assessments[prior].disturbedAt = row.paintId;"),
      altered(sparseSource, original, original + "\n" + original),
      altered(
        sparseSource,
        "if ((different || isOverwrite) && text(assessments[prior].source.kind))",
        "if (different || isOverwrite)",
      ),
      altered(
        sparseSource,
        "assessments[prior].verified = false;",
        "assessments[prior].verified = true;",
      ),
    ])
      assert.throws(
        () => api.markerGlyphRelationPlan(bridgeSource, changed),
        /PARSER_DIAGNOSTIC_PREMISE/,
      );
    // Hash rejection alone does not establish which AST clause rejected a sparse
    // mutant. Producer AST inspection remains an independent implementation review.
  },
);

const relationEvals = (h) =>
  h.session.calls.filter(
    (c) =>
      c.method === "Debugger.evaluateOnCallFrame" &&
      c.params.expression === api.markerGlyphRelationExpression,
  );
const allEvals = (h) => h.session.calls.filter((c) => c.method === "Debugger.evaluateOnCallFrame");
const total = (array) => array.reduce((a, b) => a + b, 0);
function balanced(r) {
  assert.equal(r.markerGlyphRelations.classes.length, 336);
  assert.ok(
    r.markerGlyphRelations.classes.every((value) => Number.isSafeInteger(value) && value >= 0),
  );
  assert.equal(total(r.markerGlyphRelations.classes), r.markerGlyphs.masks[17]);
  assert.equal(total(r.markerGlyphs.masks), r.markerCauses.inspect[13]);
}
function relationFailed(r, prior = 0) {
  assert.equal(r.valid, false);
  assert.deepEqual(r.errors, ["MARKER_GLYPH_RELATION_SHAPE_UNKNOWN"]);
  assert.equal(r.markerCauses.inspect[13], prior);
  assert.equal(r.markerGlyphs.masks[17], prior);
  if (r.markerGlyphRelations) {
    assert.equal(total(r.markerGlyphRelations.classes), prior);
    balanced(r);
  }
  assert.equal(JSON.stringify(r).includes("PUBLIC_PROTOCOL_SECRET"), false);
}

relationTest(
  "relation option validates boolean dependency and sparse input before creating a CDP session",
  async () => {
    for (const options of [
      { markerGlyphDetails: false },
      { markerCauseDetails: false },
      { markerDetails: false },
      { sparseSource: undefined },
      { sparseSource: sparseSource + "\n" },
      ...[null, 0, 1, "true", {}].map((markerGlyphRelations) => ({ markerGlyphRelations })),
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
          sparseSource,
          markerDetails: true,
          markerCauseDetails: true,
          markerGlyphDetails: true,
          markerGlyphRelations: true,
          ...options,
        }),
        /PARSER_DIAGNOSTIC_PREMISE/,
      );
      assert.equal(created, 0);
    }
  },
);

relationTest(
  "off default and explicit false preserve the complete prior report and evaluation shape",
  async () => {
    for (const options of [{ markerGlyphRelations: undefined }, { markerGlyphRelations: false }])
      await using({ ...options, sparseSource: "IGNORED_PUBLIC_OFF_INPUT" }, async (h) => {
        await pair(h);
        await h.diagnostic.stop();
        const masks = zeros(32);
        masks[17] = 1;
        const counts = zeros(13);
        counts[ao.inspectionOrdinal] = 1;
        const inspect = zeros(15);
        inspect[13] = 1;
        assert.deepEqual(h.diagnostic.report(), {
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
          markerGlyphs: { masks },
        });
        assert.equal(relationEvals(h).length, 0);
        assert.deepEqual(
          allEvals(h).map((e) => [e.params.callFrameId, e.params.expression]),
          [
            ["REPLY_FRAME", api.markerReplyExpression],
            ["INSPECT_FRAME", api.markerGlyphExpression],
          ],
        );
        assert.equal(h.session.breakpoints.size, 18);
      });
  },
);

relationTest(
  "only reason13 mask17 adds exactly one call-free evaluation in frame1 and no breakpoint",
  async () => {
    await using({}, async (h) => {
      for (let mask = 1; mask < 32; mask++) await pair(h, 13, mask);
      for (let reason = 0; reason < REASONS.length; reason++)
        if (reason !== 13) await pair(h, reason);
      await h.diagnostic.stop();
      const r = h.diagnostic.report();
      assert.equal(r.valid, true);
      balanced(r);
      assert.equal(relationEvals(h).length, 1);
      assert.deepEqual(relationEvals(h)[0].params, {
        callFrameId: "INSPECT_FRAME",
        expression: api.markerGlyphRelationExpression,
        returnByValue: true,
        throwOnSideEffect: true,
        silent: true,
      });
      assert.equal(r.markerGlyphRelations.classes[0], 1);
      assert.equal(allEvals(h).length, 31 * 2 + 1 + 14);
      assert.equal(h.session.breakpoints.size, 18);
    });
  },
);

relationTest(
  "fixed numeric classes including both endpoints are counted and report copies are isolated",
  async () => {
    await using({}, async (h) => {
      const values = [0, 1, 2, 3, 12, 24, 83, 167, 168, 335];
      for (const value of values) {
        h.session.relationResponse = { result: { value } };
        await pair(h);
      }
      await h.diagnostic.stop();
      const r = h.diagnostic.report();
      assert.equal(r.valid, true);
      balanced(r);
      const expected = zeros(336);
      for (const value of values) expected[value]++;
      assert.deepEqual(r.markerGlyphRelations, { classes: expected });
      r.markerGlyphRelations.classes[0] = 99;
      assert.equal(h.diagnostic.report().markerGlyphRelations.classes[0], 1);
      assert.deepEqual(r.conditions, []);
      assert.deepEqual(r.snapshots, []);
    });
  },
);

relationTest(
  "every malformed relation response has the single fixed error and leaves all three counters unchanged",
  async () => {
    const responses = [-1, -2, 336, 0.5, NaN, Infinity, undefined, null, false, "0", [0], {}].map(
      (value) => ({ result: { value } }),
    );
    responses.push({ exceptionDetails: { text: "PUBLIC_PROTOCOL_SECRET" }, result: { value: 0 } });
    for (const response of responses)
      await using({}, async (h) => {
        h.session.relationResponse = response;
        await emit(h, replyEvent(h));
        await h.diagnostic.stop();
        relationFailed(h.diagnostic.report());
        assert.equal(relationEvals(h).length, 1);
        assert.ok(h.session.calls.some((c) => c.method === "Debugger.resume"));
      });
  },
);

relationTest(
  "relation protocol rejection and two-second timeout are fixed errors without partial increments",
  async () => {
    for (const timeout of [false, true])
      await using({}, async (h) => {
        h.session.relationHook = timeout
          ? () => new Promise(() => {})
          : () => {
              throw Error("PUBLIC_PROTOCOL_SECRET");
            };
        await emit(h, replyEvent(h));
        await h.diagnostic.stop();
        relationFailed(h.diagnostic.report());
        assert.equal(h.session.detaches, 1);
        assert.ok(h.session.calls.some((c) => c.method === "Debugger.resume"));
      });
  },
);

relationTest(
  "a later failed relation does not erase or partially extend an earlier valid observation",
  async () => {
    await using({}, async (h) => {
      h.session.relationResponse = { result: { value: 83 } };
      await pair(h);
      h.session.relationResponse = { result: { value: -1 } };
      await emit(h, replyEvent(h));
      await h.diagnostic.stop();
      const r = h.diagnostic.report();
      relationFailed(r, 1);
      if (r.markerGlyphRelations) assert.equal(r.markerGlyphRelations.classes[83], 1);
    });
  },
);

relationTest("wrong exact site or caller never reaches relation evaluation", async () => {
  for (const change of [
    (e) => {
      e.callFrames[1] = frame(bridgeId, bo.calls[7].start, "INSPECT_FRAME");
    },
    (e) => {
      e.callFrames[1] = frame(bridgeId, bo.calls[8].end, "INSPECT_FRAME");
    },
    (e) => {
      e.callFrames[2] = frame(observedId, ao.caller.end, "READER_FRAME");
    },
    (e) => {
      e.callFrames[0] = frame(bridgeId, bo.getter.start, "REPLY_FRAME");
    },
  ])
    await using({}, async (h) => {
      const event = replyEvent(h);
      change(event);
      await emit(h, event);
      await h.diagnostic.stop();
      const r = h.diagnostic.report();
      assert.equal(r.valid, false);
      assert.equal(relationEvals(h).length, 0);
      assert.equal(r.markerCauses.inspect[13], 0);
      assert.equal(r.markerGlyphs.masks[17], 0);
      if (r.markerGlyphRelations) assert.equal(total(r.markerGlyphRelations.classes), 0);
    });
});

relationTest(
  "65 relation events stay in fixed histograms rather than the condition64 array",
  async () => {
    await using({}, async (h) => {
      for (let i = 0; i < 65; i++) await pair(h);
      await h.diagnostic.stop();
      const r = h.diagnostic.report();
      assert.equal(r.valid, true);
      assert.equal(r.markerGlyphRelations.classes[0], 65);
      balanced(r);
      assert.deepEqual(r.conditions, []);
      assert.deepEqual(r.snapshots, []);
    });
  },
);

relationTest(
  "event limits and resume failure retain invalid but internally paired relation observations",
  async () => {
    await using({ maxEvents: 2 }, async (h) => {
      await pair(h);
      await emit(h, replyEvent(h));
      await h.diagnostic.stop();
      const r = h.diagnostic.report();
      assert.equal(r.valid, false);
      assert.ok(r.errors.includes("EVENT_LIMIT"));
      assert.equal(relationEvals(h).length, 1);
      assert.equal(h.session.detaches, 1);
      if (r.markerGlyphRelations) balanced(r);
    });
    await using({}, async (h) => {
      h.session.fault = "Debugger.resume";
      await emit(h, replyEvent(h));
      await h.diagnostic.stop();
      const r = h.diagnostic.report();
      assert.equal(r.valid, false);
      assert.ok(r.errors.includes("RESUME_FAILED"));
      assert.equal(h.session.detaches, 1);
      if (r.markerGlyphRelations) balanced(r);
    });
  },
);

relationTest(
  "stop awaits a delayed third evaluation and ignores detached late events",
  async () => {
    await using({}, async (h) => {
      let release, entered;
      const ready = new Promise((resolve) => {
        entered = resolve;
      });
      h.session.relationHook = () => {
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
      release({ result: { value: 83 } });
      await stopping;
      const before = h.diagnostic.report();
      assert.equal(before.valid, true);
      balanced(before);
      assert.equal(before.markerGlyphRelations.classes[83], 1);
      await emit(h, replyEvent(h));
      assert.deepEqual(h.diagnostic.report(), before);
    });
  },
);

relationTest(
  "detach-time pause waits for relation completion before the final consistency check",
  async () => {
    await using({}, async (h) => {
      let release, entered;
      const ready = new Promise((resolve) => {
        entered = resolve;
      });
      h.session.relationHook = () => {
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
      release({ result: { value: 168 } });
      await stopping;
      const before = h.diagnostic.report();
      if (before.markerGlyphRelations) balanced(before);
      assert.equal(before.markerCauses.inspect[13], 1);
      assert.equal(before.markerGlyphs.masks[17], 1);
      await emit(h, replyEvent(h));
      assert.deepEqual(h.diagnostic.report(), before);
    });
  },
);
