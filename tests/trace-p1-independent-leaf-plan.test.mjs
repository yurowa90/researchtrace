import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { P1_LEAF_TABLE, planP1Leaf } from "./fixtures/record-extract/p1-independent-leaf-plan.mjs";

// Hand-calculated synthetic inputs only. No native execution, full visit
// manifest, source provenance, or observed student extraction is asserted.
function tiles(boxes, admission = { resident: 100, peak: 10000, limit: 20000 }) {
  let byteStart = 0;
  return boxes.map(([x, y, w, h = 1]) => {
    const row = { x, y, w, h, byteStart, admission: { ...admission } };
    byteStart += 4 * w * h;
    return row;
  });
}

function run(n, admission) {
  return tiles(
    Array.from({ length: n }, (_, i) => [4, 5 + i, 2]),
    admission,
  );
}

function plan(rows, options = {}) {
  return planP1Leaf({ rows, pass: 0, L: 2, C: 3, accounting: "both", ...options });
}

function group(x, y, w, h, byteStart, rowIndex, rowCount, peakFallback = false) {
  return { x, y, w, h, byteStart, rowIndex, rowCount, peakFallback };
}

function frozen(rows) {
  for (const row of rows) {
    Object.freeze(row.admission);
    Object.freeze(row);
  }
  return Object.freeze(rows);
}

function tags(result, tag) {
  return result.steps.filter((step) => step.tag === tag);
}

test("P1 owns its constants and three-row implicit-readback hand calculation", () => {
  assert.deepEqual(P1_LEAF_TABLE, {
    version: 1,
    entry: 4,
    step: 16,
    prep: 24,
    env: 64,
    pass0PerPx: 12,
    pass1PerPx: 20,
  });
  assert.ok(Object.isFrozen(P1_LEAF_TABLE));
  const result = plan(frozen(run(3)));
  assert.deepEqual(result.groups, [group(4, 5, 2, 3, 0, 0, 3)]);
  assert.equal(result.q, 12);
  assert.equal(result.e, 0);
  assert.equal(result.cap, 16);
  // L=2/C=3, absent readbackRows: original read headers cost 17 each.
  // Removed two headers save 34; T0/T1/T1/T2/T3 add 6+18+18+26+7=75.
  assert.equal(result.deltaVisits, 41);
  assert.equal(result.addedVisitCalls, 5);
  assert.equal(result.removedReadCalls, 2);
  assert.deepEqual(
    result.steps.map((s) => s.tag),
    ["T0", "T1", "T1", "T2", "READ_SAVING", "T3"],
  );
  assert.deepEqual(
    result.steps.map((s) => s.deltaVisits),
    [6, 18, 18, 26, -34, 7],
  );
  assert.deepEqual(tags(result, "READ_SAVING"), [
    {
      tag: "READ_SAVING",
      rowIndex: 0,
      removedReadCalls: 2,
      baseSaving: 14,
      leaseSaving: 20,
      deltaVisits: -34,
    },
  ]);
});

test("e is readbackRows!==undefined; explicit cap adds the exact loop-header saving", () => {
  const absent = plan(run(3));
  assert.deepEqual(plan(run(3), { readbackRows: undefined }), absent);
  for (const readbackRows of [3, 4, 16, 100]) {
    const explicit = plan(run(3), { readbackRows });
    assert.equal(explicit.e, 1);
    assert.deepEqual(explicit.groups, absent.groups);
    // Extra per removed header = 1+L = 3; total delta decreases by 6.
    assert.equal(explicit.deltaVisits, 35);
    assert.equal(tags(explicit, "READ_SAVING")[0].baseSaving, 16);
    assert.equal(tags(explicit, "READ_SAVING")[0].leaseSaving, 24);
  }
});

