// Public numeric reservation contracts only. No buffer ownership, callbacks,
// renderer identity, or parser evidence is issued by this API.
import test from "node:test";
import assert from "node:assert/strict";
import * as regions from "../lib/trace/record-extract/pixel-region-index.ts";

// Proposed API: reservePixelRegionRetained(budget, bytes) ->
// { readonly stats: { retainedBytes }, dispose(): void }.
// Primitive safe-integer bytes only. Stats require a live lease/open budget;
// administrative budget stats remain readable after failure/disposal.
function reserve(budget, bytes) {
  assert.equal(typeof regions.reservePixelRegionRetained, "function", "RETAINED_LEASE_API_MISSING");
  return regions.reservePixelRegionRetained(budget, bytes);
}
function index(budget) {
  return regions.createPixelRegionIndex({
    width: 8,
    height: 8,
    budget,
    paints: [{ paintId: 8, support: [0, 1, 8, 9], clipped: [0, 8] }],
  });
}
function withBudget(run, limits) {
  const budget = regions.createPixelRegionBudget(limits);
  try {
    run(budget);
  } finally {
    regions.disposePixelRegionBudget(budget);
  }
}

test("retained lease reserves before caller allocation and releases exactly once", () => {
  withBudget((budget) => {
    const before = regions.getPixelRegionStats(budget);
    const lease = reserve(budget, 4096);
    const reserved = regions.getPixelRegionStats(budget);
    assert.equal(reserved.retainedBytes, before.retainedBytes + 4096);
    assert.ok(reserved.peakBytes >= reserved.retainedBytes);
    assert.equal(lease.stats.retainedBytes, 4096);
    assert.equal(reserved.queries, before.queries);
    assert.equal(reserved.visits, before.visits);
    // Actual allocation is performed only after successful reservation.
    const buffer = new Uint8Array(4096);
    buffer[0] = 37;
    lease.dispose();
    lease.dispose();
    assert.equal(regions.getPixelRegionStats(budget).retainedBytes, before.retainedBytes);
    assert.throws(() => lease.stats);
    // Lease disposal is logical accounting, not arbitrary caller-buffer clearing.
    assert.equal(buffer[0], 37);
  });
});

test("retained lease shares lowered retained cap with a live numeric index", () => {
  let numericBytes;
  withBudget((budget) => {
    const owner = index(budget);
    numericBytes = owner.stats.retainedBytes;
    owner.dispose();
  });
  withBudget(
    (budget) => {
      const owner = index(budget);
      const lease = reserve(budget, 64);
      assert.equal(regions.getPixelRegionStats(budget).retainedBytes, numericBytes + 64);
      assert.throws(() => reserve(budget, 1), /PDF_RASTER_LIMIT/);
      assert.throws(() => owner.stats);
      assert.throws(() => lease.stats);
      assert.throws(() => owner.visit([0, 0, 1, 1], "support", () => {}));
      assert.equal(regions.getPixelRegionStats(budget).retainedBytes, 0);
      owner.dispose();
      lease.dispose();
      assert.equal(regions.getPixelRegionStats(budget).retainedBytes, 0);
    },
    { retainedBytes: numericBytes + 64 },
  );
});

test("retained leases contribute to index construction peak before new buffers allocate", () => {
  withBudget(
    (budget) => {
      const lease = reserve(budget, 512);
      assert.throws(() => index(budget), /PDF_RASTER_LIMIT/);
      assert.throws(() => lease.stats);
      assert.equal(regions.getPixelRegionStats(budget).retainedBytes, 0);
      assert.ok(regions.getPixelRegionStats(budget).peakBytes <= 512);
      lease.dispose();
    },
    { peakBytes: 512 },
  );
});

test("lease acquisition enforces peak cap and prevents caller allocation on rejection", () => {
  withBudget(
    (budget) => {
      const live = reserve(budget, 128);
      let allocated = false;
      assert.throws(() => {
        reserve(budget, 129);
        allocated = true;
      }, /PDF_RASTER_LIMIT/);
      assert.equal(allocated, false);
      assert.throws(() => live.stats);
      assert.equal(regions.getPixelRegionStats(budget).retainedBytes, 0);
      live.dispose();
    },
    { peakBytes: 256 },
  );
});

test("budget disposal invalidates every lease and leaves administrative stats available", () => {
  withBudget((budget) => {
    const a = reserve(budget, 32),
      b = reserve(budget, 96);
    assert.equal(regions.getPixelRegionStats(budget).retainedBytes, 128);
    regions.disposePixelRegionBudget(budget);
    assert.throws(() => a.stats);
    assert.throws(() => b.stats);
    assert.throws(() => reserve(budget, 0));
    a.dispose();
    b.dispose();
    a.dispose();
    assert.equal(regions.getPixelRegionStats(budget).retainedBytes, 0);
  });
});

test("invalid numeric requests do not coerce getters or poison unrelated owners", () => {
  withBudget((budget) => {
    const live = reserve(budget, 16);
    let accessed = 0;
    const coercible = {
      get valueOf() {
        accessed++;
        throw Error("must not coerce");
      },
      get bytes() {
        accessed++;
        throw Error("must not read DTO");
      },
      get [Symbol.toPrimitive]() {
        accessed++;
        throw Error("must not coerce");
      },
    };
    for (const bytes of [undefined, null, -1, 0.5, NaN, Infinity, "16", 16n, coercible])
      assert.throws(() => reserve(budget, bytes));
    assert.equal(accessed, 0);
    assert.equal(live.stats.retainedBytes, 16);
    const zero = reserve(budget, 0);
    assert.equal(zero.stats.retainedBytes, 0);
    zero.dispose();
    live.dispose();
  });
});

test("opaque budget cannot be forged and constructing index getters cannot reenter reservation", () => {
  assert.throws(() => reserve({}, 16));
  withBudget((budget) => {
    const prior = reserve(budget, 16);
    let getterRan = false,
      nestedSucceeded = false;
    const support = [0];
    Object.defineProperty(support, 0, {
      get() {
        getterRan = true;
        try {
          const nested = reserve(budget, 8);
          nestedSucceeded = true;
          nested.dispose();
        } catch {
          /* Inner rejection must not make outer construction succeed. */
        }
        return 0;
      },
    });
    assert.throws(() =>
      regions.createPixelRegionIndex({
        width: 8,
        height: 8,
        budget,
        paints: [{ paintId: 1, support, clipped: [] }],
      }),
    );
    assert.equal(getterRan, true);
    assert.equal(nestedSucceeded, false);
    // Reentrant malformed construction has no capacity exhaustion: prior owner survives.
    assert.equal(prior.stats.retainedBytes, 16);
    prior.dispose();
  });
});
