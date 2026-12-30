// Chief-owned public native pretests. Expected traces come only from frozen source.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createP1CurrentCandidateHarness } from "../fixtures/record-extract/p1-current-candidate-harness.mjs";
import { loadP1AddressedReference } from "../fixtures/record-extract/p1-addressed-fault-harness.mjs";
import { buildP1VisitManifest } from "../fixtures/record-extract/p1-independent-visit-manifest.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const sha = (value) => createHash("sha256").update(value).digest("hex");
const currentSourceHash = sha(
  readFileSync(new URL("../../lib/trace/record-extract/page-support.ts", import.meta.url)),
);
const ids = [
  "sparse-both-e0",
  "sparse-visits-e0",
  "sparse-off-e0",
  "mixed-both-rb4",
  "tall-both-rb16",
];
const data = new Map(
  ids.map((caseId) => {
    const { reference } = loadP1AddressedReference({ root, caseId });
    return [caseId, { reference, manifest: buildP1VisitManifest(reference) }];
  }),
);
const harness = createP1CurrentCandidateHarness({ root });
before(async () => {
  await harness.start();
});
after(async () => {
  await harness.close();
});
const boxes = (read) => read.chunks.map((chunk) => chunk.box);
const pixels = (audit) =>
  audit.pixels.map(({ pass, index, pixel, alpha }) => ({ pass, index, pixel, alpha }));
const compact = (value) => sha(JSON.stringify(value));
const equalTrace = (actual, expected, label) =>
  assert.equal(compact(actual), compact(expected), label);

for (const caseId of ids)
  test(`general P1 current candidate ${caseId}: exact independent manifest and native geometry`, async () => {
    const { reference, manifest } = data.get(caseId);
    const r = await harness.run({ caseId, target: null, recovery: false });
    assert.equal(r.accepted, true, r.error);
    assert.equal(r.auditStatus.auditError, null);
    assert.equal(r.provenance.actualSourceHash, currentSourceHash);
    assert.deepEqual(r.values, reference.values, "frozen four-channel output");
    assert.deepEqual(r.values, r.expected, "independent native rendering oracle");
    for (const key of ["readBytes", "peakBytes", "retainedBytes", "drawCalls"])
      assert.equal(r.stats[key], reference.stats[key], key);
    equalTrace(pixels(r.audit), pixels(reference.audit), "exact pixel callback values/order");
    equalTrace(
      r.audit.reads.filter((x) => x.leafId === null).flatMap(boxes),
      reference.audit.reads.filter((x) => x.leafId === null).flatMap(boxes),
      "parent row masks unchanged",
    );
    for (const leaf of manifest.leafPlans) {
      const actual = r.audit.leaves[leaf.leafId];
      assert.equal(actual.pass, leaf.pass);
      assert.equal(actual.index, leaf.index);
      const actualBoxes = actual.readIds.flatMap((id) => boxes(r.audit.reads[id]));
      const expectedBoxes = leaf.groups.map(({ x, y, w, h }) => ({ x, y, w, h }));
      assert.deepEqual(actualBoxes, expectedBoxes, `P1_CURRENT_GEOMETRY_RED leaf ${leaf.leafId}`);
      for (let g = 0; g < leaf.groups.length; g++) {
        const planned = leaf.groups[g];
        const actualRead = r.audit.reads[actual.readIds[g]];
        const originalRead = reference.audit.reads[leaf.readIds[planned.rowIndex]];
        assert.equal(
          actualRead.admission.resident,
          originalRead.admission.resident + (planned.rowCount >= 2 ? 64 : 0),
          "64B reserved before grouped read; previous envelope released",
        );
        assert.equal(
          actualRead.admission.peak,
          originalRead.admission.peak,
          "historical peak unchanged at every group",
        );
      }
    }
    equalTrace(r.charges, manifest.charges, "P1_CURRENT_MANIFEST_RED exact full callback stream");
    assert.equal(r.visits, manifest.totals.visits);
    assert.equal(r.debt, manifest.totals.readBytes);
    assert.equal(r.reads.length, manifest.totals.nativeReads);
    assert.equal(r.postCleanup.allReleased, true);
    if (caseId === "tall-both-rb16") {
      // Independent frozen admissions: reject cap32, q20/pass0, zero64 and q12/pass1 mutations.
      for (const [leafId, wantedHeight] of [
        [0, 16],
        [68, 16],
        [69, 9],
        [163, 13],
      ]) {
        const first = r.audit.reads[r.audit.leaves[leafId].readIds[0]];
        assert.equal(first.chunks[0].box.h, wantedHeight, `fixed envelope witness leaf ${leafId}`);
      }
    }
  });

