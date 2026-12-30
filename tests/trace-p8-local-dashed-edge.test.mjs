import { test } from "node:test";
import assert from "node:assert/strict";
import { dashedCellEdge } from "../scripts/p8-local-dashed-edge.ts";
const seg = { x0: 0.125, x1: 0.75, y0: 0.5, y1: 0.5 };
const boxes = [
  [0, 0, 1, 0.5],
  [0, 0.5, 1, 0.25],
];
const pen = {
  dash: [0, 2],
  dashOffset: 0,
  nativeLineWidth: 0.5,
  nativeTransform: [2, 0, 0, -2, 0, 0],
  lineCap: "round",
};
const run = (p = {}, s = [seg], b = boxes, visit = () => {}) =>
  dashedCellEdge({ ...pen, ...p }, s, b, visit);
test("single native dotted edge never crosses a protected interior in either direction", () => {
  let count = 0;
  assert.equal(
    run({}, undefined, undefined, () => count++),
    true,
  );
  assert.ok(count >= 2);
  assert.equal(run({ dash: [1, 2] }, [{ ...seg, x0: seg.x1, x1: seg.x0 }]), true);
  assert.equal(run({}, undefined, [...boxes, [0.25, 0.25, 0.25, 0.5]]), false);
  assert.equal(run({}, undefined, [[0, 0, 1, 0.50000000001]]), false);
  assert.throws(
    () =>
      run({}, undefined, undefined, () => {
        throw Error("limit");
      }),
    /limit/,
  );
});
test("no general dashed, vertical, wide, multi-edge or malformed exception", () => {
  for (const p of [
    { dash: [] },
    { dash: [1] },
    { dash: [0, 0] },
    { dash: [-1, 2] },
    { dash: [NaN, 2] },
    { dash: [1, 2, 1, 2] },
    { dashOffset: NaN },
    { dashOffset: Infinity },
    { lineCap: "butt" },
    { nativeLineWidth: 0.51 },
  ])
    assert.equal(run(p), false);
  for (const s of [[], [seg, seg], [{ ...seg, x1: seg.x0 }], [{ ...seg, y1: 0.75 }]])
    assert.equal(run({}, s), false);
  for (const b of [[], [[0, 0, NaN, 0.5]], [[0, 0, 1, 0]]])
    assert.equal(run({}, undefined, b), false);
});
test("only the exact single precision width for a unit pen can replace the reciprocal", () => {
  const nativeTransform = [3, 0, 0, -3, 0, 0];
  const nativeLineWidth = Math.fround(1 / 3);
  assert.equal(run({ nativeTransform, nativeLineWidth }), true);
  assert.equal(run({ nativeTransform, nativeLineWidth: nativeLineWidth + Number.EPSILON }), false);
  assert.equal(
    run({ nativeTransform, nativeLineWidth: Math.fround(nativeLineWidth + 2 ** -25) }),
    false,
  );
});

test("a source-bound dash phase shifts only the intervals of the same horizontal edge", () => {
  for (const dashOffset of [-1, 1]) {
    assert.equal(run({ dashOffset, dash: [1, 2] }), true);
    assert.equal(run({ dashOffset, dash: [1, 2] }, undefined, [[0, 0, 1, 0.6]]), false);
  }
});

test("a blank pair needs one exact shared horizontal edge across both closed cells", () => {
  const cells = [
    [0.125, 0.25, 0.125, 0.25],
    [0.25, 0.25, 0.5, 0.25],
  ];
  const check = (s, b = cells) => dashedCellEdge(pen, [s], b, () => {}, true);
  assert.equal(check(seg), true);
  const top = { ...seg, x0: 0.01, y0: 0.25, y1: 0.25 };
  assert.equal(check(top), true);
  assert.equal(check({ ...top, x0: 0.135 }), false);
  assert.equal(check({ ...top, y0: 0.25 + Number.EPSILON, y1: 0.25 + Number.EPSILON }), false);
  assert.equal(check({ ...seg, x0: 0.01 }), false);
  assert.equal(check({ ...seg, x0: seg.x1, x1: seg.x0 }), true);
  assert.equal(check({ ...seg, x0: 0.2 }), false);
  assert.equal(check({ ...seg, x1: 0.74 }), false);
  assert.equal(check({ ...seg, y0: 0.51, y1: 0.51 }), false);
  assert.equal(check(seg, [cells[0]]), false);
  assert.equal(check(seg, [cells[0], [0.26, 0.25, 0.49, 0.25]]), false);
  assert.equal(check(seg, [cells[0], [0.25, 0.2, 0.5, 0.3]]), false);
  assert.equal(check(seg, [cells[0], [0.25, 0.25, 0.5, 0.24]]), false);
});

test("a blank leading cell requires a closed neighbor along the exact top or bottom", () => {
  const cell = [0.125, 0.25, 0.125, 0.25];
  const top = { ...seg, y0: 0.25, y1: 0.25 };
  const closed = ([x, y, w, h]) => x === 0.25 && y === 0.25 && w === 0.5 && h === 0.25;
  const check = (edge, neighbor = closed) =>
    dashedCellEdge(pen, [edge], [cell], () => {}, true, neighbor);
  assert.equal(check(top), true);
  assert.equal(check(seg), true);
  assert.equal(
    check(top, () => false),
    false,
  );
  assert.equal(check({ ...seg, x1: 0.749 }), false);
  assert.equal(check({ ...top, x0: 0.1 }), false);
  assert.equal(check({ ...top, y0: 0.251, y1: 0.251 }), false);
  assert.throws(
    () =>
      check(top, () => {
        throw Error("work limit");
      }),
    /work limit/,
  );
});
