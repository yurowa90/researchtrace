// Public same-platform frozen-source oracle and independently planned byte faults.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createP11FaultHarness } from "../fixtures/record-extract/p11-witness-fault-browser-harness.mjs";
import { createP11WitnessHarness } from "../fixtures/record-extract/p11-witness-browser-harness.mjs";
import { planP11Leaf } from "../fixtures/record-extract/p11-independent-leaf-plan.mjs";
import { buildP11VisitManifest } from "../fixtures/record-extract/p11-independent-visit-manifest.mjs";
const root = fileURLToPath(new URL("../../", import.meta.url));
const frozenSource = gunzipSync(
  await readFile(new URL("./fixtures/p11-page-support-frozen-6d6ff3a2.ts.gz", import.meta.url)),
).toString("utf8");
assert.equal(
  createHash("sha256").update(frozenSource).digest("hex"),
  "6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1",
);
const lockedVisitManifest = JSON.parse(
  await readFile(new URL("./fixtures/p11-visit-manifest-6d6ff3a2.json", import.meta.url), "utf8"),
);
for (const [name, hash] of [
  ["p11-independent-leaf-plan.mjs", lockedVisitManifest.leafPlanSHA256],
  ["p11-independent-visit-manifest.mjs", lockedVisitManifest.visitConverterSHA256],
])
  assert.equal(
    createHash("sha256")
      .update(await readFile(new URL("../fixtures/record-extract/" + name, import.meta.url)))
      .digest("hex"),
    hash,
    "reviewed preimplementation calculator remains immutable",
  );
const frozen = createP11FaultHarness({ root, frozenSource });
const current = createP11FaultHarness({ root });
const positive = createP11WitnessHarness({ root }).positive;
let reference, baselinePlan, group, visitManifest;
function leaf(p) {
  return p.privateAlpha && p.clippedOnly && p.leaf?.clippedOnly && !p.leaf.full;
}
const key = (p) => [p.contextId, p.leaf.pass, p.leaf.index].join(":");
function planReference(r) {
  const rowsByLeaf = new Map();
  for (const p of r.audit.readPoints.filter(leaf)) {
    const id = key(p);
    if (!rowsByLeaf.has(id)) rowsByLeaf.set(id, []);
    rowsByLeaf.get(id).push(p);
  }
  const groups = [];
  let deltaVisits = 0,
    removedReadCalls = 0;
  for (const [id, rows] of rowsByLeaf) {
    const { L, C } = rows[0].visitState;
    assert.ok(
      rows.every((p) => p.h === 1 && p.visitState.L === L && p.visitState.C === C),
      "SETUP: original row-only leaf with measured stable L/C",
    );
    const plan = planP11Leaf({ rows, K: 16, L, C });
    deltaVisits += plan.deltaVisits;
    removedReadCalls += plan.removedReadCalls;
    for (const g of plan.groups)
      groups.push({
        ...g,
        contextId: rows[0].contextId,
        pass: rows[0].leaf.pass,
        index: rows[0].leaf.index,
        id,
      });
  }
  assert.ok(
    groups.some((g) => g.h >= 2),
    "SETUP: real frozen native trace has funded grouping",
  );
  return { groups, deltaVisits, removedReadCalls };
}
before(async () => {
  await frozen.start();
  await current.start();
  reference = await frozen.run({ collectVisitTrace: true });
  positive(reference.base);
  assert.equal(
    reference.base.alphaInput.strategy,
    "bounded-replay",
    "SETUP: frozen private strategy",
  );
  assert.equal(reference.base.alphaInput.rows, 16, "SETUP: frozen K is one native chunk");
  baselinePlan = planReference(reference);
  group = baselinePlan.groups.find((g) => g.h >= 2);
  visitManifest = buildP11VisitManifest(reference);
  assert.equal(visitManifest.totalVisits, reference.base.visits + baselinePlan.deltaVisits);
  if (
    lockedVisitManifest.platform === process.platform &&
    lockedVisitManifest.arch === process.arch &&
    lockedVisitManifest.browser === frozen.browserVersion()
  ) {
    assert.equal(
      visitManifest.totalVisits,
      lockedVisitManifest.runtime.totalVisits,
      "locked same-platform V*",
    );
    assert.deepEqual(
      visitManifest.cutoffs.firstPrep,
      lockedVisitManifest.runtime.firstPrep,
      "locked T2 cutoff",
    );
    assert.deepEqual(
      visitManifest.cutoffs.lastTrailing,
      lockedVisitManifest.runtime.lastTrailing,
      "locked T3 cutoff",
    );
    assert.equal(
      createHash("sha256").update(JSON.stringify(visitManifest.events)).digest("hex"),
      lockedVisitManifest.runtime.predictedTraceSHA256,
      "locked transformed callback trace",
    );
  }

  console.log(
    JSON.stringify({
      P11VisitManifest: {
        sourceSHA256: createHash("sha256").update(frozenSource).digest("hex"),
        totalVisits: visitManifest.totalVisits,
        deltaVisits: visitManifest.deltaVisits,
        originalEventCount: reference.audit.visitEvents.length,
        predictedEventCount: visitManifest.events.length,
        predictedTraceSHA256: createHash("sha256")
          .update(JSON.stringify(visitManifest.events))
          .digest("hex"),
        firstPrep: visitManifest.cutoffs.firstPrep,
        lastTrailing: visitManifest.cutoffs.lastTrailing,
        outerPeak: reference.audit.statsBeforeDispose.value.peakBytes,
      },
    }),
  );
  console.log(
    JSON.stringify({
      P11FrozenReference: {
        sourceSHA256: createHash("sha256").update(frozenSource).digest("hex"),
        browser: frozen.browserVersion(),
        platform: process.platform,
        arch: process.arch,
        observedLeafVisitStates: [
          ...new Map(
            reference.audit.readPoints
              .filter(leaf)
              .map((p) => [JSON.stringify(p.visitState), p.visitState]),
          ).values(),
        ],
        originalOuterVisits: reference.base.visits,
        predictedDeltaVisits: baselinePlan.deltaVisits,
        predictedOuterVisits: reference.base.visits + baselinePlan.deltaVisits,
        originalLeafReads: reference.audit.readPoints.filter(leaf).length,
        predictedLeafReads: baselinePlan.groups.length,
        removedReadCalls: baselinePlan.removedReadCalls,
        visitEvents: reference.audit.visitEvents.length,
        visitTraceSHA256: createHash("sha256")
          .update(JSON.stringify(reference.audit.visitEvents))
          .digest("hex"),
        planSHA256: createHash("sha256").update(JSON.stringify(baselinePlan)).digest("hex"),
        selectedGroup: group,
        readBytes: reference.base.alphaPhysical,
        peakBytes: reference.base.alphaStats.peakBytes,
        scope: "frozen-source derived preimplementation prediction; no candidate calibration",
      },
    }),
  );
});
after(async () => {
  await current.close();
  await frozen.close();
});

