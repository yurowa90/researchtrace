// Synthetic source arithmetic and numeric planning only, not native pixel proof.
// Producer slot.end is required, owned/frozen, and computed before Tc/Tw/TJ.
// Planner accepts an absent end for legacy manual slots; a present end is an
// own data finite pair. Explicit end controls boundaries, never an epsilon.
// Two-pass end mismatch/font/context/lifetime rejection belongs to bridge tests.
import test from "node:test";
import assert from "node:assert/strict";
import { collectTextLayouts } from "../lib/trace/record-extract/pdf-text-layout.ts";
import { planTextCompositions } from "../lib/trace/record-extract/text-composition-plan.ts";

const OPS = {
  beginText: 1,
  setFont: 2,
  setTextMatrix: 3,
  showText: 4,
  setHScale: 5,
  setCharSpacing: 6,
};
const glyph = (text, width) => ({
  unicode: text,
  fontChar: text,
  width,
  isSpace: false,
  isInFont: true,
  accent: null,
});
function source({ tj, spacing = 0 } = {}) {
  const sequence = [
    glyph("A", 500),
    ...(tj === undefined ? [] : [tj]),
    glyph("B", 250),
    glyph("C", 500),
  ];
  const rows = [
    [OPS.beginText, null],
    [OPS.setFont, ["F", 10]],
    [OPS.setTextMatrix, [[1, 0, 0, 1, 304.37499675, 20]]],
    [OPS.setHScale, [114.99999]],
    [OPS.setCharSpacing, [spacing]],
    [OPS.showText, [sequence]],
  ];
  const operators = { fnArray: rows.map((r) => r[0]), argsArray: rows.map((r) => r[1]) };
  const font = {
    fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
    vertical: false,
    isType3Font: false,
    remeasure: false,
    isInvalidPDFjsFont: false,
    missingFile: false,
  };
  const events = [];
  collectTextLayouts(
    operators,
    { width: 512, height: 200, transform: [1, 0, 0, -1, 0, 200] },
    OPS,
    () => font,
    [{ order: 5, visible: true, bbox: [0, 0, 1, 1] }],
    (e) => events.push(e),
  );
  return { events, operators, font };
}
const state = () => ({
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
});
function pair() {
  return [
    { x: 310.12499625, advance: 2.8749997499999997, end: 312.999996, pixels: [310, 312] },
    { x: 312.999996, advance: 5.7499994999999995, end: 318.7499955, pixels: [312, 314] },
  ].map((p, i) => ({
    source: { paintId: i, operatorOrder: 12, callOrdinal: i, glyphOrdinal: i, kind: "text-fill" },
    sourceSlot: {
      rawIndex: i,
      glyphWidth: i ? 500 : 250,
      origin: [p.x, 3],
      advance: [p.advance, 0],
      end: [p.end, 3],
      tjBefore: [],
      state: state(),
    },
    signature: "same",
    support: p.pixels,
    clipped: [...p.pixels],
    opaqueOverwritePixels: [],
    fullyClearedPixels: [],
    boundaryContact: false,
  }));
}
const plan = (paints, limits = {}) =>
  planTextCompositions({
    width: 512,
    height: 4,
    paints,
    limits: { peakBytes: 128 * 2 ** 20, visits: 8_000_000, ...limits },
  });
const none = (paints) => {
  const result = plan(paints);
  assert.deepEqual(result.pairs, []);
  assert.deepEqual(result.eligiblePaintIds, []);
};

test("producer end uses cumulative progress and is exactly the next origin", () => {
  const { events, operators, font } = source();
  assert.equal(events.length, 3);
  const hscale = 114.99999 / 100;
  const expected = 304.37499675 + hscale * (5 + 2.5);
  assert.ok(events[1].slot.end, "SOURCE_SLOT_END_MISSING");
  assert.equal(events[1].slot.end[0], expected);
  assert.deepEqual(events[1].slot.end, events[2].slot.origin);
  assert.deepEqual(events[0].slot.end, events[1].slot.origin);
  assert.ok(Object.isFrozen(events[1].slot.end));
  const saved = [...events[1].slot.end];
  operators.argsArray[2][0][4] = 0;
  font.fontMatrix[0] = 1;
  assert.deepEqual(events[1].slot.end, saved);
});

test("producer end excludes char spacing and TJ displacement", () => {
  for (const options of [{ spacing: 1 }, { tj: 200 }, { tj: -200 }]) {
    const { events } = source(options);
    assert.ok(events[0].slot.end, "SOURCE_SLOT_END_MISSING");
    assert.equal(events[0].slot.end[0], 304.37499675 + (114.99999 / 100) * 5);
    assert.notEqual(events[0].slot.end[0], events[1].slot.origin[0]);
  }
});

