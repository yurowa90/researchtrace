// Pure public arithmetic model. No product imports, renderer, native calls or documents.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";

const RESULT = "/tmp/p8-pool-setup-shadow-counterexample-result.json";
const CAP = 100,
  BASE = 20,
  P = 40,
  FIXED = 10;
const ERROR = "MODEL_RESOURCE_LIMIT";

function makeLedger() {
  let used = 0,
    peak = 0;
  const events = [],
    held = new Map(),
    errors = [];
  function acquire(label, bytes) {
    assert.ok(Number.isSafeInteger(bytes) && bytes >= 0);
    if (bytes > CAP - used) {
      events.push(["refuse", label, bytes, used, used + bytes, CAP]);
      const error = new Error(ERROR);
      errors.push(error);
      throw error;
    }
    const before = used;
    used += bytes;
    peak = Math.max(peak, used);
    held.set(label, (held.get(label) ?? 0) + bytes);
    events.push(["acquire", label, bytes, before, used, peak]);
  }
  function release(label) {
    assert.ok(held.has(label), "release only an acquired lease");
    const bytes = held.get(label),
      before = used;
    held.delete(label);
    used -= bytes;
    assert.ok(used >= 0);
    events.push(["release", label, bytes, before, used, peak]);
  }
  function cleanup() {
    for (const label of [...held.keys()].reverse()) release(label);
    assert.equal(used, 0);
  }
  return {
    events,
    errors,
    acquire,
    release,
    cleanup,
    get used() {
      return used;
    },
    get peak() {
      return peak;
    },
    get available() {
      return CAP - used;
    },
  };
}

function setup(mode, ledger) {
  ledger.acquire("base", BASE);
  if (mode !== "naive-omit") ledger.acquire("pool", P);
  const available = ledger.available;
  const sparse = Math.floor(available / 2);
  ledger.events.push(["choose", "adaptiveSparse", available, sparse]);
  ledger.acquire("sparse", sparse);
  ledger.acquire("runFixed", FIXED);
  if (mode === "preserved-idle") ledger.release("pool");
  return sparse;
}
function finishResult(ledger, body) {
  let output;
  try {
    output = body();
  } catch (error) {
    assert.equal(error, ledger.errors[0], "first error identity escapes unchanged");
    assert.equal(ledger.errors.length, 1, "one refusal constructor");
    output = { ok: false, error: error.message, usedAtCatch: ledger.used };
  }
  const usedBeforeCleanup = ledger.used;
  ledger.cleanup();
  return {
    ...output,
    usedBeforeCleanup,
    peak: ledger.peak,
    usedAfterCleanup: ledger.used,
    errorCount: ledger.errors.length,
    events: ledger.events,
  };
}
function poolCase(mode) {
  const ledger = makeLedger(); // A fresh independent factory per variant.
  return finishResult(ledger, () => {
    const sparse = setup(mode, ledger);
    if (mode !== "original") ledger.acquire("pool", P);
    return { ok: true, sparse, usedAtActive: ledger.used };
  });
}

// Verify the original premise BEFORE evaluating either counterfactual variant.
const original = poolCase("original");
assert.equal(original.ok, true);
assert.equal(original.sparse, 20);
assert.equal(original.usedAtActive, 90);
assert.equal(original.peak, 90);
assert.deepEqual(original.events, [
  ["acquire", "base", 20, 0, 20, 20],
  ["acquire", "pool", 40, 20, 60, 60],
  ["choose", "adaptiveSparse", 40, 20],
  ["acquire", "sparse", 20, 60, 80, 80],
  ["acquire", "runFixed", 10, 80, 90, 90],
  ["release", "runFixed", 10, 90, 80, 90],
  ["release", "sparse", 20, 80, 60, 90],
  ["release", "pool", 40, 60, 20, 90],
  ["release", "base", 20, 20, 0, 90],
]);
const naive = poolCase("naive-omit");
assert.equal(naive.ok, false);
assert.equal(naive.error, ERROR);
assert.equal(naive.usedAtCatch, 70);
assert.equal(naive.peak, 70); // Projected110 is refused, never charged as a peak.
assert.deepEqual(naive.events, [
  ["acquire", "base", 20, 0, 20, 20],
  ["choose", "adaptiveSparse", 80, 40],
  ["acquire", "sparse", 40, 20, 60, 60],
  ["acquire", "runFixed", 10, 60, 70, 70],
  ["refuse", "pool", 40, 70, 110, 100],
  ["release", "runFixed", 10, 70, 60, 70],
  ["release", "sparse", 40, 60, 20, 70],
  ["release", "base", 20, 20, 0, 70],
]);
const preserved = poolCase("preserved-idle");
assert.equal(preserved.ok, true);
assert.equal(preserved.sparse, original.sparse);
assert.equal(preserved.usedAtActive, original.usedAtActive);
assert.equal(preserved.peak, original.peak);
assert.deepEqual(preserved.events, [
  ["acquire", "base", 20, 0, 20, 20],
  ["acquire", "pool", 40, 20, 60, 60],
  ["choose", "adaptiveSparse", 40, 20],
  ["acquire", "sparse", 20, 60, 80, 80],
  ["acquire", "runFixed", 10, 80, 90, 90],
  ["release", "pool", 40, 90, 50, 90],
  ["acquire", "pool", 40, 50, 90, 90],
  ["release", "pool", 40, 90, 50, 90],
  ["release", "runFixed", 10, 50, 40, 90],
  ["release", "sparse", 20, 40, 20, 90],
  ["release", "base", 20, 20, 0, 90],
]);

