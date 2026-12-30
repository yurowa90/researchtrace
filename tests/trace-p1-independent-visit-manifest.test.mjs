import assert from "node:assert/strict";
import test from "node:test";
import { buildP1VisitManifest } from "./fixtures/record-extract/p1-independent-visit-manifest.mjs";

// Invented traces for the frozen-source contract; no native execution evidence.
function fixture({
  accounting = "both",
  readbackRows,
  ownUndefined = false,
  leaves: specifications = [{ ys: [5, 6, 7] }],
  parent = false,
  strategy = "bounded-replay",
  L = 2,
  C = 3,
} = {}) {
  const charges = [],
    audit = { events: [], visits: [], leaves: [], reads: [], pixels: [], native: [] },
    nativeReads = [];
  let visits = 0,
    debt = 0,
    physical = 0,
    currentLeaf = null,
    currentRead = null,
    currentPixel = null;
  const hasVisits = accounting !== "off",
    hasRead = accounting === "both",
    e = readbackRows === undefined ? 0 : 1;
  const rb = { own: e === 1 || ownUndefined, value: readbackRows ?? null, e };
  const mark = (kind, data = {}) =>
    audit.events.push({
      ordinal: audit.events.length,
      kind,
      chargeOffset: charges.length,
      visitTotal: visits,
      readTotal: debt,
      ...data,
    });
  function visit(count) {
    if (!hasVisits) return;
    const scope = {
      count,
      L,
      C,
      leafId: currentLeaf?.id ?? null,
      readId: currentRead?.id ?? null,
      pixelId: currentPixel?.id ?? null,
    };
    mark("visitProbe", scope);
    audit.visits.push({ ordinal: charges.length, ...scope });
    charges.push({ type: "visit", n: count + L, thisOk: true, argc: 1 });
    visits += count + L;
  }
  function readBytes(n) {
    if (hasRead) {
      charges.push({ type: "read", n, thisOk: true, argc: 1 });
      debt += n;
      visit(2 + C);
    }
  }
  const source = {
    schemaVersion: 1,
    accepted: true,
    accountingMode: accounting,
    readback: rb,
    metadata: {
      schemaVersion: 1,
      sourceHash: "6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1",
      compressedSourceHash: "21bfb116e5a4dff86601d4c6bc81dae3991a29856c434833efd7578037588f57",
      accounting,
      strategy,
      readback: { ...rb },
      sourceHooks: true,
      nativeHooks: true,
      faultInjection: false,
      originalHelperHash: "f133066b92983d981d9c30d527035928640b4f6522a8c5615e790b90a94d7dbb",
      originalEvaluatorHash: "b98f7b26587eeb47b190a893382ed58957368ccfe372206b9b8c156ad5a57859",
      evaluatorHash: "6f2059efad3aed8ebb8c8c2c8b7498b5726bcb88b357b755b82ce9563e84c3d0",
      transformHash: "544b9ac5a1d8ecc8a2cab08c6ad6806f4a8d54763277835c8f404fd1852e480a",
      browser: "151.0.7922.34",
      sceneHash: "a".repeat(64),
      dependencyHashes: [
        {
          name: "native-transform-recipe",
          sha256: "3c2ebf29795d7ac01d63446b711f12846bb8979977947f16c6ed511bceebed02",
        },
        {
          name: "internal-resource-error",
          sha256: "99698deccaf329d5a6c9305e83329ef09a799b0faa4b02383b3d39d48881b074",
        },
      ],
    },
    charges,
    audit,
    reads: nativeReads,
  };
  visit(5); // External prefix: 7 at L2.
  function originalRead(x, y, w, h, pixelSpecs = [], maskWork = false) {
    const r = {
      id: audit.reads.length,
      leafId: currentLeaf?.id ?? null,
      canvasId: currentLeaf?.canvasId ?? 99,
      contextId: currentLeaf?.contextId ?? 99,
      rowIndex: currentLeaf?.readIds.length ?? null,
      start: charges.length,
      byteStart: physical,
      admission: { resident: 100, peak: 10000, limit: 20000 },
      chunks: [],
      pixelIds: [],
    };
    audit.reads.push(r);
    currentLeaf?.readIds.push(r.id);
    currentRead = r;
    mark("read.enter", { readId: r.id });
    visit(1);
    for (let dy = 0; dy < h; dy += readbackRows ?? h) {
      const rows = Math.min(readbackRows ?? h, h - dy),
        bytes = 4 * w * rows;
      if (e) visit(1);
      const ch = {
        ordinal: r.chunks.length,
        offsetY: dy,
        rows,
        bytes,
        byteStart: physical,
        admission: { ...r.admission },
        beforeReserve: charges.length,
      };
      r.chunks.push(ch);
      mark("chunk.beforeReserve", { readId: r.id, chunkOrdinal: ch.ordinal });
      visit(rows);
      visit(w * rows);
      visit(1);
      readBytes(bytes);
      ch.nativeAttempt = charges.length;
      ch.nativeReturn = charges.length;
      ch.box = { x, y: y + dy, w, h: rows };
      for (const phase of ["attempt", "return"])
        audit.native.push({
          ordinal: audit.native.length,
          phase,
          op: "getImageData",
          canvas: r.canvasId,
          box: [x, y + dy, w, rows],
          chargeOffset: charges.length,
        });
      nativeReads.push({ ...ch.box, canvasId: r.canvasId, canvas: [20, 40], debt });
      physical += bytes;
      mark("chunk.nativeReturn", { readId: r.id, chunkOrdinal: ch.ordinal });
      for (const [py, dx = 0, alpha = 255, stores = 1] of pixelSpecs)
        if (py >= dy && py < dy + rows) {
          const px = {
            id: audit.pixels.length,
            leafId: currentLeaf.id,
            readId: r.id,
            pass: currentLeaf.pass,
            index: currentLeaf.index,
            pixel: (y + py) * 20 + x + dx,
            alpha,
            chunkOrdinal: ch.ordinal,
            start: charges.length,
          };
          audit.pixels.push(px);
          r.pixelIds.push(px.id);
          currentPixel = px;
          mark("pixel.begin", { pixelId: px.id });
          if (currentLeaf.clippedOnly) visit(2);
          else {
            visit(1);
            for (let store = 0; store < stores; store++) visit(1);
          }
          px.end = charges.length;
          mark("pixel.end", { pixelId: px.id });
          currentPixel = null;
        }
      if (maskWork) visit(9); // Parent work is outside any replaceable leaf span.
      ch.end = charges.length;
      mark("chunk.exit", { readId: r.id, chunkOrdinal: ch.ordinal });
    }
    r.end = charges.length;
    mark("read.exit", { readId: r.id });
    currentRead = null;
  }
  if (parent) originalRead(0, 0, 3, 2, [], true);
  for (const [index, spec] of specifications.entries()) {
    const l = {
      id: audit.leaves.length,
      pass: spec.pass ?? 0,
      index: spec.index ?? index,
      full: spec.full ?? false,
      clippedOnly: spec.clippedOnly ?? false,
      canvasId: index,
      contextId: index,
      maskId: spec.maskId ?? index,
      start: charges.length,
      readIds: [],
    };
    audit.leaves.push(l);
    currentLeaf = l;
    mark("leaf.ready", { leafId: l.id });
    const boxes = spec.boxes ?? spec.ys.map((y) => [4, y, 2, 1]);
    for (const [rowIndex, [x, y, w, h = 1]] of boxes.entries())
      originalRead(
        x,
        y,
        w,
        h,
        spec.empty || spec.emptyRows?.includes(rowIndex)
          ? []
          : [[0, 0, spec.alpha ?? 255, spec.stores ?? 1]],
      );
    l.readsEnd = charges.length;
    mark("leaf.readsEnd", { leafId: l.id });
    if (spec.tail) visit(8);
    l.end = charges.length;
    mark("leaf.exit", { leafId: l.id });
    currentLeaf = null;
  }
  visit(9); // External suffix: 11 at L2.
  source.visits = visits;
  source.debt = debt;
  source.stats = { readBytes: physical };
  source.auditStatus = { auditError: null, visitTotal: visits, readTotal: debt };
  return source;
}
function freeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}
function expectSetup(action) {
  assert.throws(action, /P1_VISIT_MANIFEST_SETUP:/);
}
function mutate(callback, options) {
  const f = fixture(options);
  callback(f);
  return f;
}
function reindexEvents(f) {
  f.audit.events.forEach((e, ordinal) => {
    e.ordinal = ordinal;
  });
}

