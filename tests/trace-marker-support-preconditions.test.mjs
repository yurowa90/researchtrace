// Public, numeric-only preflight characterization of existing contracts.
// No marker admission, source/glyph coverage, owner, font or native proof is issued.
// RP0 compares the proposed integer envelope with an independent dense closed-set
// oracle. RP4/RP5 exercise the real existing index; these are not product RED tests.
import test from "node:test";
import assert from "node:assert/strict";
import {
  createPixelRegionBudget,
  createPixelRegionIndex,
  disposePixelRegionBudget,
  getPixelRegionStats,
} from "../lib/trace/record-extract/pixel-region-index.ts";

// Bounds here are [left, top, right, bottom], NOT the index's [x,y,width,height].
// The oracle enumerates integer unit squares and intersects closed intervals.
// It never calls the product index or the proposed expansion to choose expected hits.
function closedSquareHits([left, top, right, bottom], x, y) {
  return Math.max(left, x) <= Math.min(right, x + 1) && Math.max(top, y) <= Math.min(bottom, y + 1);
}
function enumerate(bounds, [x0, y0, x1, y1]) {
  const result = [];
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) if (closedSquareHits(bounds, x, y)) result.push([x, y]);
  return result;
}
// This is the proposal under test, not copied production code.
function proposedPixels([left, top, right, bottom]) {
  const result = [];
  for (let y = Math.ceil(top) - 1; y <= Math.floor(bottom); y++)
    for (let x = Math.ceil(left) - 1; x <= Math.floor(right); x++) result.push([x, y]);
  return result;
}
const paint = (paintId, support, clipped = [...support]) => ({ paintId, support, clipped });
const hits = (index, rect, channel) => {
  const result = [];
  index.visit(rect, channel, (id) => result.push(id));
  return result;
};
function using(paints, run, limits, width = 8, height = 8) {
  const budget = createPixelRegionBudget(limits);
  let index;
  try {
    index = createPixelRegionIndex({ width, height, paints, budget });
    return run(index, budget);
  } finally {
    index?.dispose();
    disposePixelRegionBudget(budget);
    assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
  }
}
const invalid = (e) => e instanceof Error && e.message === "PDF_PIXEL_REGION_NOT_VERIFIED";
const limit = (e) => e instanceof Error && e.message === "PDF_RASTER_LIMIT";

test("RP0: fixed fractional target has x179..390/y509..556 within the original alpha envelope", () => {
  const target = [180, 509.25, 390, 556.5];
  const alphaEnvelope = [179, 508, 391, 558];
  const actual = enumerate(target, [178, 507, 392, 559]);
  assert.equal(actual.length, 212 * 48);
  assert.deepEqual(actual[0], [179, 509]);
  assert.deepEqual(actual.at(-1), [390, 556]);
  assert.deepEqual(
    [...new Set(actual.map(([x]) => x))],
    Array.from({ length: 212 }, (_, i) => 179 + i),
  );
  assert.deepEqual(
    [...new Set(actual.map(([, y]) => y))],
    Array.from({ length: 48 }, (_, i) => 509 + i),
  );
  assert.deepEqual(proposedPixels(target), actual);
  // Entire closed pixel squares, not only their origins, fit inside the envelope.
  for (const [x, y] of actual)
    assert.ok(
      x >= alphaEnvelope[0] &&
        y >= alphaEnvelope[1] &&
        x + 1 <= alphaEnvelope[2] &&
        y + 1 <= alphaEnvelope[3],
    );
});

test("RP0: exhaustive small integer/fractional rectangles match the independent closed-square oracle", () => {
  const coordinates = [0, 0.25, 0.5, 1, 1.25, 2, 2.75, 3, 4];
  let cases = 0;
  for (let a = 0; a < coordinates.length; a++)
    for (let b = a + 1; b < coordinates.length; b++)
      for (let c = 0; c < coordinates.length; c++)
        for (let d = c + 1; d < coordinates.length; d++) {
          const bounds = [coordinates[a], coordinates[c], coordinates[b], coordinates[d]];
          assert.deepEqual(proposedPixels(bounds), enumerate(bounds, [-2, -2, 5, 5]));
          cases++;
        }
  assert.equal(cases, 1296);
});

test("RP0: edge-only and corner-only contact count; a positive gap does not", () => {
  const tile = [2, 2, 4, 4];
  for (const square of [
    [1, 2],
    [4, 2],
    [2, 1],
    [2, 4],
    [1, 1],
    [4, 4],
    [1, 4],
    [4, 1],
  ])
    assert.equal(closedSquareHits(tile, ...square), true);
  for (const square of [
    [0, 2],
    [5, 2],
    [2, 0],
    [2, 5],
    [0, 0],
    [5, 5],
  ])
    assert.equal(closedSquareHits(tile, ...square), false);
  assert.equal(closedSquareHits([2.25, 2.25, 3.75, 3.75], 1, 1), false);
  assert.equal(closedSquareHits([2.25, 2.25, 3.75, 3.75], 2, 2), true);
});