const faultCase = "sparse-both-e0";
const { manifest } = data.get(faultCase);
for (const pass of [0, 1])
  for (const stage of ["T0", "T1", "T2", "READ_BYTES", "T3"]) {
    const ordinal = manifest.origins.findIndex(
      (x) => x.kind === "synthetic" && x.pass === pass && x.stage === stage,
    );
    assert.ok(ordinal >= 0, `fixed source-derived address ${pass}/${stage}`);
    for (const action of stage === "READ_BYTES" ? ["limit", "ordinary"] : ["limit"]) {
      test(`general P1 current candidate fault pass${pass}/${stage}/${action}: prefix, first error, cleanup, fresh capture`, async () => {
        const charge = manifest.charges[ordinal];
        const target = { ordinal, type: charge.type, n: charge.n, action };
        const r = await harness.run({
          caseId: faultCase,
          expectedCharges: manifest.charges,
          target,
          recovery: true,
        });
        assert.equal(r.accepted, false);
        assert.equal(
          r.error,
          action === "limit" ? "PDF_RASTER_LIMIT" : "PDF_PIXEL_INK_NOT_VERIFIED",
        );
        assert.equal(r.fault.hit, 1);
        assert.equal(r.fault.setupError, null);
        assert.equal(r.fault.errorIdentity, action === "limit");
        equalTrace(
          r.fault.attemptedPrefix,
          manifest.charges.slice(0, ordinal + 1),
          "fixed future address exact prefix",
        );
        const budget = manifest.budgets[ordinal];
        assert.deepEqual(r.fault.committedBefore, {
          visits: budget.beforeVisits,
          readBytes: budget.beforeReadBytes,
        });
        assert.deepEqual(r.fault.committedAfter, r.fault.committedBefore);
        assert.deepEqual(r.fault.callbacksAfterFault, []);
        assert.deepEqual(r.fault.nativeAfterFault, []);
        assert.equal(r.preHarnessCleanup.resultUndefined, true);
        assert.equal(r.preHarnessCleanup.valuesUndefined, true);
        assert.ok(r.preHarnessCleanup.surfaces.length > 0);
        assert.equal(r.preHarnessCleanup.allReleased, true);
        assert.equal(r.postCleanup.allReleased, true);
        assert.equal(r.recovery.samePage, true);
        assert.equal(r.recovery.sameLease, false);
        assert.equal(r.recovery.accepted, true, r.recovery.error);
        assert.equal(r.recovery.parity.equal, true);
      });
    }
  }

for (const caseId of ["sparse-both-e0", "mixed-both-rb4", "tall-both-rb16"])
  test(`general P1 current candidate ${caseId}: original peak exact accepts and one byte short refuses`, async () => {
    const { reference } = data.get(caseId);
    const exact = await harness.run({
      caseId,
      limits: { peakBytes: reference.stats.peakBytes },
      target: null,
      recovery: false,
    });
    assert.equal(exact.accepted, true, exact.error);
    assert.deepEqual(exact.values, reference.values);
    for (const key of ["readBytes", "peakBytes", "retainedBytes", "drawCalls"])
      assert.equal(exact.stats[key], reference.stats[key], key);
    assert.equal(exact.postCleanup.allReleased, true);
    const short = await harness.run({
      caseId,
      limits: { peakBytes: reference.stats.peakBytes - 1 },
      target: null,
      recovery: false,
    });
    assert.equal(short.accepted, false);
    assert.equal(short.error, "PDF_RASTER_LIMIT");
    assert.equal(short.values, undefined);
    assert.equal(short.preHarnessCleanup.resultUndefined, true);
    assert.equal(short.preHarnessCleanup.allReleased, true);
    assert.equal(short.postCleanup.allReleased, true);
    // This proves the existing whole-observer boundary, not a grouped reserve failure.
  });
