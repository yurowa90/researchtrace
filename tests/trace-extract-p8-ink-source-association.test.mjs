// Source authorization uses the existing target-first EPS predicate.
// Strict actual-ink intersection remains separate. All rectangles are synthetic;
// this numeric helper never creates or registers observed PDF evidence.
import test from "node:test";
import assert from "node:assert/strict";
import {
  createInkGeometryBudget,
  createInkOcclusionIndex,
} from "../lib/trace/record-extract/ink-occlusion.ts";
import { intersects } from "../lib/trace/record-extract/ruled-layout.ts";

const EPS = 1e-7;
const CELL = 1 / 32;
const INVALID = "PDF_INK_GEOMETRY_NOT_VERIFIED";
const LIMIT = "PDF_INK_GEOMETRY_LIMIT";
const small = [0.001, 0.001, 0.001, 0.001];
const miss = [0.02, 0.001, 0.001, 0.001];
const row = (bbox, order = 0) => ({ order, bbox });
function source(index, query, afterOrder) {
  assert.equal(typeof index.intersectsAnySource, "function", "source predicate API is required");
  return index.intersectsAnySource(query, afterOrder);
}
const make = (rows, limits) => createInkOcclusionIndex(rows, createInkGeometryBudget(limits));
const fails = (fn, message = INVALID) => assert.throws(fn, { message });

for (const [name, target, query, expected] of [
  ["positive overlap", [0.2, 0.2, 0.2, 0.2], [0.3, 0.3, 0.2, 0.2], true],
  ["edge touch", [0, 0, 0.5, 0.5], [0.5, 0, 0.1, 0.1], false],
  ["corner touch", [0, 0, 0.5, 0.5], [0.5, 0.5, 0.1, 0.1], false],
  ["overlap below EPS", [0, 0, 0.5, 0.5], [0.5 - EPS / 2, 0, 0.1, 0.1], false],
  ["overlap at EPS", [0, 0, 0.5, 0.5], [0.5 - EPS, 0, 0.1, 0.1], false],
  ["overlap above EPS", [0, 0, 0.5, 0.5], [0.5 - 2 * EPS, 0, 0.1, 0.1], true],
  ["vertical overlap below EPS", [0, 0, 0.5, 0.5], [0, 0.5 - EPS / 2, 0.1, 0.1], false],
  ["tiny target inside large query", [0.4, 0.4, EPS / 4, EPS / 4], [0.3, 0.3, 0.2, 0.2], true],
  ["tiny query inside large target", [0.3, 0.3, 0.2, 0.2], [0.4, 0.4, EPS / 4, EPS / 4], true],
  ["equal tiny boxes", [0.4, 0.4, EPS / 4, EPS / 4], [0.4, 0.4, EPS / 4, EPS / 4], false],
  [
    "subnormal equal boxes",
    [0, 0, Number.MIN_VALUE, Number.MIN_VALUE],
    [0, 0, Number.MIN_VALUE, Number.MIN_VALUE],
    false,
  ],
]) {
  test(`source association preserves legacy predicate: ${name}`, () => {
    assert.equal(intersects(target, query), expected, "independent literal legacy oracle");
    assert.equal(source(make([row(target)]), query), expected);
  });
}

test("source association keeps target-first floating-point expression order", () => {
  const target = [2 ** -20, 0.1, 0.01, 0.1];
  const query = [0, 0.1, 0.00000105367431640625, 0.1];
  assert.equal(intersects(target, query), false);
  assert.equal(intersects(query, target), true, "reversing operands changes this boundary");
  assert.equal(source(make([row(target)]), query), false);
  assert.equal(source(make([row(query)]), target), true);
});

test("source association keeps target-first vertical floating-point expression order", () => {
  const target = [0.1, 2 ** -20, 0.1, 0.01];
  const query = [0.1, 0, 0.1, 0.00000105367431640625];
  assert.equal(intersects(target, query), false);
  assert.equal(intersects(query, target), true);
  assert.equal(source(make([row(target)]), query), false);
  assert.equal(source(make([row(query)]), target), true);
});

test("source association does not relax strict actual-ink geometry", () => {
  const target = [0, 0, 0.5, 0.5];
  const query = [0.5 - 2 ** -54, 0, 0.1, 0.1];
  const index = make([row(target)]);
  assert.equal(index.intersectsAny(query), true);
  assert.equal(source(index, query), false);
  assert.equal(index.intersectsAny(query), true);
});

test("source association continues after an EPS-rejected strict candidate", () => {
  const query = [0.5 - EPS / 2, 0.1, 0.1, 0.1];
  const index = make([row([0.4, 0.1, 0.1, 0.1], 7), row([0.5, 0.1, 0.1, 0.1], 7)]);
  assert.equal(source(index, query, 6), true, "later same-order row must not be collapsed");
  assert.equal(source(index, query, 7), false);
});

