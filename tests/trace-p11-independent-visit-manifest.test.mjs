import assert from "node:assert/strict";
import test from "node:test";
import { buildP11VisitManifest } from "./fixtures/record-extract/p11-independent-visit-manifest.mjs";

// Tiny invented callback traces only. These are not native pixel observations.
function fixture(specs = [{ ys: [5, 6, 7] }]) {
  const visitEvents = [{ amount: 7, alpha: false, leaf: null, count: null, L: null, C: null }];
  const readPoints = [];
  let byteStart = 0;
  for (let s = 0; s < specs.length; s++) {
    const { ys, w = 2, L = 2, C = 3, full = 0, pass = 0, index = s, peak = 10000 } = specs[s];
    const leaf = { pass, index, full, clippedOnly: 1 };
    const event = (count, extra = {}) => ({
      amount: count + L,
      alpha: true,
      leaf,
      count,
      L,
      C,
      ...extra,
    });
    for (let i = 0; i < ys.length; i++) {
      readPoints.push({
        privateAlpha: true,
        clippedOnly: true,
        contextId: s + 1,
        leaf,
        x: 4,
        y: ys[i],
        w,
        h: 1,
        byteStart,
        visitCallbackCount: visitEvents.length + 2,
        visitState: { L, C },
        admission: { resident: 100, peak, limit: 20000 },
      });
      for (const count of [1, 1, 1, w, 1, 2 + C]) visitEvents.push(event(count));
      for (let pixel = 0; pixel < w; pixel++)
        visitEvents.push(event(2, { witness: `${s}/${i}/${pixel}` }));
      byteStart += 4 * w;
    }
    // The harness clears its pending leaf between siblings.
    if (s + 1 < specs.length)
      visitEvents.push({ amount: 9, alpha: true, leaf: null, count: 7, L: 2, C: 3 });
  }
  visitEvents.push({ amount: 11, alpha: false, leaf: null, count: null, L: null, C: null });
  return {
    base: { visits: visitEvents.reduce((sum, e) => sum + e.amount, 0) },
    audit: { visitEvents, readPoints },
  };
}

function freeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

test("three-row hand sum, exact callback order and independently located cutoffs", () => {
  const reference = freeze(fixture());
  const before = structuredClone(reference);
  const result = buildP11VisitManifest(reference);
  // Original: prefix7 + 3*23 headers + 6*4 pixels + suffix11 = 111.
  // New: 7 + (6+18+18+26) prep + 29 header + 24 pixels + 7 close + 11 = 146.
  assert.equal(reference.base.visits, 111);
  assert.equal(result.totalVisits, 146);
  assert.equal(result.deltaVisits, 35);
  assert.deepEqual(
    result.events.map((e) => e.amount),
    [7, 6, 18, 18, 26, 3, 3, 5, 8, 3, 7, 4, 4, 4, 4, 4, 4, 7, 11],
  );
  assert.deepEqual(
    result.events.filter((e) => e.tag).map((e) => e.tag),
    ["T0", "T1", "T1", "T2", "T3"],
  );
  assert.deepEqual(result.groups, [
    {
      x: 4,
      y: 5,
      w: 2,
      h: 3,
      byteStart: 0,
      peakFallback: false,
      leaf: { pass: 0, index: 0, full: 0, clippedOnly: 1 },
      contextId: 1,
      pass: 0,
      index: 0,
      id: "1:0:0",
      rowIndex: 0,
    },
  ]);
  const { firstPrep, lastTrailing } = result.cutoffs;
  assert.deepEqual(
    [
      firstPrep.ordinal,
      firstPrep.acceptedBefore,
      firstPrep.amount,
      firstPrep.requestedTotal,
      firstPrep.rowIndex,
      firstPrep.tag,
    ],
    [4, 49, 26, 75, 0, "T2"],
  );
  assert.deepEqual(
    [
      lastTrailing.ordinal,
      lastTrailing.acceptedBefore,
      lastTrailing.amount,
      lastTrailing.requestedTotal,
      lastTrailing.rowIndex,
      lastTrailing.tag,
    ],
    [17, 128, 7, 135, 0, "T3"],
  );
  for (const cutoff of [firstPrep, lastTrailing]) {
    assert.equal(
      result.events.slice(0, cutoff.ordinal).reduce((sum, e) => sum + e.amount, 0),
      cutoff.acceptedBefore,
    );
    assert.equal(result.events[cutoff.ordinal].amount, cutoff.amount);
    assert.ok(cutoff.requestedTotal > cutoff.acceptedBefore);
  }
  const pixels = reference.audit.visitEvents.filter((e) => e.witness);
  const newPixels = result.events.filter((e) => e.witness);
  assert.deepEqual(newPixels, pixels);
  for (let i = 0; i < pixels.length; i++) assert.strictEqual(newPixels[i], pixels[i]);
  assert.strictEqual(result.events[0], reference.audit.visitEvents[0]);
  assert.strictEqual(result.events.at(-1), reference.audit.visitEvents.at(-1));
  assert.deepEqual(reference, before);
});

