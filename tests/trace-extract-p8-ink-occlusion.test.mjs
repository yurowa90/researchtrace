// Independent numeric-geometry pretests, using synthetic rectangles only.
// An intersection result is not a claim that PDF glyphs or paints were verified.
import test from "node:test";
import assert from "node:assert/strict";

const INVALID = "PDF_INK_GEOMETRY_NOT_VERIFIED";
const LIMIT = "PDF_INK_GEOMETRY_LIMIT";
const DEFAULTS = { memberships: 1_000_000, visits: 4_000_000, comparisons: 2_000_000 };
const CELL = 1 / 32;
const api = () => import("../lib/trace/record-extract/ink-occlusion.ts");
const row = (order = 0, bbox = [0, 0, 1 / 128, 1 / 128]) => ({ order, bbox });
const fails = (fn, message = INVALID) => assert.throws(fn, { message });
const MISS = [1 / 64, 0, 1 / 128, 1 / 128];

test("ink geometry empty index accepts zero budgets and consumes no query work", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const budget = createInkGeometryBudget({ memberships: 0, visits: 0, comparisons: 0 });
  const index = createInkOcclusionIndex([], budget);
  assert.equal(index.intersectsAny([0, 0, 1, 1]), false);
  assert.equal(index.intersectsAny([0, 0, 1, 1], 199999), false);
  assert.equal(createInkOcclusionIndex([], budget).intersectsAny(MISS), false);
});

for (const [name, source, query, expected] of [
  ["positive area overlap", [0.2, 0.2, 0.2, 0.2], [0.3, 0.3, 0.2, 0.2], true],
  ["contained query", [0, 0, 1, 1], [0.25, 0.25, 0.5, 0.5], true],
  ["contained row", [0.25, 0.25, 0.5, 0.5], [0, 0, 1, 1], true],
  ["equal rectangles", [0.25, 0.25, 0.5, 0.5], [0.25, 0.25, 0.5, 0.5], true],
  ["edge touch", [0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], false],
  ["corner touch", [0, 0, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5], false],
  ["one representable step overlap", [0, 0, 0.5, 0.5], [0.5 - 2 ** -54, 0, 0.25, 0.25], true],
  ["one representable step gap", [0, 0, 0.5, 0.5], [0.5 + 2 ** -52, 0, 0.25, 0.25], false],
  [
    "positive subnormal extent at zero",
    [0, 0, Number.MIN_VALUE, Number.MIN_VALUE],
    [0, 0, Number.MIN_VALUE, Number.MIN_VALUE],
    true,
  ],
]) {
  test(`ink geometry exact intersection: ${name}`, async () => {
    const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
    const index = createInkOcclusionIndex([row(0, source)], createInkGeometryBudget());
    assert.equal(index.intersectsAny(query), expected);
  });
}

for (const [name, bbox] of [
  ["origin cell", [0, 0, CELL, CELL]],
  ["interior boundary cell", [CELL, CELL, CELL, CELL]],
  ["upper right cell", [31 * CELL, 31 * CELL, CELL, CELL]],
]) {
  test(`ink geometry registers exactly one half-open ${name}`, async () => {
    const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
    const index = createInkOcclusionIndex(
      [row(0, bbox)],
      createInkGeometryBudget({ memberships: 1, visits: 1, comparisons: 1 }),
    );
    assert.equal(index.intersectsAny(bbox), true);
  });
}
test("ink geometry boundary touch visits no neighboring bucket", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const index = createInkOcclusionIndex(
    [row(0, [CELL, 0, CELL, CELL])],
    createInkGeometryBudget({ visits: 0, comparisons: 0 }),
  );
  assert.equal(index.intersectsAny([0, 0, CELL, CELL]), false);
});
test("ink geometry crossing a grid boundary by a tiny width cannot omit the neighbor", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const index = createInkOcclusionIndex([row(0, [CELL, 0, CELL, CELL])], createInkGeometryBudget());
  assert.equal(index.intersectsAny([0, 0, CELL + 2 ** -30, CELL]), true);
});
test("ink geometry full-page rectangle occupies exactly 1024 cells", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const index = createInkOcclusionIndex(
    [row(0, [0, 0, 1, 1])],
    createInkGeometryBudget({ memberships: 1024 }),
  );
  assert.equal(index.intersectsAny([31 * CELL, 31 * CELL, CELL, CELL]), true);
  fails(
    () =>
      createInkOcclusionIndex(
        [row(0, [0, 0, 1, 1])],
        createInkGeometryBudget({ memberships: 1023 }),
      ),
    LIMIT,
  );
});

