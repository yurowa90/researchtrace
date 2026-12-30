// Public Node pretests only. Missing exports are API_ABSENT, not product RED.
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
const PDF_SHA = "1d2f8c6f017e9098406f15b80f8a1fd1518ee36d94b335c70d34661254a250ad";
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
const emptyCauses = () => ({ sourceText: zeros(4), inspect: zeros(15) });
const tick = () => new Promise((resolve) => setImmediate(resolve));
const range = (node, file) => ({ start: node.getStart(file), end: node.end });
function needApi() {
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
function changed(code, anchor, replacement) {
  assert.equal(code.split(anchor).length, 2, "MUTATION_ANCHOR_UNIQUE");
  return code.replace(anchor, replacement);
}

test("cause API, PDF producer pin and fifteen independently fixed reasons", () => {
  needApi();
  assert.equal(api.PDF_STRUCTURE_SHA256, PDF_SHA);
  assert.equal(sha(pdfStructureSource), PDF_SHA);
  assert.deepEqual(api.MARKER_CAUSE_REASONS, REASONS);
});

test("raw TS and locally transpiled JS independently identify text break, caller, reply prefix and ten sites", () => {
  needApi();
  for (const [observed, bridge, structure] of [
    [observedSource, bridgeSource, pdfStructureSource],
    [transpile(observedSource), transpile(bridgeSource), transpile(pdfStructureSource)],
  ]) {
    const a = api.markerTextBreakPlan(observed),
      ao = observedOracle(observed);
    assert.deepEqual(a.entries, [{ kind: "markerText", ...ao.text }]);
    assert.deepEqual(a.inspectCall, ao.caller);
    assert.equal(a.sourceTextContinueOrdinal, ao.sourceOrdinal);
    assert.equal(a.statusContinueOrdinal, ao.inspectionOrdinal);
    assert.equal(ao.sourceOrdinal, 9);
    assert.equal(ao.inspectionOrdinal, 10);
    const b = api.markerReplyPlan(bridge),
      bo = bridgeOracle(bridge);
    assert.deepEqual(b.entries, [{ kind: "markerReply", ...bo.entry }]);
    assert.deepEqual(b.calls, bo.calls);
    assert.deepEqual(b.groupReasons, REASONS.slice(1, 7));
    assert.deepEqual(bo.groupReasons, REASONS.slice(1, 7));
    assert.ok(b.entries[0].end < bo.getter.start, "reply range excludes getter bodies");
    assert.deepEqual(api.markerPagePlan(structure, observed), { page: [0, 0, 1, 1] });
    for (const plan of [a, b])
      for (const entry of plan.entries) {
        const p = plan.location(entry.start);
        assert.equal(plan.offset({ lineNumber: p.line, columnNumber: p.character }), entry.start);
      }
  }
});

test("text plan rejects added/labeled/reordered break, changed predicate and caller binding", () => {
  needApi();
  const mutations = [
    [
      "sourceText = true;\n                break;",
      "sourceText = true;\n                break synthetic;",
    ],
    ["sourceText = true;\n                break;", "break;\n                sourceText = true;"],
    [
      "sourceText = true;\n                break;",
      "sourceText = true;\n                if (false) break;\n                break;",
    ],
    [
      "tiles.some((tile) => overlaps(tile, text.bbox))",
      "tiles.some((tile) => overlaps(tile, text.other))",
    ],
    [
      "output.pixels.inspectMarker(row.paintId, tiles)",
      "output.pixels.inspectMarker(row.paintId, [])",
    ],
  ];
  for (const [a, b] of mutations)
    assert.throws(
      () => api.markerTextBreakPlan(changed(observedSource, a, b)),
      /PARSER_DIAGNOSTIC_PREMISE/,
    );
});

test("reply plan rejects extra calls, escaped reply, renamed params, nonliteral/compound reason and group initializer writes", () => {
  needApi();
  const mutations = [
    [
      'if (!group) return reply("refuse", "unsupported-source-diagonal");',
      'if (false) return reply("refuse", "unsupported-source-diagonal");\n               if (!group) return reply("refuse", "unsupported-source-diagonal");',
    ],
    [
      "const group = markerGroups.get(paintId);",
      "const escaped = reply;\n               const group = markerGroups.get(paintId);",
    ],
    [
      'const reply = (status: "refuse" | "unknown", reason: string)',
      'const reply = (state: "refuse" | "unknown", reason: string)',
    ],
    ['group.reason = "native-group-not-verified";', "group.reason = dynamicReason;"],
    ['group.reason = "native-group-not-verified";', 'group.reason += "native-group-not-verified";'],
    ['group.reason = "native-group-not-verified";', "group.reason ||= dynamicReason;"],
    ['group.reason = "native-group-not-verified";', "group.reason ??= dynamicReason;"],
    [
      'group.reason = "native-group-not-verified";',
      'Object.assign(group, { reason: "native-group-not-verified" });',
    ],
    [
      'group.reason = "native-group-not-verified";',
      'group = { ...group, reason: "native-group-not-verified" };',
    ],
    [
      "const group: MarkerGroup = {",
      'const group: MarkerGroup = { reason: "native-group-not-verified",',
    ],
    ['reply("refuse", group.reason)', 'reply("unknown", group.reason)'],
    [
      'reply("refuse", "source-text-in-target-tiles")',
      'reply("refuse", "not-in-frozen-reason-set")',
    ],
  ];
  for (const [a, b] of mutations)
    assert.throws(
      () => api.markerReplyPlan(changed(bridgeSource, a, b)),
      /PARSER_DIAGNOSTIC_PREMISE/,
    );
});

test("PAGE requires a unique numeric literal and direct plain textPaints provenance", () => {
  needApi();
  for (const structure of [
    changed(
      pdfStructureSource,
      "const PAGE: BBox = [0, 0, 1, 1];",
      "const PAGE: BBox = makePage();",
    ),
    changed(
      pdfStructureSource,
      "const PAGE: BBox = [0, 0, 1, 1];",
      "const PAGE: BBox = [0, 0, 1];",
    ),
    changed(
      pdfStructureSource,
      "const PAGE: BBox = [0, 0, 1, 1];",
      "const PAGE: BBox = [0, 0, 2, 1];",
    ),
    pdfStructureSource + "\nconst PAGE = [0,0,1,1];",
    changed(
      pdfStructureSource,
      "bbox: bbox ?? [...PAGE], order, visible",
      "bbox: bbox ?? [...PAGE], order, get visible() { return visible; }",
    ),
  ])
    assert.throws(() => api.markerPagePlan(structure, observedSource), /PARSER_DIAGNOSTIC_PREMISE/);
  for (const replacement of [
    "return structure.textPaints.map((p) => p);",
    "return structure.textPaints.map((p) => ({...p, bbox:p.bbox.map((v)=>v*2)}));",
    "structure.textPaints = structure.textPaints.map((p) => p); return structure.textPaints;",
  ])
    assert.throws(
      () =>
        api.markerPagePlan(
          pdfStructureSource,
          changed(observedSource, "return structure.textPaints;", replacement),
        ),
      /PARSER_DIAGNOSTIC_PREMISE/,
    );
  assert.deepEqual(
    api.markerPagePlan(
      changed(
        pdfStructureSource,
        "const PAGE: BBox = [0, 0, 1, 1];",
        "const PAGE = [0, 0, 1, 1] as const;",
      ),
      observedSource,
    ),
    { page: [0, 0, 1, 1] },
  );
});

test("expressions contain no calls, writes, construction or extra frame identifiers", () => {
  needApi();
  for (const [expression, allowed] of [
    [api.markerTextExpression, new Set(["sourceText", "text"])],
    [api.markerReplyExpression, new Set(["status", "reason"])],
  ]) {
    const file = parsed(expression);
    for (const node of all(file, () => true)) {
      assert.equal(
        ts.isCallExpression(node) ||
          ts.isNewExpression(node) ||
          ts.isTaggedTemplateExpression(node) ||
          ts.isDeleteExpression(node) ||
          ts.isAwaitExpression(node) ||
          ts.isYieldExpression(node),
        false,
      );
      if (ts.isBinaryExpression(node))
        assert.ok(
          node.operatorToken.kind < ts.SyntaxKind.FirstAssignment ||
            node.operatorToken.kind > ts.SyntaxKind.LastAssignment,
        );
      if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
        assert.notEqual(node.operator, ts.SyntaxKind.PlusPlusToken);
        assert.notEqual(node.operator, ts.SyntaxKind.MinusMinusToken);
      }
      if (
        ts.isIdentifier(node) &&
        !(ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)
      )
        assert.ok(allowed.has(node.text), "unexpected frame name: " + node.text);
    }
  }
});