test("three-row exact both-callback sequence and independent cost coefficients", () => {
  const f = freeze(fixture());
  const before = structuredClone(f);
  const result = buildP1VisitManifest(f);
  assert.deepEqual(
    result.charges.map((c) => [c.type, c.n]),
    [
      ["visit", 7],
      ["visit", 6],
      ["visit", 18],
      ["visit", 18],
      ["visit", 26],
      ["visit", 3],
      ["visit", 5],
      ["visit", 8],
      ["visit", 3],
      ["read", 24],
      ["visit", 7],
      ["visit", 3],
      ["visit", 3],
      ["visit", 3],
      ["visit", 3],
      ["visit", 3],
      ["visit", 3],
      ["visit", 7],
      ["visit", 11],
    ],
  );
  assert.deepEqual(
    Object.fromEntries(
      [
        "originalVisits",
        "visits",
        "deltaVisits",
        "originalReadBytes",
        "readBytes",
        "physicalReadBytes",
      ].map((key) => [key, result.totals[key]]),
    ),
    {
      originalVisits: 96,
      visits: 137,
      deltaVisits: 41,
      originalReadBytes: 24,
      readBytes: 24,
      physicalReadBytes: 24,
    },
  );
  assert.equal(result.coverage.originalReadCallbacks, 3);
  assert.equal(result.coverage.predictedReadCallbacks, 1);
  assert.equal(result.coverage.replacedHeaderCharges, 18);
  assert.equal(result.coverage.pixelCharges, 6);
  assert.deepEqual(
    result.origins.filter((o) => o.kind === "synthetic").map((o) => o.stage),
    [
      "T0",
      "T1",
      "T1",
      "T2",
      "HEADER_ENTRY",
      "ROWS",
      "SCAN",
      "NATIVE_BOUNDARY",
      "READ_BYTES",
      "READ_CLOSE",
      "T3",
    ],
  );
  assert.deepEqual(f, before);
  assert.equal(buildP1VisitManifest(fixture({ L: 3 })).totals.deltaVisits, 36); // +5 new taxes -10 removed.
  assert.equal(buildP1VisitManifest(fixture({ C: 4 })).totals.deltaVisits, 40); // One new close -two old closes.
});

