// Node-only pretests. Fake CDP uses frozen public TS text as its served module.
// These tests prove neither native gate reachability nor hostile-getter rejection.
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import ts from "typescript";
import * as diagnosticApi from "../scripts/p8-parser-breakpoint-diagnostic.mjs";

const source = await readFile(
  new URL("../lib/trace/record-extract/neis-parser.ts", import.meta.url),
  "utf8",
);
const observedSource = await readFile(
  new URL("../lib/trace/record-extract/observed-read.ts", import.meta.url),
  "utf8",
);
const bridgeSource = await readFile(
  new URL("../lib/trace/record-extract/two-pass-pixel-bridge.ts", import.meta.url),
  "utf8",
);
const rectClipSource = await readFile(
  new URL("../lib/trace/record-extract/rect-clip-observer.ts", import.meta.url),
  "utf8",
);
const gateLines = [1283, 1290, 1300, 1316, 1325, 1339, 1342, 1359, 1362, 1371, 1374, 1415, 1427];
const bridgeSha = "9a66e68d5d62421ff18bfe98a9a8761a82c3caf3479b55450efcb9935a0b34d8";
const rectSha = "0c4f990665bd960bb9d57b1faadbbc4c99aa8802973d24aa1ef593f09272d049";
const origin = "http://127.0.0.1:32199";
const parserId = "public-parser",
  observedId = "public-observed";
const sha = (text) => createHash("sha256").update(text).digest("hex");
const zeros = () => Array(13).fill(0);
function requireMarkerApi() {
  assert.equal(
    typeof diagnosticApi.markerGatePlan,
    "function",
    "API_ABSENT: markerGatePlan; not behavioral RED",
  );
  assert.equal(
    typeof diagnosticApi.markerGate0Expression,
    "string",
    "API_ABSENT: markerGate0Expression; not behavioral RED",
  );
  assert.equal(diagnosticApi.MARKER_GATES, 13, "API_ABSENT: MARKER_GATES=13");
}

function syntaxOracle(code) {
  const file = ts.createSourceFile(
    "public.ts",
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  assert.equal(file.parseDiagnostics.length, 0);
  const functions = [],
    continues = [];
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText(file) === "prepareMarkers")
      functions.push(node);
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.equal(functions.length, 1);
  const walk = (node) => {
    if (ts.isContinueStatement(node)) {
      let parent = node.parent;
      while (parent && !ts.isForOfStatement(parent)) parent = parent.parent;
      assert.ok(parent);
      continues.push({
        start: node.getStart(file),
        end: node.end,
        owner: parent.expression.getText(file),
      });
    }
    ts.forEachChild(node, walk);
  };
  walk(functions[0].initializer.body);
  return { file, continues };
}

const scalarSegment = (patch = {}) => ({ x0: 0.2, y0: 0.3, x1: 0.4, y1: 0.5, ...patch });
function shapeScope(segment = scalarSegment()) {
  return { row: { segments: [segment] }, segment };
}
function classify(scope) {
  requireMarkerApi();
  return vm.runInNewContext(diagnosticApi.markerGate0Expression, scope, { timeout: 1000 });
}

class FakeSession extends EventEmitter {
  constructor(fault = null) {
    super();
    this.fault = fault;
    this.calls = [];
    this.breakpoints = new Map();
    this.detaches = 0;
    this.injected = false;
    this.evaluation = { result: { value: 1 } };
  }
  async send(method, params = {}) {
    this.calls.push({ method, params });
    if (this.fault === method && !this.injected) {
      this.injected = true;
      throw new Error("SYNTHETIC_CDP_FAULT");
    }
    if (method === "Debugger.getScriptSource")
      return { scriptSource: params.scriptId === parserId ? source : observedSource };
    if (method === "Debugger.getPossibleBreakpoints") return { locations: [params.start] };
    if (method === "Debugger.setBreakpoint") {
      const breakpointId = "public-bp-" + this.breakpoints.size;
      this.breakpoints.set(breakpointId, params.location);
      const bad =
        this.fault === "marker-actual-location" && params.location.scriptId === observedId;
      return {
        breakpointId,
        actualLocation: bad
          ? { ...params.location, lineNumber: 0, columnNumber: 0 }
          : params.location,
      };
    }
    if (method === "Debugger.evaluateOnCallFrame") return this.evaluation;
    return {};
  }
  async detach() {
    this.detaches++;
  }
}

