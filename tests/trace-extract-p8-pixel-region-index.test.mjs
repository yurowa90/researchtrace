// Public synthetic numeric contracts only. This calculator is NOT parser evidence.
// Initially RED at import: pixel-region-index.ts does not exist yet.
import test from "node:test";
import assert from "node:assert/strict";
import {
  createPixelRegionBudget,
  getPixelRegionStats,
  disposePixelRegionBudget,
  createPixelRegionIndex,
} from "../lib/trace/record-extract/pixel-region-index.ts";

const row = (paintId, support, clipped = [...support]) => ({ paintId, support, clipped });
const make = (budget, paints, width = 8, height = 8) =>
  createPixelRegionIndex({ width, height, paints, budget });
const hits = (index, rect, channel = "clipped") => {
  const result = [];
  index.visit(rect, channel, (id) => result.push(id));
  return result.sort((a, b) => a - b);
};
function scoped(run, limits) {
  const budget = createPixelRegionBudget(limits);
  try {
    return run(budget);
  } finally {
    disposePixelRegionBudget(budget);
  }
}

test("pixel region finds actual pixels, not the enclosing paint bbox", () =>
  scoped((budget) => {
    const index = make(budget, [row(7, [0, 63]), row(9, [27])]);
    assert.deepEqual(hits(index, [3, 3, 1, 1]), [9]);
    assert.deepEqual(hits(index, [2, 2, 1, 1]), []);
    assert.deepEqual(hits(index, [0, 0, 8, 8]), [7, 9]);
    index.dispose();
  }));

test("pixel-square intersection is half-open with exact fractional and page-edge bounds", () =>
  scoped((budget) => {
    const index = make(budget, [row(1, [9]), row(2, [63])]); // [1,2)x[1,2), [7,8)x[7,8)
    assert.deepEqual(hits(index, [0, 1, 1, 1]), []);
    assert.deepEqual(hits(index, [2, 1, 1, 1]), []);
    assert.deepEqual(hits(index, [1.999999999, 1, 0.5, 1]), [1]);
    assert.deepEqual(hits(index, [1, 0, 1, 1]), []);
    assert.deepEqual(hits(index, [7.5, 7.5, 0.5, 0.5]), [2]);
    index.dispose();
  }));

test("blank numeric pages and zero-support paints are legitimate", () =>
  scoped((budget) => {
    const empty = make(budget, []);
    const blank = make(budget, [row(3, [])]);
    assert.deepEqual(hits(empty, [0, 0, 8, 8]), []);
    assert.deepEqual(hits(blank, [0, 0, 8, 8], "support"), []);
    empty.dispose();
    blank.dispose();
    assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
  }));

test("index rejects malformed dimensions, paint identities, and noncanonical pixel sets", () => {
  const cases = [
    { width: 0 },
    { width: 1.5 },
    { width: 4097 },
    { width: 4096, height: 4096 },
    { paints: undefined },
    { paints: [row(-1, [0])] },
    { paints: [row(1, [0]), row(1, [1])] },
    { paints: [row(1, [2, 1])] },
    { paints: [row(1, [1, 1])] },
    { paints: [row(1, [-1])] },
    { paints: [row(1, [64])] },
    { paints: [row(1, [0.5])] },
    { paints: [row(1, [NaN])] },
    { paints: [row(1, [0], [1])] },
    { paints: [row(1, [0, 1], [1, 0])] },
  ];
  for (const change of cases)
    scoped((budget) => {
      assert.throws(() =>
        createPixelRegionIndex({ width: 8, height: 8, paints: [], budget, ...change }),
      );
      // Malformed construction does not poison unrelated pages sharing the budget.
      const survivor = make(budget, []);
      assert.deepEqual(hits(survivor, [0, 0, 1, 1]), []);
      survivor.dispose();
    });
  assert.throws(() => createPixelRegionIndex());
  assert.throws(() => make({}, []));
});

