// Numeric candidate planning only; prefix pixels confer no native authority.
// Skip only actual support-history writes before ANY text paint. Projection,
// subsets, all later history, adjacency and rejection still run unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { planTextCompositions } from "../lib/trace/record-extract/text-composition-plan.ts";
const fields = ["support", "clipped", "opaqueOverwritePixels", "fullyClearedPixels"];
const L = 65_536;
function text(id, ordinal, pixels) {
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
      glyphWidth: 200,
      origin: [1 + ordinal * 2, 3],
      advance: [2, 0],
      end: [3 + ordinal * 2, 3],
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
        mode: 0,
        fillAlpha: 1,
        strokeAlpha: 1,
      },
    },
    signature: "same-native-state",
    support: [...pixels],
    clipped: [...pixels],
    opaqueOverwritePixels: [],
    fullyClearedPixels: [],
    boundaryContact: false,
  };
}
function nontext(id, pixels, kind = "geometry-fill") {
  return {
    source: { paintId: id, operatorOrder: 2, callOrdinal: 0, glyphOrdinal: null, kind },
    signature: "background",
    support: [...pixels],
    clipped: [...pixels],
    opaqueOverwritePixels: [],
    fullyClearedPixels: [],
    boundaryContact: false,
  };
}
const pair = () => [text(41, 0, [1, 2, 3]), text(7, 1, [3, 4, 5])];
const range = (length) => Array.from({ length }, (_, i) => i);
function input(paints, typed = false) {
  if (typed)
    for (const p of paints) for (const field of fields) p[field] = Uint32Array.from(p[field]);
  return {
    width: 1024,
    height: 256,
    policy: "source-faithful",
    paints,
    limits: { peakBytes: 128 * 2 ** 20, visits: 8_000_000 },
  };
}
function accept(value) {
  const result = planTextCompositions(value);
  assert.deepEqual(result.pairs, [{ earlierPaintId: 41, laterPaintId: 7, pixels: [3] }]);
  assert.deepEqual(result.eligiblePaintIds, [41, 7]);
  return result;
}
function none(value) {
  const result = planTextCompositions(value);
  assert.deepEqual(result.pairs, []);
  assert.deepEqual(result.eligiblePaintIds, []);
}
const invalid = (value) =>
  assert.throws(() => planTextCompositions(value), {
    message: "PDF_TEXT_COMPOSITION_NOT_VERIFIED",
  });
for (const typed of [false, true])
  for (const count of [1, 2]) {
    test(`fixed 425000 visits retain literal pair after ${count} prefix paints (${typed ? "Uint32" : "plain"})`, () => {
      const make = () =>
        input(
          [
            ...Array.from({ length: count }, (_, i) => nontext(90 + i, range(L / count))),
            ...pair(),
          ],
          typed,
        );
      accept(input(pair(), typed));
      accept(make()); // Independent 8M premise; output oracle remains literal.
      const bounded = make();
      bounded.limits.visits = 425_000;
      const result = accept(bounded);
      assert.ok(
        result.stats.visits >= 4 * L,
        "both projection charges for S and C remain mandatory",
      );
      assert.ok(result.stats.visits <= 425_000);
    });
  }