test("K 0/1 preserves the entire callback sequence, with no prep or trailing cutoff", () => {
  for (const K of [0, 1]) {
    const reference = freeze(fixture());
    const result = buildP11VisitManifest(reference, { K });
    assert.deepEqual(result.events, reference.audit.visitEvents);
    result.events.forEach((e, i) => assert.strictEqual(e, reference.audit.visitEvents[i]));
    assert.equal(result.totalVisits, 111);
    assert.equal(result.deltaVisits, 0);
    assert.deepEqual(
      result.groups.map((g) => g.h),
      [1, 1, 1],
    );
    assert.deepEqual(result.cutoffs, { firstPrep: null, lastTrailing: null });
  }
});

test("large close cost produces an exact negative delta without hardcoded native totals", () => {
  const result = buildP11VisitManifest(fixture([{ ys: [5, 6, 7], L: 1, C: 160 }]));
  // 3*174 headers -> 180; new charges 5+17+17+25+163=227.
  // 180+227-522=-115; prefix/suffix18 and pixel18 remain unchanged.
  assert.equal(result.deltaVisits, -115);
  assert.equal(result.totalVisits, 443);
  assert.equal(
    result.events.reduce((sum, e) => sum + e.amount, 0),
    443,
  );
});

test("last singleton suppresses T3 while the merged prefix keeps pixel order", () => {
  const result = buildP11VisitManifest(fixture(), { K: 2 });
  assert.deepEqual(
    result.groups.map((g) => g.h),
    [2, 1],
  );
  assert.equal(result.deltaVisits, 30); // 6+18+26 - 20; no trailing.
  assert.equal(result.totalVisits, 141);
  assert.equal(result.cutoffs.lastTrailing, null);
});

test("peak fallback charges prep but preserves the original singleton headers", () => {
  const reference = fixture([{ ys: [5, 6], peak: 211 }]);
  const result = buildP11VisitManifest(reference);
  assert.deepEqual(
    result.groups.map((g) => [g.h, g.peakFallback]),
    [
      [1, true],
      [1, false],
    ],
  );
  assert.equal(result.deltaVisits, 50); // 6+18+26; room47 < two rows*24.
  assert.equal(result.cutoffs.lastTrailing, null);
  assert.deepEqual(
    result.events.filter((e) => !e.tag),
    reference.audit.visitEvents,
  );
});

test("full/root callbacks remain untouched and separate pass/index leaves never merge", () => {
  const reference = fixture([
    { ys: [0], full: 1 },
    { ys: [5, 6], index: 4, L: 1, C: 160 },
    { ys: [7, 8], index: 4, pass: 1, L: 3, C: 5 },
  ]);
  const result = buildP11VisitManifest(reference);
  assert.deepEqual(
    result.groups.map((g) => [g.pass, g.index, g.h, g.byteStart]),
    [
      [0, 4, 2, 8],
      [1, 4, 2, 24],
    ],
  );
  // Leaf1:5+17+25-171+163=39; leaf2:7+19+27-28+10=35.
  assert.equal(result.deltaVisits, 74);
  const originalFull = reference.audit.visitEvents.filter((e) => e.leaf?.full === 1);
  assert.deepEqual(
    result.events.filter((e) => e.leaf?.full === 1),
    originalFull,
  );
  assert.equal(result.cutoffs.firstPrep.leaf.pass, 0);
  assert.equal(result.cutoffs.lastTrailing.leaf.pass, 1);
});

test("gaps preserve row order and charge failed lookahead without inventing a prep", () => {
  const result = buildP11VisitManifest(fixture([{ ys: [5, 8, 6] }]));
  assert.deepEqual(
    result.groups.map((g) => g.y),
    [5, 8, 6],
  );
  assert.deepEqual(
    result.groups.map((g) => g.h),
    [1, 1, 1],
  );
  assert.equal(result.deltaVisits, 42);
  assert.deepEqual(result.cutoffs, { firstPrep: null, lastTrailing: null });
});