test("original pixel/parent/prefix/suffix charges preserve object identity and order", () => {
  const f = freeze(fixture({ parent: true }));
  const result = buildP1VisitManifest(f);
  let previous = -1;
  for (let i = 0; i < result.charges.length; i++) {
    const origin = result.origins[i];
    if (origin.kind === "original") {
      assert.strictEqual(result.charges[i], f.charges[origin.ordinal]);
      assert.ok(origin.ordinal > previous);
      previous = origin.ordinal;
    }
  }
  for (const px of f.audit.pixels)
    for (let n = px.start; n < px.end; n++) {
      assert.equal(
        result.origins.filter((o) => o.kind === "original" && o.ordinal === n).length,
        1,
      );
      assert.ok(result.charges.includes(f.charges[n]));
    }
  const firstLeaf = f.audit.leaves[0];
  for (let n = 0; n < firstLeaf.start; n++) assert.strictEqual(result.charges[n], f.charges[n]);
  assert.strictEqual(result.charges.at(-1), f.charges.at(-1));
});

test("readback e and visits-only T3 prohibition have hand-calculated deltas", () => {
  const implicit = buildP1VisitManifest(fixture({ accounting: "visits-only" }));
  assert.equal(implicit.totals.originalVisits, 75);
  assert.equal(implicit.totals.visits, 123);
  assert.equal(implicit.totals.deltaVisits, 48);
  assert.equal(
    implicit.origins.some(
      (o) => o.stage === "T3" || o.stage === "READ_BYTES" || o.stage === "READ_CLOSE",
    ),
    false,
  );
  assert.ok(implicit.charges.every((c) => c.type === "visit"));
  const explicit = buildP1VisitManifest(fixture({ readbackRows: 4 }));
  assert.equal(explicit.totals.originalVisits, 105);
  assert.equal(explicit.totals.visits, 140);
  assert.equal(explicit.totals.deltaVisits, 35);
  assert.equal(explicit.origins.filter((o) => o.stage === "CHUNK_LOOP").length, 1);
  assert.equal(
    buildP1VisitManifest(fixture({ accounting: "visits-only", readbackRows: 4 })).totals
      .deltaVisits,
    42,
  );
});

