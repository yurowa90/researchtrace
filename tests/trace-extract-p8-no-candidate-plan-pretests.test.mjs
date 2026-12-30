// Pure unauthenticated numeric candidates. Empty output creates no source/native authority.
// Fixed budgets below are structural requirements, never calibrated from a passing run.
import test from "node:test";
import assert from "node:assert/strict";
import { planTextCompositions } from "../lib/trace/record-extract/text-composition-plan.ts";
const ERROR = { message: "PDF_TEXT_COMPOSITION_NOT_VERIFIED" };
const LIMIT = { message: "PDF_RASTER_LIMIT" };
const fields = ["support", "clipped", "opaqueOverwritePixels", "fullyClearedPixels"];
function paint(id, ordinal, mode = 2, support = [0, 1, 2]) {
  return {
    source: {
      paintId: id,
      operatorOrder: 12,
      callOrdinal: ordinal,
      glyphOrdinal: ordinal,
      kind: "text-fill",
    },
    sourceSlot: {
      rawIndex: ordinal,
      glyphWidth: 100,
      origin: [ordinal, 3],
      advance: [1, 0],
      tjBefore: [],
      state: {
        fontRef: "F",
        fontSize: 10,
        fontMatrix: [0.001, 0, 0, 0.001, 0, 0],
        deviceTextMatrix: [1, 0, 0, -1, 0, 4],
        hscale: 1,
        charSpacing: 0,
        wordSpacing: 0,
        rise: 0,
        mode,
        fillAlpha: 1,
        strokeAlpha: 1,
      },
    },
    signature: "numeric-only",
    support: [...support],
    clipped: [...support],
    opaqueOverwritePixels: [],
    fullyClearedPixels: [],
    boundaryContact: false,
  };
}
function input(paints = [paint(41, 0), paint(7, 1)]) {
  return {
    width: 1024,
    height: 1024,
    paints,
    policy: "source-faithful",
    limits: { peakBytes: 128 * 2 ** 20, visits: 8_000_000 },
  };
}
function empty(value) {
  const r = planTextCompositions(value);
  assert.deepEqual(r.pairs, []);
  assert.deepEqual(r.eligiblePaintIds, []);
  assert.deepEqual(
    Object.keys(r).sort(),
    ["eligiblePaintIds", "pairs", "stats"],
    "numeric DTO only",
  );
  for (const v of [r, r.pairs, r.eligiblePaintIds, r.stats]) assert.ok(Object.isFrozen(v));
  assert.ok(r.stats.peakBytes > 0, "owned empty-result envelope is not free");
  assert.ok(r.stats.peakBytes <= value.limits.peakBytes);
  assert.ok(
    Number.isSafeInteger(r.stats.visits) &&
      r.stats.visits >= 0 &&
      r.stats.visits <= value.limits.visits,
  );
  return r;
}
for (const typed of [false, true])
  test(`validated mode2 fill/stroke 32768 shared pixels fit fixed 400k (${typed ? "Uint32" : "plain"})`, () => {
    const pixels = Array.from({ length: 32768 }, (_, i) => i);
    const a = paint(41, 0, 2, pixels),
      b = paint(7, 1, 2, pixels);
    b.source.kind = "text-stroke";
    if (typed) for (const p of [a, b]) for (const f of fields) p[f] = Uint32Array.from(p[f]);
    const value = input([a, b]);
    value.limits.visits = 400_000;
    const r = empty(value);
    // Four pixel streams, two projection visits each; two fused subset scans
    // each consume L clipped + (L-1) support-advance visits. Keep these real costs.
    assert.ok(r.stats.visits >= 12 * 32768 - 2);
  });
for (const [width, height] of [
  [4000, 4000],
  [8000, 4000],
])
  test(`no paints: ${width * height} area avoids dense history within unchanged 128MiB`, () => {
    const value = { ...input([]), width, height };
    empty(value);
    const tiny = { ...value, limits: { ...value.limits, peakBytes: 1 } };
    assert.throws(
      () => planTextCompositions(tiny),
      LIMIT,
      "empty result still requires an owned envelope",
    );
  });
