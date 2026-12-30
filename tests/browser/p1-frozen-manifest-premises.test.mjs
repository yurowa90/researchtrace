// Native pretests, to be run ONLY by the authorized local coordinator outside
// the sandbox. Author-side syntax/static preparation is not a native PASS.
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import {
  createP1FrozenHarness,
  P1_REFERENCE_PINS,
} from "../fixtures/record-extract/p1-frozen-browser-harness.mjs";
import { planP1Leaf } from "../fixtures/record-extract/p1-independent-leaf-plan.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const harness = createP1FrozenHarness({ root });
before(async () => {
  await harness.start();
});
after(async () => {
  await harness.close();
});

function outcome(result) {
  return {
    accepted: result.accepted,
    error: result.error,
    values: result.values,
    stats: result.stats,
    charges: result.charges,
    debt: result.debt,
    visits: result.visits,
    expected: result.expected,
    aa: result.aa,
    clippedDifferent: result.clippedDifferent,
    revoked: result.revoked,
  };
}
function auditComplete(result) {
  harness.positive(result);
  assert.equal(result.metadata.sourceHooks, true);
  const { audit, charges } = result;
  assert.equal(result.metadata.sourceHash, P1_REFERENCE_PINS.source);
  assert.equal(result.metadata.compressedSourceHash, P1_REFERENCE_PINS.gzip);
  assert.equal(result.metadata.browser, P1_REFERENCE_PINS.browser);
  assert.match(result.metadata.sceneHash, /^[a-f0-9]{64}$/);
  assert.equal(audit.visits.length, charges.filter((c) => c.type === "visit").length);
  audit.events.forEach((event, ordinal) => {
    assert.equal(event.ordinal, ordinal); // Distinguishes off events when every chargeOffset is zero.
    assert.ok(
      Number.isSafeInteger(event.chargeOffset) &&
        event.chargeOffset >= 0 &&
        event.chargeOffset <= charges.length,
    );
  });
  for (const event of audit.visits) {
    assert.ok([event.count, event.L, event.C].every((n) => Number.isSafeInteger(n) && n >= 0));
    assert.equal(charges[event.ordinal].type, "visit");
    assert.equal(charges[event.ordinal].n, event.count + event.L);
  }
  let consumedBytes = 0;
  for (const read of audit.reads) {
    assert.equal(read.byteStart, consumedBytes);
    assert.ok(read.start <= read.end);
    assert.ok(read.chunks.length > 0);
    for (const chunk of read.chunks) {
      assert.equal(chunk.byteStart, consumedBytes);
      assert.equal(chunk.bytes, 4 * chunk.box.w * chunk.box.h);
      assert.equal(chunk.rows, chunk.box.h);
      assert.ok(
        chunk.beforeReserve <= chunk.nativeAttempt &&
          chunk.nativeAttempt === chunk.nativeReturn &&
          chunk.nativeReturn <= chunk.end,
      );
      assert.ok(
        chunk.admission.resident <= chunk.admission.peak &&
          chunk.admission.peak <= chunk.admission.limit,
      );
      consumedBytes += chunk.bytes;
    }
    if (read.chunks.length === 1) {
      const callbacks =
        result.accountingMode === "off"
          ? 0
          : (result.accountingMode === "both" ? 6 : 4) + result.readback.e;
      assert.equal(read.chunks[0].nativeReturn, read.start + callbacks);
    }
  }
  assert.equal(consumedBytes, result.stats.readBytes);
  assert.equal(
    audit.reads.reduce((sum, r) => sum + r.chunks.length, 0),
    result.reads.length,
  );
  for (const leaf of audit.leaves) {
    assert.ok(leaf.start <= leaf.readsEnd && leaf.readsEnd <= leaf.end);
    assert.ok(leaf.readIds.length > 0);
    assert.equal(audit.reads[leaf.readIds[0]].start, leaf.start);
    assert.equal(audit.reads[leaf.readIds.at(-1)].end, leaf.readsEnd);
    leaf.readIds.forEach((readId, rowIndex) => {
      assert.equal(audit.reads[readId].leafId, leaf.id);
      assert.equal(audit.reads[readId].rowIndex, rowIndex);
    });
  }
  for (const pixel of audit.pixels) {
    const read = audit.reads[pixel.readId];
    const leaf = audit.leaves[pixel.leafId];
    const chunk = read.chunks[pixel.chunkOrdinal];
    assert.equal(pixel.pass, leaf.pass);
    assert.equal(pixel.index, leaf.index);
    assert.ok(
      chunk.nativeReturn <= pixel.start && pixel.start <= pixel.end && pixel.end <= chunk.end,
    );
    const calls = result.accountingMode === "off" ? 0 : pixel.pass === 0 ? 2 : null;
    if (calls !== null) assert.equal(pixel.end - pixel.start, calls);
    else assert.ok([2, 3].includes(pixel.end - pixel.start));
    assert.ok(read.pixelIds.includes(pixel.id));
  }
  assert.equal(audit.native.filter((n) => n.phase === "throw").length, 0);
  assert.deepEqual(
    audit.native
      .filter((n) => n.phase === "attempt")
      .map(({ op, canvas, box }) => ({ op, canvas, box })),
    audit.native
      .filter((n) => n.phase === "return")
      .map(({ op, canvas, box }) => ({ op, canvas, box })),
  );
  assert.equal(
    audit.events.some((e) => e.kind === "T3"),
    false,
  ); // Frozen source has no P1 T3.
}

