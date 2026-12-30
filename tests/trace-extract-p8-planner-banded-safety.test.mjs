// Public synthetic safety pretests; no native/source authentication claim.
// Run: node --import ./tests/register.mjs --test <this file>
// Frozen original: P8_PLANNER_TEST_MODULE=/absolute/path/to/text-composition-plan.ts
// The override is an absolute filesystem path, with no import failure fallback.
// Eight scenarios. Dense literal subtests must pass on the frozen original;
// CAPABILITY RED subtests must fail there at the old workspace admission.
// The low-budget negative semantics cases still require a successful plan(NONE),
// not a thrown LIMIT. LIMIT is never accepted as evidence of safe classification.
import test from "node:test";
import assert from "node:assert/strict";
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";

const override = process.env.P8_PLANNER_TEST_MODULE;
if (override !== undefined) {
  assert.ok(isAbsolute(override), "P8_PLANNER_TEST_MODULE must be an absolute file path");
}
const moduleURL =
  override === undefined
    ? new URL("../lib/trace/record-extract/text-composition-plan.ts", import.meta.url)
    : pathToFileURL(override);
const { planTextCompositions } = await import(moduleURL.href);
assert.equal(typeof planTextCompositions, "function", "explicit target must export planner");

const BIG = 128 * 2 ** 20;
const VISITS = 8_000_000;
const W = 1024;
const H = 256;
const LOW = 64_000;
const LIMIT = "PDF_RASTER_LIMIT";
const ERROR = "PDF_TEXT_COMPOSITION_NOT_VERIFIED";
const NONE = { pairs: [], eligiblePaintIds: [] };
const FIELDS = ["support", "clipped", "opaqueOverwritePixels", "fullyClearedPixels"];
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
function text(id, ordinal, support, opaque = []) {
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
      state: state(),
    },
    signature: "public-same-state",
    support: [...support],
    clipped: [...support],
    opaqueOverwritePixels: [...opaque],
    fullyClearedPixels: [],
    boundaryContact: false,
  };
}
function geom(id, support) {
  return {
    source: {
      paintId: id,
      operatorOrder: 2,
      callOrdinal: 0,
      glyphOrdinal: null,
      kind: "geometry-fill",
    },
    signature: "public-geometry",
    support: [...support],
    clipped: [...support],
    opaqueOverwritePixels: [],
    fullyClearedPixels: [],
    boundaryContact: false,
  };
}
function materialize(mk, typed) {
  const paints = mk();
  if (typed)
    for (const p of paints) for (const field of FIELDS) p[field] = Uint32Array.from(p[field]);
  return paints;
}
function run(paints, peakBytes = BIG, visits = VISITS, width = W, height = H) {
  return planTextCompositions({
    width,
    height,
    policy: "source-faithful",
    paints,
    limits: { peakBytes, visits },
  });
}
function semantic(result) {
  assert.ok(Object.isFrozen(result));
  assert.ok(Object.isFrozen(result.pairs));
  assert.ok(Object.isFrozen(result.eligiblePaintIds));
  for (const pair of result.pairs) {
    assert.ok(Object.isFrozen(pair));
    assert.ok(Object.isFrozen(pair.pixels));
  }
  return {
    pairs: result.pairs.map(({ earlierPaintId, laterPaintId, pixels }) => ({
      earlierPaintId,
      laterPaintId,
      pixels: [...pixels],
    })),
    eligiblePaintIds: [...result.eligiblePaintIds],
  };
}
const onePair = (earlierPaintId, laterPaintId, pixels) => ({
  pairs: [{ earlierPaintId, laterPaintId, pixels }],
  eligiblePaintIds: [earlierPaintId, laterPaintId],
});
const AB = () => [text(41, 0, [0, 1, 2]), text(7, 1, [2, 3, 4])];

// All low caps below 13*area force the new admission branch independently of
// candidate stats. Dense semantic + manual literal are compared separately.
async function compare(t, mk, expected, caps = [LOW], check = () => {}) {
  await t.test("DENSE ORACLE: plain/Uint32 agree with manual literal", () => {
    for (const typed of [false, true]) {
      assert.deepEqual(semantic(run(materialize(mk, typed))), expected);
    }
  });
  for (const cap of caps) {
    await t.test(`CAPABILITY RED: successful classification at peak ${cap}`, () => {
      assert.ok(13 * W * H > cap, "old dense payload alone exceeds this cap");
      for (const typed of [false, true]) {
        const result = run(materialize(mk, typed), cap);
        assert.deepEqual(semantic(result), expected);
        assert.ok(result.stats.peakBytes <= cap);
        assert.ok(result.stats.visits <= VISITS);
        check(result);
      }
    });
  }
}

test("S1 rowSpan0: two valid mode0 candidates with all-empty support", async (t) => {
  // Adjacent mode0 fills trigger hasCandidate even though both private cores are0.
  await compare(
    t,
    () => [text(41, 0, []), text(7, 1, [])],
    NONE,
    [8192],
    (result) => {
      assert.ok(result.stats.peakBytes < 15 * W, "empty history must not allocate a row");
    },
  );
});