test("both/visits-only/off preserve geometry; only read callbacks get T3", () => {
  const rows = frozen(run(3));
  const both = plan(rows);
  const visits = plan(rows, { accounting: "visits-only" });
  const off = plan(rows, { accounting: "off" });
  assert.deepEqual(visits.groups, both.groups);
  assert.deepEqual(off.groups, both.groups);
  // Visits-only saved headers: 2*(2+4*2)=20. New calls: 6+36+26=68.
  assert.equal(visits.deltaVisits, 48);
  assert.equal(visits.addedVisitCalls, 4);
  assert.deepEqual(tags(visits, "T3"), []);
  assert.equal(tags(visits, "READ_SAVING")[0].deltaVisits, -20);
  // Explicit: saved headers 2*(3+5*2)=26; delta=68-26=42.
  assert.equal(plan(rows, { accounting: "visits-only", readbackRows: 4 }).deltaVisits, 42);
  assert.equal(off.deltaVisits, 0);
  assert.equal(off.addedVisitCalls, 0);
  assert.equal(off.removedReadCalls, 2); // Geometry: no callback-count claim in off mode.
  assert.deepEqual(off.steps, []);
  assert.equal(plan(rows, { accounting: "off", readbackRows: 4 }).deltaVisits, 0);
});

test("measured L/C are used independently without assuming paint count", () => {
  assert.equal(plan(run(3), { L: 3 }).deltaVisits, 36);
  assert.equal(plan(run(3), { C: 4 }).deltaVisits, 40);
  // L=C=0 still adds adopted CPU costs and removes 4 per vanished header.
  assert.equal(plan(run(3), { L: 0, C: 0 }).deltaVisits, 54);
  // C is entirely irrelevant without the read callback/close.
  assert.equal(plan(run(3), { accounting: "visits-only", C: 1000 }).deltaVisits, 48);
  const measured = plan(run(3), { L: 7, C: 11 });
  // Added 11+23+23+31+20=108; saved 2*(4+11+5*7)=100.
  assert.equal(measured.deltaVisits, 8);
});

test("pass1 q20 and the 64B reservation discriminate exact and one-byte-short envelopes", () => {
  for (const [pass, required] of [
    [0, 48],
    [1, 80],
  ]) {
    const exact = plan(run(2, { resident: 100, peak: 164 + required, limit: 10000 }), { pass });
    assert.deepEqual(exact.groups, [group(4, 5, 2, 2, 0, 0, 2)]);
    const short = plan(run(2, { resident: 100, peak: 163 + required, limit: 10000 }), { pass });
    assert.deepEqual(short.groups, [group(4, 5, 2, 1, 0, 0, 1, true), group(4, 6, 2, 1, 8, 1, 1)]);
    assert.equal(short.deltaVisits, 50); // 6+18+26; no savings or close.
    // A missing-64 mutant would group even with zero available group room.
    assert.equal(
      plan(run(2, { resident: 100, peak: 164, limit: 10000 }), { pass }).groups.length,
      2,
    );
  }
  const rows = run(3, { resident: 100, peak: 236, limit: 10000 }); // room72
  assert.equal(plan(rows, { pass: 0 }).groups[0].h, 3);
  assert.equal(plan(rows, { pass: 1 }).groups[0].h, 1); // q12 mutant would take 3.
});

test("historical peak is not limit; negative/zero room and floor never admit two rows", () => {
  for (const pass of [0, 1]) {
    const perRow = pass === 0 ? 24 : 40;
    for (const room of [-64, -1, 0, perRow - 1, perRow, 2 * perRow - 1]) {
      const rows = run(2, { resident: 100, peak: 164 + room, limit: 1000000 });
      const result = plan(rows, { pass });
      assert.equal(result.groups.length, 2);
      assert.equal(result.groups[0].peakFallback, true);
      assert.deepEqual(tags(result, "T3"), []);
    }
    // Replacing historical peak with the huge configured limit would merge.
    assert.equal(
      plan(run(2, { resident: 100, peak: 100, limit: 1000000 }), { pass }).groups.length,
      2,
    );
  }
});

test("fallback reads use next original resident/high-water snapshots in both passes", () => {
  for (const pass of [0, 1]) {
    const retained = pass === 0 ? 16 : 32; // w2, all pixels store once/twice.
    const rate = pass === 0 ? 24 : 40; // native RGBA plus retained stores.
    const rows = run(3);
    rows.forEach((row, i) => {
      row.admission = {
        resident: 100 + i * retained,
        peak: i === 0 ? 100 : 100 + (i - 1) * retained + rate,
        limit: 10000,
      };
    });
    // Each h1 fallback raises high-water; that does not make it a read limit.
    const result = plan(frozen(rows), { pass });
    assert.deepEqual(
      result.groups.map((g) => g.h),
      [1, 1, 1],
    );
    assert.deepEqual(
      result.groups.map((g) => g.peakFallback),
      [true, true, false],
    );
    assert.equal(result.deltaVisits, 112); // 6+3*18+2*26, including rescan.
  }
});

