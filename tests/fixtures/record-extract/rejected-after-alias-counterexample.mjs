// Pure synthetic ledger/array model. No bridge imports, canvas, browser or real document.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";

const RESULT = "/tmp/p8-after-alias-counterexample-result.json";
const isActualClampedView = (value) =>
  ArrayBuffer.isView(value) && Object.getPrototypeOf(value) === Uint8ClampedArray.prototype;

// Each run owns a new adapter, new before arrays and new returned-after arrays.
function makeFactory(mutateEarlierAfter) {
  const before = [new Uint8ClampedArray(4), new Uint8ClampedArray(4)];
  const returnedAfter = [new Uint8ClampedArray(4), new Uint8ClampedArray(4)];
  const adapterTrace = [],
    byteTrace = [],
    physicalReadTrace = [];
  const firstObserved = [];
  const names = new Map([
    [before[0], "before-A"],
    [before[1], "before-B"],
    [returnedAfter[0], "returned-after-A"],
    [returnedAfter[1], "returned-after-B"],
  ]);
  const adapter = {
    getImageData(index) {
      adapterTrace.push(`getImageData:${index}`);
      if (index === 1 && mutateEarlierAfter) {
        // Change only the last channel so the later || comparison reads all four
        // pairs in both versions, despite their different answers.
        returnedAfter[0][3] = 1;
      }
      return {
        get data() {
          adapterTrace.push(`get:data:${index}`);
          return returnedAfter[index];
        },
      };
    },
  };
  function byte(array, index, phase, tile, role) {
    const site = `${phase}:${tile}:${role}:${index}`;
    byteTrace.push(site);
    physicalReadTrace.push({ site, array: names.get(array) });
    return array[index];
  }
  return {
    before,
    returnedAfter,
    adapter,
    byte,
    adapterTrace,
    byteTrace,
    physicalReadTrace,
    firstObserved,
  };
}