test("text expression returns exactly four PAGE/visible bins, not a fallback assertion", () => {
  needApi();
  for (const visible of [false, true])
    for (const page of [false, true])
      assert.equal(
        vm.runInNewContext(api.markerTextExpression, {
          sourceText: true,
          text: { visible, bbox: page ? [0, 0, 1, 1] : [0.1, 0.2, 0.3, 0.4] },
        }),
        (visible ? 2 : 0) + (page ? 1 : 0),
      );
});

test("text expression treats unavailable source flag, visible, bbox and nonfinite scalars as unknown", () => {
  needApi();
  const good = () => ({ sourceText: true, text: { visible: true, bbox: [0, 0, 1, 1] } });
  const scopes = [
    {},
    { sourceText: false, text: good().text },
    { sourceText: 1, text: good().text },
    { sourceText: true },
    { sourceText: true, text: null },
    { sourceText: true, text: { visible: 1, bbox: [0, 0, 1, 1] } },
    { sourceText: true, text: { visible: true, bbox: [0, 0, 1] } },
    { sourceText: true, text: { visible: true, bbox: null } },
  ];
  for (const value of [undefined, null, true, "0", NaN, Infinity, -Infinity])
    for (let i = 0; i < 4; i++) {
      const s = good();
      s.text.bbox[i] = value;
      scopes.push(s);
    }
  for (const scope of scopes) assert.equal(vm.runInNewContext(api.markerTextExpression, scope), -1);
});

