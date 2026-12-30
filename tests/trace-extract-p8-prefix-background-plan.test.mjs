// Synthetic numeric candidate planning only. No native/source authentication,
// actual backdrop equality, glyph survival or reader authority is established.
// Prefix means actual array order, never numeric paintId sorting.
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

const plan = (paints, limits = {}, height = 4) =>
  planTextCompositions({
    width: 8,
    height,
    paints,
    limits: { peakBytes: 128 * 2 ** 20, visits: 8_000_000, ...limits },
  });
const background = (paintId, support, kind = "geometry-fill") => ({
  source: { paintId, operatorOrder: 2, callOrdinal: 0, glyphOrdinal: null, kind },
  signature: "background-state-is-not-text-state",
  support: [...support],
  clipped: [...support],
  opaqueOverwritePixels: [...support],
  fullyClearedPixels: [],
  boundaryContact: false,
});
const covering = () => background(900, [9, 10, 11, 12, 13]);
const expectedPairs = [{ earlierPaintId: 41, laterPaintId: 7, pixels: [11] }];
const accepted = (paints) => {
  const result = plan(paints);
  assert.deepEqual(result.pairs, expectedPairs);
  assert.deepEqual(result.eligiblePaintIds, [41, 7]);
  return result;
};
const refused = (paints) => {
  const result = plan(paints);
  assert.deepEqual(result.pairs, []);
  assert.deepEqual(result.eligiblePaintIds, []);
};

test("control: adjacent source-compatible text keeps private cores and shared pixel 11", () => {
  accepted(pair());
});

test("prefix background covering both glyphs is included in B, not a third text participant", () => {
  accepted(pair());
  for (const kind of ["geometry-fill", "geometry-stroke", "image"]) {
    const prefix = covering();
    prefix.source.kind = kind;
    accepted([prefix, ...pair()]);
  }
});

test("multiple prefix layers use native order rather than paintId sorting", () => {
  const older = covering(),
    newer = background(1, [9, 11, 13]);
  older.source.operatorOrder = 1;
  newer.source.operatorOrder = 2;
  accepted([older, newer, ...pair()]);
});

test("between-paint contact rejects and a noncontact intervening paint cannot restore adjacency", () => {
  accepted(pair());
  for (const pixels of [[11], [9], [31]]) {
    const [a, b] = pair();
    refused([a, background(900, pixels), b]);
  }
});

test("suffix contact rejects shared pixels and either glyph's private support", () => {
  accepted(pair());
  for (const pixels of [[11], [9], [13]]) refused([...pair(), background(900, pixels)]);
});

test("prefix does not hide a later private-only contact, including transparent-alpha evidence", () => {
  for (const opaque of [true, false]) {
    const suffix = background(901, [9]);
    if (!opaque) suffix.opaqueOverwritePixels = [];
    refused([covering(), ...pair(), suffix]);
  }
});

test("private-only suffix contamination propagates across the entire text overlap chain", () => {
  const chain = [
    paint(41, 0, 1, 2.5, [9, 10, 11], [9]),
    paint(7, 1, 3.5, 2, [11, 12, 13], [12]),
    paint(90, 2, 5.5, 1.5, [13, 14], [14]),
  ];
  assert.equal(plan(chain).pairs.length, 2);
  refused([...chain, background(900, [14])]);
});

test("three text participants remain ineligible even behind a valid prefix", () => {
  const third = paint(63, 2, 6, 1, [11, 14]);
  refused([...pair(), third]);
  refused([covering(), ...pair(), third]);
});

for (const kind of ["text-stroke", "ineligible-text-fill"]) {
  test(`third ${kind} still counts as text, regardless of its own eligibility`, () => {
    const third = paint(63, 2, 6, 1, [11, 14]);
    if (kind === "text-stroke") third.source.kind = "text-stroke";
    else third.sourceSlot.tjBefore = [{ rawIndex: 1, value: 0.125, textDelta: -0.00125 }];
    refused([...pair(), third]);
    refused([covering(), ...pair(), third]);
  });
}

test("noncontact suffix background preserves the adjacent pair", () => {
  accepted([...pair(), background(900, [0, 30, 31])]);
  accepted([covering(), ...pair(), background(901, [0, 30, 31])]);
});

