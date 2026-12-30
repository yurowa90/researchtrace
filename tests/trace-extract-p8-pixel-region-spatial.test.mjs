// Public synthetic numeric workloads only: no native rendering or parser proof.
// Tests constrain results/budgets, not a particular tree/grid implementation.
import test from "node:test";
import assert from "node:assert/strict";
import {
  createPixelRegionBudget,
  getPixelRegionStats,
  disposePixelRegionBudget,
  createPixelRegionIndex,
} from "../lib/trace/record-extract/pixel-region-index.ts";

const width = 800,
  height = 800;
function pixels(x, y, w, h, stride = width) {
  const result = [];
  for (let yy = y; yy < y + h; yy++)
    for (let xx = x; xx < x + w; xx++) result.push(yy * stride + xx);
  return result;
}
function workload() {
  // Non-spatial registration order; IDs are neither registration nor spatial order.
  return Array.from({ length: 2000 }, (_, registration) => {
    const n = (registration * 73) % 2000;
    const x = (n % 50) * 16 + 3,
      y = Math.floor(n / 50) * 20 + 4;
    const clippedBox = n % 11 === 0 ? null : [x + 1, y + 2, 8, 10];
    return {
      paintId: 10000 + n,
      box: [x, y, 9, 12],
      clippedBox,
      support: pixels(x, y, 9, 12),
      clipped: clippedBox ? pixels(...clippedBox) : [],
    };
  });
}
function intersects(a, b) {
  return (
    b !== null &&
    a[0] < b[0] + b[2] &&
    b[0] < a[0] + a[2] &&
    a[1] < b[1] + b[3] &&
    b[1] < a[1] + a[3]
  );
}
const analytic = (paints, rect, channel) =>
  paints
    .filter((p) => intersects(rect, channel === "support" ? p.box : p.clippedBox))
    .map((p) => p.paintId);
function hits(index, rect, channel) {
  const found = [];
  index.visit(rect, channel, (id) => found.push(id));
  return found; // Never sort: callback registration order is part of the contract.
}
function withIndex(paints, run, limits, dimensions = { width, height }) {
  const budget = createPixelRegionBudget(limits);
  let index;
  try {
    index = createPixelRegionIndex({ ...dimensions, paints, budget });
    return run(index, budget);
  } finally {
    index?.dispose();
    assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
    disposePixelRegionBudget(budget);
  }
}

test("spatial pruning completes 500 cells x two channels for 2000 glyph paints within default 8M visits", () => {
  const paints = workload();
  withIndex(paints, (index, budget) => {
    for (let row = 0; row < 20; row++)
      for (let column = 0; column < 25; column++) {
        const rect = [column * 32, row * 40, 32, 40];
        for (const channel of ["support", "clipped"])
          assert.deepEqual(hits(index, rect, channel), analytic(paints, rect, channel));
      }
    const stats = getPixelRegionStats(budget);
    assert.equal(stats.queries, 1000);
    assert.ok(stats.visits > 0 && stats.visits <= 8_000_000);
    assert.ok(stats.retainedBytes > 0 && stats.retainedBytes <= 64 * 2 ** 20);
    assert.ok(stats.peakBytes >= stats.retainedBytes && stats.peakBytes <= 128 * 2 ** 20);
  });
});

test("full-page and narrow queries preserve input order and emit each multi-run paint once", () => {
  const paints = workload();
  withIndex(paints, (index) => {
    for (const rect of [
      [0, 0, width, height],
      [31.5, 39.5, 33, 41],
      [0, 400, 800, 1],
    ])
      for (const channel of ["support", "clipped"]) {
        const actual = hits(index, rect, channel);
        assert.deepEqual(actual, analytic(paints, rect, channel));
        assert.equal(new Set(actual).size, actual.length);
      }
  });
});

