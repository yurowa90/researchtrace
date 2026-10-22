// Numeric planning only: no renderer/source authentication or parser proof.
// API: planTextCompositions({width,height,paints,limits:{peakBytes,visits}})
// -> frozen {pairs:[{earlierPaintId,laterPaintId,pixels}],eligiblePaintIds,stats}.
// Paint: {source:{paintId,operatorOrder,callOrdinal,glyphOrdinal,kind},
// sourceSlot?: SourceGlyphSlot, signature:string, support:number[],clipped:number[],
// opaqueOverwritePixels:number[],fullyClearedPixels:number[],boundaryContact:boolean}.
// Array order is actual native order; IDs need not be sorted. Malformed/over-budget
// inputs throw; valid but unsafe relationships are excluded, transitively.
// Only declared own data fields are projected; unknown keys/values are ignored
// without enumeration. This projection does not authenticate caller objects.
// No persistent budget, callback, renderer lease or certificate is created here.
import test from "node:test";
import assert from "node:assert/strict";
import { planTextCompositions } from "../lib/trace/record-extract/text-composition-plan.ts";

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
function paint(paintId, ordinal, x, dx, support, opaque = []) {
  return {
    source: {
      paintId,
      operatorOrder: 12,
      callOrdinal: ordinal,
      glyphOrdinal: ordinal,
      kind: "text-fill",
    },
    sourceSlot: {
      rawIndex: ordinal,
      glyphWidth: dx * 100,
      origin: [x, 3],
      advance: [dx, 0],
      tjBefore: [],
      state: state(),
    },
    signature: "same-native-state",
    support: [...support],
    clipped: [...support],
    opaqueOverwritePixels: [...opaque],
    fullyClearedPixels: [],
    boundaryContact: false,
  };
}
const pair = () => [
  paint(41, 0, 1, 2.5, [9, 10, 11], [9]),
  paint(7, 1, 3.5, 2.5, [11, 12, 13], [13]),
];
const chain = () => [
  paint(41, 0, 1, 2.5, [9, 10, 11], [9]),
  paint(7, 1, 3.5, 2, [11, 12, 13], [12]),
  paint(90, 2, 5.5, 1.5, [13, 14], [14]),
];
const plan = (paints, limits = {}) =>
  planTextCompositions({
    width: 8,
    height: 4,
    paints,
    limits: { peakBytes: 128 * 2 ** 20, visits: 8_000_000, ...limits },
  });
const none = (paints) => {
  const result = plan(paints);
  assert.deepEqual(result.pairs, []);
  assert.deepEqual(result.eligiblePaintIds, []);
};

test("manual A/B shares exactly pixel 11 and permits opaque private cores", () => {
  const result = plan(pair());
  assert.deepEqual(result.pairs, [{ earlierPaintId: 41, laterPaintId: 7, pixels: [11] }]);
  assert.deepEqual(result.eligiblePaintIds, [41, 7]);
  assert.ok(result.stats.peakBytes > 0 && result.stats.peakBytes <= 128 * 2 ** 20);
  assert.ok(result.stats.visits > 0 && result.stats.visits <= 8_000_000);
});

test("manual A/B/C chain preserves both pair pixel sets and input paint order", () => {
  const result = plan(chain());
  assert.deepEqual(result.pairs, [
    { earlierPaintId: 41, laterPaintId: 7, pixels: [11] },
    { earlierPaintId: 7, laterPaintId: 90, pixels: [13] },
  ]);
  assert.deepEqual(result.eligiblePaintIds, [41, 7, 90]);
});

test("private support must survive the union of all neighbours, not each pair separately", () => {
  const paints = chain();
  paints[1].support = paints[1].clipped = [11, 13];
  paints[1].opaqueOverwritePixels = [];
  none(paints);
});

test("ineligible chain endpoint propagates rejection through every unexplained overlap", () => {
  const paints = chain();
  paints[2].boundaryContact = true;
  none(paints);
});

test("opaque overwrite at either shared pixel rejects but private opacity remains valid", () => {
  for (const index of [0, 1]) {
    const paints = pair();
    paints[index].opaqueOverwritePixels = [...paints[index].opaqueOverwritePixels, 11].sort(
      (a, b) => a - b,
    );
    none(paints);
  }
});