test("off retains logical groups with zero charges; ordinal/ID audit still detects corruption", () => {
  const f = freeze(fixture({ accounting: "off", parent: true }));
  const result = buildP1VisitManifest(f);
  assert.deepEqual(result.charges, []);
  assert.deepEqual(result.origins, []);
  assert.equal(result.totals.deltaVisits, 0);
  assert.equal(result.leafPlans[0].plan.groups[0].h, 3);
  assert.equal(result.totals.physicalReadBytes, 48);
  expectSetup(() =>
    buildP1VisitManifest(
      mutate(
        (v) => {
          const a = v.audit.events.findIndex((e) => e.kind === "pixel.begin");
          [v.audit.events[a], v.audit.events[a + 1]] = [v.audit.events[a + 1], v.audit.events[a]];
          reindexEvents(v);
        },
        { accounting: "off" },
      ),
    ),
  );
  expectSetup(() =>
    buildP1VisitManifest(
      mutate(
        (v) => {
          v.audit.leaves[0].readIds.reverse();
        },
        { accounting: "off" },
      ),
    ),
  );
});

test("no merge, last ungrouped, cap and ineligible spans preserve original reads", () => {
  const noMerge = fixture({ leaves: [{ ys: [5, 7, 9] }] });
  const r = buildP1VisitManifest(noMerge);
  assert.equal(r.totals.deltaVisits, 42);
  assert.equal(r.coverage.replacedHeaderCharges, 0);
  for (const read of noMerge.audit.reads)
    for (let n = read.start; n < read.end; n++) assert.ok(r.charges.includes(noMerge.charges[n]));
  const last = buildP1VisitManifest(fixture({ leaves: [{ ys: [5, 6, 8] }] }));
  assert.equal(last.totals.deltaVisits, 51);
  assert.equal(
    last.origins.some((o) => o.stage === "T3"),
    false,
  );
  const cap = buildP1VisitManifest(fixture({ readbackRows: 2 }));
  assert.deepEqual(
    cap.leafPlans[0].plan.groups.map((g) => g.h),
    [2, 1],
  );
  for (const options of [
    { strategy: "adaptive" },
    { strategy: "reference" },
    { readbackRows: 1 },
    { leaves: [{ ys: [5, 6, 7], full: true }] },
    { leaves: [{ ys: [5, 6, 7], clippedOnly: true }] },
  ]) {
    const source = fixture(options),
      unchanged = buildP1VisitManifest(source);
    assert.equal(unchanged.totals.deltaVisits, 0);
    assert.equal(unchanged.coverage.eligibleLeaves, 0);
    unchanged.charges.forEach((c, i) => assert.strictEqual(c, source.charges[i]));
  }
});