test("index owns input and visits each paint once across multiple runs and channels", () =>
  scoped((budget) => {
    const support = [0, 2, 8, 10],
      clipped = [2, 10];
    const paints = [row(4, support, clipped), row(8, [10])];
    const index = make(budget, paints);
    support.fill(63);
    clipped.fill(63);
    paints[0].paintId = 99;
    paints.length = 0;
    assert.deepEqual(hits(index, [0, 0, 4, 2], "support"), [4, 8]);
    assert.deepEqual(hits(index, [0, 0, 1, 2], "clipped"), []);
    assert.deepEqual(hits(index, [0, 0, 1, 2], "support"), [4]);
    assert.deepEqual(hits(index, [2, 0, 1, 2], "clipped"), [4, 8]);
    index.dispose();
  }));

test("invalid query attempts and channel/callback inputs never produce clean-empty results", () => {
  for (const rect of [
    [0, 0, 0, 1],
    [0, 0, 1, -1],
    [-1, 0, 1, 1],
    [7, 0, 2, 1],
    [0, 0, NaN, 1],
    [0, 0, Infinity, 1],
    [0, 0, 1],
  ]) {
    scoped((budget) => {
      const index = make(budget, []);
      const before = getPixelRegionStats(budget).queries;
      assert.throws(() => index.visit(rect, "clipped", () => {}));
      assert.equal(getPixelRegionStats(budget).queries, before + 1);
      index.dispose();
    });
  }
  for (const [channel, callback] of [
    ["bbox", () => {}],
    ["clipped", null],
  ])
    scoped((budget) => {
      const index = make(budget, []);
      assert.throws(() => index.visit([0, 0, 1, 1], channel, callback));
      index.dispose();
    });
});

test("budgets are opaque and limits may only lower documented caps", () => {
  for (const limits of [
    { unknown: 1 },
    { queries: -1 },
    { visits: 0.5 },
    { peakBytes: NaN },
    { retainedBytes: 64 * 2 ** 20 + 1 },
    { peakBytes: 128 * 2 ** 20 + 1 },
    { queries: 100001 },
    { visits: 8000001 },
    { queries: Infinity },
  ])
    assert.throws(() => createPixelRegionBudget(limits));
  assert.throws(() => getPixelRegionStats({}));
  scoped(
    (budget) => {
      const stats = getPixelRegionStats(budget);
      for (const key of ["retainedBytes", "peakBytes", "queries", "visits"])
        assert.equal(Number.isSafeInteger(stats[key]) && stats[key] >= 0, true);
    },
    { retainedBytes: 0, peakBytes: 0, queries: 0, visits: 0 },
  );
});

test("build peak charges borrowed number arrays even when their runs compress well", () => {
  // Two 2048-entry number arrays alone borrow 32768 bytes. Their runs are tiny.
  const pixels = Array.from({ length: 2048 }, (_, i) => i);
  scoped(
    (budget) => {
      assert.throws(() => make(budget, [row(1, pixels)], 64, 32));
    },
    { retainedBytes: 16000, peakBytes: 16000 },
  );
  // Fragmented sets must also be bounded, not assumed to compress.
  scoped(
    (budget) => {
      const checkerboard = Array.from({ length: 2048 }, (_, i) => i * 2);
      assert.throws(() => make(budget, [row(1, checkerboard)], 64, 64));
    },
    { retainedBytes: 128, peakBytes: 128 * 2 ** 20 },
  );
});

test("shared page retention aggregates and is released exactly once", () =>
  scoped((budget) => {
    const first = make(budget, [row(1, [0, 2, 4])]);
    const one = getPixelRegionStats(budget).retainedBytes;
    assert.ok(one > 0);
    const second = make(budget, [row(2, [8, 10, 12])]);
    assert.ok(getPixelRegionStats(budget).retainedBytes > one);
    first.dispose();
    const remaining = getPixelRegionStats(budget).retainedBytes;
    assert.ok(remaining > 0);
    first.dispose();
    assert.equal(getPixelRegionStats(budget).retainedBytes, remaining);
    assert.deepEqual(hits(second, [0, 0, 8, 8]), [2]);
    second.dispose();
    second.dispose();
    assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
    assert.ok(getPixelRegionStats(budget).peakBytes >= one);
  }));

test("shared query or visit exhaustion revokes all page indices", () => {
  for (const limits of [{ queries: 1 }, { visits: 0 }])
    scoped((budget) => {
      const first = make(budget, [row(1, [0])]);
      const second = make(budget, [row(2, [0])]);
      if (limits.queries) assert.deepEqual(hits(first, [0, 0, 1, 1]), [1]);
      assert.throws(() => hits(second, [0, 0, 1, 1]));
      assert.throws(() => hits(first, [0, 0, 1, 1]));
      first.dispose();
      second.dispose();
    }, limits);
});