test("truncated groups rescan and use actual next-start admission, not skipped row snapshots", () => {
  for (const [pass, peak, retained] of [
    [0, 212, 16],
    [1, 244, 32],
  ]) {
    const rows = run(4, { resident: 100, peak, limit: 10000 });
    rows.forEach((row, i) => {
      row.admission.resident += i * retained;
    });
    rows[1].admission.peak = 9000; // Skipped as a group start.
    const result = plan(frozen(rows), { pass });
    assert.deepEqual(result.groups, [
      group(4, 5, 2, 2, 0, 0, 2, true),
      group(4, 7, 2, 1, 16, 2, 1, true),
      group(4, 8, 2, 1, 24, 3, 1),
    ]);
    assert.deepEqual(
      tags(result, "T1").map((s) => s.inspectedRowIndex),
      [1, 2, 3, 3],
    );
    assert.equal(result.deltaVisits, 113); // 6+4*18+2*26-17, no trailing close.
    assert.equal(result.removedReadCalls, 1);
  }
});

test("cap16 gives tall18=16+2; explicit cap4 gives 4+4+4+4+2", () => {
  const implicit = plan(run(18));
  assert.deepEqual(implicit.groups, [group(4, 5, 2, 16, 0, 0, 16), group(4, 21, 2, 2, 128, 16, 2)]);
  assert.equal(tags(implicit, "T1").length, 16);
  assert.equal(implicit.addedVisitCalls, 20);
  assert.equal(implicit.removedReadCalls, 16);
  assert.equal(implicit.deltaVisits, 81); // 353-16*17.
  const four = plan(run(18), { readbackRows: 4 });
  assert.deepEqual(
    four.groups.map((g) => g.h),
    [4, 4, 4, 4, 2],
  );
  assert.equal(tags(four, "T1").length, 13);
  assert.equal(four.deltaVisits, 117); // 6+13*18+5*26+7 - 13*20.
  assert.deepEqual(plan(run(18), { readbackRows: 100 }).groups, implicit.groups);
  assert.deepEqual(
    plan(run(3), { readbackRows: 2 }).groups.map((g) => g.h),
    [2, 1],
  );
});

test("gaps, widths, twins, and intervening tiles keep original array adjacency", () => {
  for (const boxes of [
    [
      [4, 5, 2],
      [4, 7, 2],
      [4, 9, 2],
    ], // gaps
    [
      [4, 5, 2],
      [4, 6, 3],
      [4, 7, 2],
    ], // width steps
    [
      [4, 5, 2],
      [4, 5, 2],
      [4, 5, 2],
    ], // duplicate coordinates
    [
      [4, 5, 2],
      [9, 20, 2],
      [4, 6, 2],
    ], // intervening run
  ]) {
    const result = plan(tiles(boxes));
    assert.deepEqual(
      result.groups.map((g) => [g.x, g.y, g.w, g.h]),
      boxes.map((b) => [...b, 1]),
    );
    assert.equal(result.deltaVisits, 42); // T0 and two failed comparisons only.
    assert.equal(result.removedReadCalls, 0);
    assert.deepEqual(tags(result, "T2"), []);
  }
  const middle = plan(
    tiles([
      [4, 5, 2],
      [4, 6, 2, 2],
      [4, 8, 2],
      [4, 9, 2],
    ]),
  );
  assert.deepEqual(middle.groups, [
    group(4, 5, 2, 1, 0, 0, 1),
    group(4, 6, 2, 2, 8, 1, 1),
    group(4, 8, 2, 2, 24, 2, 2),
  ]);
  assert.equal(middle.deltaVisits, 58); // 6+2*18+26-17+7.
  assert.equal(tags(middle, "T1").length, 2); // No lookahead from height2 tile.
});