async function attachFake({ marker = true, fault = null, options = {} } = {}) {
  if (marker) requireMarkerApi();
  const session = new FakeSession(fault);
  const page = { url: () => origin + "/", context: () => ({ newCDPSession: async () => session }) };
  const diagnostic = await diagnosticApi.attachParserDiagnostic(page, {
    source,
    markerDetails: marker,
    ...(marker ? { observedSource, bridgeSource, rectClipSource } : {}),
    ...options,
  });
  session.emit("Debugger.scriptParsed", {
    scriptId: parserId,
    url: origin + "/lib/trace/record-extract/neis-parser.ts",
  });
  session.emit("Debugger.scriptParsed", {
    scriptId: observedId,
    url: origin + "/lib/trace/record-extract/observed-read.ts",
  });
  return { session, diagnostic };
}
async function startFake(config) {
  const harness = await attachFake(config);
  try {
    await harness.diagnostic.start({ expectedCompiled: source, expectedObserved: observedSource });
    return harness;
  } catch (error) {
    await harness.diagnostic.stop();
    throw error;
  }
}
function markerBreakpoint(harness, index) {
  const plan = diagnosticApi.markerGatePlan(observedSource),
    entry = plan.entries[index];
  const point = plan.location(entry.start);
  const location = { scriptId: observedId, lineNumber: point.line, columnNumber: point.character };
  const matches = [...harness.session.breakpoints].filter(
    ([, loc]) =>
      loc.scriptId === observedId &&
      loc.lineNumber === location.lineNumber &&
      loc.columnNumber === location.columnNumber,
  );
  assert.equal(matches.length, 1, "EXACT_MARKER_BREAKPOINT_REQUIRED");
  return { id: matches[0][0], location };
}
async function pause(
  harness,
  index,
  { response = { result: { value: 1 } }, location, scriptId } = {},
) {
  const entry = markerBreakpoint(harness, index);
  harness.session.evaluation = response;
  harness.session.emit("Debugger.paused", {
    hitBreakpoints: [entry.id],
    callFrames: [
      {
        callFrameId: "public-gate-frame",
        location: {
          ...entry.location,
          ...location,
          ...(scriptId ? { scriptId } : {}),
        },
      },
    ],
  });
  // Fake sends settle as promises; drain their microtasks without launching a browser.
  await new Promise((resolve) => setImmediate(resolve));
}
async function withFake(config, action) {
  const harness = await startFake(config);
  try {
    return await action(harness);
  } finally {
    await harness.diagnostic.stop();
  }
}

test("marker diagnostic API and independent bridge/rect pins are explicit", () => {
  requireMarkerApi();
  assert.equal(diagnosticApi.BRIDGE_SHA256, bridgeSha);
  assert.equal(diagnosticApi.RECT_CLIP_SHA256, rectSha);
  assert.equal(sha(bridgeSource), bridgeSha);
  assert.equal(sha(rectClipSource), rectSha);
});

test("AST maps exactly 13 gates, excluding the collection filter among 14 continues and three owning loops", () => {
  requireMarkerApi();
  const plan = diagnosticApi.markerGatePlan(observedSource),
    oracle = syntaxOracle(observedSource);
  assert.equal(oracle.continues.length, 14);
  assert.deepEqual(
    [...new Set(oracle.continues.map((c) => c.owner))],
    ["finalHazards", "evidence.geometryById.values()", "candidates"],
  );
  const selected = oracle.continues.filter((c) => c.owner !== "finalHazards");
  assert.equal(selected.filter((c) => c.owner === "evidence.geometryById.values()").length, 11);
  assert.equal(selected.filter((c) => c.owner === "candidates").length, 2);
  assert.deepEqual(
    plan.entries.map((entry) => entry.kind),
    gateLines.map((_, i) => `marker:${i}`),
  );
  assert.deepEqual(
    plan.entries.map((entry) => [entry.start, entry.end]),
    selected.map((entry) => [entry.start, entry.end]),
  );
  assert.deepEqual(
    plan.entries.map((entry) => plan.location(entry.start).line + 1),
    gateLines,
  );
  for (const entry of plan.entries) {
    const point = plan.location(entry.start);
    assert.equal(
      plan.offset({ lineNumber: point.line, columnNumber: point.character }),
      entry.start,
    );
  }
});