test("empty candidates preserve dimensions, area and global limit admission", () => {
  for (const change of [
    { width: 8001, height: 4000 },
    { width: 16385 },
    { width: 0 },
    { height: 0 },
    { width: 0.5 },
  ])
    assert.throws(() => planTextCompositions({ ...input([]), ...change }), ERROR);
  for (const key of ["visits", "peakBytes"]) {
    const zero = input([]);
    zero.limits[key] = 0;
    assert.throws(() => planTextCompositions(zero), LIMIT);
  }
  const raised = input([]);
  raised.limits.visits = 8_000_001;
  assert.throws(() => planTextCompositions(raised), ERROR);
});
test("zero and one valid mode0 fill produce frozen empty numeric results", () => {
  empty(input([]));
  empty(input([paint(41, 0, 0)]));
  const value = input([paint(41, 0, 0), paint(7, 1, 2)]);
  empty(value);
});
const badMutations = [
  [
    "mode",
    (p) => {
      p.sourceSlot.state.mode = 8;
    },
  ],
  [
    "fractional mode",
    (p) => {
      p.sourceSlot.state.mode = 0.5;
    },
  ],
  [
    "raw index",
    (p) => {
      p.sourceSlot.rawIndex = -1;
    },
  ],
  [
    "font size",
    (p) => {
      p.sourceSlot.state.fontSize = 0;
    },
  ],
  [
    "matrix descendant",
    (p) => {
      p.sourceSlot.state.fontMatrix[5] = NaN;
    },
  ],
  [
    "matrix length",
    (p) => {
      p.sourceSlot.state.deviceTextMatrix.pop();
    },
  ],
  [
    "TJ descendant",
    (p) => {
      p.sourceSlot.tjBefore = [{ rawIndex: -1, value: 1, textDelta: 1 }];
    },
  ],
  [
    "signature length",
    (p) => {
      p.signature = "s".repeat(65537);
    },
  ],
  [
    "clipped subset",
    (p) => {
      p.clipped = [0, 1, 3];
    },
  ],
  [
    "opaque subset",
    (p) => {
      p.opaqueOverwritePixels = [3];
    },
  ],
  [
    "clear subset",
    (p) => {
      p.fullyClearedPixels = [3];
    },
  ],
  [
    "duplicate pixel",
    (p) => {
      p.support = [0, 0, 2];
    },
  ],
  [
    "fractional pixel",
    (p) => {
      p.support = [0, 0.5, 2];
    },
  ],
  [
    "pixel range",
    (p) => {
      p.support = [1024 * 1024];
    },
  ],
  [
    "hole",
    (p) => {
      p.support = new Array(1);
    },
  ],
  [
    "typed brand",
    (p) => {
      p.support = Int32Array.of(0, 1, 2);
    },
  ],
];
for (const [label, mutate] of badMutations)
  test(`no possible adjacent mode0 pair still rejects ${label} in the last paint`, () => {
    // Valid mode2 prefix cannot hide the malformed later mode0 subtree.
    const last = paint(90, 2, 0);
    mutate(last);
    const value = input([paint(41, 0), paint(7, 1), last]);
    assert.throws(() => planTextCompositions(value), ERROR);
  });
test("no-candidate known descriptors reject without invoking getters, including descendants", () => {
  for (const target of ["paint", "pixel", "state", "matrix", "tj"]) {
    let invoked = 0;
    const p = paint(90, 2, 0),
      value = input([paint(41, 0), paint(7, 1), p]);
    let object = p,
      key = "signature";
    if (target === "pixel") {
      object = p.support;
      key = "0";
    }
    if (target === "state") {
      object = p.sourceSlot.state;
      key = "mode";
    }
    if (target === "matrix") {
      object = p.sourceSlot.state.fontMatrix;
      key = "5";
    }
    if (target === "tj") {
      const tj = { rawIndex: 0, value: 1, textDelta: 1 };
      p.sourceSlot.tjBefore = [tj];
      object = tj;
      key = "value";
    }
    Object.defineProperty(object, key, {
      enumerable: true,
      get() {
        invoked++;
        throw Error("CALLER_GETTER");
      },
    });
    assert.throws(() => planTextCompositions(value), ERROR);
    assert.equal(invoked, 0);
  }
});
test("actual adjacent mode0 literal pair retains original strict policy and budgets", () => {
  const a = paint(41, 0, 0, [9, 10, 11]),
    b = paint(7, 1, 0, [11, 12, 13]);
  for (const [p, x, opaque] of [
    [a, 1, 9],
    [b, 3.5, 13],
  ]) {
    p.sourceSlot.origin = [x, 3];
    p.sourceSlot.advance = [2.5, 0];
    p.sourceSlot.glyphWidth = 250;
    p.opaqueOverwritePixels = [opaque];
  }
  const value = { ...input([a, b]), width: 8, height: 4, policy: "strict-slot" };
  const r = planTextCompositions(value);
  assert.deepEqual(r.pairs, [{ earlierPaintId: 41, laterPaintId: 7, pixels: [11] }]);
  assert.deepEqual(r.eligiblePaintIds, [41, 7]);
  assert.ok(r.stats.peakBytes > 0 && r.stats.visits > 0);
  for (const p of value.paints) p.signature = "s".repeat(65536);
  assert.throws(
    () => planTextCompositions({ ...value, limits: { ...value.limits, peakBytes: 4096 } }),
    LIMIT,
  );
});