test("reply expression returns only the fixed enum and enforces status/reason pairing", () => {
  needApi();
  for (let i = 0; i < REASONS.length; i++) {
    const status = i === 7 ? "unknown" : "refuse";
    assert.equal(vm.runInNewContext(api.markerReplyExpression, { status, reason: REASONS[i] }), i);
    assert.equal(
      vm.runInNewContext(api.markerReplyExpression, {
        status: status === "unknown" ? "refuse" : "unknown",
        reason: REASONS[i],
      }),
      -1,
    );
  }
  for (const scope of [
    {},
    { status: "refuse" },
    { status: "verified", reason: REASONS[0] },
    { status: "refuse", reason: "PUBLIC_UNKNOWN_REASON" },
    { status: 1, reason: REASONS[0] },
    {
      status: "refuse",
      reason: {
        toString() {
          throw Error("MUST_NOT_COERCE");
        },
      },
    },
  ])
    assert.equal(vm.runInNewContext(api.markerReplyExpression, scope), -1);
});

const origin = "http://127.0.0.1:32201";
const parserId = "public-parser",
  observedId = "public-observed",
  bridgeId = "public-bridge";
const served = { [parserId]: source, [observedId]: observedSource, [bridgeId]: bridgeSource };
class FakeSession extends EventEmitter {
  calls = [];
  breakpoints = new Map();
  detaches = 0;
  evaluation = { result: { value: 0 } };
  constructor(fault = null) {
    super();
    this.fault = fault;
    this.injected = false;
  }
  async send(method, params = {}) {
    this.calls.push({ method, params });
    if (this.fault === method && !this.injected) {
      this.injected = true;
      throw Error("PUBLIC_PROTOCOL_ERROR_MUST_NOT_LEAK");
    }
    if (method === "Debugger.getScriptSource") return { scriptSource: served[params.scriptId] };
    if (method === "Debugger.getPossibleBreakpoints") return { locations: [params.start] };
    if (method === "Debugger.setBreakpoint") {
      const id = "bp-" + this.breakpoints.size;
      this.breakpoints.set(id, params.location);
      return {
        breakpointId: id,
        actualLocation:
          this.fault === "reply-getter-location" && params.location.scriptId === bridgeId
            ? location(bridgeId, bridgeOracle(bridgeSource).getter.start)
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
function location(scriptId, offset) {
  const file = parsed(served[scriptId]),
    p = file.getLineAndCharacterOfPosition(offset);
  return { scriptId, lineNumber: p.line, columnNumber: p.character };
}
function frame(scriptId, offset, id) {
  return { callFrameId: id, location: location(scriptId, offset) };
}
async function attach({ cause = true, fault = null, options = {}, emitBridge = true } = {}) {
  if (cause) needApi();
  const session = new FakeSession(fault);
  const page = { url: () => origin + "/", context: () => ({ newCDPSession: async () => session }) };
  const diagnostic = await api.attachParserDiagnostic(page, {
    source,
    observedSource,
    bridgeSource,
    rectClipSource,
    markerDetails: true,
    ...(cause ? { markerCauseDetails: true, pdfStructureSource } : {}),
    ...options,
  });
  for (const [scriptId, name] of [
    [parserId, "neis-parser.ts"],
    [observedId, "observed-read.ts"],
    ...(emitBridge ? [[bridgeId, "two-pass-pixel-bridge.ts"]] : []),
  ])
    session.emit("Debugger.scriptParsed", {
      scriptId,
      url: origin + "/lib/trace/record-extract/" + name,
    });
  return { session, diagnostic, cause };
}
async function start(config = {}) {
  const h = await attach(config);
  try {
    await h.diagnostic.start({
      expectedCompiled: source,
      expectedObserved: observedSource,
      ...(h.cause ? { expectedBridge: bridgeSource } : {}),
    });
    return h;
  } catch (e) {
    await h.diagnostic.stop();
    throw e;
  }
}
async function using(config, fn) {
  const h = await start(config);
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
function eventFor(h, kind, site = 0) {
  const ao = observedOracle(observedSource),
    bo = bridgeOracle(bridgeSource);
  if (kind === "text")
    return {
      hitBreakpoints: [breakpoint(h, observedId, ao.text.start)],
      callFrames: [frame(observedId, ao.text.start, "TEXT_FRAME")],
    };
  if (kind === "reply")
    return {
      hitBreakpoints: [breakpoint(h, bridgeId, bo.entry.start)],
      callFrames: [
        frame(bridgeId, bo.entry.start, "REPLY_FRAME"),
        frame(bridgeId, bo.calls[site].start, "INSPECT_FRAME"),
        frame(observedId, ao.caller.start, "READER_FRAME"),
      ],
    };
  const e = api.markerGatePlan(observedSource).entries[kind];
  return {
    hitBreakpoints: [breakpoint(h, observedId, e.start)],
    callFrames: [frame(observedId, e.start, "GATE_FRAME")],
  };
}
async function pause(h, kind, value, site = 0, alter) {
  if (arguments.length < 3) value = 0;
  const event = eventFor(h, kind, site);
  if (alter) alter(event);
  h.session.evaluation = { result: { value } };
  h.session.emit("Debugger.paused", event);
  await tick();
}
async function textPair(h, value = 2) {
  await pause(h, "text", value);
  await pause(h, 9);
}
async function replyPair(h, index = 0, site = SITE_REASONS.findIndex((s) => s.includes(index))) {
  await pause(h, "reply", index, site);
  await pause(h, 10);
}

test("each text bin uses the exact frame and enum expression, then balances its continue", async () => {
  for (let i = 0; i < 4; i++)
    await using({}, async (h) => {
      await textPair(h, i);
      await h.diagnostic.stop();
      const expected = emptyCauses();
      expected.sourceText[i] = 1;
      const report = h.diagnostic.report();
      assert.equal(report.valid, true);
      assert.deepEqual(report.markerCauses, expected);
      assert.equal(report.bridgeCompiledSha256, sha(bridgeSource));
      const evals = h.session.calls.filter((c) => c.method === "Debugger.evaluateOnCallFrame");
      assert.equal(evals.length, 1);
      assert.deepEqual(evals[0].params, {
        callFrameId: "TEXT_FRAME",
        expression: api.markerTextExpression,
        returnByValue: true,
        throwOnSideEffect: true,
        silent: true,
      });
    });
});

test("all fifteen reasons use the matching original caller site and primitive-only evaluation", async () => {
  for (let i = 0; i < 15; i++)
    await using({}, async (h) => {
      await replyPair(h, i);
      await h.diagnostic.stop();
      const expected = emptyCauses();
      expected.inspect[i] = 1;
      assert.equal(h.diagnostic.report().valid, true);
      assert.deepEqual(h.diagnostic.report().markerCauses, expected);
      const evals = h.session.calls.filter((c) => c.method === "Debugger.evaluateOnCallFrame");
      assert.equal(evals.length, 1);
      assert.deepEqual(evals[0].params, {
        callFrameId: "REPLY_FRAME",
        expression: api.markerReplyExpression,
        returnByValue: true,
        throwOnSideEffect: true,
        silent: true,
      });
    });
});

test("known reason at the wrong literal or dynamic site is not counted", async () => {
  for (const [index, site] of [
    [12, 0],
    [0, 1],
    [7, 1],
    [1, 2],
  ])
    await using({}, async (h) => {
      await pause(h, "reply", index, site);
      await h.diagnostic.stop();
      const r = h.diagnostic.report();
      assert.equal(r.valid, false);
      assert.deepEqual(r.markerCauses, emptyCauses());
      assert.ok(r.errors.length > 0);
      assert.equal(JSON.stringify(r).includes("PUBLIC_PROTOCOL_ERROR"), false);
    });
});

test("sourceText minus-one is a shape failure; invalid evaluations never count", async () => {
  await using({}, async (h) => {
    await pause(h, "text", -1);
    await h.diagnostic.stop();
    assert.deepEqual(h.diagnostic.report().errors, ["MARKER_TEXT_SHAPE_UNKNOWN"]);
    assert.deepEqual(h.diagnostic.report().markerCauses, emptyCauses());
  });
  await using({}, async (h) => {
    await pause(h, "reply", -1);
    await h.diagnostic.stop();
    assert.deepEqual(h.diagnostic.report().errors, ["MARKER_REPLY_SHAPE_UNKNOWN"]);
    assert.deepEqual(h.diagnostic.report().markerCauses, emptyCauses());
  });
  for (const kind of ["text", "reply"])
    for (const value of [undefined, null, false, "0", [0], NaN, 1.5, kind === "text" ? 4 : 15])
      await using({}, async (h) => {
        await pause(h, kind, value);
        await h.diagnostic.stop();
        assert.equal(h.diagnostic.report().valid, false);
        assert.deepEqual(h.diagnostic.report().markerCauses, emptyCauses());
      });
});

test("exception details stay private and failed evaluation resumes without collecting causes", async () => {
  await using({}, async (h) => {
    h.session.evaluation = {
      exceptionDetails: {
        text: "PUBLIC_SENTINEL_EXCEPTION",
        exception: { description: "PUBLIC_SENTINEL_EXCEPTION" },
      },
      result: { value: 2 },
    };
    h.session.emit("Debugger.paused", eventFor(h, "text"));
    await tick();
    await h.diagnostic.stop();
    const r = h.diagnostic.report();
    assert.equal(r.valid, false);
    assert.deepEqual(r.markerCauses, emptyCauses());
    assert.equal(JSON.stringify(r).includes("PUBLIC_SENTINEL_EXCEPTION"), false);
    assert.ok(h.session.calls.some((c) => c.method === "Debugger.resume"));
  });
});

test("reply requires three exact frames, excluding getters, other sites and direct callers", async () => {
  const ao = observedOracle(observedSource),
    bo = bridgeOracle(bridgeSource);
  const mutations = [
    (e) => {
      e.callFrames.length = 2;
    },
    (e) => {
      e.callFrames[2] = frame(parserId, 0, "WRONG_CALLER");
    },
    (e) => {
      e.callFrames[2] = frame(observedId, ao.text.start, "WRONG_CALLER");
    },
    (e) => {
      e.callFrames[2] = frame(observedId, ao.caller.end, "END_CALLER");
    },
    (e) => {
      e.callFrames[1] = frame(bridgeId, bo.calls[0].end, "END_SITE");
    },
    (e) => {
      e.callFrames[1] = frame(observedId, ao.caller.start, "WRONG_SITE");
    },
    (e) => {
      e.callFrames[0] = frame(bridgeId, bo.getter.start, "GETTER_FRAME");
    },
  ];
  for (const alter of mutations)
    await using({}, async (h) => {
      await pause(h, "reply", 0, 0, alter);
      await h.diagnostic.stop();
      const r = h.diagnostic.report();
      assert.equal(r.valid, false);
      assert.deepEqual(r.markerCauses, emptyCauses());
      assert.ok(
        r.errors.includes("MARKER_CAUSE_CALLER_UNKNOWN") ||
          r.errors.includes("OBSERVATION_INVALID"),
      );
      assert.equal(
        h.session.calls.filter((c) => c.method === "Debugger.evaluateOnCallFrame").length,
        0,
      );
    });
  await using({}, async (h) => {
    await pause(h, "reply", 0, 0, (e) => {
      e.callFrames.length = 2;
    });
    await h.diagnostic.stop();
    assert.ok(h.diagnostic.report().errors.includes("MARKER_CAUSE_CALLER_UNKNOWN"));
  });
});

test("text break rejects assignment, preceding whitespace, exclusive end and wrong-script pause frames", async () => {
  const ao = observedOracle(observedSource);
  const assignment = only(
    all(
      ao.file,
      (node) => ts.isBinaryExpression(node) && compact(node, ao.file) === "sourceText=true",
    ),
  );
  for (const [id, offset] of [
    [observedId, assignment.getStart(ao.file)],
    [observedId, ao.text.start - 1],
    [observedId, ao.text.end],
    [bridgeId, 0],
  ])
    await using({}, async (h) => {
      await pause(h, "text", 2, 0, (e) => {
        e.callFrames[0] = frame(id, offset, "NOT_TEXT_BREAK");
      });
      await h.diagnostic.stop();
      assert.equal(h.diagnostic.report().valid, false);
      assert.deepEqual(h.diagnostic.report().markerCauses, emptyCauses());
      assert.equal(
        h.session.calls.filter((c) => c.method === "Debugger.evaluateOnCallFrame").length,
        0,
      );
    });
});

test("stop checks missing text continue, unmatched text continue and excess reply counts", async () => {
  for (const action of [
    (h) => pause(h, "text", 2),
    (h) => pause(h, 9),
    (h) => pause(h, "reply", 0),
  ])
    await using({}, async (h) => {
      await action(h);
      await h.diagnostic.stop();
      assert.equal(h.diagnostic.report().valid, false);
      assert.ok(h.diagnostic.report().errors.includes("MARKER_CAUSE_INCONSISTENT"));
    });
  await using({}, async (h) => {
    await pause(h, 10);
    await h.diagnostic.stop();
    assert.equal(
      h.diagnostic.report().valid,
      true,
      "verified marker-ID mismatch may have no reply",
    );
  });
});

test("fixed counters allow 65 causes without consuming legacy condition or snapshot arrays", async () => {
  await using({}, async (h) => {
    for (let i = 0; i < 65; i++) await textPair(h, 2);
    await h.diagnostic.stop();
    const r = h.diagnostic.report();
    assert.equal(r.valid, true);
    assert.equal(r.events, 130);
    assert.deepEqual(r.markerCauses, { sourceText: [0, 0, 65, 0], inspect: zeros(15) });
    assert.deepEqual(r.conditions, []);
    assert.deepEqual(r.snapshots, []);
  });
});

test("shared event limit disables and detaches; invalid partial causes are not revalidated", async () => {
  await using({ options: { maxEvents: 2 } }, async (h) => {
    await textPair(h, 2);
    await pause(h, "text", 2);
    await h.diagnostic.stop();
    const r = h.diagnostic.report();
    assert.equal(r.valid, false);
    assert.deepEqual(r.errors, ["EVENT_LIMIT"]);
    assert.equal(r.events, 3);
    assert.equal(h.session.detaches, 1);
    assert.ok(h.session.calls.some((c) => c.method === "Debugger.disable"));
  });
});

test("cause options enforce marker dependency, pdf producer pin and boolean option", async () => {
  needApi();
  for (const options of [
    { markerDetails: false },
    { markerCauseDetails: "yes" },
    { pdfStructureSource: undefined },
    { pdfStructureSource: pdfStructureSource + "\n" },
    { maxEvents: 2001 },
  ])
    await assert.rejects(attach({ options }), /PARSER_DIAGNOSTIC_PREMISE/);
});

test("cause start rejects missing/mismatched served bridge and getter breakpoint placement", async () => {
  needApi();
  for (const config of [
    { emitBridge: false },
    { fault: "reply-getter-location" },
    { expectedBridge: undefined },
    { expectedBridge: bridgeSource + "\n" },
  ]) {
    const h = await attach(config);
    try {
      await assert.rejects(
        h.diagnostic.start({
          expectedCompiled: source,
          expectedObserved: observedSource,
          expectedBridge: Object.hasOwn(config, "expectedBridge")
            ? config.expectedBridge
            : bridgeSource,
        }),
        /PARSER_DIAGNOSTIC_PREMISE/,
      );
      assert.equal(h.diagnostic.report().stopped, true);
      assert.equal(h.session.detaches, 1);
    } finally {
      await h.diagnostic.stop();
    }
  }
});

test("duplicate bridge identity invalidates and query-string bridge cannot satisfy page target", async () => {
  needApi();
  const h = await attach();
  try {
    h.session.emit("Debugger.scriptParsed", {
      scriptId: "public-duplicate",
      url: origin + "/lib/trace/record-extract/two-pass-pixel-bridge.ts",
    });
    await assert.rejects(
      h.diagnostic.start({
        expectedCompiled: source,
        expectedObserved: observedSource,
        expectedBridge: bridgeSource,
      }),
      /PARSER_DIAGNOSTIC_PREMISE/,
    );
  } finally {
    await h.diagnostic.stop();
  }
  const q = await attach({ emitBridge: false });
  try {
    q.session.emit("Debugger.scriptParsed", {
      scriptId: bridgeId,
      url: origin + "/lib/trace/record-extract/two-pass-pixel-bridge.ts?wrong",
    });
    await assert.rejects(
      q.diagnostic.start({
        expectedCompiled: source,
        expectedObserved: observedSource,
        expectedBridge: bridgeSource,
      }),
      /PARSER_DIAGNOSTIC_PREMISE/,
    );
  } finally {
    await q.diagnostic.stop();
  }
});

test("off default and explicit false retain the frozen report and breakpoint set", async () => {
  const expected = {
    compiledSha256: sha(source),
    observedCompiledSha256: sha(observedSource),
    ready: true,
    valid: true,
    stopped: true,
    events: 0,
    errors: [],
    sites: [],
    snapshots: [],
    conditions: [],
    anchorSites: [],
    markers: { counts: zeros(13), filteredOutOfScope: 0 },
  };
  for (const options of [
    {},
    { markerCauseDetails: false, pdfStructureSource: "IGNORED_PUBLIC_VALUE" },
  ])
    await using({ cause: false, options }, async (h) => {
      await h.diagnostic.stop();
      assert.deepEqual(h.diagnostic.report(), expected);
      assert.equal(h.session.breakpoints.size, 16);
      assert.equal(
        [...h.session.breakpoints.values()].filter((p) => p.scriptId === bridgeId).length,
        0,
      );
      assert.equal(
        h.session.calls.filter(
          (c) => c.method === "Debugger.getScriptSource" && c.params.scriptId === bridgeId,
        ).length,
        0,
      );
    });
});

for (const fault of [
  "Debugger.evaluateOnCallFrame",
  "Debugger.resume",
  "Debugger.removeBreakpoint",
])
  test("cause lifecycle handles " + fault + " failure without protocol text leak", async () => {
    await using({ fault }, async (h) => {
      await textPair(h, 2);
      await h.diagnostic.stop();
      const r = h.diagnostic.report();
      assert.equal(r.valid, false);
      assert.equal(h.session.detaches, 1);
      assert.equal(JSON.stringify(r).includes("PUBLIC_PROTOCOL_ERROR"), false);
    });
  });

test("queued cause is drained by stop, and detached late events cannot mutate the completed report", async () => {
  await using({}, async (h) => {
    h.session.evaluation = { result: { value: 2 } };
    h.session.emit("Debugger.paused", eventFor(h, "text"));
    h.session.emit("Debugger.paused", eventFor(h, 9));
    await h.diagnostic.stop();
    const before = h.diagnostic.report();
    assert.equal(before.valid, true);
    assert.deepEqual(before.markerCauses.sourceText, [0, 0, 1, 0]);
    h.session.emit("Debugger.paused", eventFor(h, "reply"));
    h.session.emit("Debugger.scriptParsed", {
      scriptId: "late",
      url: origin + "/lib/trace/record-extract/two-pass-pixel-bridge.ts",
    });
    await tick();
    assert.deepEqual(h.diagnostic.report(), before);
  });
});
