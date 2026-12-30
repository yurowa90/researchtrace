import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import { orderedHeaderCandidate } from "../scripts/p8-ordered-header-candidate.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const id = resolve(root, "lib/trace/record-extract/two-pass-pixel-bridge.ts");
const support = resolve(root, "lib/trace/record-extract/page-support.ts");
const raw = readFileSync(id, "utf8");
const local = { command: "serve", server: { hmr: false, host: "127.0.0.1" } };
function candidate(config = local) {
  const c = orderedHeaderCandidate({ root, enabled: true });
  c.configResolved(config);
  return c;
}
test("ordered replay is pinned, local, opt-in and single-use", () => {
  assert.equal(orderedHeaderCandidate({ root }).transform(raw, id), undefined);
  for (const config of [
    { ...local, command: "build" },
    { ...local, server: { ...local.server, hmr: true } },
    { ...local, server: { ...local.server, host: "0.0.0.0" } },
  ])
    assert.throws(() => candidate(config).transform(raw, id), /PREMISE/);
  for (const file of [id, support]) {
    const src = readFileSync(file, "utf8");
    assert.throws(() => candidate().transform(src + " ", file), /PREMISE/);
    assert.throws(() => candidate().transform(src, file + "?alt"), /PREMISE/);
    const c = candidate();
    c.transform(src, file);
    assert.throws(() => c.assertApplied(), /MISSING/);
    assert.throws(() => c.transform(src, file), /PREMISE/);
  }
});
test("the ordered observation cannot by itself register a marker and charges the entire plan", () => {
  const c = candidate();
  c.transform(readFileSync(support, "utf8"), support);
  const { code } = c.transform(raw, id);
  c.assertApplied();
  assert.ok(code.includes('if (group.replayIds) return reply("refuse", "header-proof-required")'));
  const budget = code.slice(
    code.indexOf("          group.peak ="),
    code.indexOf("          groupPool += initialRetained;"),
  );
  assert.equal(budget.split("replayCount").length - 1, 5);
  assert.ok(!budget.includes("group.members.length"));
  assert.ok(code.includes("if (group.textOverlap) return reply"));
  assert.ok(code.includes("const axisIds = group.members.filter"));
  assert.ok(code.includes("group.observer.verifyFinal();"));
});
test("only the complete source-proof stack can opt in to header binding", async () => {
  const { createOwnedSourceCandidate } = await import("../scripts/p8-owned-source-candidate.mjs");
  const { createPlannerPhaseCandidate } = await import("../scripts/p8-planner-phase-candidate.mjs");
  const opts = { root, enabled: true };
  const owned = await createOwnedSourceCandidate(opts);
  const phase = createPlannerPhaseCandidate({
    ...opts,
    passHeadroom: true,
    deferHelper: true,
    skipBlankBytes: true,
    exclusiveInk: true,
  });
  const linked = (extra = {}) => orderedHeaderCandidate({ ...opts, bindHeader: true, ...extra });
  const plugin = linked();
  for (const p of [owned, phase, plugin]) p.configResolved(local);
  const reader = resolve(root, "lib/trace/record-extract/observed-read.ts");
  const rawReader = readFileSync(reader, "utf8");
  assert.throws(() => plugin.transform(rawReader, reader), /PREMISE/);
  assert.throws(() => plugin.transform(raw, id), /PREMISE/);
  const pinnedReader = owned.transform(rawReader, reader).code;
  const pinnedBridge = phase.transform(owned.transform(raw, id).code, id).code;
  assert.equal(candidate().transform(pinnedReader, reader), undefined);
  assert.throws(() => plugin.transform(pinnedReader + " ", reader), /PREMISE/);
  plugin.transform(readFileSync(support, "utf8"), support);
  const bridgeCode = plugin.transform(pinnedBridge, id).code;
  assert.throws(() => plugin.assertApplied(), /MISSING/);
  const readerCode = plugin.transform(pinnedReader, reader).code;
  plugin.assertApplied();
  const exact = linked({ packBackdrop: true });
  exact.configResolved(local);
  const supportCode = exact.transform(readFileSync(support, "utf8"), support).code;
  assert.ok(supportCode.includes("bytes * 14 + metadata"));
  assert.ok(supportCode.includes("const changes = new Uint8Array(area)"));
  assert.ok(!supportCode.includes("if (l) affected.push(offset / 4)"));
  const pinned = exact.transform(pinnedBridge, id).code;
  assert.equal(pinned.split("pageBytes * 14 + 4096").length - 1, 3);
  assert.ok(!pinned.includes("pageBytes * 19 + 4096"));
  assert.ok(bridgeCode.includes("pageBytes * 19 + 4096"));
  const tight = linked({ packBackdrop: true, tightBackdrop: true });
  tight.configResolved(local);
  const narrow = tight.transform(readFileSync(support, "utf8"), support).code;
  assert.ok(narrow.includes("peakLimit === bytes * 6 + metadata ? 6 : 11.25"));
  const bridgeTight = tight.transform(pinnedBridge, id).code;
  assert.ok(bridgeTight.includes("witnessGroups.length && backdropPool"));
  assert.ok(bridgeTight.includes("backdropActivePool -= delta;"));
  assert.ok(bridgeTight.includes("release(delta);"));
  assert.ok(bridgeTight.includes("pageBytes * (witnessGroups.length ? 6 : 11.25) + 4096"));
  assert.ok(narrow.includes("if (scratches.size !== 0) fail();"));
  assert.ok(
    narrow.includes("const liveFrames = requiredPeak <= bytes * 11.25 + metadata ? 5 : 7;"),
  );
  const selection = bridgeTight.indexOf("const plannedAvailable = maxPeak - selectionResident();");
  const guard = bridgeTight.indexOf("if (!Number.isSafeInteger(available)", selection);
  assert.ok(selection >= 0 && guard > selection);
  const capacity = Function(
    "opt",
    `const {paintAt=2, pending=false, preambleEvent=false, backdropWindow=true, backdropReady=false, backdropHeld=0, backdropSupport,backdropObservation,resident=90}=opt;
   const maxPeak=100,paints=[1,2],selectionResident=()=>resident+15;
   ${bridgeTight.slice(selection, guard)}
   return available;`,
  );
  assert.equal(capacity({}), 10);
  assert.equal(capacity({ resident: 70 }), 15);
  assert.equal(capacity({ resident: 101 }), -1);
  for (const remaining of [
    { paintAt: 1 },
    { pending: true },
    { preambleEvent: true },
    { backdropWindow: false },
    { backdropHeld: 1 },
    { backdropReady: true },
    { backdropSupport: {} },
    { backdropObservation: {} },
  ])
    assert.equal(capacity(remaining), -5);
  const start = narrow.indexOf("const liveFrames = requiredPeak");
  const end = narrow.indexOf("const changed=new Array<number>", start);
  assert.ok(start >= 0 && end > start);
  const gate = Function(
    "area",
    "dc",
    "uc",
    "lc",
    "const bytes=4*area,metadata=4096,requiredPeak=bytes*6+metadata,LIMIT='LIMIT';" +
      narrow.slice(start, end),
  );
  // After scratch disposal, even three full lists must fit on normal pages.
  assert.ok(bridgeTight.includes("const delta=5.25 * pageBytes;"));
  assert.ok(
    bridgeTight.includes("backdropActivePool = pageBytes * 11.25 + 4096 + maxReferenceRetained;"),
  );
  assert.ok(!bridgeTight.includes("pageBytes * 14 + 4096"));
  const full = Function(
    "area",
    "dc",
    "uc",
    "lc",
    "const bytes=4*area,metadata=4096,requiredPeak=bytes*11.25+metadata,LIMIT='LIMIT';" +
      narrow.slice(start, end),
  );
  full(100, 100, 100, 100);
  full(1, 1, 1, 1);
  full(97, 97, 97, 97);
  assert.throws(() => full(100, 100, 100, 101), /LIMIT/);
  gate(8, 1, 1, 1);
  for (const v of [
    [2, 1, 1],
    [1, 2, 1],
    [1, 1, 2],
  ])
    assert.throws(() => gate(8, ...v), /LIMIT/);
  assert.throws(() => gate(7, 1, 1, 1), /LIMIT/);
  assert.ok(bridgeCode.includes("!sourceProofParity ||"));
  assert.ok(bridgeCode.includes("group.textOverlap || !group.complete"));
  assert.ok(
    readerCode.includes("!blank && minimumBorder && precedingAxes.has(id) && !upperHits.has(id)"),
  );
  assert.ok(readerCode.includes("!blank && evidence.borders.has(id) && !precedingAxes.has(id)"));
  assert.ok(readerCode.includes("dashedCellEdge(pen, geometryRow.segments, boxes, step)"));
  assert.ok(readerCode.includes("(blank && evidence.borders.has(id) && !precedingAxes.has(id)"));
  assert.ok(readerCode.includes("dashedCellEdge(pen, geometryRow.segments, boxes, step, true,"));
  assert.ok(readerCode.includes("neighbor => rectangleEdges(evidence.edges,neighbor)"));
  assert.ok(readerCode.includes("box[1]<headerTop && precedingAxes.has(id)"));
  assert.ok(bridgeCode.includes("header[n]!==id"));
  assert.ok(bridgeCode.includes("group.whiteInk?.has(id)===true"));
  assert.ok(readerCode.includes("!ownedAdjacent.has(id)"));
  assert.ok(readerCode.includes("expectedRelevant && glyph.paints.length===1 && paint.bbox"));
  assert.ok(readerCode.includes("if (sourceText !== !!header) continue;"));
  assert.ok(
    readerCode.indexOf("if (!boundaries) continue;") <
      readerCode.indexOf("headerGlyphs.add(glyph)"),
  );
  assert.ok(readerCode.includes("!blank && headerFills.has(id)"));
  assert.ok(readerCode.includes("blank || (!headerGlyphs.has(row.paintId)"));
});

