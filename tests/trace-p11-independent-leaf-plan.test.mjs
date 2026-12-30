import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import {
  P11_LEAF_TABLE,
  planP11Leaf,
} from "./fixtures/record-extract/p11-independent-leaf-plan.mjs";

// Pure-input examples do not establish native stroke/clip/gap/tall premises.
// This file neither executes frozen source nor constructs the full V* manifest.
function rowsFrom(boxes, admission = { resident: 100, peak: 10000, limit: 20000 }) {
  let byteStart = 0;
  return boxes.map(([x, y, w]) => {
    const row = { x, y, w, h: 1, admission: { ...admission }, byteStart };
    byteStart += 4 * w;
    return row;
  });
}

function runRows(n, admission) {
  return rowsFrom(
    Array.from({ length: n }, (_, i) => [4, 5 + i, 2]),
    admission,
  );
}

function group(x, y, w, h, byteStart, peakFallback = false) {
  return { x, y, w, h, byteStart, peakFallback };
}

function plan(rows, options = {}) {
  return planP11Leaf({ rows, L: 2, C: 3, ...options });
}

function freezeRows(rows) {
  for (const row of rows) {
    Object.freeze(row.admission);
    Object.freeze(row);
  }
  return Object.freeze(rows);
}

test("reviewed constants and independent three-row hand calculation", () => {
  assert.deepEqual(P11_LEAF_TABLE, {
    version: 1,
    entry: 4,
    step: 16,
    prep: 24,
    env: 64,
    perPx: 12,
  });
  assert.ok(Object.isFrozen(P11_LEAF_TABLE));
  const rows = freezeRows(runRows(3));
  const before = structuredClone(rows);
  const result = plan(rows);
  assert.deepEqual(result.groups, [group(4, 5, 2, 3, 0)]);
  // w=2, L=2, C=3: three original reads cost 3*23=69;
  // one height3 read costs 29; added entry/steps/prep/close cost 6+36+26+7=75.
  // 29+75-69=35. Removed reads already include their SIX L taxes.
  assert.equal(result.deltaVisits, 35);
  assert.equal(result.addedVisitCalls, 5);
  assert.equal(result.removedReadCalls, 2);
  assert.deepEqual(
    result.steps.map((s) => s.tag),
    ["T0", "T1", "T1", "T2", "READ_SAVING", "T3"],
  );
  assert.deepEqual(
    result.steps.map((s) => s.deltaVisits),
    [6, 18, 18, 26, -40, 7],
  );
  assert.deepEqual(rows, before);
  // Raising L by 1 adds five new taxes and removes twelve old taxes: delta -7.
  assert.equal(plan(rows, { L: 3 }).deltaVisits, 28);
  // Raising C by 1 removes two old close charges and adds one trailing charge.
  assert.equal(plan(rows, { C: 4 }).deltaVisits, 34);
});

test("tall18 pure rows split exactly 16+2, with no boundary lookahead charge", () => {
  const result = plan(runRows(18));
  assert.deepEqual(result.groups, [group(4, 5, 2, 16, 0), group(4, 21, 2, 2, 128)]);
  assert.equal(result.steps.filter((s) => s.tag === "T1").length, 16);
  assert.equal(result.steps.filter((s) => s.tag === "T3").length, 1);
  assert.equal(result.addedVisitCalls, 20);
  assert.equal(result.removedReadCalls, 16);
  // Added: 4+16*16+2*24+5 + 20*2 = 353; saved: 16*20 = 320.
  assert.equal(result.deltaVisits, 33);
});

test("gap and widthStep compare exact coordinates/heights without crossing breaks", () => {
  assert.deepEqual(
    plan(
      rowsFrom([
        [4, 5, 2],
        [4, 6, 2],
        [4, 8, 2],
        [4, 9, 2],
      ]),
    ).groups,
    [group(4, 5, 2, 2, 0), group(4, 8, 2, 2, 16)],
  );
  assert.deepEqual(
    plan(
      rowsFrom([
        [4, 5, 2],
        [4, 6, 3],
        [4, 7, 3],
      ]),
    ).groups,
    [group(4, 5, 2, 1, 0), group(4, 6, 3, 2, 8)],
  );
});

