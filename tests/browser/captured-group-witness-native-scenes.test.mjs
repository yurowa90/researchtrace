// Genuine strokeText inputs through both frozen and current witness pipelines.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { before, after, test } from "node:test";
import { createP11FaultHarness } from "../fixtures/record-extract/p11-witness-fault-browser-harness.mjs";
import { createP11WitnessHarness } from "../fixtures/record-extract/p11-witness-browser-harness.mjs";
import { planP11Leaf } from "../fixtures/record-extract/p11-independent-leaf-plan.mjs";
const root = fileURLToPath(new URL("../../", import.meta.url));
const frozenSource = gunzipSync(
  await readFile(new URL("./fixtures/p11-page-support-frozen-6d6ff3a2.ts.gz", import.meta.url)),
).toString("utf8");
const frozen = createP11FaultHarness({ root, frozenSource }),
  current = createP11FaultHarness({ root });
const positive = createP11WitnessHarness({ root }).positive;
before(async () => {
  await frozen.start();
  await current.start();
});
after(async () => {
  await current.close();
  await frozen.close();
});
const expected = {
  tall18: Array.from({ length: 18 }, (_, i) => ({ x: 80, y: 64 + i, w: 1, h: 1 })),
  gap: [
    { x: 80, y: 64, w: 1, h: 1 },
    { x: 80, y: 66, w: 1, h: 1 },
  ],
  widthStep: [
    { x: 80, y: 64, w: 1, h: 1 },
    { x: 80, y: 65, w: 2, h: 1 },
  ],
  intervening: [
    { x: 80, y: 64, w: 1, h: 1 },
    { x: 90, y: 64, w: 1, h: 1 },
    { x: 80, y: 65, w: 1, h: 1 },
    { x: 90, y: 65, w: 1, h: 1 },
  ],
};
const isLeaf = (p) => p.privateAlpha && p.clippedOnly && p.leaf?.clippedOnly && !p.leaf.full;
const id = (p) => [p.contextId, p.leaf.pass, p.leaf.index].join(":");
const box = ({ x, y, w, h }) => ({ x, y, w, h });
for (const scene of Object.keys(expected))
  test(`P11 real witness ${scene} obeys exact independently funded mask groups`, async () => {
    const original = await frozen.run({ scene, tokenCount: 129 });
    positive(original.base);
    assert.equal(original.base.alphaInput.strategy, "bounded-replay");
    assert.equal(original.base.alphaInput.count, 129);
    const pixels = expected[scene].flatMap((r) =>
      Array.from({ length: r.w }, (_, i) => r.y * 512 + r.x + i),
    );
    for (const q of original.base.oracle)
      assert.deepEqual(
        q.clipped,
        pixels,
        "independent clipped native stroke exactly matches fixed geometry",
      );
    for (const q of original.base.alphaRows)
      assert.deepEqual(q.clipped, pixels, "private receipt matches independent native oracle");
    const leafRows = new Map();
    for (const p of original.audit.readPoints.filter(isLeaf)) {
      if (!leafRows.has(id(p))) leafRows.set(id(p), []);
      leafRows.get(id(p)).push(p);
    }
    assert.equal(
      leafRows.size,
      129,
      "SETUP: all actual captured texts reach a bounded nonfull leaf",
    );
    const planned = [];
    for (const [key, rows] of leafRows) {
      assert.deepEqual(rows.map(box), expected[scene], "SETUP: real frozen parent canonical mask");
      const { L, C } = rows[0].visitState;
      assert.ok(rows.every((r) => r.visitState.L === L && r.visitState.C === C));
      const plan = planP11Leaf({ rows, K: 16, L, C });
      if (scene === "tall18")
        assert.deepEqual(
          plan.groups.map((g) => g.h),
          [16, 2],
          "SETUP: old native high-water really funds16+2 at each leaf",
        );
      else
        assert.deepEqual(
          plan.groups.map(box),
          expected[scene],
          "no contiguous-array legal merge exists",
        );
      planned.push(...plan.groups.map((g) => ({ id: key, ...box(g) })));
    }
    const actual = await current.run({ scene, tokenCount: 129 });
    positive(actual.base);
    assert.deepEqual(actual.base.decoded, original.base.decoded);
    assert.deepEqual(actual.base.alphaRows, original.base.alphaRows);
    assert.equal(actual.base.alphaPhysical, original.base.alphaPhysical);
    assert.equal(actual.base.alphaStats.peakBytes, original.base.alphaStats.peakBytes);
    const observed = actual.audit.readPoints.filter(isLeaf).map((p) => ({ id: id(p), ...box(p) }));
    console.log(
      JSON.stringify({
        P11NativeScene: {
          scene,
          captures: 129,
          originalLeafReads: original.audit.readPoints.filter(isLeaf).length,
          predictedLeafReads: planned.length,
          actualLeafReads: observed.length,
          readBytes: original.base.alphaPhysical,
          peakBytes: original.base.alphaStats.peakBytes,
        },
      }),
    );
    assert.equal(observed.length, planned.length, `P11_${scene}_WITNESS_GROUPING_RED`);
    assert.deepEqual(observed, planned);
  });
