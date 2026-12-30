// Chief-owned native assertions. Run outside the macOS sandbox only.
// These are original-reference fault premises, not future P1 candidate gates.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  createP1AddressedFaultHarness,
  loadP1AddressedReference,
} from "../fixtures/record-extract/p1-addressed-fault-harness.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const caseId = "sparse-both-e0";
const { reference } = loadP1AddressedReference({ root, caseId });
const harness = createP1AddressedFaultHarness({ root });
const expectedCharges = reference.charges;
const firstLeaf = reference.audit.leaves[0];
const firstRead = reference.audit.reads[firstLeaf.readIds[0]];
assert.equal(firstRead.start, firstLeaf.start);
const addresses = { visit: firstRead.start, read: firstRead.start + 4 };
assert.equal(expectedCharges[addresses.visit].type, "visit");
assert.equal(expectedCharges[addresses.read].type, "read");
assert.ok(firstRead.chunks[0].nativeReturn > addresses.read);
const budgetsBefore = (ordinal) =>
  expectedCharges.slice(0, ordinal).reduce(
    (sum, charge) => {
      sum[charge.type === "visit" ? "visits" : "readBytes"] += charge.n;
      return sum;
    },
    { visits: 0, readBytes: 0 },
  );

before(async () => {
  await harness.start();
});
after(async () => {
  await harness.close();
});

test("P1 addressed frozen reference: no-fault output, accounting and native audit parity", async () => {
  const result = await harness.run({ caseId, expectedCharges, target: null, recovery: false });
  assert.equal(result.accepted, true, result.error);
  for (const key of ["values", "stats", "charges", "debt", "visits"])
    assert.deepEqual(result[key], reference[key], key);
  assert.deepEqual(
    result.audit.native,
    reference.audit.native,
    "unchanged successful native sequence",
  );
  assert.equal(result.auditStatus.auditError, null);
  assert.deepEqual(
    result.values,
    result.expected,
    "independently rendered native four-channel oracle",
  );
  assert.equal(result.fault.hit, 0);
  assert.equal(result.fault.setupError, null);
  assert.equal(result.postCleanup.allReleased, true);
});

for (const type of ["visit", "read"])
  for (const action of ["ordinary", "limit"])
    test(`P1 addressed frozen ${type}/${action}: exact prefix, cleanup and same-page fresh capture recovery`, async () => {
      const ordinal = addresses[type];
      const target = { ordinal, type, n: expectedCharges[ordinal].n, action };
      const result = await harness.run({ caseId, expectedCharges, target, recovery: true });
      assert.equal(result.accepted, false);
      assert.equal(result.auditStatus.auditError, null);
      assert.equal(
        result.error,
        action === "limit" ? "PDF_RASTER_LIMIT" : "PDF_PIXEL_INK_NOT_VERIFIED",
      );
      assert.equal(result.fault.addressNamespace, "frozen-original-charge");
      assert.equal(result.fault.hit, 1);
      assert.equal(result.fault.setupError, null);
      assert.equal(result.fault.ordinal, ordinal);
      assert.equal(result.fault.type, type);
      assert.equal(result.fault.action, action);
      assert.deepEqual(result.fault.attemptedPrefix, expectedCharges.slice(0, ordinal + 1));
      assert.deepEqual(result.fault.committedBefore, budgetsBefore(ordinal));
      assert.deepEqual(
        result.fault.committedAfter,
        budgetsBefore(ordinal),
        "failed callback is not committed",
      );
      assert.equal(result.fault.errorIdentity, action === "limit");
      assert.deepEqual(result.fault.callbacksAfterFault, []);
      // Observed production paint/read methods; excludes width/height cleanup setters.
      assert.deepEqual(result.fault.nativeAfterFault, []);
      assert.deepEqual(
        result.audit.native,
        reference.audit.native.filter((event) => event.chargeOffset <= ordinal),
      );
      assert.equal(result.preHarnessCleanup.resultUndefined, true);
      assert.equal(result.preHarnessCleanup.valuesUndefined, true);
      assert.ok(result.preHarnessCleanup.surfaces.length > 0);
      assert.equal(
        result.preHarnessCleanup.allReleased,
        true,
        "product cleanup before harness dispose",
      );
      assert.equal(result.postCleanup.allReleased, true);
      assert.equal(result.recovery.requested, true);
      assert.equal(result.recovery.attempted, true);
      assert.equal(result.recovery.samePage, true);
      assert.equal(result.recovery.sameLease, false);
      assert.equal(result.recovery.accepted, true, result.recovery.error);
      assert.equal(result.recovery.parity.checked, true);
      assert.equal(result.recovery.parity.equal, true);
      assert.deepEqual(result.recovery.parity.fields, {
        accepted: true,
        values: true,
        stats: true,
        visits: true,
        debt: true,
        charges: true,
        audit: true,
        auditStatus: true,
        reads: true,
      });
    });

test("P1 addressed frozen target mismatch rejects setup without target retargeting", async () => {
  const ordinal = addresses.read;
  await assert.rejects(
    harness.run({
      caseId,
      expectedCharges,
      target: { ordinal, type: "read", n: expectedCharges[ordinal].n + 1, action: "limit" },
    }),
    /P1_ADDRESSED_SETUP/,
  );
});