test("ink geometry preserves separate rows with equal operator order", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const index = createInkOcclusionIndex(
    [row(7, [0, 0, CELL, CELL]), row(7, [0.75, 0.75, CELL, CELL])],
    createInkGeometryBudget(),
  );
  assert.equal(index.intersectsAny([0.75, 0.75, CELL, CELL], 6), true);
  assert.equal(index.intersectsAny([0, 0, CELL, CELL], 6), true);
  assert.equal(index.intersectsAny([0.75, 0.75, CELL, CELL], 7), false);
});
test("ink geometry order filter uses strict greater-than with unsorted input", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const index = createInkOcclusionIndex(
    [row(9), row(0), row(199999), row(5)],
    createInkGeometryBudget(),
  );
  assert.equal(index.intersectsAny(row().bbox), true);
  assert.equal(index.intersectsAny(row().bbox, 199998), true);
  assert.equal(index.intersectsAny(row().bbox, 199999), false);
});
test("ink geometry excludes earlier and equal rows but retains a later row", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const index = createInkOcclusionIndex(
    [row(4), row(5), row(6, [0.5, 0.5, CELL, CELL])],
    createInkGeometryBudget(),
  );
  assert.equal(index.intersectsAny(row().bbox, 5), false);
  assert.equal(index.intersectsAny([0.5, 0.5, CELL, CELL], 5), true);
});

test("ink geometry owns array, row order, and bbox copies", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const bbox = [0, 0, CELL, CELL],
    entry = row(5, bbox),
    source = [entry];
  const index = createInkOcclusionIndex(source, createInkGeometryBudget());
  entry.order = 0;
  bbox[0] = 0.75;
  entry.bbox = [0.5, 0.5, CELL, CELL];
  source.push(row(199999, [0.75, 0.75, CELL, CELL]));
  source.length = 0;
  assert.equal(index.intersectsAny([0, 0, CELL, CELL], 3), true);
  assert.equal(index.intersectsAny([0.75, 0.75, CELL, CELL]), false);
  assert.equal(index.intersectsAny([0.5, 0.5, CELL, CELL]), false);
});
test("ink geometry accepts frozen inputs without mutating rows or queries", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const bbox = Object.freeze([0, 0, CELL, CELL]);
  const source = Object.freeze([Object.freeze(row(3, bbox))]);
  const index = createInkOcclusionIndex(
    source,
    createInkGeometryBudget(Object.freeze({ visits: 1 })),
  );
  assert.equal(index.intersectsAny(bbox), true);
});

