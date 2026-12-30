// Pure public test-oracle counterexamples. No product, browser or PDF loaded.
import assert from "node:assert/strict";
import vm from "node:vm";
import { createHash } from "node:crypto";
const origin = {
  nativeFile: "tests/browser/bridge-backdrop-active-peak.test.mjs",
  nativeSHA: "639f962d0045c9064e4b57c3921fb291a8ad689e1c66275798b2a394f4c17a43",
  harnessFile: "tests/fixtures/record-extract/backdrop-browser-harness.mjs",
  harnessSHA: "d99060e6feb796b783883689d2426f5739389d2b728d5aa1cc4e7294359eed1e",
};
const badExpr =
  'leaseRows(c)\n              .slice(leaseRows(c).indexOf(acq) + 1)\n              .some((e) => e.type === "release")';
const badTail =
  '(\n    v,\n    target,\n    cap,\n    normal,\n    label = "ACTIVE_PEAK_TAIL_UNFINISHABLE_AT_FIXED_CAP",\n  ) => {\n    assert.ok(\n      v.events\n        .filter((e, i) => i >= target.i && e.type === "reserve")\n        .every((e) => e.maxPeak <= cap),\n      RED("cap restored after target"),\n    );\n    if (!v.failure) {\n      successful(v, RED);\n      sameOutputs(v, normal);\n      return;\n    }\n    assert.equal(v.failure, LIMIT, RED("tail failure must be LIMIT"));\n    assert.equal(v.issued, false, RED("tail failure issued partial result"));\n    const denied = rows(v).filter((e) => e.type === "reserve" && !e.ok);\n    assert.equal(denied.length, 1, RED("exactly one tail denial"));\n    const d = denied[0];\n    assert.ok(\n      d.i > target.i && d.tag !== "backdrop-acquire" && d.resident + d.bytes > cap,\n      RED("tail refusal is not later non-acquire"),\n    );\n    console.log(\n      label,\n      JSON.stringify({ stage: d.i, tag: d.tag ?? null, bytes: d.bytes, resident: d.resident, cap }),\n    );\n  }';
const sha = (x) => createHash("sha256").update(x).digest("hex");
assert.equal(sha(badExpr), "5b0ea41de065d1594f2c7a55934f03d548d354b16d521a67b0cbf17925f52cee");
assert.equal(sha(badTail), "aacd721fc53ffb2e6dfbe76ac63262ba6e9c7187021cdd952359f3b3b3c6d50c");
const rows = (v) => v.events.map((e, i) => ({ ...e, i }));
const leaseRows = (v) =>
  rows(v).filter((e) => e.tag === "backdrop-acquire" || e.tag === "backdrop-refund");
const c = {
  events: [
    { type: "reserve", tag: "backdrop-acquire", ok: true },
    { type: "release", tag: "backdrop-refund" },
    { type: "reserve", tag: "backdrop-acquire", ok: false },
  ],
};
const acq = leaseRows(c)[2];
const wrong = new vm.Script(badExpr).runInNewContext({ c, acq, leaseRows });
const correct = leaseRows(c)
  .filter((e) => e.i > acq.i)
  .some((e) => e.type === "release");
assert.equal(leaseRows(c).indexOf(acq), -1);
assert.equal(wrong, true);
assert.equal(correct, false);
const A = 20,
  r0 = 10,
  r1 = 11,
  cap = r0 + A;
assert.equal(r0 + A, cap);
assert.ok(r1 + A > cap);
const v = {
  failure: "PDF_RASTER_LIMIT",
  issued: false,
  events: [
    { type: "cand-before", paintId: 10 },
    {
      type: "reserve",
      tag: "backdrop-acquire",
      paintId: 10,
      resident: r0,
      bytes: A,
      maxPeak: cap,
      ok: true,
    },
    { type: "constructors-returned", paintId: 10 },
    { type: "cand-before", paintId: 11 },
    {
      type: "reserve",
      tag: "backdrop-acquire",
      paintId: 11,
      resident: r1,
      bytes: A,
      maxPeak: cap,
      ok: false,
    },
  ],
};
const context = {
  assert,
  rows,
  LIMIT: "PDF_RASTER_LIMIT",
  RED: (s) => "ORACLE_FALSE_REJECTION: " + s,
  successful: () => {
    throw Error("NOT_SUCCESS");
  },
  sameOutputs: () => {
    throw Error("NOT_SUCCESS");
  },
  console: { log() {} },
};
const classify = new vm.Script("(" + badTail + ")").runInNewContext(context);
let caught;
try {
  classify(v, rows(v)[1], cap, {});
} catch (e) {
  caught = e;
}
assert.match(caught?.message ?? "", /tail refusal is not later non-acquire/);
console.log(
  JSON.stringify({
    status: "PUBLIC_ORACLE_COUNTEREXAMPLES_CONFIRMED",
    indexIdentityFalseRefund: true,
    distinctLaterAcquireFalseRejection: true,
    productLoaded: false,
    nativeExecuted: false,
    origin,
  }),
);
