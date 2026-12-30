import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import ts from "typescript";
import { createOwnedSourceCandidate } from "../scripts/p8-owned-source-candidate.mjs";
import { createPlannerCompactCandidate } from "../scripts/p8-planner-compact-candidate.mjs";
import { createPlannerOpaqueSharingCandidate } from "../scripts/p8-planner-opaque-sharing-candidate.mjs";

const root = process.cwd(),
  dir = resolve(root, "lib/trace/record-extract");
const bid = resolve(dir, "two-pass-pixel-bridge.ts"),
  pid = resolve(dir, "text-composition-plan.ts");
const config = { server: { hmr: false } },
  opts = { root, enabled: true };
const owned = await createOwnedSourceCandidate(opts);
const compact = await createPlannerCompactCandidate({
  ...opts,
  preserveSelection: true,
  retirePrefix: true,
  retireValidationOnly: true,
});
const sharing = await createPlannerOpaqueSharingCandidate(opts);
for (const plugin of [owned, compact, sharing]) plugin.configResolved(config);
const bridge = owned.transform(await readFile(bid, "utf8"), bid).code;
const planner = sharing.transform(
  compact.transform(await readFile(pid, "utf8"), pid).code,
  pid,
).code;
const { createPlannerPhaseCandidate: create } =
  await import("../scripts/p8-planner-phase-candidate.mjs").catch((error) => {
    if (error.code !== "ERR_MODULE_NOT_FOUND") throw error;
    return {};
  });
const phase = create?.(opts);
phase?.configResolved(config);
const updatedBridge = phase?.transform(bridge, bid).code ?? bridge;
const updatedPlanner = phase?.transform(planner, pid).code ?? planner;
phase?.assertApplied();

function compile(source) {
  const result = ts.transpileModule(source, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  });
  assert.equal(result.diagnostics.length, 0);
  const mod = {};
  new Function("exports", result.outputText)(mod);
  return mod;
}
function fixture() {
  const state = {
    fontRef: "F",
    fontSize: 10,
    fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
    deviceTextMatrix: [1, 0, 0, -1, 0, 4],
    hscale: 1,
    charSpacing: 0,
    wordSpacing: 0,
    rise: 0,
    mode: 0,
    fillAlpha: 1,
    strokeAlpha: 1,
  };
  const range = (start) => Array.from({ length: 32 }, (_, i) => i + start);
  return [
    [310.12499625, 2.8749997499999997, 312.999996, [...range(88), ...range(408)]],
    [312.999996, 5.7499994999999995, 318.7499955, [...range(119), ...range(440)]],
  ].map(([x, a, end, support], i) => ({
    source: { paintId: i, operatorOrder: 12, callOrdinal: i, glyphOrdinal: i, kind: "text-fill" },
    sourceSlot: {
      rawIndex: i,
      glyphWidth: a * 100,
      origin: [x, 3],
      advance: [a, 0],
      end: [end, 3],
      tjBefore: [],
      state,
    },
    signature: "same-native-state",
    support,
    clipped: support.slice(),
    opaqueOverwritePixels: support.filter((p) => p !== 119),
    fullyClearedPixels: [],
    pageBoundaryContact: false,
  }));
}
// Execute the exact bridge call and both finally blocks. Only the enclosing
// native passes and the parent ledger are replaced by the fixture.
function harness(src, planSrc) {
  const block = src.slice(
    src.indexOf("const plannerInputBytes ="),
    src.indexOf("// Select only from the first native/support pass."),
  );
  assert.ok(block.includes("release(plannerInputBytes)"));
  const api = compile(planSrc);
  const { run } = compile(`export function run(env){
 const {paints,planTextCompositions,planInPhase,groupTransientPeak,groupPool,witnessPool,backdropPool,backdropWindow,backdropHeld,backdropSupport,backdropObservation,witnessObservation,active,disposed}=env;
 const support={paints},width=80,height=8,PEAK_LIMIT=128*2**20,maxPeak=env.maxPeak,COMPOSITION_CALL_VISIT_LIMIT=env.visits,COMPOSITION_VISIT_LIMIT=8000000;
 let resident=maxPeak-env.free-paints.length*96, compositionVisits=0;
 const reserve=n=>{if(n<0||n>maxPeak-resident)throw Error("parent overflow");resident+=n;env.ledger.push(n)};
 const release=n=>{resident-=n;env.ledger.push(-n)};
 ${block}
 return plan;
 }`);
  return (free, loan = 0, overrides = {}) => {
    const paints = fixture(),
      before = structuredClone(paints);
    const env = {
      ...api,
      paints,
      ledger: [],
      free,
      active: true,
      maxPeak: 128 * 2 ** 20,
      visits: 8000000,
      groupTransientPeak: loan,
      groupPool: loan + 100,
      backdropPool: 0,
      witnessPool: 0,
      backdropHeld: 0,
      ...overrides,
    };
    const n = env.paints.length * 96,
      w = Math.min(env.free, 128 * 2 ** 20);
    try {
      return run(env);
    } finally {
      assert.deepEqual(env.ledger, [n, w, -w, -n]);
      assert.deepEqual(paints, before);
    }
  };
}
const old = harness(bridge, planner),
  candidate = harness(updatedBridge, updatedPlanner);