test("P11 frozen reference uses verified source and same-platform native semantics", async () => {
  assert.equal(frozen.browserVersion(), current.browserVersion());
  const r = await current.run();
  positive(r.base);
  for (const k of ["decoded", "oracle", "alphaRows"])
    assert.deepEqual(r.base[k], reference.base[k], k);
  for (const k of ["alphaPhysical", "alphaDebt"]) assert.equal(r.base[k], reference.base[k], k);
  assert.equal(r.base.alphaStats.peakBytes, reference.base.alphaStats.peakBytes);
  assert.equal(
    reference.audit.visitEvents.reduce((n, e) => n + e.amount, 0),
    reference.base.visits,
    "actual external visits conserved",
  );
  assert.ok(reference.audit.visitEvents.some((e) => e.alpha && e.L === 1 && e.C > 0));
  assert.throws(
    () => createP11FaultHarness({ root, frozenSource: frozenSource + "\n" }),
    /SHA256 mismatch/,
  );
  await assert.rejects(current.run({ atByte: -1 }), /atByte/);
  await assert.rejects(current.run({ atByte: 0, target: {} }), /mutually exclusive/);
});

test("P11 exact native grouping and visit delta follow independent frozen-source plan", async () => {
  const r = await current.run();
  positive(r.base);
  const actual = r.audit.readPoints
    .filter(leaf)
    .map((p) => ({ id: key(p), x: p.x, y: p.y, w: p.w, h: p.h }));
  const expected = baselinePlan.groups.map(({ id, x, y, w, h }) => ({ id, x, y, w, h }));
  assert.equal(
    actual.length,
    expected.length,
    "P11_EXACT_FROZEN_PLAN_RED: actual grouped read count",
  );
  assert.deepEqual(actual, expected);
  assert.equal(
    r.base.visits,
    reference.base.visits + baselinePlan.deltaVisits,
    "independent V* from original trace and reviewed table",
  );
  const nonLeaf = r.audit.readPoints
    .filter((p) => !leaf(p))
    .map((p) => [p.contextId, p.x, p.y, p.w, p.h]);
  assert.deepEqual(
    nonLeaf,
    reference.audit.readPoints
      .filter((p) => !leaf(p))
      .map((p) => [p.contextId, p.x, p.y, p.w, p.h]),
  );
  assert.equal(r.base.alphaPhysical, reference.base.alphaPhysical);
  assert.equal(r.base.alphaStats.peakBytes, reference.base.alphaStats.peakBytes);
});

