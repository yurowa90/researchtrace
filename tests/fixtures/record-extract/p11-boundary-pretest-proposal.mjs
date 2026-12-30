// READ-ONLY PROPOSAL. No browser, server, test registration or source mutation on import.
// This is not a green browser suite. See the companion design for adapter gaps.
// Static premises only:
// node this-file.mjs --check-contract /absolute/reviewed/root
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { checkP11HarnessExtraction } from "./p11-witness-harness-integrity.mjs";

export const FROZEN = Object.freeze({
  head: "7a4f2002e6962947de6d2e90831e6905298b50c3",
  sourceHash: "6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1",
  p11Hash: "33781646e8180cafe76fe5935baf1a5854009c9a6fc7c61cef977798ee8aa826",
  alphaCount: 162,
  alphaReads: 4240,
  alphaBytes: 89248,
  alphaPeak: 89504,
  eligiblePairs: 399,
  cap: 16,
});

export const pendingNativeContracts = Object.freeze([
  "leaf-targeted read callback throw / source-dispose / resource error / reentry",
  "late first-row disposal and last-group descriptor tamper; trailing close before next native",
  "frozen read exact / one-short with unchanged planner input",
  "outer peak exact / one-short and distinct preselection-envelope fallback control",
  "independently reviewed visit ledger exact / one-short; no candidate self-calibration",
  "18-row native text stripe with peak-admitted 16-row group and 2-row tail",
  "width-step / gap / intervening run / different capture and canvas",
  "source unchanged, retry refused, fresh observation recovery, no inherited lookahead",
]);

const privateLeaf = (b) => b.leaf?.clippedOnly && !b.leaf.full;
const rowKey = (b, y = b.y, h = b.h) => [b.contextId, b.leaf.pass, b.leaf.index, b.x, y, b.w, h];

export function assertPrivateResult(r, count, positive) {
  positive(r); // Existing independent clip-loss/full-RGBA/accounting/cleanup assertions.
  assert.equal(r.alphaInput.count, count);
  assert.equal(r.alphaInput.rows, 16);
  assert.deepEqual(r.registry, [[true, "clipped-nonzero", true, true, true]]);
  assert.equal(r.alphaRows.length, count);
  r.alphaRows.forEach((row, index) => {
    assert.equal(row.id, index);
    assert.deepEqual(row.keys, ["clipped", "id"]);
    assert.deepEqual(row.clipped, r.oracle[Math.floor(index / 2) % 3].clipped);
    assert.ok(row.clipped.every((p, i, a) => i === 0 || a[i - 1] < p));
  });
  assert.ok(r.decoded.groups.every((g) => g.outside === "unknown"));
  assert.equal(r.alphaStats.readBytes, r.alphaPhysical);
  assert.equal(r.alphaDebt, r.alphaPhysical);
  assert.equal(r.revoked, true);
}

// Real calls to the existing public helper, no copied rendering algorithm.
// Extraction instructions are in the companion design. The coordinator must
// register these only in a real browser test wrapper with setup/teardown.
export function registerExistingHarnessPretests({ test, run, positive }) {
  assert.equal(typeof test, "function");
  assert.equal(typeof run, "function");
  assert.equal(typeof positive, "function");
  for (const fault of ["throw", "source-dispose"]) {
    test(`P11 existing second-alpha-root callback: ${fault}`, async () => {
      const control = await run(false, "", "same-pass-batched", 162);
      assertPrivateResult(control, 162, positive);
      const r = await run(false, fault, "same-pass-batched", 162);
      assert.equal(r.alphaInput.strategy, "bounded-replay");
      // Existing root has four 16-row reads. This deliberately does NOT claim
      // the second alpha attempt is the first grouped leaf.
      assert.equal(r.stopReads, 1, "SETUP: fault occurs before second root read");
      assert.ok(Number.isSafeInteger(r.stopPhysical));
      assert.equal(r.accepted, false);
      // Source-derived exact normalization; needs native verification before freeze.
      assert.equal(r.error, "PDF_PIXEL_INK_NOT_VERIFIED");
      assert.equal(r.decoded, undefined);
      assert.equal(r.alphaRows, undefined);
      assert.equal(r.alphaStats, undefined);
      assert.deepEqual(r.registry, []);
      assert.equal(r.boxes.length, r.stopReads);
      assert.equal(r.physical, r.stopPhysical);
      assert.equal(r.released, true);
      // Admission can precede a source guard failure: no debt == physical claim here.
      assert.ok(r.debt >= r.physical);
      assert.ok(r.alphaDebt >= r.alphaPhysical);
    });
  }
  for (const count of [128, 129]) {
    test(`P11 unchanged private policy boundary: ${count}`, async () => {
      const independent = await run(false, "", "independent", count);
      const adaptive = await run(true, "", "same-pass-batched", count);
      const r = await run(false, "", "same-pass-batched", count);
      positive(independent);
      assertPrivateResult(adaptive, count, positive);
      assertPrivateResult(r, count, positive);
      assert.equal(r.alphaInput.strategy, count === 128 ? "adaptive" : "bounded-replay");
      assert.equal(adaptive.alphaInput.strategy, "adaptive");
      assert.deepEqual(r.decoded, independent.decoded);
      assert.deepEqual(r.decoded, adaptive.decoded);
      if (count === 128) {
        // Adaptive already permits multirow tiles; do not assert h == 1 here.
        assert.deepEqual(
          r.boxes.map((b) => [b.x, b.y, b.w, b.h]),
          adaptive.boxes.map((b) => [b.x, b.y, b.w, b.h]),
        );
        assert.deepEqual(r.alphaStats, adaptive.alphaStats);
      } else {
        assert.ok(r.boxes.filter(privateLeaf).every((b) => b.h >= 1 && b.h <= 16));
      }
    });
  }
}