test("AST accepts whitespace but rejects gate add/remove/labels, wrong loops, binding changes and duplicate functions", () => {
  requireMarkerApi();
  const replacements = [
    [
      "              continue;\n            const hazards =",
      "              continue;\n            if (false) continue;\n            const hazards =",
    ],
    [
      "              continue;\n            const hazards =",
      "              void 0;\n            const hazards =",
    ],
    [
      "              continue;\n            const hazards =",
      "              continue syntheticLabel;\n            const hazards =",
    ],
    ["for (const row of evidence.geometryById.values())", "for (const row of candidates.values())"],
    [
      "for (const row of evidence.geometryById.values())",
      "for (const row in evidence.geometryById.values())",
    ],
    ["const segment = row.segments[0],", "const segment = row.segments[1],"],
    [
      "              continue;\n            const hazards =",
      "              for (const synthetic of []) { continue; }\n            const hazards =",
    ],
    [
      "            step();\n            const segment =",
      "            for (const synthetic of []) { continue; }\n            step();\n            const segment =",
    ],
  ];
  for (const [anchor, replacement] of replacements) {
    assert.equal(observedSource.split(anchor).length, 2, "MUTATION_PREMISE");
    assert.throws(
      () => diagnosticApi.markerGatePlan(observedSource.replace(anchor, replacement)),
      /PARSER_DIAGNOSTIC_PREMISE/,
    );
  }
  assert.throws(
    () => diagnosticApi.markerGatePlan(observedSource + "\nconst prepareMarkers = () => {};"),
    /PARSER_DIAGNOSTIC_PREMISE/,
  );
  const spaced = observedSource.replace(
    "const prepareMarkers = () => {",
    "const prepareMarkers = () => {\n\n  ",
  );
  assert.equal(diagnosticApi.markerGatePlan(spaced).entries.length, 13);
});

test("gate0 expression is scalar-only without calls, writes, allocation or dynamic code", () => {
  requireMarkerApi();
  const file = ts.createSourceFile(
    "expression.ts",
    diagnosticApi.markerGate0Expression,
    ts.ScriptTarget.Latest,
    true,
  );
  assert.equal(file.parseDiagnostics.length, 0);
  const forbidden = [];
  const walk = (node) => {
    if (
      ts.isCallExpression(node) ||
      ts.isNewExpression(node) ||
      ts.isArrayLiteralExpression(node) ||
      ts.isObjectLiteralExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node) ||
      ts.isDeleteExpression(node) ||
      ts.isAwaitExpression(node) ||
      ts.isYieldExpression(node) ||
      ts.isTaggedTemplateExpression(node) ||
      (ts.isBinaryExpression(node) &&
        node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) ||
      ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
        [ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(node.operator))
    )
      forbidden.push(ts.SyntaxKind[node.kind]);
    ts.forEachChild(node, walk);
  };
  walk(file);
  assert.deepEqual(forbidden, []);
});

test("gate0 enum0 covers valid empty/multiple populations and finite axis segments", () => {
  requireMarkerApi();
  assert.equal(classify({ row: { segments: [] }, segment: undefined }), 0);
  // Multi-segment entries are out of scope; their element content is not inspected.
  assert.equal(classify({ row: { segments: [null, undefined] }, segment: null }), 0);
  assert.equal(classify({ row: { segments: { length: 1_000_000 } }, segment: undefined }), 0);
  for (const segment of [
    scalarSegment({ x1: 0.2 }),
    scalarSegment({ y1: 0.3 }),
    scalarSegment({ x1: 0.2, y1: 0.3 }),
  ])
    assert.equal(classify(shapeScope(segment)), 0);
});