const limit = /PDF_RASTER_LIMIT/;
test("baseline and no available scratch retain the refusal", () => {
  assert.throws(() => old(8500, 2000), limit);
  assert.throws(() => candidate(8500), limit);
  assert.throws(() => candidate(8500, 1787), limit);
  assert.deepEqual(old(10288).pairs, [{ earlierPaintId: 0, laterPaintId: 1, pixels: [119] }]);
});
test("an exact idle reservation suffices and does not change the visit cutoff", () => {
  const expected = old(10288);
  assert.deepEqual(candidate(8500, 1788), expected);
  assert.deepEqual(candidate(8500, 1788, { visits: expected.stats.visits }), expected);
  assert.throws(() => candidate(8500, 1788, { visits: expected.stats.visits - 1 }), limit);
  assert.deepEqual(candidate(8500, 0, { backdropPool: 1788 }), expected);
  assert.deepEqual(candidate(8500, 0, { witnessPool: 1788 }), expected);
});
test("future reservations must be inactive and inside the parent's ledger", () => {
  for (const state of [
    { active: false },
    { disposed: true },
    { backdropHeld: 1 },
    { backdropObservation: {} },
    { witnessObservation: {} },
    { backdropSupport: {} },
    { backdropWindow: true },
    { groupPool: 1 },
    { witnessPool: -1 },
    { witnessPool: NaN },
    { backdropPool: 128 * 2 ** 20 },
  ])
    assert.throws(() => candidate(8500, 2000, state), limit);
});
test("retained output must fit original space, including empty result", () => {
  assert.throws(() => candidate(151, 20000), limit);
  assert.deepEqual(candidate(152, 20000), old(10288));
  const single = { paints: fixture().slice(0, 1) };
  assert.throws(() => candidate(63, 20000, single), limit);
  assert.deepEqual(candidate(64, 20000, single), old(20000, 0, single));
});
test("dense and band selection stay invariant, including at boundaries", () => {
  for (const w of [10288, 16071, 16072, 17271, 17272, 18315, 18316, 20000])
    assert.deepEqual(candidate(w, 30000), old(w));
  assert.deepEqual(candidate(128 * 2 ** 20, 5000, { maxPeak: 256 * 2 ** 20 }), old(128 * 2 ** 20));
});
test("changed upstream, partial application and HMR fail closed, off is inert", () => {
  assert.ok(create);
  const off = create({ root });
  assert.equal(off.transform(bridge, bid), undefined);
  off.assertApplied();
  const on = create(opts);
  assert.throws(() => on.configResolved({ server: { hmr: true } }));
  on.configResolved(config);
  for (const [source, id] of [
    [bridge, bid],
    [planner, pid],
  ]) {
    assert.throws(() => on.transform(source + " ", id));
    assert.throws(() => on.transform(source, id + "?raw"));
  }
  assert.throws(() => on.assertApplied());
  on.transform(planner, pid);
  assert.throws(() => on.assertApplied());
  for (const [src, id, changed] of [
    [bridge, bid, updatedBridge],
    [planner, pid, updatedPlanner],
  ]) {
    let inverse = changed;
    for (const { before, after } of [...phase.edits(id)].reverse()) {
      assert.equal(inverse.split(after).length, 2);
      inverse = inverse.replace(after, () => before);
    }
    assert.equal(inverse, src);
  }
});

