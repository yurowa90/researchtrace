// Public synthetic native paints only. Control changes only the private alpha
// strategy to adaptive; production graph is observation-only. No frontier opt-in.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createP11WitnessHarness } from "../fixtures/record-extract/p11-witness-browser-harness.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const h = createP11WitnessHarness({ root });
before(h.start);
after(h.close);
function run(...args) {
  return h.run(...args);
}
function positive(...args) {
  return h.positive(...args);
}

test("P11 witness grouping preserves authenticated oracle and reduces eligible leaf reads", async () => {
  const baseline = await run(false, "", "independent"),
    control = await run(true),
    r = await run();
  for (const v of [baseline, control, r]) positive(v);
  assert.deepEqual(r.decoded, baseline.decoded);
  assert.deepEqual(r.decoded, control.decoded);
  assert.deepEqual(r.registry, [[true, "clipped-nonzero", true, true, true]]);
  assert.equal(r.alphaInput.count, 162);
  assert.equal(r.alphaRows.length, 162);
  for (const row of r.alphaRows)
    assert.deepEqual(row.clipped, r.oracle[Math.floor(row.id / 2) % 3].clipped);
  assert.equal(r.alphaStats.readBytes, r.alphaPhysical);
  assert.equal(r.alphaDebt, r.alphaPhysical);
  assert.equal(r.revoked, true);
  const leaf = r.boxes.filter((b) => b.leaf?.clippedOnly && !b.leaf.full && b.w < 128);
  let eligiblePairs = 0;
  for (let i = 0; i + 1 < leaf.length; i++) {
    const a = leaf[i],
      b = leaf[i + 1],
      v = a.admission;
    if (
      a.contextId === b.contextId &&
      a.h === 1 &&
      b.h === 1 &&
      a.x === b.x &&
      a.w === b.w &&
      b.y === a.y + 1 &&
      v &&
      v.resident + 12 * a.w * 2 + 64 <= Math.min(v.peak, v.limit)
    )
      eligiblePairs++;
  }
  console.log(
    JSON.stringify({
      P11Witness: {
        accepted: r.accepted,
        alphaReads: r.boxes.length,
        bytes: r.alphaPhysical,
        peak: r.alphaStats.peakBytes,
        eligiblePairs,
      },
    }),
  );
  const grouped = leaf.filter((b) => b.h > 1);
  // Frozen original source 6d6ff3a2: 399 physically adjacent leaf pairs satisfy
  // the output+read+temporary high-water envelope. Do not derive this premise
  // from post-grouping rows, which no longer have height one.
  if (grouped.length === 0)
    assert.equal(eligiblePairs, 399, "SETUP: frozen ungrouped admission premise");
  assert.equal(r.alphaPhysical, 89248, "same physical read bytes");
  assert.equal(r.alphaStats.peakBytes, 89504, "same peak high-water");
  if (grouped.length) {
    assert.ok(r.boxes.length < 4240, "actual native read reduction");
    assert.ok(
      grouped.every((b) => b.h <= 16),
      "existing maximum grouped rows",
    );
  }
  assert.ok(
    leaf.some((b) => b.h > 1),
    "P11_WITNESS_LEAF_GROUPING_RED",
  );
});