test("RP0: page-edge closed guard includes unobservable outside-page squares, never silently clamps", () => {
  const width = 2,
    height = 2;
  const wanted = enumerate([0, 0, 2, 2], [-2, -2, 3, 3]);
  assert.deepEqual(proposedPixels([0, 0, 2, 2]), wanted);
  assert.ok(wanted.some(([x, y]) => x < 0 || y < 0));
  const insideOnly = wanted.filter(([x, y]) => x >= 0 && y >= 0 && x < width && y < height);
  assert.equal(insideOnly.length, 4);
  assert.ok(insideOnly.length < wanted.length, "clamping changes the proof domain");
  // This only proves that the existing 2x2 index rejects the expanded query.
  // Upstream preservation of "unknown" is a separate, unimplemented contract.
  using(
    [],
    (index) => {
      const points = proposedPixels([0, 0, 2, 2]);
      const [left, top] = points[0],
        [right, bottom] = points.at(-1);
      assert.throws(
        () => hits(index, [left, top, right - left + 1, bottom - top + 1], "support"),
        invalid,
      );
    },
    undefined,
    width,
    height,
  );
});

test("RP4: actual x179 support is missed by the original query and found by the fixed expanded query", () => {
  const width = 750,
    height = 1050;
  const pixel = 509 * width + 179;
  using(
    [paint(7, [pixel])],
    (index, budget) => {
      for (const channel of ["support", "clipped"]) {
        assert.deepEqual(hits(index, [180, 509.25, 210, 47.25], channel), []);
        assert.deepEqual(hits(index, [179, 509, 212, 48], channel), [7]);
      }
      assert.equal(getPixelRegionStats(budget).queries, 4);
    },
    undefined,
    width,
    height,
  );
});

test("RP4: support and clipped are distinct; clipped-away support is not an empty result", () => {
  const width = 750,
    height = 1050;
  const left = 509 * width + 179,
    inside = 510 * width + 180;
  using(
    [paint(7, [left], []), paint(8, [inside])],
    (index) => {
      assert.deepEqual(hits(index, [180, 509.25, 210, 47.25], "support"), [8]);
      assert.deepEqual(hits(index, [179, 509, 212, 48], "support"), [7, 8]);
      assert.deepEqual(hits(index, [179, 509, 212, 48], "clipped"), [8]);
      assert.deepEqual(hits(index, [179, 509, 1, 1], "support"), [7]);
      assert.deepEqual(hits(index, [179, 509, 1, 1], "clipped"), []);
    },
    undefined,
    width,
    height,
  );
});

test("RP4: expanded guard retrieves exact closed contacts and emits one ID per paint", () => {
  const width = 8;
  const pixel = (x, y) => y * width + x;
  const samples = [
    [1, 1],
    [2, 1],
    [4, 4],
    [3, 3],
    [0, 0],
    [5, 5],
  ];
  const rows = samples.map(([x, y], i) => paint(20 + i, [pixel(x, y)]));
  rows.push(paint(99, [pixel(1, 1), pixel(2, 1), pixel(4, 4)]));
  const expected = samples.flatMap(([x, y], i) =>
    closedSquareHits([2, 2, 4, 4], x, y) ? [20 + i] : [],
  );
  expected.push(99);
  using(rows, (index) => {
    for (const channel of ["support", "clipped"])
      assert.deepEqual(hits(index, [1, 1, 4, 4], channel), expected);
  });
});

test("RP5: the exact shared query cap succeeds, then exhaustion revokes every index", () => {
  using(
    [paint(1, [0])],
    (index, budget) => {
      const sibling = createPixelRegionIndex({
        width: 8,
        height: 8,
        paints: [paint(2, [0])],
        budget,
      });
      try {
        assert.deepEqual(hits(index, [0, 0, 1, 1], "support"), [1]);
        assert.deepEqual(hits(sibling, [0, 0, 1, 1], "clipped"), [2]);
        assert.equal(getPixelRegionStats(budget).queries, 2);
        assert.throws(() => hits(index, [0, 0, 1, 1], "support"), limit);
        assert.equal(getPixelRegionStats(budget).queries, 2);
        assert.throws(() => hits(sibling, [0, 0, 1, 1], "support"), invalid);
        assert.throws(() => index.stats, invalid);
        assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
      } finally {
        sibling.dispose();
      }
    },
    { queries: 2 },
  );
});