test("a scratch loan cannot waive pixel validation or change the public API", () => {
  const input = {
    policy: "source-faithful",
    width: 80,
    height: 8,
    paints: fixture().map(({ pageBoundaryContact, ...p }) => ({
      ...p,
      boundaryContact: pageBoundaryContact,
    })),
    limits: { peakBytes: 8500, visits: 8000000 },
  };
  const api = compile(updatedPlanner);
  assert.throws(() => api.planTextCompositions(input, 20000), limit);
  for (const invalid of [-1, 0, NaN, 1.1, 8501])
    assert.throws(() => api.planInPhase(invalid, input), limit);
  const paints = fixture();
  paints[0].support[1] = paints[0].support[0];
  for (const attempt of [() => old(20000, 0, { paints }), () => candidate(8500, 20000, { paints })])
    assert.throws(attempt, /PDF_TEXT_COMPOSITION_NOT_VERIFIED/);
});
test("retained result accounting is cumulative across distinct pairs", () => {
  const second = fixture();
  for (const p of second) {
    p.source.paintId += 2;
    p.source.operatorOrder += 1;
    for (const key of ["support", "clipped", "opaqueOverwritePixels"])
      p[key] = p[key].map((n) => n + 80);
  }
  const paints = [...fixture(), ...second];
  const expected = old(40000, 0, { paints });
  assert.equal(expected.pairs.length, 2);
  const resultBytes = 2 * (64 + 8) + 4 * 8 + 64;
  assert.throws(() => candidate(resultBytes - 1, 40000, { paints }), limit);
  const actual = candidate(resultBytes, 40000, { paints });
  assert.deepEqual(actual.pairs, expected.pairs);
  assert.deepEqual(actual.eligiblePaintIds, expected.eligiblePaintIds);
});

function passGate(code) {
  const start = code.indexOf("const available = maxPeak - resident;");
  const end = code.indexOf("reserve(sparsePool);", start);
  assert.ok(start > 0 && end > start);
  return compile(`export function gate(availableBytes, overrides={}) {
 const {width,height,paints,pageBytes,backdropPool,backdropActivePool,backdropWindow,backdropHeld,backdropReady,backdropSupport,backdropObservation,passFixedBytes,preludeExtraPeak,helperHeld,measuringPrelude}={
 width:10,height:10,paints:[{}],pageBytes:400,backdropPool:13300,backdropActivePool:12500,backdropWindow:false,backdropHeld:0,backdropReady:false,passFixedBytes:1100,preludeExtraPeak:900,helperHeld:0,measuringPrelude:false,...overrides
 };
 const PEAK_LIMIT=128*2**20,maxPeak=PEAK_LIMIT,resident=maxPeak-availableBytes;
 const resourceError=()=>Error("PDF_RASTER_LIMIT");
 ${code.slice(start, end)}
 return sparsePool;
 }`).gate;
}
const oldGate = passGate(updatedBridge);
const stage = create({ ...opts, passHeadroom: true });
stage.configResolved(config);
const passBridge = stage.transform(bridge, bid).code;
const newGate = passGate(passBridge);
test("prelude can use only the reserved gap between backdrop peak and active lease", () => {
  // 1100 fixed + 66 sideband + 900 prelude. Gap = two 400-byte frames.
  assert.throws(() => oldGate(1800), limit);
  assert.equal(newGate(1800), 534);
  assert.equal(newGate(1266), 0);
  assert.throws(() => newGate(1265), limit);
  assert.equal(newGate(1466, { preludeExtraPeak: 400 }), 300);
});
test("headroom reuse never changes existing admission or an active lease", () => {
  for (const free of [2066, 2067, 2600, 9000, 50000]) assert.equal(newGate(free), oldGate(free));
  for (const overrides of [
    { backdropPool: 0, backdropActivePool: 0 },
    { backdropHeld: 1 },
    { backdropWindow: true },
    { backdropReady: true },
    { backdropSupport: {} },
    { backdropObservation: {} },
    { backdropPool: 13301 },
    { backdropActivePool: 0 },
    { backdropPool: NaN },
    { measuringPrelude: true },
  ])
    assert.throws(() => newGate(1800, overrides), limit);
  assert.throws(() => create({ ...opts, passHeadroom: 1 }));
  assert.ok(passBridge.includes("release(backdropPool);"));
  assert.ok(passBridge.includes("reserve(backdropActivePool);"));
});