test("only a last merged original slice with read callback pays T3", () => {
  const result = plan(
    tiles([
      [4, 5, 2],
      [4, 6, 2],
      [4, 8, 2],
    ]),
  );
  assert.deepEqual(
    result.groups.map((g) => g.h),
    [2, 1],
  );
  assert.equal(result.deltaVisits, 51); // 6+18+18+26-17.
  assert.deepEqual(tags(result, "T3"), []);
  // Original last h2 tile is NOT a merged group and cannot trigger T3.
  assert.deepEqual(tags(plan(tiles([[4, 5, 2, 2]])), "T3"), []);
  assert.equal(plan(run(1)).deltaVisits, 6);
  assert.equal(plan([]).deltaVisits, 6); // T0 before logical length, no read/close.
  assert.deepEqual(plan([]).groups, []);
  assert.equal(plan([], { accounting: "off" }).deltaVisits, 0);
});

test("ineligible reference/adaptive/full/rb1/P11 have zero P1 delta and unchanged boxes", () => {
  const rows = frozen(run(3));
  for (const gate of [
    { mode: "reference" },
    { partitionStrategy: "adaptive" },
    { full: true },
    { readbackRows: 1 },
    { clippedOnly: true },
  ]) {
    const result = plan(rows, gate);
    assert.equal(result.eligible, false);
    assert.deepEqual(result.groups, [
      group(4, 5, 2, 1, 0, 0, 1),
      group(4, 6, 2, 1, 8, 1, 1),
      group(4, 7, 2, 1, 16, 2, 1),
    ]);
    assert.deepEqual(result.steps, []);
    assert.equal(result.deltaVisits, 0);
    assert.equal(result.addedVisitCalls, 0);
    assert.equal(result.removedReadCalls, 0);
  }
});

test("group slices preserve exact pixel addresses and original callback object identity/order", () => {
  const rows = frozen(
    tiles([
      [4, 5, 2],
      [4, 6, 2],
      [9, 8, 1, 2],
      [4, 12, 2],
      [4, 13, 2],
    ]),
  );
  const before = structuredClone(rows);
  const originalCallbacks = [
    [
      { pixel: 104, alpha: 255 },
      { pixel: 105, alpha: 128 },
    ],
    [{ pixel: 124, alpha: 1 }],
    [
      { pixel: 169, alpha: 0 },
      { pixel: 189, alpha: 255 },
    ],
    [{ pixel: 244, alpha: 254 }],
    [
      { pixel: 264, alpha: 255 },
      { pixel: 265, alpha: 42 },
    ],
  ].map((list) => Object.freeze(list.map(Object.freeze)));
  const result = plan(rows, { pass: 1, readbackRows: 4 });
  assert.deepEqual(
    result.groups.map((g) => [g.rowIndex, g.rowCount, g.byteStart]),
    [
      [0, 2, 0],
      [2, 1, 16],
      [3, 2, 24],
    ],
  );
  const projected = result.groups.flatMap((g) =>
    originalCallbacks.slice(g.rowIndex, g.rowIndex + g.rowCount).flat(),
  );
  const original = originalCallbacks.flat();
  assert.deepEqual(
    projected.map((cb) => cb.pixel),
    [104, 105, 124, 169, 189, 244, 264, 265],
  );
  projected.forEach((callback, i) => assert.strictEqual(callback, original[i]));
  assert.deepEqual(rows, before);
  // Also compare the complete scan, including pixels that produced no callback.
  function scan(boxes) {
    return boxes.flatMap((box) =>
      Array.from({ length: box.h }, (_, dy) =>
        Array.from({ length: box.w }, (_, dx) => (box.y + dy) * 20 + box.x + dx),
      ).flat(),
    );
  }
  assert.deepEqual(scan(result.groups), [104, 105, 124, 125, 169, 189, 244, 245, 264, 265]);
  assert.deepEqual(scan(result.groups), scan(rows));
});

test("bounds do not read negative or length index, and input Tile fields stay frozen", () => {
  const rows = run(18);
  let outside = 0;
  const prototype = Object.create(Array.prototype);
  for (const key of ["-1", "18"]) {
    Object.defineProperty(prototype, key, {
      get() {
        outside++;
        throw new Error("out-of-bounds");
      },
    });
  }
  Object.setPrototypeOf(rows, prototype);
  const before = structuredClone(rows);
  const result = plan(frozen(rows));
  assert.equal(outside, 0);
  assert.equal(result.groups.length, 2);
  assert.deepEqual(Array.from(rows), before);
});