test("callback throw, callback disposal, and caught reentry irrevocably fail only that index", () => {
  for (const mode of ["throw", "dispose", "reenter"])
    scoped((budget) => {
      const index = make(budget, [row(1, [0])]);
      const other = make(budget, [row(2, [1])]);
      assert.throws(() =>
        index.visit([0, 0, 1, 1], "clipped", () => {
          if (mode === "throw") throw Error("synthetic callback failure");
          if (mode === "dispose") index.dispose();
          if (mode === "reenter") {
            try {
              index.visit([0, 0, 1, 1], "clipped", () => {});
            } catch {}
          }
        }),
      );
      assert.throws(() => hits(index, [0, 0, 1, 1]));
      assert.deepEqual(hits(other, [1, 0, 1, 1]), [2]);
      index.dispose();
      index.dispose();
      other.dispose();
      assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
    });
});

test("budget disposal revokes every index and later cleanup remains idempotent", () => {
  const budget = createPixelRegionBudget();
  const first = make(budget, [row(1, [0])]),
    second = make(budget, []);
  disposePixelRegionBudget(budget);
  disposePixelRegionBudget(budget);
  assert.throws(() => hits(first, [0, 0, 1, 1]));
  assert.throws(() => hits(second, [0, 0, 1, 1]));
  assert.throws(() => make(budget, []));
  first.dispose();
  second.dispose();
  first.dispose();
  // Known budgets retain read-only administrative counters after disposal.
  assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
});

// Measure the implementation's accounted ownership rather than fixing run sizes.
test("retained cap applies across pages rather than independently to each index", () => {
  let pageBytes;
  scoped((budget) => {
    const index = make(budget, [row(1, [0, 2, 4])]);
    pageBytes = getPixelRegionStats(budget).retainedBytes;
    assert.ok(pageBytes > 0);
    index.dispose();
  });
  scoped(
    (budget) => {
      const first = make(budget, [row(1, [0, 2, 4])]);
      assert.throws(() => make(budget, [row(2, [0, 2, 4])]));
      assert.throws(() => hits(first, [0, 0, 1, 1]));
      first.dispose();
      assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
    },
    { retainedBytes: pageBytes },
  );
});

test("query rejects positive dimensions whose floating-point endpoints collapse", () => {
  for (const rect of [
    [1, 1, Number.MIN_VALUE, 1],
    [1, 1, 1, Number.MIN_VALUE],
  ])
    scoped((budget) => {
      const index = make(budget, []);
      const before = getPixelRegionStats(budget).queries;
      assert.throws(() => hits(index, rect));
      assert.equal(getPixelRegionStats(budget).queries, before + 1);
      assert.throws(() => hits(index, [0, 0, 1, 1]));
      index.dispose();
    });
});

test("rectangle getter disposal and caught reentry cannot return a clean query", () => {
  for (const mode of ["dispose-index", "dispose-budget", "reenter", "throw"])
    scoped((budget) => {
      const index = make(budget, [row(1, [0])]);
      const rect = [0, 0, 1, 1];
      Object.defineProperty(rect, 0, {
        get() {
          if (mode === "dispose-index") index.dispose();
          if (mode === "dispose-budget") disposePixelRegionBudget(budget);
          if (mode === "reenter") {
            try {
              index.visit([0, 0, 1, 1], "clipped", () => {});
            } catch {}
          }
          if (mode === "throw") throw Error("synthetic rect getter failure");
          return 0;
        },
      });
      let callbacks = 0;
      assert.throws(() =>
        index.visit(rect, "clipped", () => {
          callbacks++;
        }),
      );
      assert.equal(callbacks, 0);
      assert.throws(() => hits(index, [0, 0, 1, 1]));
      index.dispose();
      assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
    });
});