test("prefix exception retains independent source, native signature, clip and overwrite guards", () => {
  for (const change of [
    (p) => {
      p[1].sourceSlot.state.fontRef = "OTHER";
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
      p[1].sourceSlot.origin[0] += 0.125;
    },
    (p) => {
      p[1].signature = "OTHER";
    },
    (p) => {
      p[1].clipped = [12, 13];
    },
    (p) => {
      p[1].boundaryContact = true;
    },
    (p) => {
      p[1].opaqueOverwritePixels = [11, 13];
    },
  ]) {
    const control = pair();
    change(control);
    refused(control);
    refused([covering(), ...control]);
  }
});

test("latest-nontext index charges exactly four additional bytes per page pixel", () => {
  // Same supports, state and pair allocations; only dense page area differs.
  const small = plan(pair(), {}, 4),
    large = plan(pair(), {}, 8);
  assert.deepEqual(small.pairs, expectedPairs);
  assert.deepEqual(large.pairs, expectedPairs);
  assert.equal(large.stats.peakBytes - small.stats.peakBytes, 13 * (8 * 8 - 8 * 4));
});

test("validation paint envelope is reserved before reading any paint tuple", () => {
  accepted(pair());
  let reads = 0;
  const paints = pair();
  paints[0] = new Proxy(paints[0], {
    getOwnPropertyDescriptor(target, key) {
      reads++;
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  assert.throws(() => plan(paints, { peakBytes: 128 * 2 - 1 }, 128), /PDF_RASTER_LIMIT/);
  assert.equal(reads, 0);
});

test("candidate history selection follows complete tuple projection and respects its budget", () => {
  const observed = () => {
    const trace = [];
    const paints = pair().map(
      (paint, index) =>
        new Proxy(paint, {
          getOwnPropertyDescriptor(target, key) {
            trace.push(`${index}:${String(key)}`);
            return Reflect.getOwnPropertyDescriptor(target, key);
          },
        }),
    );
    return { paints, trace };
  };
  const normal = observed();
  const dense = plan(normal.paints, {}, 128);
  assert.deepEqual(dense.pairs, expectedPairs);
  const bounded = observed(),
    peakBytes = 13 * 8 * 128 - 1,
    fallback = plan(bounded.paints, { peakBytes }, 128);
  // The old dense allocation does not fit; bounded history now may succeed.
  // Complete caller projection still precedes the new workspace selection.
  assert.deepEqual(fallback.pairs, expectedPairs);
  assert.ok(fallback.stats.peakBytes <= peakBytes);
  const insufficient = observed();
  assert.throws(
    () => plan(insufficient.paints, { peakBytes: dense.stats.peakBytes - 13 * 8 * 128 }, 128),
    /PDF_RASTER_LIMIT/,
  );
  assert.deepEqual(
    insufficient.trace,
    normal.trace,
    "insufficient history still follows complete projection",
  );
  assert.ok(normal.trace.some((key) => key.startsWith("1:")));
  assert.deepEqual(
    bounded.trace,
    normal.trace,
    "both complete input projections precede history admission",
  );
});

test("reported visit and peak boundaries remain exact and fail closed independently", () => {
  for (const paints of [pair(), [covering(), ...pair()], [...pair(), background(900, [9])]]) {
    const result = plan(paints);
    assert.ok(result.stats.visits > 0);
    assert.ok(result.stats.peakBytes > 0);
    const limits = { visits: result.stats.visits, peakBytes: result.stats.peakBytes };
    assert.deepEqual(plan(paints, limits), result);
    assert.throws(() => plan(paints, { ...limits, visits: limits.visits - 1 }), /PDF_RASTER_LIMIT/);
    assert.throws(
      () => plan(paints, { ...limits, peakBytes: limits.peakBytes - 1 }),
      /PDF_RASTER_LIMIT/,
    );
  }
});

test("malformed TJ entries remain rejected before candidate counting", () => {
  const third = paint(63, 2, 6, 1, [11, 14]);
  third.sourceSlot.tjBefore = [0.125];
  assert.throws(() => plan([...pair(), third]), /PDF_TEXT_COMPOSITION_NOT_VERIFIED/);
});