// VALIDATOR ONLY, not an expected-positive grouping generator.
// `base` must be an immutable, pre-implementation native observation approved
// independently. `actual` cannot be used to create/rewrite `base`.
// Context ordinals and leaf indices must be traced independently in each run.
export function assertFrozenLeafCoverage(base, actual) {
  assert.equal(base.sourceHash, FROZEN.sourceHash);
  assert.equal(base.chromium, actual.chromium, "freeze browser provenance first");
  assert.ok(typeof base.chromium === "string" && base.chromium.length > 0);
  assert.ok(base.boxes.filter(privateLeaf).length > 0);
  const expected = base.boxes.filter(privateLeaf);
  assert.ok(
    expected.every((b) => b.h === 1),
    "frozen bounded leaf rows only",
  );
  const expandedActual = [];
  for (const b of actual.boxes.filter(privateLeaf)) {
    assert.ok(Number.isSafeInteger(b.h) && b.h >= 1 && b.h <= 16);
    // Expanding actual read coverage detects a crossed gap, changed width,
    // intervening canonical run or foreign context/leaf. No coalescing solver.
    for (let dy = 0; dy < b.h; dy++) expandedActual.push(rowKey(b, b.y + dy, 1));
  }
  assert.deepEqual(
    expandedActual,
    expected.map((b) => rowKey(b)),
  );
  assert.deepEqual(
    actual.boxes.filter((b) => !privateLeaf(b)).map((b) => [b.contextId, b.x, b.y, b.w, b.h]),
    base.boxes.filter((b) => !privateLeaf(b)).map((b) => [b.contextId, b.x, b.y, b.w, b.h]),
    "all parent/root reads unchanged",
  );
}

// Future adapter trace contract, not a fake trace or an executable product path.
// Do not call this with values synthesized to satisfy the assertions.
export function assertRefusalTrace(r, expectedCode) {
  assert.equal(r.nativePremise, true);
  assert.equal(r.fault.triggerCount, 1);
  assert.equal(r.accepted, false);
  assert.equal(r.error, expectedCode);
  assert.equal(r.receiptIssued, false);
  assert.equal(r.partialOutput, undefined);
  assert.equal(r.retryAccepted, false);
  assert.equal(r.released, true);
  assert.equal(r.retainedAfterDispose, 0);
  assert.equal(r.sourceUnchanged, true);
  assert.equal(r.cleanupRetriedRead, false);
  assert.equal(r.debtRefunded, false);
  assert.deepEqual(
    r.events
      .slice(r.fault.eventIndex + 1)
      .filter((e) => e.kind === "native-read" || e.kind === "native-paint"),
    [],
  );
  if (expectedCode === "PDF_RASTER_LIMIT") {
    assert.equal(r.firstErrorIsResource, true);
    assert.equal(r.resourceErrorIdentityPreserved, true);
  }
}