test("S2 unsafe text-stroke before/after A/B remains a third text participant", async (t) => {
  for (const prefix of [true, false]) {
    await t.test(prefix ? "stroke prefix" : "stroke suffix", async (caseTest) => {
      const mk = () => {
        const third = text(90, 8, [2, 8]);
        third.source.kind = "text-stroke";
        return prefix ? [third, ...AB()] : [...AB(), third];
      };
      await compare(caseTest, mk, NONE);
    });
  }
});

test("S3 late nontext uses max original index under reverse bucket traversal", async (t) => {
  // index0 starts text history; index1 is before A(index2); index4 is after B.
  // Both geometries touch A-private0. Replacing max by last reverse assignment
  // would retain index1+1 instead of index4+1 and wrongly permit the A/B pair.
  const mk = () => [text(80, 8, [9]), geom(900, [0]), ...AB(), geom(1, [0])];
  await compare(t, mk, NONE);
});

test("S4 private-only suffix invalidates the whole chain but not disconnected D/E", async (t) => {
  const mk = () => [
    text(41, 0, [0, 1, 2]),
    text(7, 1, [2, 3, 4]),
    text(90, 2, [4, 5, 6]),
    geom(99, [6]),
    text(23, 10, [10, 11, 12]),
    text(5, 11, [12, 13, 14]),
  ];
  // Suffix touches C-private6 only; unsafe flood must remove A/B and B/C.
  await compare(t, mk, onePair(23, 5, [12]));
});

test("S5 one-row reuse: global IDs, epoch reset, disconnected pair output order", async (t) => {
  const later = 255 * W;
  const mk = () => [
    text(90, 0, [0, 1, 2]),
    text(7, 1, [2, 3, 4]),
    geom(800, [128 * W + 2]),
    text(41, 10, [later, later + 1, later + 2]),
    text(3, 11, [later + 2, later + 3, later + 4]),
  ];
  const expected = {
    pairs: [
      { earlierPaintId: 90, laterPaintId: 7, pixels: [2] },
      { earlierPaintId: 41, laterPaintId: 3, pixels: [261122] },
    ],
    eligiblePaintIds: [90, 7, 41, 3],
  };
  // 30000 < 2*15*W, so any successful proposed band representation has R=1.
  // Geometry has the same local x=2 in a different epoch. Neither its late
  // value nor early counts may contaminate the final pair. IDs are not sorted.
  assert.ok(30_000 < 2 * 15 * W);
  await compare(t, mk, expected, [30_000]);
});

test("S6 opaque hit is accumulated only on shared pixels across distant bands", async (t) => {
  const later = 255 * W;
  const mk = () => [
    text(41, 0, [0, 2, later, later + 2], [0, later]),
    text(7, 1, [2, 3, later + 2, later + 3]),
  ];
  await t.test("private opacity in both bands is allowed", async (caseTest) => {
    await compare(caseTest, mk, onePair(41, 7, [2, 261122]), [30_000]);
  });
  await t.test("shared opacity only in the last band rejects the pair", async (caseTest) => {
    await compare(
      caseTest,
      () => {
        const paints = mk();
        paints[0].opaqueOverwritePixels.push(later + 2);
        return paints;
      },
      NONE,
      [30_000],
    );
  });
});

test("S7 GREEN: insufficient one-row admission and hard caps stay fail-closed", () => {
  assert.deepEqual(semantic(run(AB(), BIG, VISITS, 16384, 8)), onePair(41, 7, [2]));
  const tooSmall = 15 * 16384 - 1;
  assert.throws(() => run(AB(), tooSmall, VISITS, 16384, 8), { message: LIMIT });
  assert.throws(() => run(AB(), BIG + 1), { message: ERROR });
  assert.throws(() => run(AB(), BIG, VISITS + 1), { message: ERROR });
  assert.throws(() => run(AB(), 0), { message: LIMIT });
  assert.throws(() => run(AB(), BIG, 0), { message: LIMIT });
});

test("S8 fixed-peak visits exact/one-less, with sparse cross-band support", async (t) => {
  const mk = () => [
    text(41, 0, [0, 2, 1024, 1026, 261120, 261122]),
    text(7, 1, [2, 3, 1026, 1027, 261122, 261123]),
  ];
  const expected = onePair(41, 7, [2, 1026, 261122]);
  await t.test("DENSE ORACLE: manual literal", () => {
    assert.deepEqual(semantic(run(mk())), expected);
  });
  await t.test("CAPABILITY RED: fixed peak, visits exact/one-less", () => {
    assert.ok(13 * W * H > LOW);
    const base = run(mk(), LOW);
    assert.deepEqual(semantic(base), expected);
    assert.ok(base.stats.visits > 0 && base.stats.visits < VISITS);
    assert.deepEqual(run(mk(), LOW, base.stats.visits), base);
    assert.throws(() => run(mk(), LOW, base.stats.visits - 1), { message: LIMIT });
    // No claim of success monotonicity across different peak limits/R values.
  });
});
