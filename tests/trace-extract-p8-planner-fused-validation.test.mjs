// Numeric planner candidates only. No native/source authority or renderer proof.
// Proposed change: fuse pixel projection with list validation; retain the two
// projection charges per element and all three subset/history/closure traversals.
import test from "node:test";
import assert from "node:assert/strict";
import { planTextCompositions } from "../lib/trace/record-extract/text-composition-plan.ts";
const ERROR = /^PDF_TEXT_COMPOSITION_NOT_VERIFIED$/;
const LIMIT = /^PDF_RASTER_LIMIT$/;
const throwsCode = (fn, pattern) => assert.throws(fn, (e) => pattern.test(e.message));
const fields = ["support", "clipped", "opaqueOverwritePixels", "fullyClearedPixels"];
function paint(id, ordinal, support) {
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
      end: [ordinal + 1, 3],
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
    support: [...support],
    clipped: [...support],
    opaqueOverwritePixels: [],
    fullyClearedPixels: [],
    boundaryContact: false,
  };
}
function input(length = 3, typed = false) {
  const paints = [
    paint(
      41,
      0,
      Array.from({ length }, (_, i) => i),
    ),
    paint(7, 1, [length - 1, length]),
  ];
  if (typed) for (const p of paints) for (const f of fields) p[f] = Uint32Array.from(p[f]);
  return {
    width: 1024,
    height: 1024,
    paints,
    policy: "source-faithful",
    limits: { peakBytes: 128 * 2 ** 20, visits: 8_000_000 },
  };
}
const expected = (pixel) => [{ earlierPaintId: 41, laterPaintId: 7, pixels: [pixel] }];
function accepted(value, pixel) {
  const result = planTextCompositions(value);
  assert.deepEqual(result.pairs, expected(pixel));
  assert.deepEqual(result.eligiblePaintIds, [41, 7]);
  return result;
}
for (const typed of [false, true]) {
  test(`fixed 8M admits fused validation of 850000-pixel candidate (${typed ? "Uint32" : "plain"})`, () => {
    // Small independent semantic premise before large resource demand.
    accepted(input(3, typed), 2);
    const result = accepted(input(850_000, typed), 849_999);
    // Conservative lower bound: existing TWO projection charges + subsets +
    // both history visits. Deleting scalar step() alone is not this optimization.
    assert.ok(result.stats.visits >= 6_800_000, "actual retained work remains charged");
    assert.ok(result.stats.visits <= 8_000_000);
  });
  test(`fixed shared remainder 300000 admits 32768-pixel candidate (${typed ? "Uint32" : "plain"})`, () => {
    const value = input(32_768, typed);
    accepted(value, 32_767); // Existing 8M positive premise, same actual output.
    value.limits.visits = 300_000;
    const result = accepted(value, 32_767);
    assert.ok(result.stats.visits >= 262_144);
    assert.ok(result.stats.visits <= 300_000);
  });
}

test("actual reported visit and peak boundaries reject one less; global ceiling stays 8M", () => {
  const baseline = accepted(input(), 2);
  for (const key of ["visits", "peakBytes"]) {
    const exact = input();
    exact.limits[key] = baseline.stats[key];
    accepted(exact, 2);
    const short = input();
    short.limits[key] = baseline.stats[key] - 1;
    throwsCode(() => planTextCompositions(short), LIMIT);
  }
  const raised = input();
  raised.limits.visits = 8_000_001;
  throwsCode(() => planTextCompositions(raised), ERROR);
  const zero = input();
  zero.limits.visits = 0;
  throwsCode(() => planTextCompositions(zero), LIMIT);
});