test("no eligible events is an exact identity, including an empty successful trace", () => {
  const reference = fixture([{ ys: [5, 6], full: 1 }]);
  reference.audit.visitEvents[0].tag = "T2";
  reference.audit.visitEvents.at(-1).tag = "T3";
  const result = buildP11VisitManifest(reference);
  assert.deepEqual(result.events, reference.audit.visitEvents);
  assert.equal(result.deltaVisits, 0);
  assert.deepEqual(result.groups, []);
  assert.deepEqual(result.cutoffs, { firstPrep: null, lastTrailing: null });
  assert.deepEqual(
    buildP11VisitManifest({ base: { visits: 0 }, audit: { visitEvents: [], readPoints: [] } }),
    {
      events: [],
      totalVisits: 0,
      deltaVisits: 0,
      groups: [],
      cutoffs: { firstPrep: null, lastTrailing: null },
    },
  );
});

test("malformed amount/header/pixel and unstable observed L/C fail closed", () => {
  const changes = [
    [
      "sum",
      (r) => {
        r.base.visits++;
      },
      /sum/,
    ],
    [
      "amount",
      (r) => {
        r.audit.visitEvents[1].amount++;
        r.base.visits++;
      },
      /count\+L/,
    ],
    [
      "header",
      (r) => {
        r.audit.visitEvents[3].count++;
        r.audit.visitEvents[3].amount++;
        r.base.visits++;
      },
      /header/,
    ],
    [
      "pixel",
      (r) => {
        r.audit.visitEvents[7].count++;
        r.audit.visitEvents[7].amount++;
        r.base.visits++;
      },
      /pixel/,
    ],
    [
      "L",
      (r) => {
        r.audit.visitEvents[7].L++;
        r.audit.visitEvents[7].amount++;
        r.base.visits++;
      },
      /L\/C changed/,
    ],
    [
      "C",
      (r) => {
        r.audit.visitEvents[7].C++;
      },
      /L\/C changed/,
    ],
    [
      "missing metadata",
      (r) => {
        delete r.audit.visitEvents[7].C;
      },
      /event.C/,
    ],
    [
      "point state",
      (r) => {
        r.audit.readPoints[0].visitState.L++;
      },
      /read L\/C/,
    ],
  ];
  for (const [name, change, error] of changes) {
    const reference = fixture();
    change(reference);
    assert.throws(() => buildP11VisitManifest(reference), error, name);
  }
});

test("missing callbacks, wrong byte/context/leaf addresses and grouped input are rejected", () => {
  const changes = [
    [
      (r) => {
        delete r.audit.readPoints[0].visitCallbackCount;
      },
      /visitCallbackCount/,
    ],
    [
      (r) => {
        r.audit.readPoints[0].visitCallbackCount++;
      },
      /first read header/,
    ],
    [
      (r) => {
        r.audit.readPoints[1].visitCallbackCount = r.audit.readPoints[0].visitCallbackCount;
      },
      /address\/order/,
    ],
    [
      (r) => {
        r.audit.readPoints[1].byteStart++;
      },
      /contiguous/,
    ],
    [
      (r) => {
        r.audit.readPoints[0].byteStart = 4;
      },
      /contiguous/,
    ],
    [
      (r) => {
        r.audit.readPoints[1].contextId++;
      },
      /context/,
    ],
    [
      (r) => {
        r.audit.readPoints[1].leaf = { ...r.audit.readPoints[1].leaf, index: 99 };
      },
      /leaf mismatch/,
    ],
    [
      (r) => {
        r.audit.readPoints[0].h = 2;
      },
      /height/,
    ],
    [
      (r) => {
        r.audit.readPoints.splice(1, 1);
      },
      /contiguous/,
    ],
    [
      (r) => {
        r.audit.readPoints = [];
      },
      /no readPoint/,
    ],
    [
      (r) => {
        r.audit.readPoints[0].admission = null;
      },
      /admission/,
    ],
    [
      (r) => {
        r.base.accepted = false;
      },
      /execution failed/,
    ],
  ];
  for (const [change, error] of changes) {
    const reference = fixture();
    change(reference);
    assert.throws(() => buildP11VisitManifest(reference), error);
  }
  const repeated = fixture([
    { ys: [5], index: 0 },
    { ys: [6], index: 0 },
  ]);
  assert.throws(() => buildP11VisitManifest(repeated), /reappears/);
});

test("invalid arrays/options and unsafe aggregate arithmetic are rejected", () => {
  for (const K of [-1, 17, 1.5, NaN, Infinity, "16"])
    assert.throws(() => buildP11VisitManifest(fixture(), { K }), /K/);
  for (const audit of [
    {},
    { visitEvents: [], readPoints: Array(1) },
    { visitEvents: Array(1), readPoints: [] },
  ]) {
    assert.throws(() => buildP11VisitManifest({ base: { visits: 0 }, audit }), /array|sparse/);
  }
  const reference = fixture();
  reference.audit.visitEvents[0].amount = Number.MAX_SAFE_INTEGER;
  assert.throws(() => buildP11VisitManifest(reference), /event sum/);
  assert.throws(() => buildP11VisitManifest(null), /reference/);
});