const invalidBoxes = [
  null,
  [],
  [0, 0, 1],
  [0, 0, 1, 1, 0],
  new Float64Array([0, 0, 1, 1]),
  [0, 0, 0, 1],
  [0, 0, 1, -1],
  [-Number.MIN_VALUE, 0, 1, 1],
  [0, -Number.MIN_VALUE, 1, 1],
  [1, 0, Number.MIN_VALUE, 1],
  [0, 1, 1, Number.MIN_VALUE],
  [0, 0, 1 + Number.EPSILON, 1],
  [0.5, 0, 0.5 + Number.EPSILON, 1],
  [0, 0.5, 1, 0.5 + Number.EPSILON],
  [0.5, 0, Number.MIN_VALUE, 1],
  [0, 0.5, 1, Number.MIN_VALUE],
  [NaN, 0, 1, 1],
  [0, Infinity, 1, 1],
  [0, 0, Infinity, 1],
  [0, 0, 1, NaN],
  ["0", 0, 1, 1],
  [0, 0, true, 1],
];
for (const [i, bbox] of invalidBoxes.entries()) {
  test(`ink geometry rejects invalid bbox ${i} in both rows and queries`, async () => {
    const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
    fails(() => createInkOcclusionIndex([row(0, bbox)], createInkGeometryBudget()));
    const index = createInkOcclusionIndex(
      [],
      createInkGeometryBudget({ memberships: 0, visits: 0, comparisons: 0 }),
    );
    fails(() => index.intersectsAny(bbox));
  });
}
for (const order of [-1, 200000, 0.5, NaN, Infinity, "1", null]) {
  test(`ink geometry rejects invalid row order and afterOrder ${String(order)}`, async () => {
    const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
    fails(() => createInkOcclusionIndex([row(order)], createInkGeometryBudget()));
    const index = createInkOcclusionIndex([], createInkGeometryBudget());
    fails(() => index.intersectsAny(row().bbox, order));
  });
}
test("ink geometry rejects malformed rows and missing or forged budgets", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  for (const source of [null, {}, [null], [{}], [{ order: 0 }], Array(1)])
    fails(() => createInkOcclusionIndex(source, createInkGeometryBudget()));
  for (const budget of [undefined, null, {}, { ...DEFAULTS }])
    fails(() => createInkOcclusionIndex([], budget));
});
test("ink geometry validates all rows before charging membership budget", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const budget = createInkGeometryBudget({ memberships: 0 });
  fails(() => createInkOcclusionIndex([row(), row(200000)], budget), INVALID);
  assert.equal(
    createInkOcclusionIndex([], budget).intersectsAny(MISS),
    false,
    "schema failure must not masquerade as exhausted shared budget",
  );
});
test("ink geometry accepts exactly 100000 rows and rejects row 100001 as a resource limit", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const rows = Array.from({ length: 100000 }, (_, i) => row(i));
  createInkOcclusionIndex(rows, createInkGeometryBudget());
  fails(() => createInkOcclusionIndex([...rows, row(100000)], createInkGeometryBudget()), LIMIT);
});

for (const key of Object.keys(DEFAULTS)) {
  test(`ink geometry ${key} override accepts defaults and rejects invalid limits`, async () => {
    const { createInkGeometryBudget } = await api();
    createInkGeometryBudget({ [key]: DEFAULTS[key] });
    createInkGeometryBudget({ [key]: 0 });
    for (const value of [-1, 0.5, NaN, Infinity, "1", null, DEFAULTS[key] + 1])
      fails(() => createInkGeometryBudget({ [key]: value }));
  });
}
test("ink geometry budget rejects malformed limit containers", async () => {
  const { createInkGeometryBudget } = await api();
  for (const limits of [null, [], 1, "limits"]) fails(() => createInkGeometryBudget(limits));
});
test("ink geometry owns its configured limits rather than following later caller mutations", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const limits = { visits: 1, comparisons: 10 };
  const budget = createInkGeometryBudget(limits);
  limits.visits = DEFAULTS.visits;
  const index = createInkOcclusionIndex([row()], budget);
  assert.equal(index.intersectsAny(MISS), false);
  fails(() => index.intersectsAny(MISS), LIMIT);
});