function run({ alias, mutateEarlierAfter }) {
  const f = makeFactory(mutateEarlierAfter);
  const tiles = f.before.map((beforeRGBA) => ({ beforeRGBA, afterRGBA: undefined }));
  const brandChecks = [];
  const ledger = { resident: 8, peak: 8, reserves: [], releases: [] };
  for (let i = 0; i < tiles.length; i++) {
    ledger.resident += 4;
    ledger.peak = Math.max(ledger.peak, ledger.resident);
    ledger.reserves.push(4);
    // Same .data borrowing as the public read boundary; no ownership transfer.
    const after = f.adapter.getImageData(i).data;
    brandChecks.push(isActualClampedView(after));
    let same = true;
    const observed = [];
    // Both model variants make the same early probe. The retained baseline uses
    // its result only as an observation; alias is the sole semantic difference.
    // This added probe is NOT claimed to be present in the production bridge.
    for (let channel = 0; channel < 4; channel++) {
      const b = f.byte(tiles[i].beforeRGBA, channel, "early-probe", i, "before");
      const a = f.byte(after, channel, "early-probe", i, "after");
      observed.push(a);
      if (b !== a) same = false;
    }
    f.firstObserved.push(observed);
    tiles[i].afterRGBA = after;
    if (alias && same) {
      tiles[i].afterRGBA = tiles[i].beforeRGBA;
      ledger.resident -= 4;
      ledger.releases.push(4);
    }
  }
  // Same eager-all-read -> effects schedule in both versions. Match the public
  // four-channel short-circuit predicate; the changed last channel equalizes gets.
  let changedPixels = 0;
  for (let i = 0; i < tiles.length; i++) {
    const { beforeRGBA: b, afterRGBA: a } = tiles[i];
    const diff = (channel) =>
      f.byte(b, channel, "effects", i, "before") !== f.byte(a, channel, "effects", i, "after");
    if (diff(0) || diff(1) || diff(2) || diff(3)) changedPixels++;
  }
  return {
    brandChecks,
    initialAfterAtEarlyObservation: f.firstObserved,
    laterReturnedAfterBytes: f.returnedAfter.map((a) => [...a]),
    storedAfterAtEffects: tiles.map((t) => [...t.afterRGBA]),
    afterAliasesBefore: tiles.map((t) => t.afterRGBA === t.beforeRGBA),
    changedPixels,
    ledger,
    adapterTrace: f.adapterTrace,
    byteTrace: f.byteTrace,
    physicalReadTrace: f.physicalReadTrace,
  };
}
function pair(mutateEarlierAfter) {
  const retained = run({ alias: false, mutateEarlierAfter });
  const aliased = run({ alias: true, mutateEarlierAfter });
  assert.deepEqual(retained.adapterTrace, aliased.adapterTrace);
  assert.deepEqual(retained.byteTrace, aliased.byteTrace);
  assert.deepEqual(retained.brandChecks, [true, true]);
  assert.deepEqual(aliased.brandChecks, [true, true]);
  assert.deepEqual(retained.initialAfterAtEarlyObservation, [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  assert.deepEqual(aliased.initialAfterAtEarlyObservation, retained.initialAfterAtEarlyObservation);
  assert.deepEqual(retained.laterReturnedAfterBytes, aliased.laterReturnedAfterBytes);
  assert.equal(retained.byteTrace.length, 32);
  assert.equal(retained.ledger.peak, 16);
  assert.equal(aliased.ledger.peak, 12);
  return {
    retained,
    aliased,
    adapterCallOrderEqual: true,
    logicalByteGetOrderEqual: true,
    physicalSourceIdentityEqual: false,
  };
}
const positive = pair(false);
assert.equal(positive.retained.changedPixels, 0);
assert.equal(positive.aliased.changedPixels, 0);
assert.deepEqual(positive.retained.storedAfterAtEffects, positive.aliased.storedAfterAtEffects);
const counterexample = pair(true);
assert.equal(counterexample.retained.changedPixels, 1);
assert.equal(counterexample.aliased.changedPixels, 0);
assert.deepEqual(counterexample.retained.laterReturnedAfterBytes[0], [0, 0, 0, 1]);
assert.deepEqual(counterexample.aliased.storedAfterAtEffects[0], [0, 0, 0, 0]);
const result = {
  scope:
    "Pure synthetic ledger/typed-array model; NOT bridge integration, renderer evidence, or a real-document cause.",
  publicAnchors: {
    file: "lib/trace/record-extract/two-pass-pixel-bridge.ts",
    borrowedDataReturn: "596-614: getImageData(...).data returned directly",
    eagerAllAfterReads: "1033-1037",
    laterBackdropFinish: "1038-1040",
    laterEffectsComparison: "1165-1174",
    laterSparsePush: "1182-1191",
  },
  interpretation: [
    "All buffers are actual fresh Uint8ClampedArray instances in both isolated factories. Brand verifies representation, not exclusive ownership or future immutability.",
    "At the early probe, returned-after-A is exactly zero. A later getImageData callback mutates that same original array, not the before array.",
    "The retained baseline observes changedPixels=1 after all reads. Early alias/refund redirects the stored reference to before-A and loses that later mutation: changedPixels=0.",
    "Adapter call/.data-get order and logical byte-get site/index order match exactly (32 gets each). Physical buffer identity intentionally differs after alias; its trace is reported separately, not called equal.",
    "Both variants include the same early probe to isolate alias/refund. The actual bridge does not currently perform that probe. No claim is made that callback mutation occurs in normal native Canvas behavior.",
    "The positive control uses fresh buffers with no mutation: both return changedPixels=0. Logical ledger reductions are toy 4-byte costs, not bridge peak/RSS measurements.",
  ],
  positiveFreshNoMutation: positive,
  laterCallbackMutationCounterexample: counterexample,
  assertions:
    "PASS: isolated factories, fresh actual brand, positive control, matched read order, initial-vs-later byte distinction, and changed-pixel omission",
};
await writeFile(RESULT, JSON.stringify(result, null, 2) + "\n");
console.log(
  JSON.stringify({
    status: "PASS",
    result: RESULT,
    control: [0, 0],
    counterexample: [1, 0],
    logicalByteGetsPerVersion: 32,
  }),
);