test("RP5: measured visit work fits an equal cap and fails at one fewer without hidden credit", () => {
  // This measures the existing public accounting boundary, not whether its
  // internal accounting algorithm counts every CPU operation correctly.
  const rows = [paint(1, [0, 2, 16]), paint(2, [7, 63])];
  let charged;
  using(rows, (index, budget) => {
    const before = getPixelRegionStats(budget).visits;
    assert.deepEqual(hits(index, [0, 0, 8, 8], "support"), [1, 2]);
    charged = getPixelRegionStats(budget).visits - before;
    assert.ok(Number.isSafeInteger(charged) && charged > 1);
  });
  using(
    rows,
    (index, budget) => {
      assert.deepEqual(hits(index, [0, 0, 8, 8], "support"), [1, 2]);
      assert.equal(getPixelRegionStats(budget).visits, charged);
      assert.throws(() => hits(index, [0, 0, 8, 8], "support"), limit);
      assert.equal(getPixelRegionStats(budget).visits, charged);
      assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
    },
    { visits: charged },
  );
  using(
    rows,
    (index, budget) => {
      assert.throws(() => hits(index, [0, 0, 8, 8], "support"), limit);
      assert.equal(getPixelRegionStats(budget).visits, charged - 1);
      assert.throws(() => hits(index, [0, 0, 8, 8], "support"), invalid);
      assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
    },
    { visits: charged - 1 },
  );
});

test("RP5: exhausted query budget wins before rectangle getters or callbacks run", () => {
  using(
    [paint(1, [0])],
    (index) => {
      let getters = 0,
        callbacks = 0;
      const rect = [0, 0, 1, 1];
      Object.defineProperty(rect, 0, {
        get() {
          getters++;
          throw Error("PUBLIC_GETTER");
        },
      });
      assert.throws(
        () =>
          index.visit(rect, "support", () => {
            callbacks++;
          }),
        limit,
      );
      assert.equal(getters, 0);
      assert.equal(callbacks, 0);
      assert.throws(() => index.stats, invalid);
    },
    { queries: 0 },
  );
});

test("RP5: original getter and callback errors survive cleanup by object identity", () => {
  for (const kind of ["getter", "callback"])
    using([paint(1, [0])], (index, budget) => {
      const sibling = createPixelRegionIndex({
        width: 8,
        height: 8,
        paints: [paint(2, [1])],
        budget,
      });
      const sentinel = new Error("PUBLIC_FIRST_FAILURE");
      let getters = 0,
        callbacks = 0;
      try {
        const rect = [0, 0, 1, 1];
        if (kind === "getter")
          Object.defineProperty(rect, 0, {
            get() {
              getters++;
              throw sentinel;
            },
          });
        assert.throws(
          () =>
            index.visit(rect, "support", () => {
              callbacks++;
              throw sentinel;
            }),
          (e) => e === sentinel,
        );
        assert.equal(getters, kind === "getter" ? 1 : 0);
        assert.equal(callbacks, kind === "callback" ? 1 : 0);
        assert.throws(() => hits(index, [0, 0, 1, 1], "support"), invalid);
        assert.deepEqual(hits(sibling, [1, 0, 1, 1], "support"), [2]);
      } finally {
        sibling.dispose();
      }
    });
});

test("RP5: caught callback reentry cannot turn the outer query into a clean success", () => {
  using([paint(1, [0])], (index, budget) => {
    const sibling = createPixelRegionIndex({
      width: 8,
      height: 8,
      paints: [paint(2, [1])],
      budget,
    });
    try {
      let callbacks = 0;
      assert.throws(
        () =>
          index.visit([0, 0, 1, 1], "support", () => {
            callbacks++;
            assert.throws(() => index.visit([0, 0, 1, 1], "clipped", () => {}), invalid);
          }),
        invalid,
      );
      assert.equal(callbacks, 1);
      assert.equal(getPixelRegionStats(budget).queries, 2);
      assert.throws(() => index.stats, invalid);
      assert.deepEqual(hits(sibling, [1, 0, 1, 1], "support"), [2]);
    } finally {
      sibling.dispose();
    }
  });
});

test("RP5: index and shared-budget disposal during callbacks are fail-closed and idempotent", () => {
  for (const mode of ["index", "budget"])
    using([paint(1, [0])], (index, budget) => {
      assert.throws(
        () =>
          index.visit([0, 0, 1, 1], "support", () => {
            if (mode === "index") index.dispose();
            else disposePixelRegionBudget(budget);
          }),
        invalid,
      );
      assert.throws(() => hits(index, [0, 0, 1, 1], "support"), invalid);
      index.dispose();
      index.dispose();
      disposePixelRegionBudget(budget);
      disposePixelRegionBudget(budget);
      assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
    });
});