// Exact scalars must have independent frozen provenance. No `ok.visits - 1`
// derived from the current candidate is allowed by this proposal.
export function assertFrozenBudgetPair({ contract, exact, oneShort }) {
  assert.equal(contract.sourceHash, FROZEN.sourceHash);
  assert.equal(contract.origin, "reviewed-preimplementation-ledger");
  assert.ok(["read", "peak", "visit"].includes(contract.kind));
  assert.ok(Number.isSafeInteger(contract.cap) && contract.cap > 0);
  assert.equal(exact.requestedCap, contract.cap);
  assert.equal(oneShort.requestedCap, contract.cap - 1);
  assert.equal(exact.nativePremise, true);
  assert.equal(exact.accepted, true);
  assert.equal(exact.independentOracleEqual, true);
  assert.equal(exact.sourceUnchanged, true);
  assert.equal(exact.released, true);
  assertRefusalTrace(oneShort, "PDF_RASTER_LIMIT");
  assert.equal(
    oneShort.fault.requestedTotal,
    contract.cap,
    "prove the intended exact boundary was actually attempted",
  );
  assert.ok(oneShort.acceptedDebt <= contract.cap - 1);
  // A peak envelope too small only for merging is NOT this fatal-cap test.
  // It must choose one row before attempting reserve and keep original acceptance.
}

export async function checkStaticPremises(root) {
  assert.ok(isAbsolute(root), "explicit absolute reviewed root required");
  const hashes = {
    "lib/trace/record-extract/page-support.ts": FROZEN.sourceHash,
    "tests/browser/captured-group-witness-leaf-grouping-pretests.test.mjs": FROZEN.p11Hash,
    "tests/browser/page-support-leaf-grouping-pretests.test.mjs":
      "f133066b92983d981d9c30d527035928640b4f6522a8c5615e790b90a94d7dbb",
    "docs/P8_ROW_READ_GROUPING_DESIGN.md":
      "0509db8bef3cc5cfc4c3380c839ead59fb843599eb4cee9cefd57c3b5e4528d7",
    "docs/P8_ROW_GROUP_OPUS_DESIGN_20261023.json":
      "f803b74248c3043197f7c41287e8401cf4f2a7a45d04a3ee5828526ebaf6692d",
  };
  const texts = {};
  let extracted = null;
  for (const [name, expected] of Object.entries(hashes)) {
    const bytes = await readFile(resolve(root, name));
    const actual = createHash("sha256").update(bytes).digest("hex");
    if (
      name === "tests/browser/captured-group-witness-leaf-grouping-pretests.test.mjs" &&
      actual !== expected
    )
      extracted = await checkP11HarnessExtraction(root, FROZEN.p11Hash);
    else assert.equal(actual, expected, name);
    texts[name] = bytes.toString("utf8");
  }
  const source = texts["lib/trace/record-extract/page-support.ts"];
  const p11 = texts["tests/browser/captured-group-witness-leaf-grouping-pretests.test.mjs"];
  for (const anchor of [
    'partitionStrategy: alphaTokens.length > 128 ? "bounded-replay" : "adaptive",',
    "readbackRows: Math.min(16, height),",
    "if (error instanceof Error && error.message === LIMIT) throw error;",
    "          if (end - start === 1) {\n            const canvas = raster(all[start], clipped);",
  ])
    assert.ok(source.includes(anchor), anchor);
  assert.equal((p11.match(/\ntest\(/g) ?? []).length, 1);
  const harness = extracted?.helper ?? p11;
  assert.ok(harness.includes('if (fault === "throw") throw Error("ROW_ALPHA_FAULT");'));
  assert.ok(harness.includes('if (fault === "source-dispose") lease.dispose();'));
  assert.ok(p11.includes('"P11_WITNESS_LEAF_GROUPING_RED"'));
  const opus = JSON.parse(texts["docs/P8_ROW_GROUP_OPUS_DESIGN_20261023.json"]);
  assert.deepEqual(
    opus.blockingFindings.map((f) => f.id),
    ["B1", "B2", "B3", "B4", "B5", "B6"],
  );
  return {
    staticOnly: true,
    filesChecked: Object.keys(hashes).length + (extracted?.extraFilesChecked ?? 0),
    originalBodyAndHarnessAstPreserved: !!extracted,
    nativeExecuted: false,
    frozenPositiveGroupsGenerated: false,
    pendingNativeContracts: pendingNativeContracts.length,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  assert.equal(
    process.argv[2],
    "--check-contract",
    "proposal has no standalone browser runner; --check-contract is read-only",
  );
  assert.equal(process.argv.length, 4);
  console.log(JSON.stringify(await checkStaticPremises(process.argv[3])));
}