function demandHarness(code) {
  const slice = (a, b) => {
    const i = code.indexOf(a),
      j = code.indexOf(b, i);
    assert.ok(i > 0 && j > i);
    return code.slice(i, j);
  };
  return compile(`export function setup(free=630158, extras={}) {
 const {width,height,paints,pageBytes,backdropPool,backdropActivePool,backdropWindow,backdropHeld,backdropReady,backdropSupport,backdropObservation,passFixedBytes,preludeExtraPeak,witnessGroups,measuringPrelude}={
 width:500,height:1002,paints:Array(1617),pageBytes:2004000,backdropPool:42093400,backdropActivePool:38085400,backdropWindow:false,backdropHeld:0,backdropReady:false,passFixedBytes:6763096,preludeExtraPeak:4011698,witnessGroups:[],measuringPrelude:false,...extras
 };
 const PEAK_LIMIT=128*2**20,maxPeak=PEAK_LIMIT,pairs=[];
 let resident=maxPeak-free,closeHelperReservation;
 const resourceError=()=>Error("PDF_RASTER_LIMIT"),reject=()=>{throw Error("REJECT")};
 const reserve=n=>{if(n>maxPeak-resident)throw resourceError();resident+=n};
 const release=n=>{resident-=n};
 ${slice("let helperHeld = 0,", "const numericProbe =")}
 helperHeld=8017288;
 ${slice("const available = maxPeak - resident;", "reserve(sparsePool);")}
 return {sparsePool,free:()=>maxPeak-resident,hold:reserve,closeProbe,closeHelperReservation,
 open(helperPeak,dispose=()=>{}){
 const next={probe:{dispose}};
 ${slice("if (helperPeak > helperHeld - helperActive)", " // The shared resident ledger")}
 pairs.push(next);
 return next;
 }};
 }`).setup;
}
const deferred = create({ ...opts, passHeadroom: true, deferHelper: true });
deferred.configResolved(config);
const demandCode = deferred.transform(bridge, bid).code;
const setup = demandHarness(demandCode);
test("previously impossible pass may charge helpers only while live, without oversubscription", () => {
  assert.throws(() => demandHarness(passBridge)(), limit);
  const a = setup();
  assert.ok(a.sparsePool > 0);
  assert.equal(a.free(), 8647446);
  const first = a.open(3000000);
  const second = a.open(5017288);
  assert.throws(() => a.open(1), limit);
  a.closeProbe(first);
  a.closeProbe(first);
  assert.equal(a.free(), 3630158);
  a.closeProbe(second);
  a.closeHelperReservation();
  assert.equal(a.free(), 8647446);
});
test("refused claim does not leave a charge, disposal faults still release exactly once", () => {
  const a = setup();
  a.hold(8647445);
  assert.throws(() => a.open(2), limit);
  const bad = a.open(1, () => {
    throw Error("disposed");
  });
  assert.throws(() => a.closeHelperReservation(), /disposed/);
  a.closeProbe(bad);
  a.closeHelperReservation();
  assert.equal(a.free(), 1);
});
test("already admitted and witness passes keep their full reservation", () => {
  assert.throws(() => setup(630158, { witnessGroups: [{}] }), limit);
  assert.throws(() => setup(630158, { backdropWindow: true }), limit);
  const a = setup(14000000);
  assert.equal(a.free(), 14000000);
  const claim = a.open(500);
  assert.equal(a.free(), 14000000);
  a.closeProbe(claim);
  a.closeHelperReservation();
  assert.equal(a.free(), 22017288);
});

test("demand-only admission recovers at most one already released prelude frame", () => {
  // Earlier formula allowed 1,690,722 bytes in this synthetic example. The independent half-pool bound still applies.
  assert.equal(setup().sparsePool, 2319723);
  const first = setup(630158, { preludeExtraPeak: 2004000 });
  assert.ok(
    first.sparsePool <= 8647446 - 6763096 - (2 * Math.ceil((500 * 1002) / 8) + 1617 * 40) + 2004000,
  );
  assert.throws(() => setup(630158, { preludeExtraPeak: 2003999 }), limit);
});

