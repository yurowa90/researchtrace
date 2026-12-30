import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import vm from "node:vm";

// Pure caller-contract model. No bridge, renderer, native helper or PDF is loaded.
const proposalPath = new URL(
  "../../../docs/P8_BACKDROP_OPUS_INITIAL_DESIGN_20261027.md",
  import.meta.url,
);
const resultPath = "/tmp/p8-backdrop-unready-refund-counterexample.result.json";
const pinnedProposalSHA256 = "b9c5141a50f21b59cba965121603b27970f56f689c286544126147e9ed463572";
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const proposal = await readFile(proposalPath, "utf8");
assert.equal(sha256(proposal), pinnedProposalSHA256, "SETUP_ERROR: proposal drift");
const matches = [...proposal.matchAll(/   ```ts\n([\s\S]*?)   ```/g)];
const blocks = matches.filter((match) => match[1].includes("const held = backdropHeld;"));
assert.equal(blocks.length, 1, "SETUP_ERROR: expected one exact close body");
// Preserve every byte of the fenced body, including its original indentation.
const exactBody = blocks[0][1];
const expectedBody = [
  "   const held = backdropHeld;",
  "   backdropHeld = 0; // a lease whose disposal throws is stranded, never refunded",
  "   try { backdropObservation?.dispose(); }",
  "   finally { backdropObservation = undefined; backdropSupport?.dispose(); backdropSupport = undefined; }",
  "   if (held) release(held);",
  "",
].join("\n");
assert.equal(exactBody, expectedBody, "SETUP_ERROR: close body changed");
const bodyLineStart = proposal.slice(0, blocks[0].index).split("\n").length + 1;

// Illustrative readiness guard, not a proposed product implementation. Its readiness
// input means BOTH constructors returned normally for this lease. It is not inferred
// from empty caller references. Detaching held still strands actual ledger debt.
const guardedBody =
  "   const ready = backdropReady;\n   backdropReady = false;\n" +
  exactBody.replace("if (held) release(held);", "if (held && ready) release(held);");

function runCase(variant, ready) {
  const body = variant === "exact_proposal" ? exactBody : guardedBody;
  const context = vm.createContext({});
  const source = `
    (() => {
      const P = 80;
      const unrelatedDebt = 100;
      let resident = unrelatedDebt + P;
      let backdropHeld = P;
      let backdropReady = ${ready};
      const calls = [];
      const releases = [];
      // In unready cases this is a supplied caller-contract precondition: a
      // constructor failed before returning a helper, with cleanup unproven.
      // It is NOT evidence from an actual allocation or native constructor.
      let modeledUnreturnedResourceLive = !backdropReady;
      let modeledObservationLive = backdropReady;
      let modeledSupportLive = backdropReady;
      let backdropObservation = backdropReady ? {
        dispose() { calls.push("observation.dispose"); modeledObservationLive = false; }
      } : undefined;
      let backdropSupport = backdropReady ? {
        dispose() { calls.push("support.dispose"); modeledSupportLive = false; }
      } : undefined;
      const release = (amount) => { releases.push(amount); resident -= amount; };
      const snapshot = () => ({
        backdropHeld, backdropReady, resident,
        actualLedgerDebtForP: resident - unrelatedDebt,
        callerHasNoHelper: !backdropObservation && !backdropSupport,
        modeledResourceLive: modeledUnreturnedResourceLive || modeledObservationLive || modeledSupportLive,
        calls: [...calls], releases: [...releases],
      });
      const close = () => {
${body}
      };
      const before = snapshot();
      close();
      const afterFirst = snapshot();
      close();
      const afterSecond = snapshot();
      return { before, afterFirst, afterSecond };
    })()
  `;
  const raw = new vm.Script(source, {
    filename: `caller-contract-${variant}-${ready}.js`,
  }).runInContext(context, { timeout: 1000 });
  return { variant, ready, ...JSON.parse(JSON.stringify(raw)) };
}

const counterexample = runCase("exact_proposal", false);
assert.equal(counterexample.before.callerHasNoHelper, true);
assert.equal(counterexample.before.modeledResourceLive, true);
assert.equal(counterexample.before.backdropHeld, 80);
assert.deepEqual(counterexample.afterFirst.calls, []);
assert.deepEqual(counterexample.afterFirst.releases, [80]);
assert.equal(counterexample.afterFirst.modeledResourceLive, true);
assert.equal(counterexample.afterFirst.actualLedgerDebtForP, 0);
assert.deepEqual(counterexample.afterSecond, counterexample.afterFirst);

const guardedUnready = runCase("readiness_guard_model", false);
assert.equal(guardedUnready.afterFirst.modeledResourceLive, true);
assert.equal(guardedUnready.afterFirst.backdropHeld, 0);
assert.equal(guardedUnready.afterFirst.actualLedgerDebtForP, 80);
assert.deepEqual(guardedUnready.afterFirst.calls, []);
assert.deepEqual(guardedUnready.afterFirst.releases, []);
assert.deepEqual(guardedUnready.afterSecond, guardedUnready.afterFirst);

const positiveControls = ["exact_proposal", "readiness_guard_model"].map((variant) => {
  const result = runCase(variant, true);
  assert.equal(result.before.callerHasNoHelper, false);
  assert.equal(result.afterFirst.modeledResourceLive, false);
  assert.equal(result.afterFirst.actualLedgerDebtForP, 0);
  assert.deepEqual(result.afterFirst.calls, ["observation.dispose", "support.dispose"]);
  assert.deepEqual(result.afterFirst.releases, [80]);
  assert.deepEqual(result.afterSecond, result.afterFirst);
  return result;
});

const report = {
  status: "CALLER_CONTRACT_COUNTEREXAMPLE_CONFIRMED",
  verification:
    "4 VM scenarios passed; each closes twice; exact proposal refunds with unready/unreturned modeled resource",
  node: process.version,
  source: {
    path: proposalPath,
    sha256: pinnedProposalSHA256,
    bodyLineStart,
    exactFencedBodySHA256: sha256(exactBody),
    exactFencedBody: exactBody,
    guardedModelBodySHA256: sha256(guardedBody),
  },
  premise:
    "Supplied contract-possible state: acquire succeeded, construction did not return helpers, cleanup may have failed and an unreturned modeled resource remains live. Native reachability is a separate static/runtime review.",
  evidenceBoundary: {
    callerContractControlFlowExecuted: true,
    productBridgeLoaded: false,
    nativeConstructorExecuted: false,
    nativeLeakDemonstrated: false,
    rendererOrBrowserExecuted: false,
    actualResourceReleaseProved: false,
    refundPrimitiveObserved:
      "Only the VM-owned release primitive and model resident, not a product ledger",
    readinessGuardProves:
      "For supplied ready=false state, no refund occurs; normal ready=true two-dispose success still refunds exactly once",
    readinessGuardDoesNotProve:
      "Product implementation correctness, native cleanup completeness, or correct ready state transitions",
  },
  counterexample,
  guardedUnready,
  positiveControls,
};
await writeFile(resultPath, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  JSON.stringify({
    status: report.status,
    scenarios: 4,
    resultPath,
    bodySHA256: report.source.exactFencedBodySHA256,
  }),
);