test("source association order filter remains strictly greater than afterOrder", () => {
  const index = make([row(small, 9), row(small, 0), row(small, 199999), row(small, 5)]);
  assert.equal(source(index, small, 199998), true);
  assert.equal(source(index, small, 199999), false);
});

test("source association grid edge touch visits no neighboring bucket", () => {
  const index = make([row([CELL, 0, CELL, CELL])], { visits: 0, comparisons: 0 });
  assert.equal(source(index, [0, 0, CELL, CELL]), false);
});

test("source association grid crossing preserves candidate with overlap above EPS", () => {
  const index = make([row([CELL, 0, CELL, CELL])]);
  assert.equal(source(index, [0, 0, CELL + 2 * EPS, CELL]), true);
});

test("source association empty index consumes no geometric work", () => {
  const index = make([], { memberships: 0, visits: 0, comparisons: 0 });
  assert.equal(source(index, [0, 0, 1, 1]), false);
  assert.equal(index.intersectsAny(small), false);
});

test("source association owns input rectangles and order values", () => {
  const bbox = [...small];
  const entry = row(bbox, 9);
  const rows = [entry];
  const index = make(rows);
  bbox[0] = 0.5;
  entry.order = 0;
  rows.length = 0;
  assert.equal(source(index, small, 8), true);
  assert.equal(source(index, [0.5, 0.001, 0.001, 0.001]), false);
});

test("source and strict queries share the same visit and comparison budget", () => {
  const index = make([row(small)], { visits: 2, comparisons: 2 });
  assert.equal(source(index, miss), false);
  assert.equal(index.intersectsAny(miss), false);
  fails(() => source(index, miss), LIMIT);
  fails(() => index.intersectsAny([0.9, 0.9, 0.01, 0.01]), LIMIT);
});

test("strict queries exhaust the source query budget in the reverse order too", () => {
  const index = make([row(small)], { visits: 1, comparisons: 1 });
  assert.equal(index.intersectsAny(miss), false);
  fails(() => source(index, miss), LIMIT);
});

test("source queries share a document budget across separate indexes", () => {
  const budget = createInkGeometryBudget({ visits: 1, comparisons: 1 });
  const first = createInkOcclusionIndex([row(small)], budget);
  const second = createInkOcclusionIndex([row(small)], budget);
  assert.equal(source(first, miss), false);
  fails(() => source(second, miss), LIMIT);
  fails(() => createInkOcclusionIndex([], budget), LIMIT);
});

test("source order-filtered rows charge visits but do not charge comparisons", () => {
  const index = make([row(small, 7)], { visits: 1, comparisons: 0 });
  assert.equal(source(index, small, 7), false);
  fails(() => source(index, small, 7), LIMIT);
});

test("source EPS-rejected candidate still charges a comparison", () => {
  const tiny = [0.001, 0.001, EPS / 4, EPS / 4];
  const index = make([row(tiny)], { visits: 2, comparisons: 1 });
  assert.equal(source(index, tiny), false);
  fails(() => source(index, tiny), LIMIT);
});

test("source query charges every duplicate bucket visit before deduplication", () => {
  const thin = [0.1, 0, 1e-8, 1];
  const index = make([row(thin)], { memberships: 32, visits: 32, comparisons: 1 });
  assert.equal(source(index, thin), false);
  fails(() => source(index, thin), LIMIT);
});

test("source query fails on duplicate bucket visit 32 when only 31 are allowed", () => {
  const thin = [0.1, 0, 1e-8, 1];
  const index = make([row(thin)], { memberships: 32, visits: 31, comparisons: 1 });
  fails(() => source(index, thin), LIMIT);
});

test("source query membership uses original bbox rather than EPS inset geometry", () => {
  const target = [0, 0, 1, 1];
  const index = make([row(target)], { memberships: 1024 });
  assert.equal(source(index, [31 * CELL, 31 * CELL, CELL, CELL]), true);
  fails(() => make([row(target)], { memberships: 1023 }), LIMIT);
});

for (const [name, query] of [
  ["zero width", [0, 0, 0, 0.1]],
  ["outside page", [0.9, 0, 0.2, 0.1]],
  ["nonfinite", [NaN, 0, 0.1, 0.1]],
  ["typed array", new Float64Array([0, 0, 0.1, 0.1])],
]) {
  test(`source query validates ${name} even with no rows`, () => {
    fails(() => source(make([]), query));
  });
}

test("source query rejects malformed afterOrder before traversing candidates", () => {
  const index = make([], { memberships: 0, visits: 0, comparisons: 0 });
  for (const after of [-1, 200000, 0.5, NaN, "1", null]) fails(() => source(index, small, after));
  assert.equal(source(index, small, 0), false);
});

test("source query scrubs a throwing coordinate getter", () => {
  const query = [...small];
  Object.defineProperty(query, 0, {
    get() {
      throw new Error("SYNTHETIC_SOURCE_QUERY_CANARY");
    },
  });
  fails(() => source(make([]), query));
});