function witnessCase(mode) {
  const ledger = makeLedger();
  const leases = [];
  const result = finishResult(ledger, () => {
    const sparse = setup(mode === "original" ? "original" : "preserved-idle", ledger);
    // Toy witness hint mirrors only the headroom-dependency/half-headroom idea.
    // Other hint ceilings are a fixed100; this is not a port of source policy.
    const shadow = mode === "shadow" ? P : 0;
    const rawAvailable = ledger.available;
    const corrected = rawAvailable - shadow;
    assert.ok(corrected >= 0);
    const hint = Math.min(100, corrected);
    const extra = Math.min(hint, Math.floor(corrected / 2));
    ledger.events.push(["choose", "witnessExtra", rawAvailable, shadow, hint, extra]);
    ledger.acquire("witness-extra", extra);
    leases.push(["retain", extra]);
    try {
      if (mode !== "original") ledger.acquire("pool", P);
      return { ok: true, sparse, rawAvailable, shadow, hint, extra, usedAtActive: ledger.used };
    } finally {
      ledger.release("witness-extra");
      leases.push(["release", extra]);
    }
  });
  return { ...result, leases };
}
const witnessOriginal = witnessCase("original");
assert.equal(witnessOriginal.ok, true);
assert.equal(witnessOriginal.hint, 10);
assert.equal(witnessOriginal.extra, 5);
assert.equal(witnessOriginal.usedAtActive, 95);
assert.deepEqual(witnessOriginal.leases, [
  ["retain", 5],
  ["release", 5],
]);
const witnessUnshadowed = witnessCase("unshadowed");
assert.equal(witnessUnshadowed.ok, false);
assert.equal(witnessUnshadowed.error, ERROR);
// Failure occurs at75; finally releases25 before the error reaches the runner.
assert.equal(witnessUnshadowed.usedAtCatch, 50);
assert.deepEqual(witnessUnshadowed.leases, [
  ["retain", 25],
  ["release", 25],
]);
assert.deepEqual(witnessUnshadowed.events.slice(5, 10), [
  ["release", "pool", 40, 90, 50, 90],
  ["choose", "witnessExtra", 50, 0, 50, 25],
  ["acquire", "witness-extra", 25, 50, 75, 90],
  ["refuse", "pool", 40, 75, 115, 100],
  ["release", "witness-extra", 25, 75, 50, 90],
]);
const witnessShadowed = witnessCase("shadow");
assert.equal(witnessShadowed.ok, true);
assert.equal(witnessShadowed.rawAvailable, 50);
assert.equal(witnessShadowed.shadow, 40);
assert.equal(witnessShadowed.hint, witnessOriginal.hint);
assert.equal(witnessShadowed.extra, witnessOriginal.extra);
assert.equal(witnessShadowed.sparse, witnessOriginal.sparse);
assert.equal(witnessShadowed.usedAtActive, witnessOriginal.usedAtActive);
assert.equal(witnessShadowed.peak, witnessOriginal.peak);
assert.deepEqual(witnessShadowed.leases, witnessOriginal.leases);
assert.deepEqual(witnessShadowed.events.slice(5, 9), [
  ["release", "pool", 40, 90, 50, 90],
  ["choose", "witnessExtra", 50, 40, 10, 5],
  ["acquire", "witness-extra", 5, 50, 55, 90],
  ["acquire", "pool", 40, 55, 95, 95],
]);
assert.deepEqual(witnessOriginal.events, [
  ["acquire", "base", 20, 0, 20, 20],
  ["acquire", "pool", 40, 20, 60, 60],
  ["choose", "adaptiveSparse", 40, 20],
  ["acquire", "sparse", 20, 60, 80, 80],
  ["acquire", "runFixed", 10, 80, 90, 90],
  ["choose", "witnessExtra", 10, 0, 10, 5],
  ["acquire", "witness-extra", 5, 90, 95, 95],
  ["release", "witness-extra", 5, 95, 90, 95],
  ["release", "runFixed", 10, 90, 80, 95],
  ["release", "sparse", 20, 80, 60, 95],
  ["release", "pool", 40, 60, 20, 95],
  ["release", "base", 20, 20, 0, 95],
]);
assert.deepEqual(witnessUnshadowed.events, [
  ["acquire", "base", 20, 0, 20, 20],
  ["acquire", "pool", 40, 20, 60, 60],
  ["choose", "adaptiveSparse", 40, 20],
  ["acquire", "sparse", 20, 60, 80, 80],
  ["acquire", "runFixed", 10, 80, 90, 90],
  ["release", "pool", 40, 90, 50, 90],
  ["choose", "witnessExtra", 50, 0, 50, 25],
  ["acquire", "witness-extra", 25, 50, 75, 90],
  ["refuse", "pool", 40, 75, 115, 100],
  ["release", "witness-extra", 25, 75, 50, 90],
  ["release", "runFixed", 10, 50, 40, 90],
  ["release", "sparse", 20, 40, 20, 90],
  ["release", "base", 20, 20, 0, 90],
]);
assert.deepEqual(witnessShadowed.events, [
  ["acquire", "base", 20, 0, 20, 20],
  ["acquire", "pool", 40, 20, 60, 60],
  ["choose", "adaptiveSparse", 40, 20],
  ["acquire", "sparse", 20, 60, 80, 80],
  ["acquire", "runFixed", 10, 80, 90, 90],
  ["release", "pool", 40, 90, 50, 90],
  ["choose", "witnessExtra", 50, 40, 10, 5],
  ["acquire", "witness-extra", 5, 50, 55, 90],
  ["acquire", "pool", 40, 55, 95, 95],
  ["release", "witness-extra", 5, 95, 90, 95],
  ["release", "pool", 40, 90, 50, 95],
  ["release", "runFixed", 10, 50, 40, 95],
  ["release", "sparse", 20, 40, 20, 95],
  ["release", "base", 20, 20, 0, 95],
]);
for (const value of [
  original,
  naive,
  preserved,
  witnessOriginal,
  witnessUnshadowed,
  witnessShadowed,
]) {
  assert.equal(value.usedAfterCleanup, 0);
  assert.equal(value.errorCount, value.ok ? 0 : 1);
}
const result = {
  scope:
    "Pure synthetic arithmetic ledger; NOT bridge/native renderer integration or actual-document/effect evidence.",
  constants: { cap: CAP, base: BASE, nominalP: P, runFixed: FIXED },
  publicReferenceOnly: {
    file: "lib/trace/record-extract/two-pass-pixel-bridge.ts",
    sourceSHA: "2044b02a5a7bb043b65611a65dded78c6bc4f13c2411e36e16afcbee7fa6fbb5",
    adaptiveWorkspace: 2142,
    adaptiveSparseHeadroom: 2276,
    witnessHintHeadroom: 1353,
    witnessSelectionHeadroom: 1371,
  },
  interpretation: [
    "Omitting setup P changes sparse selection20->40 and makes later P acquisition project110>100. Original90 succeeds.",
    "Preserving setup P and selection, then releasing while idle and reacquiring for active work, preserves sparse20 and active90 in this toy schedule.",
    "Idle headroom without a shadow changes witness extra5->25; later P acquisition projects115 and refuses. Shadow40 restores original hint10, extra5 and lease5.",
    "A shadow is used only for selection in this model; actual acquisitions still use the real ledger. No cap, debt or failed-request refund is changed.",
    "Refusal events record used at admission (70/75); usedAtCatch is the propagated catch point and can be lower after a witness finally-release.",
    "All variants use independent ledger factories; original premises are asserted first; complete chronological traces and exact lease/error/cleanup assertions are included.",
    "This counterexample shows that a naive schedule rewrite can change adaptive choices. It does not prove any proposed full bridge lifetime implementation safe or performant.",
  ],
  poolCases: { original, naiveOmission: naive, preserveSetupThenIdleRelease: preserved },
  witnessCases: {
    original: witnessOriginal,
    idleWithoutShadow: witnessUnshadowed,
    idleWithShadow: witnessShadowed,
  },
  assertions: "PASS",
};
await writeFile(RESULT, JSON.stringify(result, null, 2) + "\n");
console.log(
  JSON.stringify({
    status: "PASS",
    result: RESULT,
    poolChoices: [20, 40, 20],
    witnessLeases: [5, 25, 5],
  }),
);
