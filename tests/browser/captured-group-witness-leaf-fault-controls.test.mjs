// Public synthetic native M only. The target is frozen before product grouping.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createP11WitnessHarness } from "../fixtures/record-extract/p11-witness-browser-harness.mjs";
import { createP11FaultHarness } from "../fixtures/record-extract/p11-witness-fault-browser-harness.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const v1 = createP11WitnessHarness({ root });
const v2 = createP11FaultHarness({ root });
const frozen = JSON.parse(
  gunzipSync(
    await readFile(
      new URL("./fixtures/p11-witness-native-baseline-6d6ff3a2.json.gz", import.meta.url),
    ),
  ),
);
assert.equal(frozen.kind, "P11-public-preimplementation-native-baseline");
assert.equal(frozen.sourceHash, "6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1");
const target = Object.freeze({ ...frozen.target });
const frozenIndex = frozen.result.boxes.findIndex(
  (p) =>
    p.leaf?.clippedOnly &&
    !p.leaf.full &&
    ["contextId", "x", "y", "w"].every((k) => p[k] === target[k]) &&
    ["pass", "index"].every((k) => p.leaf[k] === target[k]),
);
assert.ok(frozenIndex >= 0, "fixed target belongs to the frozen native observation");
const a = frozen.result.boxes[frozenIndex],
  b = frozen.result.boxes[frozenIndex + 1];
assert.ok(
  a.h === 1 &&
    b.h === 1 &&
    a.contextId === b.contextId &&
    a.leaf.pass === b.leaf.pass &&
    a.leaf.index === b.leaf.index &&
    a.x === b.x &&
    a.w === b.w &&
    b.y === a.y + 1 &&
    a.admission.resident + 12 * a.w * 2 + 64 <= Math.min(a.admission.peak, a.admission.limit),
  "preimplementation adjacent row and headroom premise; no candidate-derived target",
);
let reference;
before(async () => {
  await v1.start();
  await v2.start();
});
after(async () => {
  await v2.close();
  await v1.close();
});

function positive(result) {
  v1.positive(result.base);
  assert.equal(result.audit.triggerCount, 0);
  assert.deepEqual(result.base, reference, "new-page result recovers without fault state");
  assert.equal(result.audit.statsBeforeDispose.status, "observed");
  assert.equal(result.audit.statsAfterDispose.status, "observed");
  assert.equal(result.audit.statsAfterDispose.value.retainedBytes, 0);
}

test("P11 leaf fault adapter is neutral against the original native harness", async () => {
  reference = await v1.run();
  v1.positive(reference);
  const result = await v2.run();
  positive(result);
  assert.equal(v1.browserVersion(), v2.browserVersion());
  const targetPoints = result.audit.readPoints.filter(
    (p) =>
      p.privateAlpha &&
      p.clippedOnly &&
      p.leaf?.clippedOnly &&
      !p.leaf.full &&
      ["contextId", "x", "y", "w"].every((k) => p[k] === target[k]) &&
      ["pass", "index"].every((k) => p.leaf[k] === target[k]),
  );
  assert.equal(targetPoints.length, 1, "SETUP: fixed preimplementation first-row leaf exists");
  assert.ok(targetPoints[0].nativeEventCount > 0);
  assert.equal(result.audit.sourceUnchanged, "unknown", "no fabricated source RGBA audit");
});

for (const fault of ["throw", "source-dispose", "resource-error"]) {
  test(`P11 actual private leaf ${fault} stops native work, rejects retry and recovers`, async () => {
    assert.ok(reference, "SETUP: original native control must pass first");
    positive(await v2.run());
    const result = await v2.run({ fault, target });
    const { base, audit } = result;
    assert.equal(audit.triggerCount, 1, "SETUP: intended real leaf callback reached exactly once");
    assert.equal(audit.faultPoint.leaf.full, 0);
    assert.equal(audit.faultPoint.leaf.clippedOnly, 1);
    for (const k of ["contextId", "x", "y", "w"]) assert.equal(audit.faultPoint[k], target[k]);
    for (const k of ["pass", "index"]) assert.equal(audit.faultPoint.leaf[k], target[k]);
    assert.equal(base.accepted, false);
    assert.equal(
      base.error,
      fault === "resource-error" ? "PDF_RASTER_LIMIT" : "PDF_PIXEL_INK_NOT_VERIFIED",
    );
    assert.equal(base.decoded, undefined, "no witness receipt issued on failure");
    assert.equal(base.boxes.length, base.stopReads, "no read after callback refusal");
    assert.equal(base.physical, base.stopPhysical, "no physical read after refusal");
    assert.equal(base.released, true);
    assert.equal(audit.statsBeforeDispose.status, "observed");
    assert.equal(audit.statsAfterDispose.status, "observed");
    assert.equal(audit.statsAfterDispose.value.retainedBytes, 0);
    assert.equal(
      audit.statsAfterDispose.value.readBytes,
      audit.statsBeforeDispose.value.readBytes,
      "cleanup does not refund charged reads",
    );
    assert.deepEqual(audit.retry, {
      attempted: true,
      accepted: false,
      // A failed observation is closed; another finish is a lifecycle refusal.
      error: "PDF_CAPTURED_GROUP_WITNESS_NOT_VERIFIED",
      additionalNativeCount: 0,
      additionalProductionNativeCount: 0,
    });
    const afterFault = audit.nativeEvents.slice(audit.faultPoint.nativeEventCount);
    assert.ok(afterFault.length > 0, "observe cleanup rather than assume it");
    assert.deepEqual(
      afterFault.filter((e) => !e.cleanup0Dimension),
      [],
      "no canvas creation, positive resize, paint or read after refusal",
    );
    assert.ok(afterFault.every((e) => e.returned === true));
    if (fault === "resource-error") assert.equal(audit.resourceErrorSame, true);
    positive(await v2.run());
  });
}