test("intervening row prevents searching ahead, reordering, or merging equal x/w", () => {
  const result = plan(
    rowsFrom([
      [4, 5, 2],
      [9, 20, 2],
      [4, 6, 2],
    ]),
  );
  assert.deepEqual(result.groups, [
    group(4, 5, 2, 1, 0),
    group(9, 20, 2, 1, 8),
    group(4, 6, 2, 1, 16),
  ]);
  assert.equal(result.deltaVisits, 42); // T0=6, two failed T1 comparisons=36.
  assert.equal(result.addedVisitCalls, 3);
  assert.equal(result.removedReadCalls, 0);
});

test("only the final merged group receives trailing close", () => {
  const result = plan(
    rowsFrom([
      [4, 5, 2],
      [4, 6, 2],
      [4, 8, 2],
    ]),
  );
  assert.deepEqual(result.groups, [group(4, 5, 2, 2, 0), group(4, 8, 2, 1, 16)]);
  assert.equal(
    result.steps.some((s) => s.tag === "T3"),
    false,
  );
  assert.equal(result.deltaVisits, 48); // 6+18+18+26-20, no +7 trailing.
  assert.equal(plan(runRows(1)).deltaVisits, 6);
});

test("peak truncation repeats lookahead and reads the original next-start admission", () => {
  const rows = runRows(4, { resident: 100, peak: 212, limit: 10000 });
  rows[1].admission.peak = 10000; // Ignored as a start when the first two merge.
  rows[2].admission = { resident: 132, peak: 212, limit: 10000 };
  const result = plan(freezeRows(rows));
  assert.deepEqual(result.groups, [
    group(4, 5, 2, 2, 0, true),
    group(4, 7, 2, 1, 16, true),
    group(4, 8, 2, 1, 24),
  ]);
  assert.deepEqual(
    result.steps.filter((s) => s.tag === "T1").map((s) => s.inspectedRowIndex),
    [1, 2, 3, 3],
  );
  assert.equal(result.addedVisitCalls, 7);
  assert.equal(result.removedReadCalls, 1);
  assert.equal(result.deltaVisits, 110); // 6+4*18+2*26-20; last row is ungrouped.
});

test("room negative/zero/below two-row envelope falls back; exact boundary merges", () => {
  for (const room of [-64, -1, 0, 23, 24, 47]) {
    const result = plan(runRows(2, { resident: 100, peak: 164 + room, limit: 10000 }));
    assert.deepEqual(result.groups, [group(4, 5, 2, 1, 0, true), group(4, 6, 2, 1, 8)]);
    assert.equal(result.deltaVisits, 50); // T0+T1+T2; no reserve/read savings/close.
  }
  assert.deepEqual(plan(runRows(2, { resident: 100, peak: 212, limit: 212 })).groups, [
    group(4, 5, 2, 2, 0),
  ]);
});

test("K<2 disables new charges; empty eligible rows pay entry but never close", () => {
  for (const K of [0, 1]) {
    assert.deepEqual(plan([], { K }), {
      groups: [],
      deltaVisits: 0,
      addedVisitCalls: 0,
      removedReadCalls: 0,
      steps: [],
    });
    const result = plan(runRows(2), { K });
    assert.deepEqual(result.groups, [group(4, 5, 2, 1, 0), group(4, 6, 2, 1, 8)]);
    assert.equal(result.deltaVisits, 0);
    assert.deepEqual(result.steps, []);
  }
  const empty = plan([]);
  assert.equal(empty.deltaVisits, 6);
  assert.equal(empty.addedVisitCalls, 1);
  assert.equal(empty.removedReadCalls, 0);
  assert.deepEqual(empty.groups, []);
  assert.deepEqual(
    empty.steps.map((s) => s.tag),
    ["T0"],
  );
  assert.deepEqual(plan(runRows(3), { K: 2 }).groups, [
    group(4, 5, 2, 2, 0),
    group(4, 7, 2, 1, 16),
  ]);
});