test("prior text still competes while prior nontext is part of the actual native backdrop", () => {
  for (const kind of ["text-fill", "geometry-fill", "image"]) {
    const paints = pair();
    const third = paint(63, 5, 3, 1, [11]);
    third.source.kind = kind;
    third.source.operatorOrder = 2;
    if (kind !== "text-fill") {
      third.source.glyphOrdinal = null;
      delete third.sourceSlot;
    }
    if (kind === "text-fill") none([third, ...paints]);
    else {
      const expected = plan(paints);
      const actual = plan([third, ...paints]);
      assert.deepEqual(actual.pairs, expected.pairs);
      assert.deepEqual(actual.eligiblePaintIds, expected.eligiblePaintIds);
    }
  }
});

test("nonconsecutive native paints cannot form a pair even without third-paint intersection", () => {
  const paints = pair();
  const unrelated = paint(63, 0, 6, 1, [6]);
  unrelated.source.kind = "geometry-fill";
  unrelated.source.glyphOrdinal = null;
  delete unrelated.sourceSlot;
  none([paints[0], unrelated, paints[1]]);
});

test("slot, state, signature, source adjacency and clipping are independent admission gates", () => {
  const changes = [
    (p) => {
      p[1].sourceSlot.origin[0] += 1e-12;
    },
    (p) => {
      p[1].sourceSlot.origin[1] = 2;
    },
    (p) => {
      p[1].sourceSlot.advance[0] = 0;
    },
    (p) => {
      p[1].sourceSlot.advance[1] = 1;
    },
    (p) => {
      p[1].sourceSlot.origin[0] = 3.3;
      p[1].sourceSlot.rawIndex = 2;
      p[1].sourceSlot.tjBefore = [{ rawIndex: 1, value: 20, textDelta: -0.2 }];
    },
    (p) => {
      p[1].sourceSlot.state.fontRef = "OTHER";
    },
    (p) => {
      p[1].sourceSlot.state.charSpacing = 1;
    },
    (p) => {
      p[1].signature = "other-native-state";
    },
    (p) => {
      p[1].source.operatorOrder++;
    },
    (p) => {
      p[1].source.glyphOrdinal = 3;
    },
    (p) => {
      p[1].source.kind = "text-stroke";
    },
    (p) => {
      p[1].clipped = [12, 13];
    },
    (p) => {
      p[0].support.push(15);
      p[0].clipped.push(15);
    },
  ];
  for (const change of changes) {
    const paints = pair();
    change(paints);
    none(paints);
  }
});

test("shared-clear evidence never yields eligible text", () => {
  const paints = pair();
  paints[1].fullyClearedPixels = [11];
  // Clear evidence on text-fill can be malformed or conservatively ineligible.
  let result;
  try {
    result = plan(paints);
  } catch {
    return;
  }
  assert.deepEqual(result.pairs, []);
  assert.deepEqual(result.eligiblePaintIds, []);
});

test("malformed identities and pixel sets reject instead of being silently pruned", () => {
  for (const change of [
    (p) => {
      p[1].source.paintId = p[0].source.paintId;
    },
    (p) => {
      p[0].support = [11, 9];
    },
    (p) => {
      p[0].support = [9, 9, 11];
    },
    (p) => {
      p[0].support = [-1, 9, 11];
    },
    (p) => {
      p[0].clipped = [9, 10, 31];
    },
    (p) => {
      p[0].opaqueOverwritePixels = [31];
    },
    (p) => {
      p[0].fullyClearedPixels = [31];
    },
  ]) {
    const paints = pair();
    change(paints);
    assert.throws(() => plan(paints));
  }
});

test("zero budget rejects before reading pixel getters or constructing the inverted index", () => {
  for (const limits of [{ peakBytes: 0 }, { visits: 0 }]) {
    const paints = pair();
    let reads = 0;
    Object.defineProperty(paints[0].support, 0, {
      get() {
        reads++;
        return 9;
      },
    });
    assert.throws(() => plan(paints, limits));
    assert.equal(reads, 0);
  }
});

test("returned plan owns frozen pixel sets and is unaffected by caller source mutation", () => {
  const paints = pair(),
    result = plan(paints);
  for (const value of [
    result,
    result.pairs,
    result.eligiblePaintIds,
    result.stats,
    ...result.pairs,
    ...result.pairs.map((p) => p.pixels),
  ])
    assert.ok(Object.isFrozen(value));
  paints[0].support.length = 0;
  paints[1].sourceSlot.origin[0] = 99;
  assert.deepEqual(result.pairs, [{ earlierPaintId: 41, laterPaintId: 7, pixels: [11] }]);
});