test("explicit source endpoint resolves arithmetic-order discrepancy without epsilon", () => {
  const paints = pair();
  assert.notEqual(
    paints[0].sourceSlot.origin[0] + paints[0].sourceSlot.advance[0],
    paints[1].sourceSlot.origin[0],
    "fixture must exercise distinct floating-point arithmetic",
  );
  assert.deepEqual(plan(paints).pairs, [{ earlierPaintId: 0, laterPaintId: 1, pixels: [312] }]);
});

test("explicit endpoint defines closed own-slot support, not reconstructed advance", () => {
  const paints = pair();
  // Exact closed boundary x=313 admits pixel square [313,314] for A.
  paints[0].sourceSlot.end[0] = paints[1].sourceSlot.origin[0] = 313;
  paints[0].support = paints[0].clipped = [310, 313];
  paints[1].support = paints[1].clipped = [313, 314];
  assert.deepEqual(plan(paints).pairs, [{ earlierPaintId: 0, laterPaintId: 1, pixels: [313] }]);
});

test("next origin even 1e-12 beyond explicit endpoint is not adjacent", () => {
  const paints = pair();
  paints[1].sourceSlot.origin[0] += 1e-12;
  none(paints);
});

test("TJ and actual spacing gaps remain ineligible with explicit endpoints", () => {
  const tj = pair();
  tj[1].sourceSlot.tjBefore = [{ rawIndex: 0, value: -200, textDelta: 2 }];
  none(tj);
  const gap = pair();
  for (const p of gap) p.sourceSlot.state.charSpacing = 1;
  gap[1].sourceSlot.origin[0] += 1;
  none(gap);
});

test("present malformed endpoint rejects rather than silently using legacy fallback", () => {
  for (const end of [
    null,
    undefined,
    [],
    [313],
    [313, 3, 0],
    [NaN, 3],
    [Infinity, 3],
    ["313", 3],
  ]) {
    const paints = pair();
    paints[0].sourceSlot.end = end;
    assert.throws(() => plan(paints));
  }
});

test("known endpoint getter rejects without invocation", () => {
  const paints = pair();
  let reads = 0;
  Object.defineProperty(paints[0].sourceSlot, "end", {
    get() {
      reads++;
      return [312.999996, 3];
    },
  });
  assert.throws(() => plan(paints));
  assert.equal(reads, 0);
});

test("endpoint copies are budgeted and returned plan does not retain caller arrays", () => {
  const paints = pair();
  const result = plan(paints);
  assert.deepEqual(result.eligiblePaintIds, [0, 1]);
  paints[0].sourceSlot.end[0] = 0;
  assert.deepEqual(result.pairs, [{ earlierPaintId: 0, laterPaintId: 1, pixels: [312] }]);
  const explicit = pair();
  explicit[0].sourceSlot.origin[0] = 310;
  explicit[0].sourceSlot.advance[0] = 3;
  explicit[0].sourceSlot.end[0] = explicit[1].sourceSlot.origin[0] = 313;
  explicit[1].sourceSlot.advance[0] = 5;
  explicit[1].sourceSlot.end[0] = 318;
  const legacy = structuredClone(explicit);
  for (const p of legacy) delete p.sourceSlot.end;
  const legacyResult = plan(legacy);
  const explicitResult = plan(explicit);
  assert.deepEqual(explicitResult.pairs, legacyResult.pairs);
  // Each owned endpoint costs 32 metadata + (32 + 2 * 16) copied-array bytes.
  assert.equal(explicitResult.stats.peakBytes - legacyResult.stats.peakBytes, 2 * 96);
  assert.deepEqual(
    plan(explicit, { peakBytes: explicitResult.stats.peakBytes }).pairs,
    legacyResult.pairs,
  );
  assert.throws(
    () => plan(explicit, { peakBytes: explicitResult.stats.peakBytes - 1 }),
    /PDF_RASTER_LIMIT/,
  );
  // The old legacy dense peak now permits bounded history; endpoint copies
  // still consume their full projection budget before that path is selected.
  const bounded = plan(explicit, { peakBytes: legacyResult.stats.peakBytes });
  assert.deepEqual(bounded.pairs, legacyResult.pairs);
  assert.ok(bounded.stats.peakBytes <= legacyResult.stats.peakBytes);
});