test("invalid input, unsafe arithmetic and non-original rows are rejected", () => {
  for (const rows of [null, {}, [undefined], Array(1)]) assert.throws(() => plan(rows));
  for (const K of [-1, 17, 1.5, NaN, Infinity, "16"])
    assert.throws(() => plan([], { K }), RangeError);
  for (const key of ["L", "C"]) {
    for (const value of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, "2", undefined]) {
      assert.throws(() => plan(runRows(2), { [key]: value }), RangeError);
    }
  }
  for (const [key, value] of [
    ["x", -1],
    ["y", 0.5],
    ["w", 0],
    ["h", 2],
    ["byteStart", -1],
    ["w", Number.MAX_SAFE_INTEGER],
    ["y", Number.MAX_SAFE_INTEGER],
    ["byteStart", Number.MAX_SAFE_INTEGER],
  ]) {
    const rows = runRows(1);
    rows[0][key] = value;
    assert.throws(() => plan(rows), RangeError);
  }
  for (const admission of [
    null,
    { resident: -1, peak: 10, limit: 20 },
    { resident: 20, peak: 10, limit: 30 },
    { resident: 0, peak: 20, limit: 19 },
    { resident: 0, peak: Infinity, limit: Infinity },
  ]) {
    const rows = runRows(1);
    rows[0].admission = admission;
    assert.throws(() => plan(rows));
  }
  const discontinuous = runRows(2);
  discontinuous[1].byteStart++;
  assert.throws(() => plan(discontinuous), /contiguous/);
  assert.throws(() => plan([], { L: Number.MAX_SAFE_INTEGER }), /charged/);
  assert.throws(() => plan(runRows(3), { L: 1000000000000000 }), /saving/);
  assert.throws(() => plan(runRows(2), { C: Number.MAX_SAFE_INTEGER }), /read base/);
  // Validation also applies to disabled grouping and requires explicit L/C.
  assert.throws(() => plan([{ ...runRows(1)[0], h: 2 }], { K: 1 }), RangeError);
  assert.throws(() => planP11Leaf({ rows: [] }), /L/);
});

test("public frozen gzip: original admission/alpha addresses, not a live V* manifest", () => {
  const compressed = readFileSync(
    new URL("./browser/fixtures/p11-witness-native-baseline-6d6ff3a2.json.gz", import.meta.url),
  );
  assert.equal(
    createHash("sha256").update(compressed).digest("hex"),
    "8ae05909b5e50a6c1ecaebe4f80b966efa6aa48a2b07a6a11f0788043b79be97",
  );
  const frozen = JSON.parse(gunzipSync(compressed));
  assert.equal(
    frozen.sourceHash,
    "6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1",
  );
  assert.equal(frozen.kind, "P11-public-preimplementation-native-baseline");
  const leaves = new Map();
  let byteStart = 0;
  let baselineAbovePeak = 0;
  // Caller owns classification; all alpha reads advance addresses, including
  // root/full reads, which are never passed into the one-leaf calculator.
  for (const box of frozen.result.boxes) {
    if (box.leaf?.clippedOnly === 1 && box.leaf.full === 0) {
      const key = `${box.contextId}:${box.leaf.pass}:${box.leaf.index}`;
      if (!leaves.has(key)) leaves.set(key, []);
      leaves.get(key).push({
        x: box.x,
        y: box.y,
        w: box.w,
        h: box.h,
        admission: { ...box.admission },
        byteStart,
      });
      if (box.admission.resident + 12 * box.w > box.admission.peak) baselineAbovePeak++;
    }
    byteStart += 4 * box.w * box.h;
  }
  assert.equal(byteStart, 89248);
  assert.equal(baselineAbovePeak, 662); // Historical peak is NOT a baseline read cap.
  assert.equal(
    [...leaves.values()].reduce((sum, rows) => sum + rows.length, 0),
    1560,
  );
  // L=2/C=3 are deliberate hand-calculation parameters, NOT native L/C evidence.
  const first = plan(freezeRows(leaves.get("8:0:0")));
  assert.deepEqual(first.groups, [
    group(8, 10, 2, 1, 34208),
    group(8, 11, 3, 2, 34216),
    group(8, 13, 4, 3, 34240),
  ]);
  assert.equal(first.deltaVisits, 95); // 4+5*16+2*24+5 + 9*2 - 3*20.
  assert.equal(first.addedVisitCalls, 9);
  assert.equal(first.removedReadCalls, 3);
  for (const rows of leaves.values()) {
    const before = structuredClone(rows);
    const result = plan(freezeRows(rows));
    assert.equal(
      result.groups.reduce((sum, g) => sum + g.h, 0),
      rows.length,
    );
    assert.deepEqual(rows, before);
  }
});