test("gate0 enum1 requires one finite diagonal and identical segment binding, including the admitted plain-object mock", () => {
  requireMarkerApi();
  assert.equal(classify(shapeScope()), 1);
  const segment = scalarSegment();
  assert.equal(classify({ row: { segments: { 0: segment, length: 1 } }, segment }), 1);
});

test("gate0 enum2 identifies unavailable/malformed scalar shape without pretending to reject every getter", () => {
  requireMarkerApi();
  const segment = scalarSegment();
  const invalid = [
    { segment },
    { row: undefined, segment },
    { row: null, segment },
    { row: true, segment },
    { row: { segments: undefined }, segment },
    { row: { segments: null }, segment },
    { row: { segments: "one" }, segment },
    { row: { segments: [] }, segment },
    { row: { segments: [segment] }, segment: { ...segment } },
    { row: { segments: new Array(1) }, segment: undefined },
  ];
  for (const value of [undefined, null, false, 0, "segment"])
    invalid.push({ row: { segments: [value] }, segment: value });
  // NaN/Infinity appear only as public mock scalars, not encoded PDF instructions.
  for (const length of [undefined, "1", NaN, Infinity, -1, 0.5, 1_000_001])
    invalid.push({ row: { segments: { 0: segment, length } }, segment });
  for (const name of ["x0", "y0", "x1", "y1"])
    for (const value of [undefined, null, true, "0.2", NaN, Infinity, -Infinity])
      invalid.push(shapeScope(scalarSegment({ [name]: value })));
  for (const scope of invalid) assert.equal(classify(scope), 2);
});

test("fake CDP independently counts each of the thirteen public gate positions once", async () => {
  requireMarkerApi();
  for (let index = 0; index < 13; index++)
    await withFake({}, async (h) => {
      await pause(h, index);
      await h.diagnostic.stop();
      const report = h.diagnostic.report(),
        expected = zeros();
      expected[index] = 1;
      assert.equal(report.ready, true);
      assert.equal(report.valid, true, JSON.stringify(report));
      assert.equal(report.stopped, true);
      assert.deepEqual(report.errors, []);
      assert.deepEqual(report.markers, { counts: expected, filteredOutOfScope: 0 });
      const evaluations = h.session.calls.filter(
        (call) => call.method === "Debugger.evaluateOnCallFrame",
      );
      assert.equal(evaluations.length, index === 0 ? 1 : 0);
      if (index === 0) {
        assert.equal(evaluations[0].params.callFrameId, "public-gate-frame");
        assert.equal(evaluations[0].params.expression, diagnosticApi.markerGate0Expression);
        assert.equal(evaluations[0].params.returnByValue, true);
        assert.equal(evaluations[0].params.throwOnSideEffect, true);
        assert.equal(evaluations[0].params.silent, true);
      }
    });
});

test("gate0 enum0 increments only out-of-scope count", async () => {
  await withFake({}, async (h) => {
    await pause(h, 0, { response: { result: { value: 0 } } });
    assert.equal(h.diagnostic.report().valid, true);
    assert.deepEqual(h.diagnostic.report().markers, { counts: zeros(), filteredOutOfScope: 1 });
  });
});

test("gate0 enum2 is MARKER_SHAPE_UNKNOWN and cannot add a gate count", async () => {
  await withFake({}, async (h) => {
    await pause(h, 0, { response: { result: { value: 2 } } });
    const report = h.diagnostic.report();
    assert.equal(report.valid, false);
    assert.deepEqual(report.errors, ["MARKER_SHAPE_UNKNOWN"]);
    assert.deepEqual(report.markers, { counts: zeros(), filteredOutOfScope: 0 });
  });
});