test("pass1 two-store opaque/clear spans and multichunk unmerged originals remain intact", () => {
  for (const alpha of [0, 255]) {
    const f = fixture({ leaves: [{ ys: [5, 6, 7], pass: 1, alpha, stores: 2 }] });
    const result = buildP1VisitManifest(f);
    assert.equal(result.leafPlans[0].plan.q, 20);
    assert.equal(result.coverage.pixelCharges, 9);
    assert.equal(result.totals.deltaVisits, 41);
  }
  const f = fixture({
    readbackRows: 2,
    leaves: [
      {
        boxes: [
          [4, 5, 2, 3],
          [4, 9, 2, 1],
        ],
      },
    ],
  });
  const r = buildP1VisitManifest(f);
  assert.equal(r.coverage.replacedHeaderCharges, 0);
  assert.equal(r.totals.deltaVisits, 6);
  assert.deepEqual(
    r.leafPlans[0].plan.groups.map((g) => g.h),
    [3, 1],
  );
});

test("missing, duplicate, mismatched and out-of-order boundary markers fail closed", () => {
  for (const kind of [
    "leaf.ready",
    "leaf.readsEnd",
    "leaf.exit",
    "read.enter",
    "read.exit",
    "chunk.beforeReserve",
    "chunk.nativeReturn",
    "chunk.exit",
    "pixel.begin",
    "pixel.end",
  ]) {
    const missing = fixture();
    missing.audit.events.splice(
      missing.audit.events.findIndex((e) => e.kind === kind),
      1,
    );
    reindexEvents(missing);
    expectSetup(() => buildP1VisitManifest(missing));
    const duplicate = fixture();
    const at = duplicate.audit.events.findIndex((e) => e.kind === kind);
    duplicate.audit.events.splice(at, 0, { ...duplicate.audit.events[at] });
    reindexEvents(duplicate);
    expectSetup(() => buildP1VisitManifest(duplicate));
  }
  expectSetup(() =>
    buildP1VisitManifest(
      mutate((v) => {
        v.audit.events.find((e) => e.kind === "pixel.end").chargeOffset++;
      }),
    ),
  );
});

test("overlaps, orphan IDs, read-order and visitProbe 1:1 violations are refused", () => {
  for (const change of [
    (v) => {
      v.audit.leaves[0].readsEnd++;
    },
    (v) => {
      v.audit.leaves[0].readIds.push(0);
    },
    (v) => {
      v.audit.reads[0].pixelIds.push(100);
    },
    (v) => {
      v.audit.pixels[0].readId = 2;
    },
    (v) => {
      v.audit.pixels.push({ ...v.audit.pixels[0], id: v.audit.pixels.length });
    },
    (v) => {
      v.audit.visits.splice(1, 1);
    },
    (v) => {
      v.audit.visits.splice(1, 0, { ...v.audit.visits[0] });
    },
    (v) => {
      v.audit.events.find((e) => e.kind === "visitProbe").L++;
    },
    (v) => {
      v.audit.visits[0].readId = 0;
    },
  ])
    expectSetup(() => buildP1VisitManifest(mutate(change)));
});

test("misclassified headers/pixels, varying L/C, unsafe arithmetic and native linkage are refused", () => {
  for (const change of [
    (v) => {
      v.charges[v.audit.reads[0].start].n++;
    },
    (v) => {
      v.audit.pixels[0].start++;
    },
    (v) => {
      v.audit.pixels[0].end--;
    },
    (v) => {
      v.audit.reads[0].chunks[0].end++;
    },
    (v) => {
      v.audit.reads[0].byteStart++;
    },
    (v) => {
      v.audit.reads[0].chunks[0].bytes++;
    },
    (v) => {
      v.audit.reads[0].chunks[0].box.x++;
    },
    (v) => {
      v.audit.pixels[0].pixel = 0;
    },
    (v) => {
      v.audit.native[1].phase = "throw";
    },
    (v) => {
      v.audit.native[0].canvas = 123;
    },
    (v) => {
      v.reads[0].debt++;
    },
    (v) => {
      v.charges[0].n = Number.MAX_SAFE_INTEGER;
    },
    (v) => {
      v.audit.reads[0].admission.peak = Number.MAX_SAFE_INTEGER + 1;
    },
  ])
    expectSetup(() => buildP1VisitManifest(mutate(change)));
  const changed = fixture();
  const target = changed.audit.visits.find((v) => v.leafId === 0 && v.pixelId !== null);
  target.C++;
  const event = changed.audit.events.find(
    (e) => e.kind === "visitProbe" && e.chargeOffset === target.ordinal,
  );
  event.C++;
  expectSetup(() => buildP1VisitManifest(changed));
});