test("undeclared numeric slot state fields are ignored without entering the owned plan", () => {
  const paints = pair();
  paints[0].sourceSlot.state.extra = 1;
  paints[1].sourceSlot.state.extra = 2;
  // Fixed-field projection: extensions neither authorize nor disqualify a pair.
  assert.deepEqual(plan(paints), plan(pair()));
});

test("undeclared large-array slot state fields are not copied or compared", () => {
  const paints = pair();
  let reads = 0;
  const extra = Array(4096).fill(0);
  Object.defineProperty(extra, 0, {
    get() {
      reads++;
      throw new Error("unknown array read");
    },
  });
  paints[0].sourceSlot.state.extra = extra;
  paints[1].sourceSlot.state.extra = [];
  assert.deepEqual(plan(paints), plan(pair()));
  assert.equal(reads, 0);
});

test("many unknown keys and unknown getters do not affect projection or its budget", () => {
  const paints = pair();
  let reads = 0;
  for (const p of paints) {
    for (const object of [p, p.source, p.sourceSlot, p.sourceSlot.state]) {
      for (let i = 0; i < 10_000; i++) object[`unknown_${i}`] = i;
      Object.defineProperty(object, "unknownGetter", {
        enumerable: true,
        get() {
          reads++;
          throw new Error("unknown getter read");
        },
      });
    }
  }
  // Exact result equality includes stats and forbids extension data in the output.
  assert.deepEqual(plan(paints), plan(pair()));
  assert.equal(reads, 0);
});

test("fixed-field projection never enumerates caller object keys", () => {
  let enumerations = 0;
  const watch = (object) =>
    new Proxy(object, {
      ownKeys() {
        enumerations++;
        throw new Error("caller keys enumerated");
      },
      getOwnPropertyDescriptor(target, key) {
        return Reflect.getOwnPropertyDescriptor(target, key);
      },
    });
  const wrap = (paints) =>
    paints.map((p) => {
      p.source = watch(p.source);
      p.sourceSlot.state = watch(p.sourceSlot.state);
      p.sourceSlot.tjBefore = p.sourceSlot.tjBefore.map(watch);
      p.sourceSlot = watch(p.sourceSlot);
      return watch(p);
    });
  // Proxy is only an enumeration sentinel, not a renderer/source identity.
  assert.deepEqual(plan(wrap(pair())), plan(pair()));
  const withTJ = pair();
  withTJ[1].sourceSlot.tjBefore = [{ rawIndex: 0, value: 20, textDelta: -0.2 }];
  const expected = plan(withTJ);
  assert.deepEqual(plan(wrap(withTJ)), expected);
  assert.equal(enumerations, 0);
});

test("known field accessors reject without invoking their getters", () => {
  for (const field of ["signature", "paintId", "origin", "fontRef", "value"]) {
    const paints = pair();
    let reads = 0;
    const tj = { rawIndex: 0, value: 20, textDelta: -0.2 };
    const targets = {
      signature: paints[0],
      paintId: paints[0].source,
      origin: paints[0].sourceSlot,
      fontRef: paints[0].sourceSlot.state,
      value: tj,
    };
    if (field === "value") paints[0].sourceSlot.tjBefore = [tj];
    Object.defineProperty(targets[field], field, {
      enumerable: true,
      get() {
        reads++;
        throw new Error("known getter invoked");
      },
    });
    assert.throws(() => plan(paints));
    assert.equal(reads, 0);
  }
});

test("owned known-field copies must fit the peak budget", () => {
  const paints = pair();
  for (const p of paints) p.signature = "s".repeat(65_536);
  assert.deepEqual(plan(paints).eligiblePaintIds, [41, 7]);
  assert.throws(() => plan(paints, { peakBytes: 4096 }), /PDF_RASTER_LIMIT/);
});

test("closed pixel squares touching the exact slot edge retain both shared pixels", () => {
  // Pure manual planning geometry, not evidence of native contribution preservation.
  // A=[1,3], B=[3,5]; squares [2,3] and [3,4] both touch the shared edge x=3.
  // Pixel 9 remains private to A and pixel 12 remains private to B.
  const paints = [paint(41, 0, 1, 2, [9, 10, 11], [9]), paint(7, 1, 3, 2, [10, 11, 12], [12])];
  const result = plan(paints);
  assert.deepEqual(result.pairs, [{ earlierPaintId: 41, laterPaintId: 7, pixels: [10, 11] }]);
  assert.deepEqual(result.eligiblePaintIds, [41, 7]);
});