for (const field of fields) {
  test(`${field}: safe integer, page range, uniqueness and ordering survive fusion`, () => {
    for (const pixels of [
      [0.5],
      [-1],
      [NaN],
      [Infinity],
      [1024 * 1024],
      [Number.MAX_SAFE_INTEGER + 1],
      [0, 0],
      [1, 0],
    ]) {
      const value = input();
      value.paints[0][field] = pixels;
      throwsCode(() => planTextCompositions(value), ERROR);
    }
    const value = input();
    value.paints[0][field] = Uint32Array.of(1, 0);
    throwsCode(() => planTextCompositions(value), ERROR);
  });
  test(`${field}: own data descriptor and array/typed brand checks survive fusion`, () => {
    let reads = 0;
    const getter = () => {
      reads++;
      throw Error("CALLER_GETTER_EXECUTED");
    };
    const mutations = [
      (p) => Object.defineProperty(p, field, { get: getter }),
      (p) => {
        p[field] = [0];
        Object.defineProperty(p[field], 0, { get: getter });
      },
      (p) => {
        p[field] = new Array(1);
      },
      (p) => {
        p[field] = Object.create(Uint32Array.prototype);
      },
      (p) => {
        p[field] = new Int32Array([0]);
      },
      (p) => {
        p[field] = new Float64Array([0]);
      },
      (p) => {
        p[field] = new DataView(new ArrayBuffer(4));
      },
      (p) => {
        p[field] = new (class extends Uint32Array {})([0]);
      },
      (p) => {
        p[field] = new (class extends Array {})(0);
      },
      (p) => {
        p[field] = { 0: 0, length: 1, [Symbol.toStringTag]: "Uint32Array" };
      },
    ];
    for (const mutate of mutations) {
      const value = input();
      mutate(value.paints[0]);
      throwsCode(() => planTextCompositions(value), ERROR);
    }
    assert.equal(reads, 0);
  });
}

test("three subset obligations remain independent, including same-length wrong membership", () => {
  for (const mutate of [
    (p) => {
      p.clipped = [0, 1, 3];
    },
    (p) => {
      p.opaqueOverwritePixels = [3];
    },
    (p) => {
      p.fullyClearedPixels = [3];
    },
    (p) => {
      p.clipped = [0, 2];
      p.opaqueOverwritePixels = [1];
    },
    (p) => {
      p.clipped = [0, 2];
      p.fullyClearedPixels = [1];
    },
  ]) {
    const value = input();
    mutate(value.paints[0]);
    throwsCode(() => planTextCompositions(value), ERROR);
  }
  const value = input();
  value.paints[0].opaqueOverwritePixels = [0];
  accepted(value, 2);
});

test("later nontext and third text history still exclude the real shared pixel", () => {
  for (const kind of ["geometry-fill", "text-fill"]) {
    const value = input(),
      third = paint(99, 2, [2]);
    third.source.kind = kind;
    if (kind === "geometry-fill") {
      third.source.glyphOrdinal = null;
      delete third.sourceSlot;
    }
    value.paints.push(third);
    const result = planTextCompositions(value);
    assert.deepEqual(result.pairs, []);
    assert.deepEqual(result.eligiblePaintIds, []);
  }
});

test("private projection ignores unknown getters and returns owned frozen output", () => {
  for (const typed of [false, true]) {
    let reads = 0;
    const value = input(3, typed);
    for (const p of value.paints)
      for (const field of fields) {
        Object.defineProperty(p[field], "extra", {
          get() {
            reads++;
            throw Error("UNKNOWN_GETTER");
          },
        });
        Object.defineProperty(p[field], Symbol.iterator, {
          get() {
            reads++;
            throw Error("ITERATOR_GETTER");
          },
        });
      }
    const result = accepted(value, 2);
    assert.equal(reads, 0);
    value.paints[0].support[0] = 700;
    value.paints[1].clipped[0] = 900;
    assert.deepEqual(result.pairs, expected(2));
    for (const object of [
      result,
      result.pairs,
      result.pairs[0],
      result.pairs[0].pixels,
      result.eligiblePaintIds,
      result.stats,
    ])
      assert.equal(Object.isFrozen(object), true);
  }
});