function recordHarness(code, helperOnDemand = true) {
  const i = code.indexOf("const record = (value: unknown) => {");
  const end = code.indexOf("const before = (", i);
  assert.ok(i >= 0 && end > i);
  return compile(`export function traceTest(helperOnDemand){
 const trace=[], reject=()=>{throw Error("mismatch")}, resourceError=()=>Error("limit");
 let traceAt=0,pass=0,resident=0,peak=0;
 const reserve=n=>{resident+=n;peak=Math.max(peak,resident)},release=n=>{resident-=n;if(resident<0)throw Error("negative")};
 ${code.slice(i, end)}
 return {record,start(){pass=1},finish(){if(traceAt!==trace.length)reject()},stats(){return {trace:[...trace],resident,peak}}};
 }`).traceTest(helperOnDemand);
}
test("release matched trace payload only after comparison and retain the charged slots", () => {
  const rows = [{ type: "paint", v: "가상🚀" }, "", 0, false, null];
  for (const demand of [false, true]) {
    const a = recordHarness(demandCode, demand);
    rows.forEach(a.record);
    a.start();
    const before = a.stats();
    for (const [i, x] of rows.entries()) {
      a.record(x);
      assert.deepEqual(
        a.stats().trace,
        rows.map((r, j) => (demand && j <= i ? "" : JSON.stringify(r))),
      );
    }
    a.finish();
    assert.equal(a.stats().resident, demand ? 8 * rows.length : before.resident);
    assert.equal(a.stats().peak, before.resident + JSON.stringify(rows[0]).length * 2);
    assert.throws(() => a.record(null), /mismatch/);
  }
});
test("failed or missing trace entry keeps its own payload charged and fails verification", () => {
  const a = recordHarness(demandCode);
  a.record("one");
  a.record("two");
  a.start();
  a.record("one");
  assert.throws(() => a.finish(), /mismatch/);
  const before = a.stats();
  assert.throws(() => a.record("bad"), /mismatch/);
  assert.equal(a.stats().resident, before.resident);
  assert.deepEqual(a.stats().trace, before.trace);
});

function maskScan(code) {
  const end = code.indexOf(
    "release(maskBytes);",
    code.indexOf("group.ranges.push([y * width + start"),
  );
  const start = code.lastIndexOf("for (let y = 0; y < height; y++)", end);
  assert.ok(end > start && start >= 0);
  const scan = new Function(
    "mask",
    "width",
    "height",
    "group",
    "visitMarker",
    code.slice(start, end),
  );
  return (mask, width, height, limit = 8000000) => {
    const group = { ranges: [], area: 0 };
    let visits = 0;
    scan(mask, width, height, group, () => {
      if (++visits > limit) throw Error("PDF_RASTER_LIMIT");
    });
    return { group, visits };
  };
}

test("aligned marker scan charges every inspected byte and preserves the final sentinel", () => {
  const local = create({ ...opts, skipBlankBytes: true });
  local.configResolved(config);
  const scan = maskScan(local.transform(bridge, bid).code),
    base = maskScan(updatedBridge);
  const blank = new Uint8Array(128);
  assert.throws(() => base(blank, 1024, 1, 129), /PDF_RASTER_LIMIT/);
  assert.deepEqual(scan(blank, 1024, 1, 129), { group: { ranges: [], area: 0 }, visits: 129 });
  assert.throws(() => scan(blank, 1024, 1, 128), /PDF_RASTER_LIMIT/);
  assert.throws(() => scan(blank, 1024, 1, 0), /PDF_RASTER_LIMIT/);
  assert.throws(() => create({ ...opts, skipBlankBytes: 1 }));
});

test("marker scan matches original on partial, unaligned and split rows including every byte pattern", () => {
  const local = create({ ...opts, skipBlankBytes: true });
  local.configResolved(config);
  const scan = maskScan(local.transform(bridge, bid).code),
    base = maskScan(updatedBridge);
  for (const width of [1, 7, 8, 9, 15, 16, 17, 31, 32, 33, 65]) {
    for (let pattern = 0; pattern < 256; pattern++) {
      const mask = Uint8Array.from(
        { length: Math.ceil((width * 5) / 8) },
        (_, i) => [pattern, 0, 255, 0, 0, pattern, 0][i % 7],
      );
      const expected = base(mask, width, 5),
        actual = scan(mask, width, 5);
      assert.deepEqual(actual.group, expected.group);
      assert.ok(actual.visits <= expected.visits);
    }
  }
});

