import { test } from "node:test";
import assert from "node:assert/strict";
import {
  precedesHeader,
  outsideHeaderInk,
  hasIsolatedContribution,
} from "../scripts/p8-header-disjoint.ts";

test("every pixel must be disjoint from the whole replay, including axis spans", () => {
  const mask = Uint8Array.of(1, 2);
  let visits = 0;
  const run = (p) => outsideHeaderInk(p, mask, 13, () => visits++);
  assert.equal(run([1, 7, 8, 12]), true);
  assert.ok(visits >= 4);
  for (const p of [[], [0], [1, 9], [13], [-1], [NaN], [8, 8], [8, 7]]) assert.equal(run(p), false);
  assert.throws(
    () =>
      outsideHeaderInk([8], mask, 13, () => {
        throw Error("budget");
      }),
    /budget/,
  );
});
const fill = {
  kind: "text-fill",
  white: true,
  mode: 0,
  changed: 10,
  count: 10,
  earlier: false,
  covered: 0,
  composed: false,
};
const stroke = {
  kind: "text-stroke",
  mode: 2,
  changed: 9,
  count: 10,
  earlier: true,
  covered: 1,
  composed: true,
};
test("disjoint contribution needs a complete independent fill or a witnessed stroke", () => {
  for (const data of [fill, stroke]) {
    assert.ok(hasIsolatedContribution(data));
    for (const update of [
      { changed: 0 },
      { count: 0 },
      { changed: 11 },
      { count: NaN },
      { mode: 1 },
      { covered: 11 },
      { kind: "geometry-fill" },
    ])
      assert.equal(hasIsolatedContribution({ ...data, ...update }), false);
  }
  for (const update of [{ earlier: true }, { changed: 9 }, { covered: 1 }])
    assert.equal(hasIsolatedContribution({ ...fill, ...update }), false);
  assert.equal(hasIsolatedContribution({ ...stroke, composed: false }), false);
});

test("only a stroke strictly above the header with all contacts backed by later edges stays replay-only", () => {
  const base = {
    rect: [0.2, 0.2, 0.8, 0.8],
    width: 10,

    h: 10,
    segments: [{ x0: 0.2, x1: 0.2, y0: 0.1, y1: 0.19 }],
    support: [1, 22],
    footprint: new Set([1]),
    covered: (p) => p === 1 || p === 22,
  };
  assert.equal(
    precedesHeader(base, () => {}),
    true,
  );
  for (const data of [
    { covered: (p) => p === 22 },
    { covered: (p) => p === 1 },
    { support: [1, 22, 33] },
    { support: [1, 22, 29] },
    { segments: [{ ...base.segments[0], y1: 0.2 }] },
    { segments: [{ ...base.segments[0], x1: 0.5 }] },
    { segments: [] },
    { support: [] },
  ]) {
    assert.equal(
      precedesHeader({ ...base, ...data }, () => {}),
      false,
    );
  }
  assert.throws(
    () =>
      precedesHeader(base, () => {
        throw Error("limit");
      }),
    /limit/,
  );
});
test("only complete dark-on-white fills can support a neighboring cell", () => {
  assert.equal(hasIsolatedContribution({ ...fill, white: false }), false);
  assert.equal(hasIsolatedContribution({ ...fill, white: undefined }), false);
});