test("overlap helper deferral requires the local source-bound reader", () => {
  for (const opts of [
    { packBackdrop: true, tightBackdrop: true },
    { enabled: true, bindHeader: true, tightBackdrop: true },
    { enabled: true, bindHeader: true, packBackdrop: true, tightBackdrop: 1 },
    { packBackdrop: true },
    { enabled: true, bindHeader: true, packBackdrop: 1 },
    { overlapHelpers: true },
    { enabled: true, overlapHelpers: true },
    { enabled: true, bindHeader: true, overlapHelpers: 1 },
  ]) {
    assert.throws(() => orderedHeaderCandidate({ root, ...opts }), /MODE/);
  }
});

test("the bounded marker variant requires the exact linked phase with all guards", async () => {
  const { createOwnedSourceCandidate } = await import("../scripts/p8-owned-source-candidate.mjs");
  const { createPlannerPhaseCandidate } = await import("../scripts/p8-planner-phase-candidate.mjs");
  const opts = { root, enabled: true };
  const owned = await createOwnedSourceCandidate(opts);
  const phase = createPlannerPhaseCandidate({
    ...opts,
    passHeadroom: true,
    deferHelper: true,
    skipBlankBytes: true,
    boundMarkedPixels: true,
    exclusiveInk: true,
  });
  const header = orderedHeaderCandidate({
    ...opts,
    bindHeader: true,
    packBackdrop: true,
    tightBackdrop: true,
    overlapHelpers: true,
  });
  for (const plugin of [owned, phase, header]) plugin.configResolved(local);
  const input = phase.transform(owned.transform(raw, id).code, id).code;
  assert.throws(
    () => header.transform(input.replace("x <= maxCol + 1", "x < maxCol"), id),
    /PREMISE/,
  );
  const linked = orderedHeaderCandidate({
    ...opts,
    bindHeader: true,
    overlapHelpers: true,
    packBackdrop: true,
    tightBackdrop: true,
    meterReplay: true,
  });
  linked.configResolved(local);
  const metered = linked.transform(input, id).code;
  assert.equal(metered.split("beginMeteredCapturedGroupObservation").length - 1, 3);
  assert.ok(metered.includes("chargeReplay: visitMarker"));
  assert.ok(metered.includes("visits: group.visitBudget"));
  assert.ok(metered.includes("group.visitBudget > 8_000_000"));
  assert.ok(!metered.includes("visitMarker(group.visitBudget);"));
  const { default: ts } = await import("typescript");
  const start = metered.indexOf("let markerColors:");
  const end = metered.indexOf("type Edge =", start);
  assert.ok(start >= 0 && end > start);
  const build = new Function(
    "paints",
    "visitMarker",
    "reserve",
    "release",
    "retainMarker",
    ts.transpile(metered.slice(start, end) + "\nreturn colorOf;", {
      target: ts.ScriptTarget.ESNext,
    }),
  );
  let visits = 0,
    live = 0,
    retained = 0;
  const signature = JSON.stringify({
    properties: { strokeStyle: "#000000" },
    metadata: "x".repeat(5000),
  });
  const color = build(
    [{ signature }, { signature: "{}" }, { signature: "{" }],
    (n = 1) => (visits += n),
    (n) => (live += n),
    (n) => (live -= n),
    (n) => (retained += n),
  );
  assert.equal(color(0), "#000000");
  assert.equal(live, 0);
  const initial = retained;
  assert.equal(initial, 128 + 64 + "#000000".length * 2);
  assert.equal(color(0), "#000000");
  assert.equal(visits, signature.length + 2);
  assert.equal(retained, initial);
  assert.equal(color(1), "");
  assert.equal(color(1), "");
  assert.equal(visits, signature.length + 6);
  assert.throws(() => color(2), SyntaxError);
  assert.throws(() => color(2), SyntaxError);
  assert.equal(live, 0);
  let charges = 0;
  const refused = build(
    [{ signature }],
    () => {},
    () => {},
    () => {},
    () => {
      if (++charges > 1) throw Error("limit");
    },
  );
  assert.throws(() => refused(0), /limit/);
  assert.throws(() => refused(0), /limit/);
  const { code } = header.transform(input, id);
  assert.ok(code.includes("visitMarker(group.visitBudget);"));
  assert.ok(code.includes("x <= maxCol + 1"));
  assert.ok(code.includes("sourceProofParity"));
});