for (const position of ["start", "interior"])
  for (const fault of ["throw", "resource-error", "source-dispose"]) {
    test(`P11 same-platform frozen/current byte-offset ${position} ${fault} refusal`, async () => {
      const atByte = group.byteStart + (position === "interior" ? 4 * group.w : 0);
      for (const h of [frozen, current]) {
        const r = await h.run({ fault, atByte }),
          { base, audit } = r;
        assert.equal(audit.triggerCount, 1, "SETUP: exact planned byte is really reached");
        assert.ok(
          audit.faultPoint.alphaByteStart <= atByte && atByte < audit.faultPoint.alphaByteEnd,
        );
        assert.equal(audit.faultPoint.leaf.full, 0);
        assert.equal(base.accepted, false);
        assert.equal(base.decoded, undefined);
        assert.equal(
          base.error,
          fault === "resource-error" ? "PDF_RASTER_LIMIT" : "PDF_PIXEL_INK_NOT_VERIFIED",
        );
        assert.equal(base.physical, base.stopPhysical);
        assert.equal(base.boxes.length, base.stopReads);
        assert.equal(base.released, true);
        assert.equal(audit.statsAfterDispose.status, "observed");
        assert.equal(audit.statsAfterDispose.value.retainedBytes, 0);
        assert.equal(
          audit.statsBeforeDispose.value.readBytes,
          audit.statsAfterDispose.value.readBytes,
        );
        assert.equal(audit.retry.accepted, false);
        assert.equal(audit.retry.additionalNativeCount, 0);
        const events = audit.nativeEvents.slice(audit.faultPoint.nativeEventCount);
        assert.ok(events.length > 0, "observed cleanup");
        assert.deepEqual(
          events.filter((e) => !e.cleanup0Dimension),
          [],
        );
        if (fault === "resource-error") assert.equal(audit.resourceErrorSame, true);
        positive((await h.run()).base);
      }
    });
  }

function assertObservedRefusal(r, expectedCode) {
  const { base, audit } = r;
  assert.equal(base.accepted, false);
  assert.equal(base.error, expectedCode);
  assert.equal(base.decoded, undefined);
  assert.equal(base.released, true);
  assert.equal(audit.statsAfterDispose.status, "observed");
  assert.equal(audit.statsAfterDispose.value.retainedBytes, 0);
  assert.equal(audit.statsBeforeDispose.value.readBytes, audit.statsAfterDispose.value.readBytes);
  assert.equal(audit.retry.accepted, false);
  assert.equal(audit.retry.additionalNativeCount, 0);
  if (audit.faultPoint) {
    assert.equal(audit.triggerCount, 1);
    assert.equal(base.physical, base.stopPhysical);
    assert.equal(base.boxes.length, base.stopReads);
    const later = audit.nativeEvents.slice(audit.faultPoint.nativeEventCount);
    assert.deepEqual(
      later.filter((e) => !e.cleanup0Dimension),
      [],
      "no later native creation/resize/read/paint",
    );
  }
}

test("P11 last predicted group source descriptor tamper is detected before later native work", async () => {
  const lastGroups = baselinePlan.groups.filter((g, i, a) => g.id !== a[i + 1]?.id);
  const tail = lastGroups.find((g) => g.h >= 2);
  assert.ok(tail, "SETUP: final grouped leaf read exists in independent plan");
  for (const h of [frozen, current]) {
    const r = await h.run({ tamperAfterByte: tail.byteStart });
    assert.equal(r.audit.faultPoint?.kind, "descriptor-tamper");
    assert.equal(r.audit.faultPoint.descriptorTarget, "capture-state-context-save");
    assert.ok(r.audit.faultPoint.visitCallbackCount > r.audit.faultPoint.armedVisitCallbackCount);
    const readEvent = r.audit.nativeEvents[r.audit.faultPoint.nativeReadEventOrdinal];
    assert.equal(readEvent.method, "getImageData");
    assert.equal(readEvent.returned, true);
    assertObservedRefusal(r, "PDF_PIXEL_INK_NOT_VERIFIED");
    positive((await h.run()).base);
  }
});