test("private exclusive fill evidence binds the exact adjacent different operator and both source slots", () => {
  const local = create({ ...opts, exclusiveInk: true });
  local.configResolved(config);
  const updated = local.transform(bridge, bid).code;
  const a = updated.lastIndexOf(
      "reserve(64 + paints.length);",
      updated.indexOf("const exclusiveFills ="),
    ),
    b = updated.indexOf("sparse.dispose();", a);
  assert.ok(a > 0 && b > a);
  const capture = new Function(
    "paints",
    "assessments",
    "provenance",
    "reserve",
    "visitComposition",
    updated.slice(a, b) + "return exclusiveFills;",
  );
  function accepts({
    mode = 0,
    mode2 = 0,
    same = false,
    disturbedAt = 1,
    proof = true,
    kind = "text-fill",
    clipped = 0,
    empty = false,
  } = {}) {
    const paints = [0, 1].map((i) => ({
      source: { paintId: i, operatorOrder: same ? 0 : i, kind: i ? kind : "text-fill" },
      sourceSlot: { state: { mode: i ? mode2 : mode } },
      glyph: { unicode: empty ? " " : "A" },
    }));
    const rows = paints.map((p, i) => ({
      paintId: i,
      source: p.source,
      clipLoss: clipped,
      boundaryContact: false,
      occludedSameColor: 0,
      disturbedAt: i ? null : disturbedAt,
    }));
    let held = 0,
      visits = 0;
    const flags = capture(
      paints,
      rows,
      { hasExclusiveInk: (id) => proof && id === 0 },
      (n) => (held += n),
      () => visits++,
    );
    assert.ok(held >= 2 && visits >= 2);
    return flags[0];
  }
  assert.equal(accepts(), 1);
  for (const opts of [
    { mode: 2 },
    { mode2: 2 },
    { same: true },
    { disturbedAt: 2 },
    { kind: "geometry-fill" },
    { proof: false },
    { clipped: 1 },
    { empty: true },
  ])
    assert.equal(accepts(opts), 0);
  assert.ok(!updatedBridge.includes("hasExclusiveInk"));
});

test("overlap-only pass retains its sparse allowance and reserves a helper only while live", async () => {
  const { deferOverlapHelpers } = await import("../scripts/p8-planner-phase-candidate.mjs");
  const live = demandHarness(deferOverlapHelpers(demandCode));
  const before = setup(10400000),
    a = live(10400000);
  assert.equal(a.sparsePool, before.sparsePool);
  assert.equal(a.free(), before.free() + 8017288);
  const claim = a.open(8017288);
  assert.equal(a.free(), before.free());
  assert.throws(() => a.open(1), limit);
  a.closeProbe(claim);
  a.closeHelperReservation();
  assert.equal(a.free(), 18417288);
  for (const [free, extra] of [
    [14000000, {}],
    [10400000, { witnessGroups: [{}] }],
    [630158, {}],
  ]) {
    const baseline = setup(free, extra),
      candidate = live(free, extra);
    assert.equal(candidate.free(), baseline.free());
    assert.equal(candidate.sparsePool, baseline.sparsePool);
  }
  assert.throws(() => deferOverlapHelpers(passBridge), /PREMISE/);
  assert.throws(() => deferOverlapHelpers(deferOverlapHelpers(demandCode)), /PREMISE/);
});

test("tight overlap returns at most a frame of dormant capacity to sparse accounting", async () => {
  const { deferOverlapHelpers } = await import("../scripts/p8-planner-phase-candidate.mjs");
  const live = demandHarness(deferOverlapHelpers(demandCode, true));
  const base = demandHarness(deferOverlapHelpers(demandCode));
  for (const free of [7000000, 8000000, 9000000, 10400000]) {
    const a = live(free),
      before = base(free);
    const ceiling = Math.floor(free / 2) - 2004000;
    const expected = Math.min(ceiling, before.sparsePool + 2004000);
    assert.equal(a.sparsePool, expected);
    a.hold(a.sparsePool);
    assert.equal(a.free(), before.free() - expected);
    a.hold(a.free() - 20);
    assert.throws(() => a.open(21), limit);
    const claim = a.open(20);
    assert.equal(a.free(), 0);
    a.closeProbe(claim);
    a.closeHelperReservation();
    assert.equal(a.free(), 20);
  }
  for (const [free, opt] of [
    [630158, {}],
    [14000000, {}],
    [9000000, { witnessGroups: [{}] }],
  ]) {
    assert.equal(live(free, opt).sparsePool, base(free, opt).sparsePool);
  }
  assert.throws(() => deferOverlapHelpers(demandCode, 1), /PREMISE/);
});

