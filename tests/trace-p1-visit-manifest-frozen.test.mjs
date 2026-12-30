// Coordinator-owned, independently calculated checks against public frozen traces.
// No candidate execution or product code supplies the expected totals/order.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { buildP1VisitManifest } from "./fixtures/record-extract/p1-independent-visit-manifest.mjs";

const directory = new URL("./browser/fixtures/p1-full-reference-20261101/", import.meta.url);
const index = JSON.parse(readFileSync(new URL("index.json", directory), "utf8"));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
// From original trace admissions + the separately reviewed P1 leaf arithmetic.
// These are predictions, not measured candidate performance.
const expected = {
  "sparse-both-e0": [272894, 33667, 81512],
  "sparse-visits-e0": [146406, 32373, 0],
  "sparse-off-e0": [0, 0, 0],
  "mixed-both-rb4": [1467157, 233066, 328488],
  "tall-both-rb16": [1494051, 153818, 132080],
};
function load(id) {
  const item = index.cases.find((entry) => entry.id === id);
  assert.ok(item);
  const compressed = readFileSync(new URL(item.file, directory));
  assert.equal(hash(compressed), item.sha256);
  const raw = gunzipSync(compressed);
  assert.equal(hash(raw), item.uncompressedSha256);
  const value = JSON.parse(raw);
  assert.equal(value.origin, "public synthetic frozen reference only");
  assert.equal(value.metadata.sourceHash, index.sourceHash);
  assert.equal(value.metadata.browser, index.chromium);
  return value;
}
for (const [id, [visitTotal, callbackCount, readDebt]] of Object.entries(expected)) {
  test(`P1 complete manifest frozen ${id}: totals, original identity and pixel order`, () => {
    const input = load(id);
    const before = hash(JSON.stringify(input));
    const result = buildP1VisitManifest(input);
    assert.equal(result.charges.length, callbackCount);
    assert.equal(result.origins.length, result.charges.length);
    assert.equal(
      result.charges.filter((event) => event.type === "visit").reduce((n, e) => n + e.n, 0),
      visitTotal,
    );
    assert.equal(
      result.charges.filter((event) => event.type === "read").reduce((n, e) => n + e.n, 0),
      readDebt,
    );
    assert.equal(hash(JSON.stringify(input)), before, "the reference must not be mutated");
    const retained = new Map();
    let last = -1;
    result.origins.forEach((origin, position) => {
      if (origin.kind !== "original") {
        assert.equal(origin.kind, "synthetic");
        return;
      }
      assert.ok(origin.ordinal > last, "original events stay unique and in original order");
      last = origin.ordinal;
      assert.equal(
        result.charges[position],
        input.charges[origin.ordinal],
        "original event object identity",
      );
      retained.set(origin.ordinal, position);
    });
    // Every original charge outside the only permitted replacement intervals survives.
    const leafOwned = new Uint8Array(input.charges.length);
    for (const leaf of input.audit.leaves) leafOwned.fill(1, leaf.start, leaf.readsEnd);
    for (let i = 0; i < input.charges.length; i++) {
      if (!leafOwned[i]) assert.ok(retained.has(i), `outside-leaf event ${i} was lost`);
    }
    // Every pixel's original charge objects survive exactly once and stay contiguous.
    for (const pixel of input.audit.pixels) {
      let prior;
      for (let i = pixel.start; i < pixel.end; i++) {
        assert.ok(retained.has(i), `pixel event ${i} was lost`);
        const position = retained.get(i);
        if (prior !== undefined) assert.equal(position, prior + 1);
        prior = position;
      }
    }
    // Original store callbacks independently bound the merged chunk's lifetime.
    // Resident is allowed to grow; q already includes those retained pixel entries.
    for (const leaf of result.leafPlans) {
      for (const group of leaf.groups.filter((entry) => entry.rowCount >= 2)) {
        const rows = leaf.readIds
          .slice(group.rowIndex, group.rowIndex + group.rowCount)
          .map((readId) => input.audit.reads[readId]);
        const first = rows[0].admission;
        const q = leaf.pass === 0 ? 12 : 20;
        const pixels = rows.flatMap((row) =>
          row.pixelIds.map((pixelId) => input.audit.pixels[pixelId]),
        );
        const retainedUpper = pixels.length * (leaf.pass === 0 ? 8 : 16);
        const retained =
          input.accountingMode === "off"
            ? retainedUpper
            : pixels.reduce((bytes, pixel) => bytes + 8 * (pixel.end - pixel.start - 1), 0);
        assert.ok(retained <= retainedUpper);
        assert.ok(
          first.resident + 64 + 4 * group.w * group.h + retained <= first.peak,
          "merged chunk plus all retained stores fits historical peak",
        );
        assert.ok(first.resident + 64 + q * group.w * group.h <= first.peak);
        for (let row = 0; row < rows.length; row++) {
          assert.equal(
            rows[row].admission.peak,
            first.peak,
            "original merged span peak is unchanged",
          );
          if (row === 0 || input.accountingMode === "off") continue;
          const previous = rows[row - 1];
          const stores = previous.pixelIds.reduce((count, pixelId) => {
            const pixel = input.audit.pixels[pixelId];
            return count + pixel.end - pixel.start - 1;
          }, 0);
          assert.equal(
            rows[row].admission.resident,
            previous.admission.resident + stores * 8,
            "original resident growth is exactly retained pixel stores, not a second envelope",
          );
        }
      }
    }
    // Every synthetic callback belongs to exactly its own leaf output span.
    const plans = new Map(result.leafPlans.map((leaf) => [leaf.leafId, leaf]));
    result.origins.forEach((origin, position) => {
      if (origin.kind !== "synthetic") return;
      const leaf = plans.get(origin.leafId);
      assert.ok(leaf && position >= leaf.outputStart && position < leaf.outputEnd);
      if (origin.stage === "T3") assert.equal(position, leaf.outputEnd - 1);
    });
    if (id === "sparse-visits-e0") {
      const leaf = result.leafPlans[0];
      // Same two h2 groups as sparse-both, but neither read accounting nor T3.
      const stages = result.origins
        .slice(leaf.outputStart, leaf.outputEnd)
        .map((origin) => (origin.kind === "synthetic" ? origin.stage : "pixel"));
      assert.deepEqual(stages, [
        "T0",
        "T1",
        "T1",
        "T2",
        "HEADER_ENTRY",
        "ROWS",
        "SCAN",
        "NATIVE_BOUNDARY",
        ...Array(12).fill("pixel"),
        "T1",
        "T2",
        "HEADER_ENTRY",
        "ROWS",
        "SCAN",
        "NATIVE_BOUNDARY",
      ]);
      assert.ok(
        result.origins.every(
          (origin) => !["T3", "READ_BYTES", "READ_CLOSE"].includes(origin.stage),
        ),
      );
    }
    if (id === "mixed-both-rb4") {
      const originalLeaf = input.audit.leaves[0];
      const boxes = originalLeaf.readIds
        .slice(0, 4)
        .map((readId) => input.audit.reads[readId].chunks[0].box);
      assert.deepEqual(
        boxes,
        [7, 8, 9, 10].map((y) => ({ x: 7, y, w: 11, h: 1 })),
      );
      assert.equal(input.readback.e, 1);
      // Original rows admit h4, L1/C160: three T1, T2, then 4*11*4=176 bytes.
      const start = result.leafPlans[0].outputStart;
      assert.deepEqual(
        result.origins.slice(start, start + 12).map((origin) => origin.stage),
        [
          "T0",
          "T1",
          "T1",
          "T1",
          "T2",
          "HEADER_ENTRY",
          "CHUNK_LOOP",
          "ROWS",
          "SCAN",
          "NATIVE_BOUNDARY",
          "READ_BYTES",
          "READ_CLOSE",
        ],
      );
      assert.deepEqual(
        result.charges.slice(start, start + 12).map((charge) => [charge.type, charge.n]),
        [
          ["visit", 5],
          ["visit", 17],
          ["visit", 17],
          ["visit", 17],
          ["visit", 25],
          ["visit", 2],
          ["visit", 2],
          ["visit", 5],
          ["visit", 45],
          ["visit", 2],
          ["read", 176],
          ["visit", 163],
        ],
      );
    }
    if (id === "tall-both-rb16") {
      // Historical fixture alias means the default planner cap, NOT explicit readbackRows.
      assert.deepEqual(input.readback, { own: false, value: null, e: 0 });
      assert.ok(result.origins.every((origin) => origin.stage !== "CHUNK_LOOP"));
    }
    if (id === "sparse-both-e0") {
      const first = input.audit.leaves[0];
      assert.deepEqual([first.id, first.pass, first.start], [0, 0, 5774]);
      const pixelEvents = first.readIds.slice(0, 2).flatMap((readId) =>
        input.audit.reads[readId].pixelIds.flatMap((pixelId) => {
          const p = input.audit.pixels[pixelId];
          return input.charges.slice(p.start, p.end).map((event) => [event.type, event.n]);
        }),
      );
      assert.equal(pixelEvents.length, 12);
      // First two h2 groups: L=1, C=160, T1 has one failed gap inspection.
      const prefix = [
        ["visit", 5],
        ["visit", 17],
        ["visit", 17],
        ["visit", 25],
        ["visit", 2],
        ["visit", 3],
        ["visit", 7],
        ["visit", 2],
        ["read", 24],
        ["visit", 163],
        ...pixelEvents,
        ["visit", 17],
        ["visit", 25],
        ["visit", 2],
        ["visit", 3],
        ["visit", 9],
        ["visit", 2],
        ["read", 32],
        ["visit", 163],
        ["visit", 163],
      ];
      assert.equal(prefix.length, 31);
      assert.deepEqual(
        result.charges.slice(first.start, first.start + prefix.length).map((e) => [e.type, e.n]),
        prefix,
      );
    }
  });
}