test("zero, multiple and every supported nontext prefix preserve overlapping backdrop candidates", () => {
  accept(input(pair()));
  for (const kind of ["geometry-fill", "geometry-stroke", "image"])
    accept(input([nontext(90, [1, 2, 3, 4, 5], kind), ...pair()]));
  accept(input([nontext(90, [1, 3]), nontext(91, [2, 3, 5]), ...pair()]));
  none(input([nontext(90, [1, 2]), nontext(91, [2, 3])]));
});
test("interleaved nontext cannot become a prefix even if it misses all text pixels", () => {
  for (const pixels of [[3], [1], [100]]) {
    const [a, b] = pair();
    none(input([nontext(90, [1, 3, 5]), a, nontext(91, pixels), b]));
  }
});
test("later shared or private text contact still poisons the pair; later disjoint paint does not", () => {
  for (const pixels of [[3], [1], [5]])
    none(input([nontext(90, [1, 3, 5]), ...pair(), nontext(91, pixels)]));
  accept(input([nontext(90, [1, 3, 5]), ...pair(), nontext(91, [100])]));
});
for (const unsafe of ["stroke", "boundary", "mode", "empty-stroke"]) {
  test(`first text boundary includes ${unsafe}, not just an eligible fill`, () => {
    const first = text(80, 0, unsafe === "empty-stroke" ? [] : [100]);
    first.source.operatorOrder = 3;
    if (unsafe.includes("stroke")) first.source.kind = "text-stroke";
    if (unsafe === "boundary") first.boundaryContact = true;
    if (unsafe === "mode") first.sourceSlot.state.mode = 2;
    // Semantic case: unrelated unsafe first text does not poison a later pair;
    // subsequent nontext touching that pair AFTER it still must poison it.
    accept(input([nontext(90, [3]), first, nontext(91, [100]), ...pair()]));
    none(input([nontext(90, [3]), first, nontext(91, [100]), ...pair(), nontext(92, [3])]));
    // Exact resource relation detects the global first-text boundary even when
    // unsafe/empty text has no semantic relation to the later pair. Adding one
    // S=C pixel after that first text must add projection4+subset2+history1=7
    // visits. This secondary cost relation distinguishes the seenText boundary;
    // literal output assertions above remain the semantic oracle.
    const cost = (pixels) => {
      const n = nontext(93, pixels);
      const order = [first, n, ...pair()];
      return accept(input(order)).stats.visits;
    };
    assert.equal(
      cost([200, 201]) - cost([200]),
      7,
      "nontext history after any text retains its actual visit",
    );
  });
}
for (const field of fields) {
  test(`malformed prefix ${field} still rejects before history can be skipped`, () => {
    for (const pixels of [[-1], [0.5], [NaN], [Infinity], [262144], [0, 0], [2, 1]]) {
      const p = nontext(90, [0, 1, 2]);
      p[field] = pixels;
      invalid(input([p, ...pair()]));
    }
  });
}
test("all three prefix subset obligations still reject independently", () => {
  for (const field of ["clipped", "opaqueOverwritePixels", "fullyClearedPixels"]) {
    const p = nontext(90, [0, 1, 2]);
    p[field] = [3];
    invalid(input([p, ...pair()]));
  }
  const p = nontext(90, [0, 1, 2]);
  p.clipped = [0, 2];
  p.fullyClearedPixels = [1];
  invalid(input([p, ...pair()]));
});
test("prefix getter, holes and typed spoof stay rejected without running getters", () => {
  let reads = 0;
  for (const mutate of [
    (p) =>
      Object.defineProperty(p, "support", {
        get() {
          reads++;
          throw Error("GETTER");
        },
      }),
    (p) => {
      Object.defineProperty(p.support, 0, {
        get() {
          reads++;
          throw Error("GETTER");
        },
      });
    },
    (p) => {
      p.support = new Array(1);
    },
    (p) => {
      p.support = new Int32Array([0]);
    },
    (p) => {
      p.support = Object.create(Uint32Array.prototype);
    },
  ]) {
    const p = nontext(90, [0, 1, 2]);
    mutate(p);
    invalid(input([p, ...pair()]));
  }
  assert.equal(reads, 0);
});
test("limits and owned results survive prefix history elimination", () => {
  const make = () => input([nontext(90, [1, 2, 3, 4, 5]), ...pair()]);
  const value = make(),
    result = accept(value);
  value.paints[0].support.fill(100);
  assert.deepEqual(result.pairs, [{ earlierPaintId: 41, laterPaintId: 7, pixels: [3] }]);
  assert.ok(Object.isFrozen(result.pairs[0].pixels));
  for (const field of ["visits", "peakBytes"]) {
    const exact = make();
    exact.limits[field] = result.stats[field];
    accept(exact);
    const short = make();
    short.limits[field] = result.stats[field] - 1;
    assert.throws(() => planTextCompositions(short), { message: "PDF_RASTER_LIMIT" });
  }
  const zero = make();
  zero.limits.visits = 0;
  assert.throws(() => planTextCompositions(zero), { message: "PDF_RASTER_LIMIT" });
  const raised = make();
  raised.limits.visits = 8_000_001;
  invalid(raised);
});