function leafPrediction(result) {
  const predictions = [];
  for (const leaf of result.audit.leaves) {
    const original = leaf.readIds.map((id) => result.audit.reads[id]);
    if (leaf.full || leaf.clippedOnly) continue;
    assert.ok(original.every((read) => read.chunks.length === 1 && read.chunks[0].box.h === 1));
    const rows = original.map((read) => ({
      ...read.chunks[0].box,
      byteStart: read.byteStart,
      admission: read.admission,
    }));
    const observed = result.audit.visits.filter((v) => v.leafId === leaf.id);
    const state = observed[0] ?? { L: 0, C: 0 }; // Off has no accounting/leases; no native L/C claim.
    observed.forEach((v) => assert.deepEqual({ L: v.L, C: v.C }, { L: state.L, C: state.C }));
    const planned = planP1Leaf({
      rows,
      pass: leaf.pass,
      L: state.L,
      C: state.C,
      accounting: result.accountingMode,
      readbackRows: result.readback.value ?? undefined,
    });
    predictions.push({ pass: leaf.pass, index: leaf.index, groups: planned.groups });
  }
  return predictions;
}

for (const kind of ["sparse", "tall"])
  for (const accounting of ["off", "both"])
    test(`P1 frozen ${kind}/${accounting}: original fixture and source-hook neutrality`, async () => {
      const compressed = readFileSync(
        new URL("./fixtures/p8-leaf-grouping-baseline-8611fdd.json.gz", import.meta.url),
      );
      assert.equal(
        createHash("sha256").update(compressed).digest("hex"),
        "bd87f6618040969b09a01b8ccea4812e0c3818385e5ec2efce1e05437612fd1f",
      );
      const frozen = JSON.parse(gunzipSync(compressed));
      assert.equal(frozen.sourceHash, P1_REFERENCE_PINS.source);
      assert.equal(frozen.chromium, P1_REFERENCE_PINS.browser);
      const base = frozen.cases[`${kind}:${accounting === "both" ? "on" : "off"}`];
      const observed = await harness.run({ kind, accounting });
      const plain = await harness.run({ kind, accounting, sourceHooks: false });
      auditComplete(observed);
      harness.positive(plain);
      assert.deepEqual(outcome(observed), outcome(plain));
      assert.deepEqual(observed.events, plain.events);
      assert.deepEqual(observed.audit.native, plain.audit.native);
      assert.deepEqual(observed.values, base.values);
      assert.deepEqual(observed.stats, base.stats);
      assert.deepEqual(observed.events, base.events);
      assert.equal(observed.debt, base.debt);
      assert.equal(observed.visits, base.visits);
      assert.equal(
        observed.reads.filter((r) => r.role === "leaf").length,
        kind === "sparse" ? 1032 : 5418,
      );
      const predictions = leafPrediction(observed);
      assert.equal(
        predictions.reduce((n, p) => n + p.groups.length, 0),
        kind === "sparse" ? 516 : 3436,
      );
    });

for (const accounting of ["off", "visits-only", "both"])
  for (const readbackRows of [undefined, 4])
    test(`P1 sparse/${accounting}/rb=${readbackRows}: complete read and pixel boundaries`, async () => {
      const observed = await harness.run({ kind: "sparse", accounting, readbackRows });
      const plain = await harness.run({
        kind: "sparse",
        accounting,
        readbackRows,
        sourceHooks: false,
      });
      auditComplete(observed);
      harness.positive(plain);
      assert.deepEqual(outcome(observed), outcome(plain));
      assert.deepEqual(observed.events, plain.events);
      assert.deepEqual(observed.audit.native, plain.audit.native);
      assert.equal(observed.readback.own, true);
      assert.equal(observed.readback.e, readbackRows === undefined ? 0 : 1);
      if (accounting === "visits-only") {
        assert.ok(observed.audit.visits.every((v) => Number.isSafeInteger(v.C)));
        assert.equal(observed.charges.filter((c) => c.type === "read").length, 0);
        // C is observed at visit, not by adding a close callback.
        assert.equal(observed.debt, 0);
      }
    });

test("P1 mixed: independent clear/copy/AA/clip oracle and source-hook neutrality", async () => {
  const observed = await harness.run({ kind: "mixed", accounting: "both", readbackRows: 4 });
  const plain = await harness.run({
    kind: "mixed",
    accounting: "both",
    readbackRows: 4,
    sourceHooks: false,
  });
  auditComplete(observed);
  harness.positive(plain);
  assert.deepEqual(outcome(observed), outcome(plain));
  assert.deepEqual(observed.audit.native, plain.audit.native);
  assert.equal(observed.aa, true);
  assert.equal(observed.clippedDifferent, true);
  assert.ok(observed.values.some((v) => v.fullyClearedPixels.length > 0));
  assert.ok(
    observed.audit.pixels.some((p) => p.pass === 1 && p.alpha === 0 && p.end - p.start === 3),
  );
  assert.ok(
    observed.audit.pixels.some((p) => p.pass === 1 && p.alpha === 255 && p.end - p.start === 3),
  );
  assert.ok(
    observed.audit.pixels.some(
      (p) => p.pass === 1 && p.alpha > 0 && p.alpha < 255 && p.end - p.start === 2,
    ),
  );
});

test("P1 source/native wrappers off: compare output/stats only; absent logs do not mean absent native work", async () => {
  const wrapped = await harness.run({ kind: "sparse", accounting: "both", sourceHooks: false });
  const unwrapped = await harness.run({
    kind: "sparse",
    accounting: "both",
    sourceHooks: false,
    nativeHooks: false,
  });
  assert.deepEqual(outcome(unwrapped), outcome(wrapped));
  assert.deepEqual(unwrapped.reads, []);
  assert.deepEqual(unwrapped.canvases, []);
  assert.deepEqual(unwrapped.audit.native, []);
  assert.deepEqual(unwrapped.audit.reads, []);
  assert.deepEqual(unwrapped.audit.leaves, []);
  assert.ok(unwrapped.stats.readBytes > 0 && unwrapped.stats.drawCalls > 0);
});
