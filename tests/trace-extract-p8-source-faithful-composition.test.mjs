// Numeric candidate planning ONLY: caller source/slots/support are unauthenticated.
// policy omitted => strict-slot. Explicit source-faithful removes only the
// own-support advance-interval restriction. It does NOT prove natural spacing,
// readability, native contribution, source authenticity or parser admission.
// Native integration must use live support-bound contribution probes separately.
import test from "node:test";
import assert from "node:assert/strict";
import { planTextCompositions } from "../lib/trace/record-extract/text-composition-plan.ts";

test("fractional or negative raw indices reject in both policies despite exact adjacency", () => {
  for (const indices of [
    [0.5, 1.5],
    [-1, 0],
  ]) {
    for (const policy of ["strict-slot", "source-faithful"]) {
      const paints = pair();
      // Keep geometry admissible even in strict mode, isolating malformed indices.
      paints[0].sourceSlot.origin[0] = 310;
      paints[0].sourceSlot.advance[0] = 3;
      paints[0].sourceSlot.end[0] = paints[1].sourceSlot.origin[0] = 313;
      paints[1].sourceSlot.advance[0] = 5;
      paints[1].sourceSlot.end[0] = 318;
      paints[0].sourceSlot.rawIndex = indices[0];
      paints[1].sourceSlot.rawIndex = indices[1];
      assert.equal(indices[0] + 1, indices[1]);
      assert.throws(() => planTextCompositions({ ...input(paints), policy }));
    }
  }
});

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
function paint(id, ordinal, origin, advance, end, support) {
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
      glyphWidth: advance * 100,
      origin: [origin, 3],
      advance: [advance, 0],
      end: [end, 3],
      tjBefore: [],
      state: state(),
    },
    signature: "same-native-state",
    support: [...support],
    clipped: [...support],
    opaqueOverwritePixels: [],
    fullyClearedPixels: [],
    boundaryContact: false,
  };
}
const pair = () => [
  paint(41, 0, 310.12499625, 2.8749997499999997, 312.999996, [310, 313]),
  paint(7, 1, 312.999996, 5.7499994999999995, 318.7499955, [313, 315]),
];
const input = (paints = pair()) => ({
  width: 512,
  height: 4,
  paints,
  limits: { peakBytes: 128 * 2 ** 20, visits: 8_000_000 },
});
const faithful = (paints) => planTextCompositions({ ...input(paints), policy: "source-faithful" });
const expectedPairs = [{ earlierPaintId: 41, laterPaintId: 7, pixels: [313] }];
function none(result) {
  assert.deepEqual(result.pairs, []);
  assert.deepEqual(result.eligiblePaintIds, []);
}

test("default and explicit strict-slot preserve overhang rejection", () => {
  assert.ok(313 > pair()[0].sourceSlot.end[0]);
  none(planTextCompositions(input()));
  none(planTextCompositions({ ...input(), policy: "strict-slot" }));
});

test("source-faithful plans exact-cursor overhang without an epsilon", () => {
  const result = faithful(pair());
  assert.deepEqual(result.pairs, expectedPairs);
  assert.deepEqual(result.eligiblePaintIds, [41, 7]);
});

test("tiny source widths may be candidates and are not a readability certificate", () => {
  const paints = [paint(41, 0, 2, 0.125, 2.125, [1, 3]), paint(7, 1, 2.125, 0.125, 2.25, [3, 5])];
  const result = faithful(paints);
  assert.deepEqual(result.pairs, [{ earlierPaintId: 41, laterPaintId: 7, pixels: [3] }]);
  assert.deepEqual(result.eligiblePaintIds, [41, 7]);
  none(planTextCompositions(input(paints)));
});

test("present invalid policy rejects instead of falling back or coercing", () => {
  let coercions = 0;
  for (const policy of [
    undefined,
    null,
    "",
    "other",
    0,
    {
      toString() {
        coercions++;
        return "source-faithful";
      },
    },
  ]) {
    assert.throws(() => planTextCompositions({ ...input(), policy }));
  }
  assert.equal(coercions, 0);
});

test("known policy accessor rejects without invoking caller getter", () => {
  const value = input();
  let reads = 0;
  Object.defineProperty(value, "policy", {
    get() {
      reads++;
      return "source-faithful";
    },
  });
  assert.throws(() => planTextCompositions(value));
  assert.equal(reads, 0);
});

test("unknown extension getters remain ignored under source-faithful", () => {
  const value = { ...input(), policy: "source-faithful" };
  let reads = 0;
  for (const object of [value, value.paints[0], value.paints[0].sourceSlot.state])
    Object.defineProperty(object, "extension", {
      enumerable: true,
      get() {
        reads++;
        throw new Error("unknown extension read");
      },
    });
  assert.deepEqual(planTextCompositions(value), faithful(pair()));
  assert.equal(reads, 0);
});