test("gate0 exception and malformed CDP values fail observation rather than count or filter", async () => {
  requireMarkerApi();
  for (const response of [
    { exceptionDetails: { text: "SYNTHETIC_EVALUATION_FAILURE" }, result: { value: 1 } },
    ...[undefined, null, false, "1", [1], 3, NaN].map((value) => ({ result: { value } })),
  ])
    await withFake({}, async (h) => {
      await pause(h, 0, { response });
      const report = h.diagnostic.report();
      assert.equal(report.valid, false);
      assert.deepEqual(report.errors, ["OBSERVATION_INVALID"]);
      assert.deepEqual(report.markers, { counts: zeros(), filteredOutOfScope: 0 });
    });
});

test("marker pauses reject wrong source locations and wrong script identity before counting", async () => {
  requireMarkerApi();
  for (const patch of [{ location: { lineNumber: 0, columnNumber: 0 } }, { scriptId: parserId }])
    await withFake({}, async (h) => {
      await pause(h, 1, patch);
      const report = h.diagnostic.report();
      assert.equal(report.valid, false);
      assert.deepEqual(report.errors, ["OBSERVATION_INVALID"]);
      assert.deepEqual(report.markers.counts, zeros());
    });
});

test("a hit for one marker cannot count a different valid continue in the same script", async () => {
  await withFake({}, async (h) => {
    const other = markerBreakpoint(h, 2);
    await pause(h, 1, { location: other.location });
    assert.equal(h.diagnostic.report().valid, false);
    assert.deepEqual(h.diagnostic.report().errors, ["OBSERVATION_INVALID"]);
    assert.deepEqual(h.diagnostic.report().markers.counts, zeros());
  });
});

test("marker continue end is exclusive", async () => {
  await withFake({}, async (h) => {
    const plan = diagnosticApi.markerGatePlan(observedSource),
      end = plan.location(plan.entries[1].end);
    await pause(h, 1, { location: { lineNumber: end.line, columnNumber: end.character } });
    assert.equal(h.diagnostic.report().valid, false);
    assert.deepEqual(h.diagnostic.report().markers.counts, zeros());
  });
});

test("marker-only and condition-only options install their own observed breakpoints only", async () => {
  requireMarkerApi();
  for (const marker of [true, false]) {
    await withFake(
      { marker, options: marker ? {} : { conditionDetails: true, observedSource } },
      async (h) => {
        const plan = marker
          ? diagnosticApi.markerGatePlan(observedSource)
          : diagnosticApi.anchorReturnPlan(observedSource);
        const locations = [...h.session.breakpoints.values()].filter(
          (loc) => loc.scriptId === observedId,
        );
        assert.equal(locations.length, marker ? 13 : 4);
        assert.deepEqual(
          locations.map((loc) => plan.offset(loc)).sort((a, b) => a - b),
          plan.entries.map((e) => e.start).sort((a, b) => a - b),
        );
        assert.equal(Object.hasOwn(h.diagnostic.report(), "markers"), marker);
      },
    );
  }
});

test("invalid actual marker breakpoint location rejects start and detaches", async () => {
  requireMarkerApi();
  const h = await attachFake({ fault: "marker-actual-location" });
  try {
    await assert.rejects(
      h.diagnostic.start({ expectedCompiled: source, expectedObserved: observedSource }),
      /PARSER_DIAGNOSTIC_PREMISE/,
    );
    assert.equal(h.diagnostic.report().stopped, true);
    assert.equal(h.session.detaches, 1);
    assert.ok(h.session.calls.some((call) => call.method === "Debugger.removeBreakpoint"));
  } finally {
    await h.diagnostic.stop();
  }
});

test("third marker event exceeds maxEvents2, disables/detaches and preserves the first two counts", async () => {
  await withFake({ options: { maxEvents: 2 } }, async (h) => {
    await pause(h, 1);
    await pause(h, 1);
    await pause(h, 1);
    const report = h.diagnostic.report(),
      expected = zeros();
    expected[1] = 2;
    assert.equal(report.valid, false);
    assert.deepEqual(report.errors, ["EVENT_LIMIT"]);
    assert.equal(report.events, 3);
    assert.deepEqual(report.markers.counts, expected);
    assert.ok(h.session.calls.some((call) => call.method === "Debugger.disable"));
    assert.equal(h.session.detaches, 1);
  });
});