test("partition boundaries and holes agree with a dense pixel-square oracle", () => {
  const side = 257;
  const paints = [
    { paintId: 90, support: [0, 63, 64, 127, 128, 255, 256, side * 256 + 256], clipped: [64, 128] },
    { paintId: 2, support: pixels(62, 62, 5, 5, side), clipped: pixels(64, 64, 2, 2, side) },
    { paintId: 71, support: [side * 128 + 128], clipped: [side * 128 + 128] },
    { paintId: 5, support: [], clipped: [] },
  ];
  // Materialized per-channel occupancy; independent of row/run indexing.
  const dense = new Map(
    paints.map((p) => [
      p.paintId,
      Object.fromEntries(
        ["support", "clipped"].map((channel) => {
          const grid = new Uint8Array(side * side);
          for (const pixel of p[channel]) grid[pixel] = 1;
          return [channel, grid];
        }),
      ),
    ]),
  );
  const rects = [
    [0, 0, side, side],
    [1, 1, 1, 1],
    [256.5, 256.5, 0.5, 0.5],
  ];
  for (const edge of [16, 32, 64, 128, 256]) {
    rects.push([edge - 1, 0, 1, 1], [edge, 0, 1, 1], [edge - 0.25, 0, 0.5, 1]);
    rects.push([edge - 0.25, edge - 0.25, 0.5, 0.5]);
  }
  withIndex(
    paints,
    (index) => {
      for (const rect of rects)
        for (const channel of ["support", "clipped"]) {
          const expected = paints
            .filter((p) => {
              const grid = dense.get(p.paintId)[channel];
              for (let y = Math.floor(rect[1]); y < Math.ceil(rect[1] + rect[3]); y++)
                for (let x = Math.floor(rect[0]); x < Math.ceil(rect[0] + rect[2]); x++)
                  if (grid[y * side + x]) return true;
              return false;
            })
            .map((p) => p.paintId);
          assert.deepEqual(hits(index, rect, channel), expected);
        }
    },
    undefined,
    { width: side, height: side },
  );
});

test("pruning does not bypass zero visits budget and failure revokes sibling indices", () => {
  const budget = createPixelRegionBudget({ visits: 0 });
  const paints = [{ paintId: 7, support: [0], clipped: [0] }];
  const first = createPixelRegionIndex({ width: 8, height: 8, paints, budget });
  const second = createPixelRegionIndex({ width: 8, height: 8, paints, budget });
  try {
    assert.throws(() => hits(first, [0, 0, 8, 8], "support"), /PDF_RASTER_LIMIT/);
    assert.throws(() => second.stats);
    assert.throws(() => hits(second, [0, 0, 1, 1], "clipped"));
    assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
  } finally {
    first.dispose();
    second.dispose();
    disposePixelRegionBudget(budget);
  }
});

test("spatial storage still obeys lowered peak and retained limits", () => {
  for (const limits of [{ peakBytes: 128 }, { retainedBytes: 0 }]) {
    const budget = createPixelRegionBudget(limits);
    try {
      assert.throws(
        () => createPixelRegionIndex({ width, height, paints: workload(), budget }),
        /PDF_RASTER_LIMIT/,
      );
      assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
    } finally {
      disposePixelRegionBudget(budget);
    }
  }
});

test("callback failure, reentry and disposal irrevocably revoke the spatial index", () => {
  for (const mode of ["throw", "reentry", "dispose"]) {
    const paints = [{ paintId: 8, support: [0, 8], clipped: [0, 8] }];
    withIndex(
      paints,
      (index, budget) => {
        let calls = 0;
        assert.throws(() =>
          index.visit([0, 0, 8, 8], "support", () => {
            calls++;
            if (mode === "throw") throw Error("SYNTHETIC_CALLBACK_FAILURE");
            if (mode === "dispose") index.dispose();
            else {
              try {
                index.visit([0, 0, 1, 1], "clipped", () => {});
              } catch {}
            }
          }),
        );
        assert.equal(calls, 1);
        assert.throws(() => index.stats);
        assert.throws(() => hits(index, [0, 0, 1, 1], "support"));
        index.dispose();
        index.dispose();
        assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
      },
      undefined,
      { width: 8, height: 8 },
    );
  }
});