test("metadata contradictions, incomplete/failed traces and sparse arrays are SETUP", () => {
  for (const change of [
    (v) => {
      v.accepted = false;
    },
    (v) => {
      v.auditStatus.auditError = { message: "observer" };
    },
    (v) => {
      v.metadata.sourceHash = "candidate";
    },
    (v) => {
      v.metadata.sourceHooks = false;
    },
    (v) => {
      v.metadata.accounting = "off";
    },
    (v) => {
      v.readback.e = 1;
    },
    (v) => {
      v.readback.value = 4;
      v.metadata.readback.value = 4;
    },
    (v) => {
      v.charges[0].thisOk = false;
    },
    (v) => {
      v.charges[0].argc = 2;
    },
    (v) => {
      delete v.audit.pixels[0];
    },
    (v) => {
      v.debt++;
    },
  ])
    expectSetup(() => buildP1VisitManifest(mutate(change)));
});

test("last empty-pixel merged group still closes only in both mode; sparse hand arithmetic", () => {
  const leaves = [
    {
      boxes: [
        [4, 1, 3, 1],
        [4, 2, 3, 1],
        [12, 30, 4, 1],
        [12, 31, 4, 1],
      ],
      emptyRows: [2, 3],
    },
  ];
  for (const [accounting, expected] of [
    ["both", -69],
    ["visits-only", 94],
    ["off", 0],
  ]) {
    const r = buildP1VisitManifest(fixture({ accounting, L: 1, C: 160, leaves }));
    assert.equal(r.totals.deltaVisits, expected);
    assert.equal(r.origins.filter((o) => o.stage === "T3").length, accounting === "both" ? 1 : 0);
    assert.equal(r.totals.deltaNativeReads, -2);
  }
});

test("independent four-row coefficient examples and exact source/output budget addresses", () => {
  for (const [accounting, pass, readbackRows, peak, expected] of [
    ["both", 0, 4, 1448, -601],
    ["both", 1, undefined, 1704, -592],
    ["visits-only", 1, undefined, 1704, 56],
    ["visits-only", 0, 4, 1448, 47],
  ]) {
    const f = fixture({
      accounting,
      L: 2,
      C: 320,
      readbackRows,
      leaves: [
        {
          pass,
          boxes: [
            [4, 5, 8, 1],
            [4, 6, 8, 1],
            [4, 7, 8, 1],
            [4, 8, 8, 1],
          ],
        },
      ],
    });
    for (const r of f.audit.reads) {
      r.admission = { resident: 1000, peak, limit: 10000 };
      r.chunks[0].admission = { ...r.admission };
    }
    const r = buildP1VisitManifest(f);
    assert.equal(r.totals.deltaVisits, expected);
    assert.equal(r.totals.deltaNativeReads, -3);
    assert.equal(r.totals.deltaReadCallbacks, accounting === "both" ? -3 : 0);
    assert.equal(r.budgets[0].beforeVisits, 0);
    assert.equal(r.budgets.at(-1).afterVisits, r.totals.visits);
    const t1 = r.origins.filter((o) => o.stage === "T1");
    assert.deepEqual(
      t1.map((o) => o.stageOccurrence),
      [0, 1, 2],
    );
    assert.ok(t1.every((o) => o.sourceChargeOffset === f.audit.leaves[0].start));
    assert.equal(
      r.coverage.originalOrdinals.filter((o) => o.disposition === "removed-header").length,
      4 * (accounting === "both" ? (readbackRows ? 7 : 6) : readbackRows ? 5 : 4),
    );
  }
});