for (const [fault, error, index] of [
  ["Debugger.resume", "RESUME_FAILED", 1],
  ["Debugger.evaluateOnCallFrame", "OBSERVATION_INVALID", 0],
  ["Debugger.removeBreakpoint", "CLEANUP_FAILED", 1],
])
  test(`marker CDP ${fault} failure is invalid and still detaches`, async () => {
    await withFake({ fault }, async (h) => {
      await pause(h, index);
      await h.diagnostic.stop();
      const report = h.diagnostic.report();
      assert.equal(report.valid, false);
      assert.deepEqual(report.errors, [error]);
      assert.equal(report.stopped, true);
      assert.equal(h.session.detaches, 1);
      if (fault === "Debugger.evaluateOnCallFrame")
        assert.deepEqual(report.markers.counts, zeros());
    });
  });

test("marker options require all four source pins and the smaller event bound", async () => {
  requireMarkerApi();
  for (const options of [
    { source: source + "\n" },
    { observedSource: observedSource + "\n" },
    { bridgeSource: bridgeSource + "\n" },
    { rectClipSource: rectClipSource + "\n" },
    { observedSource: undefined },
    { bridgeSource: undefined },
    { rectClipSource: undefined },
    { maxEvents: 2001 },
    { maxEvents: 10000 },
    { markerDetails: "yes" },
  ])
    await assert.rejects(attachFake({ options }), /PARSER_DIAGNOSTIC_PREMISE/);
});

test("marker HTTP body mismatch fails closed after import", async () => {
  requireMarkerApi();
  const h = await attachFake();
  try {
    await assert.rejects(
      h.diagnostic.start({ expectedCompiled: source, expectedObserved: observedSource + "\n" }),
      /PARSER_DIAGNOSTIC_PREMISE/,
    );
    assert.equal(h.session.detaches, 1);
  } finally {
    await h.diagnostic.stop();
  }
});

test("legacy marker-off mode retains maxEvents10000 and the report shape without markers", async () => {
  await withFake({ marker: false, options: { maxEvents: 10000 } }, async (h) => {
    await h.diagnostic.stop();
    const report = h.diagnostic.report();
    assert.equal(report.ready, true);
    assert.equal(report.valid, true);
    assert.equal(report.stopped, true);
    assert.equal(Object.hasOwn(report, "markers"), false);
    assert.equal(report.events, 0);
    assert.deepEqual(report.errors, []);
    for (const key of ["sites", "snapshots", "conditions", "anchorSites"])
      assert.deepEqual(report[key], []);
  });
});

test("stop drains an accepted paused evaluation and shares completion across concurrent callers", async () => {
  const h = await startFake();
  let release, entered;
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const originalSend = h.session.send.bind(h.session);
  h.session.send = async (method, params) => {
    if (method === "Debugger.evaluateOnCallFrame") {
      entered();
      await held;
    }
    return originalSend(method, params);
  };
  try {
    const entry = markerBreakpoint(h, 0);
    h.session.emit("Debugger.paused", {
      hitBreakpoints: [entry.id],
      callFrames: [{ callFrameId: "public-gate-frame", location: entry.location }],
    });
    await started;
    let completed = false;
    const first = h.diagnostic.stop().then(() => {
      completed = true;
    });
    const second = h.diagnostic.stop();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(completed, false);
    release();
    await Promise.all([first, second]);
    assert.equal(h.diagnostic.report().valid, true);
    assert.equal(h.diagnostic.report().markers.counts[0], 1);
    assert.equal(h.session.detaches, 1);
    const before = h.diagnostic.report();
    await pause(h, 0);
    assert.deepEqual(h.diagnostic.report(), before);
  } finally {
    release();
    await h.diagnostic.stop();
  }
});