test("numeric input contract rejects unsafe, sparse, discontinuous, or malformed originals", () => {
  for (const rows of [null, {}, [undefined], Array(1)]) assert.throws(() => plan(rows));
  for (const key of ["pass", "L", "C"]) {
    for (const value of [-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, "1", undefined]) {
      assert.throws(() => plan(run(2), { [key]: value }), RangeError);
    }
  }
  assert.throws(() => plan([], { pass: 2 }), RangeError);
  for (const value of [0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, "4", null]) {
    assert.throws(() => plan(run(2), { readbackRows: value }), RangeError);
  }
  for (const [key, value] of [
    ["accounting", undefined],
    ["accounting", "read-only"],
    ["clippedOnly", 1],
    ["full", 0],
    ["mode", "unknown"],
    ["partitionStrategy", "unknown"],
  ])
    assert.throws(() => plan(run(2), { [key]: value }), TypeError);
  for (const [key, value] of [
    ["x", -1],
    ["y", 0.5],
    ["w", 0],
    ["h", 0],
    ["h", -1],
    ["byteStart", -1],
    ["w", Number.MAX_SAFE_INTEGER],
    ["x", Number.MAX_SAFE_INTEGER],
    ["y", Number.MAX_SAFE_INTEGER],
    ["byteStart", Number.MAX_SAFE_INTEGER],
    ["h", Number.MAX_SAFE_INTEGER],
  ]) {
    const rows = run(1);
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
    const rows = run(1);
    rows[0].admission = admission;
    assert.throws(() => plan(rows));
  }
  const discontinuous = run(2);
  discontinuous[1].byteStart++;
  assert.throws(() => plan(discontinuous), /contiguous/);
  assert.throws(() => plan([], { L: Number.MAX_SAFE_INTEGER }), /charged/);
  assert.throws(() => plan(run(3), { C: Number.MAX_SAFE_INTEGER }), /read base/);
  assert.throws(() => plan(run(3), { L: 1000000000000000 }), /saving|deltaVisits/);
  // Invalid inputs are not silently accepted when grouping/accounting is off.
  assert.throws(() => plan([{ ...run(1)[0], h: 0 }], { accounting: "off", full: true }));
  assert.throws(() => planP1Leaf({ rows: [] }), /pass/);
});