test("tail complement, sibling capture IDs, cap17 and input pixel records are preserved", () => {
  const f = fixture({
    leaves: [
      { ys: [5, 6, 7], index: 7, maskId: 0, tail: true },
      { ys: [10, 11, 12], index: 7, maskId: 0, pass: 1 },
    ],
  });
  const r = buildP1VisitManifest(f);
  assert.deepEqual(
    r.leafPlans.map((p) => p.index),
    [7, 7],
  );
  for (let i = 0; i < f.audit.pixels.length; i++) {
    assert.strictEqual(r.pixels[i], f.audit.pixels[i]);
    assert.strictEqual(r.coverage.pixelSpans[i].pixel, f.audit.pixels[i]);
    const span = r.coverage.pixelSpans[i];
    for (let n = 0; n < span.sourceEnd - span.sourceStart; n++)
      assert.strictEqual(r.charges[span.outputStart + n], f.charges[span.sourceStart + n]);
  }
  const l = f.audit.leaves[0];
  for (let i = l.readsEnd; i < l.end; i++) assert.ok(r.charges.includes(f.charges[i]));
  const tall = buildP1VisitManifest(
    fixture({ leaves: [{ ys: Array.from({ length: 17 }, (_, i) => 5 + i) }] }),
  );
  assert.deepEqual(
    tall.leafPlans[0].groups.map((g) => g.h),
    [16, 1],
  );
  assert.equal(
    tall.origins.some((o) => o.stage === "T3"),
    false,
  );
  const absent = buildP1VisitManifest(fixture()),
    ownUndefined = buildP1VisitManifest(fixture({ ownUndefined: true }));
  assert.deepEqual(absent.charges, ownUndefined.charges);
});

test("historical room, q12/q20, 64B, cap and single-byte boundaries discriminate grouping", () => {
  for (const [pass, peak, heights] of [
    [0, 212, [2]],
    [0, 211, [1, 1]],
    [1, 244, [2]],
    [1, 243, [1, 1]],
  ]) {
    const f = fixture({ leaves: [{ pass, ys: [5, 6] }] });
    for (const r of f.audit.reads) {
      r.admission = { resident: 100, peak, limit: 20000 };
      r.chunks[0].admission = { ...r.admission };
    }
    assert.deepEqual(
      buildP1VisitManifest(f).leafPlans[0].groups.map((g) => g.h),
      heights,
    );
  }
  const f = fixture();
  for (const r of f.audit.reads) {
    r.admission = { resident: 100, peak: 164, limit: 20000 };
    r.chunks[0].admission = { ...r.admission };
  }
  assert.deepEqual(
    buildP1VisitManifest(f).leafPlans[0].groups.map((g) => g.h),
    [1, 1, 1],
  );
});

test("last multichunk read rejects an interleaved native paint in every accounting mode", () => {
  for (const accounting of ["both", "visits-only", "off"]) {
    const source = fixture({ accounting, readbackRows: 2, leaves: [{ boxes: [[4, 5, 2, 3]] }] });
    assert.equal(buildP1VisitManifest(source).leafPlans[0].plan.groups[0].h, 3);
    const nextChunk = source.audit.native[2];
    source.audit.native.splice(
      2,
      0,
      { ...nextChunk, phase: "attempt", op: "clearRect", box: [0, 0, 1, 1] },
      { ...nextChunk, phase: "return", op: "clearRect", box: [0, 0, 1, 1] },
    );
    source.audit.native.forEach((event, ordinal) => {
      event.ordinal = ordinal;
    });
    assert.throws(
      () => buildP1VisitManifest(source),
      /P1_VISIT_MANIFEST_SETUP: native paint between leaf reads/,
    );
  }
});