test("events queued after a cap-triggered detach cannot change the final report", async () => {
  await withFake({ options: { maxEvents: 1 } }, async (h) => {
    await pause(h, 1);
    await pause(h, 1);
    const before = h.diagnostic.report();
    await pause(h, 1);
    assert.deepEqual(h.diagnostic.report(), before);
    assert.equal(before.events, 2);
    assert.equal(before.markers.counts[1], 1);
    assert.equal(h.session.detaches, 1);
  });
});

test("stop remains pending until a pause received during detach finishes", async () => {
  const h = await startFake();
  let releaseDetach, releaseEvaluation, detachEntered, evaluationEntered;
  const detachedStarted = new Promise((resolve) => {
    detachEntered = resolve;
  });
  const evaluating = new Promise((resolve) => {
    evaluationEntered = resolve;
  });
  const detachHeld = new Promise((resolve) => {
    releaseDetach = resolve;
  });
  const evaluationHeld = new Promise((resolve) => {
    releaseEvaluation = resolve;
  });
  h.session.detach = async () => {
    h.session.detaches++;
    detachEntered();
    await detachHeld;
  };
  const originalSend = h.session.send.bind(h.session);
  h.session.send = async (method, params) => {
    if (method === "Debugger.evaluateOnCallFrame") {
      evaluationEntered();
      await evaluationHeld;
    }
    return originalSend(method, params);
  };
  let stopping;
  try {
    let complete = false;
    stopping = h.diagnostic.stop().then(() => {
      complete = true;
    });
    await detachedStarted;
    const entry = markerBreakpoint(h, 0);
    h.session.emit("Debugger.paused", {
      hitBreakpoints: [entry.id],
      callFrames: [{ callFrameId: "public-gate-frame", location: entry.location }],
    });
    await evaluating;
    releaseDetach();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(complete, false, "STOP_RETURNED_BEFORE_ACCEPTED_PAUSE_COMPLETED");
    releaseEvaluation();
    await stopping;
    const before = h.diagnostic.report();
    assert.equal(before.valid, true);
    assert.equal(before.markers.counts[0], 1);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(h.diagnostic.report(), before);
  } finally {
    releaseDetach();
    releaseEvaluation();
    await stopping;
    await h.diagnostic.stop();
  }
});

test("combined marker and condition options retain independent counters on the same observed script", async () => {
  await withFake({ options: { conditionDetails: true } }, async (h) => {
    const anchors = diagnosticApi.anchorReturnPlan(observedSource),
      entry = anchors.entries[2];
    const point = anchors.location(entry.start);
    const matched = [...h.session.breakpoints].filter(
      ([, loc]) =>
        loc.scriptId === observedId &&
        loc.lineNumber === point.line &&
        loc.columnNumber === point.character,
    );
    assert.equal(matched.length, 1);
    assert.equal(
      [...h.session.breakpoints.values()].filter((loc) => loc.scriptId === observedId).length,
      17,
    );
    h.session.evaluation = { result: { value: [false, true, false, false, false] } };
    h.session.emit("Debugger.paused", {
      hitBreakpoints: [matched[0][0]],
      callFrames: [{ callFrameId: "public-anchor-frame", location: matched[0][1] }],
    });
    await new Promise((resolve) => setImmediate(resolve));
    await pause(h, 5);
    await h.diagnostic.stop();
    const report = h.diagnostic.report();
    assert.equal(report.valid, true);
    assert.deepEqual(report.anchorSites, [{ reason: "paint-status", count: 1 }]);
    assert.deepEqual(report.conditions, [
      { site: "anchor-paint-status", flags: [false, true, false, false, false] },
    ]);
    const expected = zeros();
    expected[5] = 1;
    assert.deepEqual(report.markers, { counts: expected, filteredOutOfScope: 0 });
    const evaluations = h.session.calls.filter((c) => c.method === "Debugger.evaluateOnCallFrame");
    assert.equal(evaluations.length, 1);
    assert.equal(evaluations[0].params.callFrameId, "public-anchor-frame");
  });
});