test("only a refused normal backdrop may return the inactive helper reservation", async () => {
  const { deferOverlapHelpers } = await import("../scripts/p8-planner-phase-candidate.mjs");
  const code = deferOverlapHelpers(demandCode, true);
  const start = code.indexOf("// Charge the helper on demand at a late collision");
  const end = code.indexOf("backdropHeld = backdropActivePool;", start);
  assert.ok(start >= 0 && end > start);
  const claim = compile(`export function late(opts) {
  let {resident=90,helperOnDemand=false,helperActive=0,helperHeld=30,witnessGroups=[],
      backdropWindow=true,backdropReady=false,backdropActivePool=20,backdropHeld=0}=opts;
  const maxPeak=100;
  let returns=0;
  const release=n=>{resident-=n;returns++};
  const reserve=n=>{if(n>maxPeak-resident)throw Error("PDF_RASTER_LIMIT");resident+=n};
  ${code.slice(start, end)}
  return [resident,helperOnDemand,returns];
  }`).late;
  assert.deepEqual(claim({}), [80, true, 1]);
  assert.deepEqual(claim({ resident: 80 }), [100, false, 0]);
  for (const o of [
    { helperActive: 1 },
    { helperHeld: 9 },
    { helperHeld: 91 },
    { helperOnDemand: true },
    { witnessGroups: [1] },
    { backdropReady: true },
    { backdropHeld: 1 },
    { backdropWindow: false },
  ]) {
    assert.throws(() => claim(o), limit);
  }
  assert.ok(!deferOverlapHelpers(demandCode).includes("late collision"));
});

function boundedScan() {
  const local = create({ ...opts, skipBlankBytes: true, boundMarkedPixels: true });
  local.configResolved(config);
  const code = local.transform(bridge, bid).code;
  const start = code.indexOf("const mask = new Uint8Array(maskBytes);");
  const end = code.indexOf("const expected = support.paints[group.paintId];", start);
  const scanEnd = code.indexOf("release(maskBytes);", end);
  const scan = code.lastIndexOf("for (let y = minRow;", scanEnd);
  assert.ok(start >= 0 && end > start && scan > end && scanEnd > scan);
  const run = new Function(
    "width",
    "height",
    "maskBytes",
    "group",
    "visitMarker",
    "pixels",
    "resourceError",
    ts.transpile(
      code.slice(start, end) + "for (const p of pixels) mark(p);\n" + code.slice(scan, scanEnd),
      { target: ts.ScriptTarget.ESNext },
    ),
  );
  return (width, height, pixels, limit = 8_000_000) => {
    const group = { ranges: [], area: 0 };
    let visits = 0;
    run(
      width,
      height,
      Math.ceil((width * height) / 8),
      group,
      () => {
        if (++visits > limit) throw Error("PDF_RASTER_LIMIT");
      },
      pixels,
      () => Error("PDF_RASTER_LIMIT"),
    );
    return { group, visits };
  };
}

test("bounded marker scan charges writes, reads and run endings without visiting untouched pages", () => {
  assert.throws(() => create({ ...opts, boundMarkedPixels: true }));
  assert.throws(() => create({ ...opts, skipBlankBytes: true, boundMarkedPixels: 1 }));
  const scan = boundedScan();
  assert.deepEqual(scan(100, 50, [], 0), { group: { ranges: [], area: 0 }, visits: 0 });
  for (const pixel of [-1, 5000, 0.1, NaN, Infinity])
    assert.throws(() => scan(100, 50, [pixel]), /PDF_RASTER_LIMIT/);
  const pixels = [1500, 1500, 1501, 1599];
  const r = scan(100, 50, pixels);
  assert.deepEqual(r.group, {
    ranges: [
      [1500, 2],
      [1599, 1],
    ],
    area: 3,
  });
  assert.ok(r.visits >= pixels.length + 4 && r.visits < 110);
  assert.throws(() => scan(100, 50, pixels, r.visits - 1), /PDF_RASTER_LIMIT/);
  assert.deepEqual(scan(100, 50, pixels, r.visits), r);
  assert.throws(() => scan(100, 50, pixels, 0), /PDF_RASTER_LIMIT/);
});