test("ink geometry counts visits before same-query row deduplication", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const source = [row(0, [0, 0, 2 * CELL, CELL / 2])];
  const query = [0, CELL / 2, 2 * CELL, CELL / 4];
  // Two shared cells, one row identity, zero exact intersection (edge touch).
  const exact = createInkOcclusionIndex(
    source,
    createInkGeometryBudget({ memberships: 2, visits: 2, comparisons: 1 }),
  );
  assert.equal(exact.intersectsAny(query), false);
  const short = createInkOcclusionIndex(
    source,
    createInkGeometryBudget({ memberships: 2, visits: 1, comparisons: 1 }),
  );
  fails(() => short.intersectsAny(query), LIMIT);
});
test("ink geometry order-ineligible candidates still consume bucket visits", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const rows = [row(7), row(7)];
  const exact = createInkOcclusionIndex(
    rows,
    createInkGeometryBudget({ visits: 2, comparisons: 0 }),
  );
  assert.equal(exact.intersectsAny(row().bbox, 7), false);
  const short = createInkOcclusionIndex(
    rows,
    createInkGeometryBudget({ visits: 1, comparisons: 0 }),
  );
  fails(() => short.intersectsAny(row().bbox, 7), LIMIT);
});
test("ink geometry equal order and equal bbox remain separate comparison identities", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const rows = [row(7), row(7)];
  const exact = createInkOcclusionIndex(
    rows,
    createInkGeometryBudget({ visits: 2, comparisons: 2 }),
  );
  assert.equal(exact.intersectsAny(MISS), false);
  const short = createInkOcclusionIndex(
    rows,
    createInkGeometryBudget({ visits: 2, comparisons: 1 }),
  );
  fails(() => short.intersectsAny(MISS), LIMIT);
});
test("ink geometry comparison deduplication is reset for each query", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const index = createInkOcclusionIndex(
    [row()],
    createInkGeometryBudget({ visits: 10, comparisons: 1 }),
  );
  assert.equal(index.intersectsAny(MISS), false);
  fails(() => index.intersectsAny(MISS), LIMIT);
});
test("ink geometry membership budget is shared across independent indexes", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const budget = createInkGeometryBudget({ memberships: 2 });
  createInkOcclusionIndex([row()], budget);
  createInkOcclusionIndex([row()], budget);
  fails(() => createInkOcclusionIndex([row()], budget), LIMIT);
});
for (const exhausted of ["visits", "comparisons"]) {
  test(`ink geometry shares ${exhausted} across indexes and latches exhaustion`, async () => {
    const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
    const budget = createInkGeometryBudget({ visits: 10, comparisons: 10, [exhausted]: 1 });
    const a = createInkOcclusionIndex([row()], budget);
    const b = createInkOcclusionIndex([row()], budget);
    const empty = createInkOcclusionIndex([], budget);
    assert.equal(a.intersectsAny(MISS), false);
    fails(() => b.intersectsAny(MISS), LIMIT);
    fails(() => empty.intersectsAny(MISS), LIMIT);
    fails(() => a.intersectsAny([0.5, 0.5, CELL, CELL]), LIMIT);
    fails(() => createInkOcclusionIndex([], budget), LIMIT);
  });
}
test("ink geometry membership exhaustion latches existing and new indexes", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const budget = createInkGeometryBudget({ memberships: 0 });
  const empty = createInkOcclusionIndex([], budget);
  fails(() => createInkOcclusionIndex([row()], budget), LIMIT);
  fails(() => empty.intersectsAny(MISS), LIMIT);
  fails(() => createInkOcclusionIndex([], budget), LIMIT);
});

test("ink geometry grid agrees with independent brute-force intersections on synthetic rectangles", async () => {
  const { createInkGeometryBudget, createInkOcclusionIndex } = await api();
  const rows = Array.from({ length: 96 }, (_, i) =>
    row(i % 11, [
      ((i * 173) % 960) / 1024,
      ((i * 257) % 960) / 1024,
      (1 + ((i * 7) % 64)) / 1024,
      (1 + ((i * 13) % 64)) / 1024,
    ]),
  );
  const index = createInkOcclusionIndex(rows, createInkGeometryBudget());
  const overlaps = (a, b) =>
    a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
  for (let i = 0; i < 80; i++) {
    const query =
      i < rows.length / 2
        ? [...rows[i].bbox]
        : [((i * 89) % 960) / 1024, ((i * 43) % 960) / 1024, 1 / 32, 1 / 32];
    const afterOrder = i % 3 === 0 ? undefined : i % 11;
    const expected = rows.some(
      (entry) =>
        (afterOrder === undefined || entry.order > afterOrder) && overlaps(entry.bbox, query),
    );
    assert.equal(index.intersectsAny(query, afterOrder), expected, `synthetic query ${i}`);
  }
});