test("construction getter failure releases temporary charges without poisoning shared pages", () =>
  scoped((budget) => {
    const survivor = make(budget, [row(1, [0])]);
    const retained = getPixelRegionStats(budget).retainedBytes;
    const pixels = [0];
    Object.defineProperty(pixels, 0, {
      get() {
        throw Error("synthetic pixel getter failure");
      },
    });
    assert.throws(() => make(budget, [row(2, pixels, [0])]));
    assert.equal(getPixelRegionStats(budget).retainedBytes, retained);
    assert.deepEqual(hits(survivor, [0, 0, 1, 1]), [1]);
    survivor.dispose();
    assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
  }));

// Independent dense-pixel oracle for compressed run searches; public seed only.
test("run queries match dense pixel enumeration across fractional rectangles", () => {
  scoped((budget) => {
    let seed = 0x51a7c3;
    const next = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return seed >>> 0;
    };
    const width = 32,
      height = 16;
    const paints = Array.from({ length: 12 }, (_, paintId) => {
      const support = [
        ...new Set(Array.from({ length: 70 }, () => next() % (width * height))),
      ].sort((a, b) => a - b);
      const clipped = support.filter(() => next() % 3 !== 0);
      return row(paintId, new Uint32Array(support), new Uint32Array(clipped));
    });
    const index = make(budget, paints, width, height);
    for (let attempt = 0; attempt < 200; attempt++) {
      const x = (next() % (width * 8 - 1)) / 8;
      const y = (next() % (height * 8 - 1)) / 8;
      const w = ((next() % ((width - x) * 8)) + 1) / 8;
      const h = ((next() % ((height - y) * 8)) + 1) / 8;
      const rect = [x, y, w, h],
        channel = attempt % 2 ? "support" : "clipped";
      const expected = paints
        .filter((paint) =>
          Array.from(paint[channel]).some((pixel) => {
            const px = pixel % width,
              py = Math.floor(pixel / width);
            return px < x + w && px + 1 > x && py < y + h && py + 1 > y;
          }),
        )
        .map((paint) => paint.paintId);
      assert.deepEqual(hits(index, rect, channel), expected);
    }
    index.dispose();
  });
});

test("index stats reports owned retention without consuming queries and revokes on disposal", () =>
  scoped((budget) => {
    const first = make(budget, [row(1, [0, 2, 4])]);
    const second = make(budget, [row(2, [8, 10])]);
    const before = getPixelRegionStats(budget);
    const firstStats = first.stats,
      secondStats = second.stats;
    assert.ok(firstStats && secondStats, "index.stats API is required");
    assert.equal(Number.isSafeInteger(firstStats.retainedBytes), true);
    assert.ok(firstStats.retainedBytes > 0 && secondStats.retainedBytes > 0);
    assert.equal(firstStats.retainedBytes + secondStats.retainedBytes, before.retainedBytes);
    assert.equal(Object.isFrozen(firstStats), true);
    assert.throws(() => {
      firstStats.retainedBytes = 0;
    });
    for (let i = 0; i < 3; i++) assert.equal(first.stats.retainedBytes, firstStats.retainedBytes);
    assert.equal(getPixelRegionStats(budget).queries, before.queries);
    assert.equal(getPixelRegionStats(budget).visits, before.visits);
    first.dispose();
    first.dispose();
    assert.throws(() => first.stats);
    assert.equal(second.stats.retainedBytes, getPixelRegionStats(budget).retainedBytes);
    second.dispose();
    assert.throws(() => second.stats);
    assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
  }));

test("index stats rejects shared failure or budget disposal while administrative stats remain readable", () => {
  for (const mode of ["exhaustion", "dispose"]) {
    const budget = createPixelRegionBudget({ queries: 0 });
    const first = make(budget, [row(1, [0])]),
      second = make(budget, []);
    try {
      assert.ok(first.stats, "index.stats API is required");
      assert.ok(second.stats, "blank index also has live stats");
      assert.equal(getPixelRegionStats(budget).queries, 0);
      if (mode === "exhaustion") assert.throws(() => hits(first, [0, 0, 1, 1]));
      else disposePixelRegionBudget(budget);
      const queries = getPixelRegionStats(budget).queries;
      assert.throws(() => first.stats);
      assert.throws(() => second.stats);
      assert.equal(getPixelRegionStats(budget).queries, queries);
      first.dispose();
      second.dispose();
      assert.equal(getPixelRegionStats(budget).retainedBytes, 0);
    } finally {
      first.dispose();
      second.dispose();
      disposePixelRegionBudget(budget);
    }
  }
});