test("bounded marker scan includes every mark in any order on misaligned and sparse pages", () => {
  const scan = boundedScan(),
    base = maskScan(updatedBridge);
  for (const width of [1, 2, 7, 8, 9, 15, 16, 17, 31, 32, 33, 65]) {
    for (let pattern = 0; pattern < 256; pattern++) {
      const mask = new Uint8Array(Math.ceil((width * 9) / 8)),
        pixels = [];
      for (let p = width * 8 - 1; p >= width; p--) {
        if (p % width >= pattern % 5 && pattern & (1 << (p % 8)) && Math.floor(p / width) !== 3) {
          mask[p >>> 3] |= 1 << (p & 7);
          pixels.push(p);
        }
      }
      assert.deepEqual(scan(width, 9, pixels).group, base(mask, width, 9).group);
    }
  }
});

test("a normal pass with too little space for manifest and history can borrow only idle helpers", async () => {
  const { deferOverlapHelpers } = await import("../scripts/p8-planner-phase-candidate.mjs");
  const run = demandHarness(deferOverlapHelpers(demandCode, true));
  const base = demandHarness(deferOverlapHelpers(demandCode));
  const prelude = 6763096 + 4011698 + 2 * Math.ceil((500 * 1002) / 8) + 1617 * 40;
  const needed = 1617 * 64 + 4 + Math.ceil((500 * 1002) / 8);
  const tight = prelude + needed - 1;
  // History may fit its initial metadata and run out while recording an origin.
  const late = run(prelude + 1000000);
  assert.equal(late.sparsePool, 3004000);
  assert.equal(late.free(), prelude + 1000000 + 8017288);
  const justBelow = run(prelude + 2003999);
  assert.equal(justBelow.sparsePool, 4007999);
  const a = run(tight);
  assert.equal(a.sparsePool, needed - 1 + 2004000);
  assert.equal(a.free(), tight + 8017288);
  a.hold(a.sparsePool);
  a.hold(a.free() - 10);
  assert.throws(() => a.open(11), limit);
  const probe = a.open(10);
  assert.equal(a.free(), 0);
  a.closeProbe(probe);
  a.closeHelperReservation();
  assert.equal(a.free(), 10);
  for (const [free, extra] of [
    [prelude + 2004000, {}],
    [tight, { witnessGroups: [{}] }],
    [tight, { backdropReady: true }],
    [tight, { backdropHeld: 1 }],
    [tight, { backdropWindow: true }],
    [tight, { backdropSupport: {} }],
    [tight, { backdropObservation: {} }],
  ]) {
    const after = run(free, extra),
      before = base(free, extra);
    assert.equal(after.sparsePool, before.sparsePool);
    assert.equal(after.free(), before.free());
  }
});

test("tight prelude can use the backdrop gap without releasing witness or helper leases", async () => {
  const { deferOverlapHelpers } = await import("../scripts/p8-planner-phase-candidate.mjs");
  const base = demandHarness(deferOverlapHelpers(demandCode, true));
  const run = demandHarness(deferOverlapHelpers(demandCode, true, true));
  const opt = { witnessGroups: [{}] };
  const free = 11800000;
  const a = run(free, opt),
    b = base(free, opt);
  assert.equal(a.free(), free);
  assert.equal(a.sparsePool, b.sparsePool + 2004000);
  assert.ok(a.sparsePool <= Math.floor(free / 2) - 2004000);
  a.hold(a.sparsePool);
  assert.throws(() => a.hold(a.free() + 1), limit);
  assert.throws(() => a.open(8017289), limit);
  const lease = a.open(8017288);
  a.closeProbe(lease);
  assert.equal(a.free(), free - a.sparsePool);
  for (const extra of [
    { backdropHeld: 1 },
    { backdropWindow: true },
    { backdropSupport: {} },
    { backdropObservation: {} },
    { backdropReady: true },
    { backdropPool: 42093399 },
  ]) {
    const options = { ...opt, ...extra };
    assert.equal(run(free, options).sparsePool, base(free, options).sparsePool);
  }
  assert.throws(() => deferOverlapHelpers(demandCode, false, true), /PREMISE/);
  assert.throws(() => deferOverlapHelpers(demandCode, true, 1), /PREMISE/);
});
