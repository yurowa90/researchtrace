// Public numeric characterization of changed-pixel membership, not a complete
// support enumerator or a parser/contribution authorization test.
import assert from "node:assert/strict";
import test from "node:test";
import {
  createPixelRegionBudget,
  createPixelRegionIndex,
  disposePixelRegionBudget,
  getPixelRegionStats,
} from "../lib/trace/record-extract/pixel-region-index.ts";

function deviceInterior(pixel, width, height) {
  const x = pixel % width,
    y = Math.floor(pixel / width);
  const normalized = [(x + 0.25) / width, (y + 0.25) / height, 0.5 / width, 0.5 / height];
  const left = normalized[0] * width,
    top = normalized[1] * height;
  const result = [
    left,
    top,
    (normalized[0] + normalized[2]) * width - left,
    (normalized[1] + normalized[3]) * height - top,
  ];
  assert.ok(result[2] > 0 && result[3] > 0);
  assert.ok(left > x && left + result[2] < x + 1 && top > y && top + result[3] < y + 1);
  return result;
}
function scoped(paints, run, { width = 32, height = 32, limits } = {}) {
  const budget = createPixelRegionBudget(limits);
  let index;
  try {
    index = createPixelRegionIndex({ width, height, paints, budget });
    run(index, budget, width, height);
  } finally {
    index?.dispose();
    assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
    disposePixelRegionBudget(budget);
  }
}
const row = (paintId, support, clipped = [...support]) => ({ paintId, support, clipped });
const hit = (index, rect, channel = "support") => {
  const ids = [];
  index.visit(rect, channel, (id) => ids.push(id));
  assert.equal(new Set(ids).size, ids.length);
  return ids.sort((a, b) => a - b);
};

test("interior membership excludes neighboring pixels even within the same tile", () => {
  const pixel = 5 * 32 + 5;
  scoped(
    [row(363, [pixel]), row(364, [pixel + 1]), row(365, [pixel + 32])],
    (index, budget, width, height) => {
      const before = getPixelRegionStats(budget);
      assert.deepEqual(hit(index, deviceInterior(pixel, width, height)), [363]);
      assert.deepEqual(hit(index, deviceInterior(pixel - 1, width, height)), []);
      assert.equal(getPixelRegionStats(budget).queries - before.queries, 2);
    },
  );
});

test("normalization preserves page corners and both sides of tile boundaries", () => {
  const width = 750,
    height = 1050;
  const positions = [
    0,
    15,
    16,
    width - 1,
    15 * width + 15,
    16 * width + 16,
    (height - 1) * width,
    width * height - 1,
  ];
  const paints = positions.map((pixel, id) => row(id, [pixel]));
  scoped(
    paints,
    (index) => {
      for (let id = 0; id < positions.length; id++)
        assert.deepEqual(hit(index, deviceInterior(positions[id], width, height)), [id]);
    },
    { width, height },
  );
});

test("zero-area boundary contact does not count as pixel membership", () => {
  scoped([row(8, [33])], (index) => {
    assert.deepEqual(hit(index, [0, 1, 1, 1]), []);
    assert.deepEqual(hit(index, [2, 1, 1, 1]), []);
    assert.deepEqual(hit(index, [1, 0, 1, 1]), []);
    assert.deepEqual(hit(index, [1, 2, 1, 1]), []);
    assert.deepEqual(hit(index, [1.25, 1.25, 0.5, 0.5]), [8]);
  });
});

test("F/D sharing and clipped membership agree with independently declared pixel sets", () => {
  const F = new Set([65, 66, 97]),
    D = new Set([66, 67]);
  const Fc = new Set([66, 97]),
    Dc = new Set([66]);
  const paints = [row(363, [...F], [...Fc]), row(364, [...D], [...Dc])];
  scoped(paints, (index, budget, width, height) => {
    const before = getPixelRegionStats(budget);
    const changed = [64, 65, 66, 67, 97]; // includes a hypothetical joint-only outside pixel
    for (const pixel of changed)
      for (const channel of ["support", "clipped"]) {
        const sets = channel === "support" ? [F, D] : [Fc, Dc];
        const expected = [363, 364].filter((_, i) => sets[i].has(pixel));
        assert.deepEqual(hit(index, deviceInterior(pixel, width, height), channel), expected);
      }
    const after = getPixelRegionStats(budget);
    assert.equal(after.queries - before.queries, 2 * changed.length);
    assert.ok(after.visits > before.visits);
    assert.equal(after.retainedBytes, before.retainedBytes);
    assert.equal(after.peakBytes, before.peakBytes);
  });
});

test("membership uses the existing query and visit caps without reset or partial success", () => {
  scoped(
    [row(1, [0])],
    (index, budget) => {
      assert.deepEqual(hit(index, [0.25, 0.25, 0.5, 0.5]), [1]);
      assert.throws(() => hit(index, [0.25, 0.25, 0.5, 0.5]), /PDF_RASTER_LIMIT/);
      assert.equal(getPixelRegionStats(budget).queries, 1);
      assert.throws(() => hit(index, [0.25, 0.25, 0.5, 0.5]), /PDF_PIXEL_REGION_NOT_VERIFIED/);
    },
    { limits: { queries: 1 } },
  );
  scoped(
    [row(1, [0])],
    (index, budget) => {
      let callbacks = 0;
      assert.throws(
        () => index.visit([0.25, 0.25, 0.5, 0.5], "support", () => callbacks++),
        /PDF_RASTER_LIMIT/,
      );
      assert.equal(callbacks, 0);
      assert.equal(getPixelRegionStats(budget).visits, 2);
    },
    { limits: { visits: 2 } },
  );
});

test("sentinel/undefined callback errors remain exact and invalidate the index", () => {
  for (const sentinel of [undefined, Object.freeze({ sentinel: true })]) {
    scoped([row(1, [0])], (index) => {
      let caught = false;
      try {
        index.visit([0.25, 0.25, 0.5, 0.5], "support", () => {
          throw sentinel;
        });
      } catch (error) {
        caught = true;
        assert.equal(error, sentinel);
      }
      assert.equal(caught, true);
      assert.throws(() => hit(index, [0.25, 0.25, 0.5, 0.5]), /PDF_PIXEL_REGION_NOT_VERIFIED/);
    });
  }
});

test("reentrant and disposed membership queries cannot become clean empty results", () => {
  scoped([row(1, [0])], (index) => {
    assert.throws(
      () =>
        index.visit([0.25, 0.25, 0.5, 0.5], "support", () => {
          assert.throws(() => hit(index, [0.25, 0.25, 0.5, 0.5]), /PDF_PIXEL_REGION_NOT_VERIFIED/);
        }),
      /PDF_PIXEL_REGION_NOT_VERIFIED/,
    );
  });
  scoped([row(1, [0])], (index) => {
    index.dispose();
    assert.throws(() => hit(index, [0.25, 0.25, 0.5, 0.5]), /PDF_PIXEL_REGION_NOT_VERIFIED/);
  });
});