test("P11 shared alpha read budget exact R succeeds and R-1 rejects without refunded debt", async () => {
  const R = reference.base.alphaPhysical;
  for (const h of [frozen, current]) {
    const ok = await h.run({ alphaReadCap: R });
    positive(ok.base);
    assert.equal(ok.base.alphaDebt, R);
    const r = await h.run({ alphaReadCap: R - 1 });
    assertObservedRefusal(r, "PDF_RASTER_LIMIT");
    assert.equal(r.audit.faultPoint.kind, "alpha-read-cap");
    assert.equal(r.audit.faultPoint.requestedTotal, R);
    assert.equal(r.audit.faultPoint.acceptedDebt + r.audit.faultPoint.callbackReadBytes, R);
    assert.equal(r.base.alphaDebt, r.audit.faultPoint.acceptedDebt);
    assert.equal(r.audit.resourceErrorSame, true);
  }
});

test("P11 outer peak exact P succeeds and P-1 rejects using the actual resource limit", async () => {
  const P = reference.audit.statsBeforeDispose.value.peakBytes;
  assert.ok(Number.isSafeInteger(P) && P > 0);
  for (const h of [frozen, current]) {
    const ok = await h.run({ outerPeakCap: P });
    positive(ok.base);
    assert.equal(ok.audit.statsBeforeDispose.value.peakBytes, P);
    const r = await h.run({ outerPeakCap: P - 1 });
    assertObservedRefusal(r, "PDF_RASTER_LIMIT");
    assert.equal(r.audit.triggerCount, 0, "native product limit, not callback injection");
    assert.equal(
      r.audit.resourceErrorSame,
      false,
      "do not claim identity of a different internal Error",
    );
  }
});

test("P11 complete independent visit manifest preserves frozen pixel callbacks and exact cutoff addresses", () => {
  assert.equal(visitManifest.deltaVisits, baselinePlan.deltaVisits);
  assert.equal(visitManifest.totalVisits, reference.base.visits + baselinePlan.deltaVisits);
  assert.ok(visitManifest.cutoffs.firstPrep && visitManifest.cutoffs.lastTrailing);
  for (const [name, cut] of Object.entries(visitManifest.cutoffs)) {
    assert.equal(visitManifest.events[cut.ordinal].tag, name === "firstPrep" ? "T2" : "T3");
    assert.equal(cut.acceptedBefore + cut.amount, cut.requestedTotal);
    assert.equal(cut.amount, cut.count + cut.L);
  }
});

test("P11 reviewed exact visit V* succeeds and V*-1 preserves initial resource refusal", async () => {
  const V = visitManifest.totalVisits;
  const ok = await current.run({ totalVisitCap: V });
  assert.equal(ok.base.accepted, true, "P11_VISIT_EXACT_RED: reviewed independent V* must finish");
  positive(ok.base);
  assert.equal(ok.base.visits, V);
  const short = await current.run({ totalVisitCap: V - 1 });
  assertObservedRefusal(short, "PDF_RASTER_LIMIT");
  assert.equal(short.audit.faultPoint.requestedTotal, V);
  assert.equal(short.audit.resourceErrorSame, true);
});

for (const [name, tag] of [
  ["firstPrep", "T2"],
  ["lastTrailing", "T3"],
])
  test(`P11 independent ${tag} visit cutoff stops before the next native operation`, async () => {
    const cut = visitManifest.cutoffs[name];
    assert.ok(cut);
    const r = await current.run({ totalVisitCap: cut.acceptedBefore });
    assertObservedRefusal(r, "PDF_RASTER_LIMIT");
    const point = r.audit.faultPoint;
    assert.equal(point.kind, "total-visit-cap");
    assert.equal(
      point.visitCallbackCount,
      cut.ordinal + 1,
      `P11_${tag}_CUTOFF_RED: exact callback ordinal`,
    );
    assert.equal(point.count, cut.count, `P11_${tag}_CUTOFF_RED: exact stage charge`);
    assert.equal(point.L, cut.L);
    assert.equal(point.C, cut.C);
    assert.equal(point.requestedTotal, cut.requestedTotal);
    assert.equal(point.acceptedVisits, cut.acceptedBefore);
    assert.equal(point.leaf.index, cut.leaf.index);
    assert.equal(r.audit.resourceErrorSame, true);
  });