test("local replay work must be charged before use against both group and page limits", async () => {
  const { default: ts } = await import("typescript");
  for (const options of [
    { meterReplay: 1 },
    { meterReplay: true },
    { meterReplay: true, enabled: true },
  ])
    assert.throws(() => orderedHeaderCandidate({ root, ...options }), /MODE/);
  const opts = {
    root,
    enabled: true,
    bindHeader: true,
    overlapHelpers: true,
    packBackdrop: true,
    tightBackdrop: true,
    meterReplay: true,
  };
  const plugin = orderedHeaderCandidate(opts);
  plugin.configResolved(local);
  const code = plugin.transform(readFileSync(support, "utf8"), support).code;
  assert.ok(code.includes("export function beginMeteredCapturedGroupObservation("));
  const start = code.indexOf("const chargeReplay = data<");
  const end = code.indexOf("// No input-wide key enumeration", start);
  assert.ok(start > 0 && end > start);
  const group = new Function(
    "input",
    "visitLimit",
    "data",
    "fail",
    "LIMIT",
    ts.transpile(code.slice(start, end) + "\nreturn visit;", { target: ts.ScriptTarget.ESNext }),
  );
  const fail = () => {
    throw Error("absent");
  };
  const init = (input, limit) => group(input, limit, (o, k) => o[k], fail, "group");
  assert.throws(() => init({}, 100), /absent/);
  let remaining = 10;
  const input = {
    chargeReplay(n) {
      if (n > remaining) throw Error("page");
      remaining -= n;
    },
  };
  const a = init(input, 7),
    b = init(input, 7);
  a(6);
  b(2);
  assert.equal(remaining, 2);
  for (const size of [-1, 0.5, NaN, Infinity, 2]) assert.throws(() => a(size), /group/);
  assert.equal(remaining, 2);
  assert.throws(() => b(3), /page/);
  a();
  b();
  assert.equal(remaining, 0);
  assert.throws(() => a(), /group/);
  assert.throws(() => b(), /page/);
});