test("four hash-frozen P1 inputs independently reproduce geometry and 1032→516 / 5418→3436", () => {
  const compressed = readFileSync(
    new URL("./browser/fixtures/p8-leaf-grouping-baseline-8611fdd.json.gz", import.meta.url),
  );
  assert.equal(
    createHash("sha256").update(compressed).digest("hex"),
    "bd87f6618040969b09a01b8ccea4812e0c3818385e5ec2efce1e05437612fd1f",
  );
  const reference = JSON.parse(gunzipSync(compressed));
  assert.equal(
    reference.sourceHash,
    "6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1",
  );
  assert.equal(reference.chromium, "151.0.7922.34");
  assert.deepEqual(Object.keys(reference.cases), [
    "sparse:off",
    "sparse:on",
    "tall:off",
    "tall:on",
  ]);
  const box = ({ x, y, w, h }) => ({ x, y, w, h });

  // This incremental bound is the original P1 expectedLeaves rule: grow one
  // row at a time, distinct from the planner's full-run + integer quotient.
  function originalExpectedGeometry(canvas) {
    const result = [];
    const storage = canvas.leaf.pass === 1 ? 16 : 8;
    for (let i = 0; i < canvas.reads.length;) {
      const first = canvas.reads[i];
      let h = 1;
      while (h < 16 && i + h < canvas.reads.length) {
        const next = canvas.reads[i + h];
        if (next.h !== 1 || next.x !== first.x || next.w !== first.w || next.y !== first.y + h)
          break;
        const needed = first.admission.resident + (4 + storage) * first.w * (h + 1) + 64;
        if (needed > Math.min(first.admission.peakLimit, first.admission.peak)) break;
        h++;
      }
      result.push({ ...box(first), h });
      i += h;
    }
    return result;
  }

  for (const [kind, originalCount, predictedCount, byteTotal] of [
    ["sparse", 1032, 516, 81512],
    ["tall", 5418, 3436, 132080],
  ]) {
    const on = reference.cases[`${kind}:on`];
    const onLeaves = new Set(on.canvases.filter((c) => c.role === "leaf").map((c) => c.id));
    const leaseByCanvas = new Map();
    for (let i = 0; i < on.events.length; i++) {
      const event = on.events[i];
      if (event.kind !== "native" || event.op !== "getImageData" || !onLeaves.has(event.canvas))
        continue;
      // Frozen rb is absent: entry, rows, width, native boundary, read, close.
      const header = on.events.slice(i - 6, i);
      assert.deepEqual(
        header.map((e) => [e.kind, e.type]),
        [
          ["charge", "visit"],
          ["charge", "visit"],
          ["charge", "visit"],
          ["charge", "visit"],
          ["charge", "read"],
          ["charge", "visit"],
        ],
      );
      const L = header[0].n - 1;
      const C = header[5].n - 2 - L;
      assert.ok(Number.isSafeInteger(L) && L >= 0 && Number.isSafeInteger(C) && C >= 0);
      assert.equal(header[1].n, event.box[3] + L);
      assert.equal(header[2].n, event.box[2] * event.box[3] + L);
      assert.equal(header[3].n, 1 + L);
      assert.equal(header[4].n, 4 * event.box[2] * event.box[3]);
      const observed = { L, C };
      if (leaseByCanvas.has(event.canvas))
        assert.deepEqual(observed, leaseByCanvas.get(event.canvas));
      leaseByCanvas.set(event.canvas, observed);
    }
    // These are observations derived above, never planner defaults.
    assert.deepEqual(
      [...new Set([...leaseByCanvas.values()].map((v) => `${v.L}:${v.C}`))],
      ["1:160"],
    );
    for (const accounting of ["off", "on"]) {
      const base = reference.cases[`${kind}:${accounting}`];
      assert.equal(base.accepted, true);
      const before = structuredClone(base);
      const addressed = new Map();
      let byteStart = 0;
      for (const read of base.reads) {
        const bytes = 4 * read.w * read.h;
        assert.equal(read.debt, accounting === "on" ? byteStart + bytes : 0);
        if (!addressed.has(read.canvasId)) addressed.set(read.canvasId, []);
        addressed.get(read.canvasId).push({ read, byteStart });
        byteStart += bytes;
      }
      assert.equal(byteStart, byteTotal);
      assert.equal(base.stats.readBytes, byteTotal);
      assert.equal(base.debt, accounting === "on" ? byteTotal : 0);
      const canvases = base.canvases.filter((c) => c.role === "leaf" && c.reads.length);
      assert.equal(
        canvases.reduce((sum, c) => sum + c.reads.length, 0),
        originalCount,
      );
      let predicted = 0;
      for (const canvas of canvases) {
        assert.equal(canvas.leaf.full, false);
        assert.equal(canvas.leaf.clippedOnly, false);
        const addressedReads = addressed.get(canvas.id);
        assert.deepEqual(
          addressedReads.map((r) => r.read),
          canvas.reads,
        );
        const rows = addressedReads.map(({ read, byteStart }) => ({
          ...box(read),
          byteStart,
          admission: {
            resident: read.admission.resident,
            peak: read.admission.peak,
            limit: read.admission.peakLimit, // Explicit schema conversion, never use as high-water.
          },
        }));
        const observedLC = leaseByCanvas.get(canvas.id);
        assert.ok(observedLC, "off uses the corresponding measured on trace, not assumed L/C");
        const result = plan(frozen(rows), {
          pass: canvas.leaf.pass,
          accounting: accounting === "on" ? "both" : "off",
          ...observedLC,
        });
        assert.deepEqual(result.groups.map(box), originalExpectedGeometry(canvas));
        const expandedByteEnd =
          result.groups.at(-1).byteStart + 4 * result.groups.at(-1).w * result.groups.at(-1).h;
        const lastOriginal = rows.at(-1);
        assert.equal(expandedByteEnd, lastOriginal.byteStart + 4 * lastOriginal.w * lastOriginal.h);
        if (accounting === "off") {
          assert.equal(result.deltaVisits, 0);
          assert.deepEqual(result.steps, []);
        }
        predicted += result.groups.length;
      }
      assert.equal(predicted, predictedCount);
      assert.deepEqual(base, before);
    }
  }
});