test("source-faithful retains exact cursor, horizontal, TJ, state and continuity gates", () => {
  const mutations = [
    (p) => {
      p[1].sourceSlot.origin[0] += 1e-12;
    },
    (p) => {
      p[0].sourceSlot.advance[0] = 0;
    },
    (p) => {
      p[0].sourceSlot.advance[0] = -1;
    },
    (p) => {
      p[0].sourceSlot.advance[1] = 1;
    },
    (p) => {
      p[0].sourceSlot.end[1] += 1;
    },
    (p) => {
      p[1].sourceSlot.tjBefore = [{ rawIndex: 1, value: -200, textDelta: 2 }];
    },
    (p) => {
      p[1].sourceSlot.state.fontRef = "other";
    },
    (p) => {
      p[1].sourceSlot.state.charSpacing = 1;
    },
    (p) => {
      p[1].signature = "other";
    },
    (p) => {
      p[1].source.operatorOrder++;
    },
    (p) => {
      p[1].source.callOrdinal++;
    },
    (p) => {
      p[1].source.glyphOrdinal++;
    },
    (p) => {
      p[1].sourceSlot.rawIndex++;
    },
    (p) => {
      p[1].source.kind = "text-stroke";
    },
  ];
  for (const mutate of mutations) {
    const paints = pair();
    mutate(paints);
    none(faithful(paints));
  }
});

test("clip, boundary, shared opaque and clear never become overhang exemptions", () => {
  for (const mutate of [
    (p) => {
      p[0].clipped = [310];
    },
    (p) => {
      p[0].boundaryContact = true;
    },
    (p) => {
      p[0].opaqueOverwritePixels = [313];
    },
    (p) => {
      p[1].opaqueOverwritePixels = [313];
    },
    (p) => {
      p[1].fullyClearedPixels = [313];
    },
  ]) {
    const paints = pair();
    mutate(paints);
    none(faithful(paints));
  }
  const control = pair();
  control[0].opaqueOverwritePixels = [310];
  control[1].opaqueOverwritePixels = [315];
  assert.deepEqual(faithful(control).pairs, expectedPairs);
});

test("text participants and actual adjacency remain mandatory with prior nontext in B", () => {
  for (const kind of ["text-fill", "geometry-fill", "image"]) {
    const third = paint(99, 2, 0, 1, 1, [313]);
    third.source.operatorOrder = 2;
    third.source.kind = kind;
    if (kind !== "text-fill") {
      third.source.glyphOrdinal = null;
      delete third.sourceSlot;
    }
    if (kind === "text-fill") none(faithful([third, ...pair()]));
    else {
      assert.deepEqual(faithful([third, ...pair()]).pairs, expectedPairs);
      none(faithful([...pair(), third]));
    }
  }
  const paints = pair(),
    unrelated = paint(99, 0, 0, 1, 1, [0]);
  unrelated.source.kind = "geometry-fill";
  unrelated.source.glyphOrdinal = null;
  delete unrelated.sourceSlot;
  none(faithful([paints[0], unrelated, paints[1]]));
});

test("private support excludes the whole neighbour union and failures propagate", () => {
  const chain = [
    paint(41, 0, 1, 1, 2, [1, 3]),
    paint(7, 1, 2, 1, 3, [3, 4, 5]),
    paint(90, 2, 3, 1, 4, [5, 7]),
  ];
  assert.deepEqual(faithful(chain).pairs, [
    { earlierPaintId: 41, laterPaintId: 7, pixels: [3] },
    { earlierPaintId: 7, laterPaintId: 90, pixels: [5] },
  ]);
  const noPrivate = structuredClone(chain);
  noPrivate[1].support = noPrivate[1].clipped = [3, 5];
  none(faithful(noPrivate));
  chain[2].boundaryContact = true;
  none(faithful(chain));
});

test("source-faithful preserves owned results and existing resource limits", () => {
  const paints = pair(),
    result = faithful(paints);
  paints[0].support.length = 0;
  paints[0].sourceSlot.end[0] = 0;
  assert.deepEqual(result.pairs, expectedPairs);
  for (const object of [
    result,
    result.pairs,
    result.pairs[0],
    result.pairs[0].pixels,
    result.eligiblePaintIds,
    result.stats,
  ])
    assert.ok(Object.isFrozen(object));
  for (const limits of [{ peakBytes: 0 }, { visits: 0 }]) {
    const value = input();
    assert.throws(
      () =>
        planTextCompositions({
          ...value,
          policy: "source-faithful",
          limits: { ...value.limits, ...limits },
        }),
      /PDF_RASTER_LIMIT/,
    );
  }
});
