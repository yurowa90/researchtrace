// Test-oracle conformance only. No product, renderer, PDF or native helper runs.
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import vm from "node:vm";

const ts = createRequire(import.meta.url)("typescript");
const text = await readFile(
  new URL("./fixtures/record-extract/backdrop-browser-harness.mjs", import.meta.url),
  "utf8",
);
const tree = ts.createSourceFile("h.mjs", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
const matches = [];
function walk(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(tree) === "classifyTail")
    matches.push(node.initializer.getText(tree));
  ts.forEachChild(node, walk);
}
walk(tree);
assert.equal(matches.length, 1, "ORACLE_SETUP: one actual classifier body required");
const rows = (v) => v.events.map((e, i) => ({ ...e, i }));
const leaseRows = (v) =>
  rows(v).filter((e) => ["backdrop-acquire", "backdrop-refund"].includes(e.tag));

function createClassifier(logs) {
  return vm.runInNewContext(`(${matches[0]})`, {
    assert,
    rows,
    leaseRows,
    activeAmount: () => 20,
    LIMIT: "PDF_RASTER_LIMIT",
    RED: (value) => value,
    console: { log: (...args) => logs.push(args) },
    successful() {
      throw Error("unexpected success");
    },
    sameOutputs() {
      throw Error("unexpected success");
    },
  });
}
function example() {
  const target = {
    i: 0,
    type: "reserve",
    tag: "backdrop-acquire",
    paintId: 1,
    bytes: 20,
    resident: 10,
    maxPeak: 30,
    ok: true,
  };
  return {
    target,
    value: {
      failure: "PDF_RASTER_LIMIT",
      issued: false,
      events: [
        target,
        { type: "cand-before", paintId: 2, resident: 11 },
        {
          type: "reserve",
          tag: "backdrop-acquire",
          paintId: 2,
          bytes: 20,
          resident: 11,
          maxPeak: 30,
          ok: false,
          obs: false,
          sup: false,
          held: 0,
          ready: false,
          win: true,
        },
      ],
    },
  };
}
test("active peak oracle: accept a distinct later acquisition refusal without claiming completion", () => {
  const logs = [],
    classify = createClassifier(logs),
    { target, value } = example();
  classify(value, target, 30, null);
  assert.equal(logs[0][0], "ACTIVE_PEAK_DISTINCT_LATER_ACQUIRE_UNFINISHABLE_AT_FIXED_CAP");
  assert.equal(value.issued, false);
});
for (const [name, mutate] of [
  [
    "same target retry",
    (value) => {
      value.events[2].paintId = 1;
    },
  ],
  [
    "helper created after denial",
    (value) => {
      value.events.push({ type: "support-create" });
    },
  ],
  [
    "cap restored",
    (value) => {
      value.events[2].maxPeak = 31;
    },
  ],
  [
    "partial result issued",
    (value) => {
      value.issued = true;
    },
  ],
  [
    "request still fits cap",
    (value) => {
      value.events[2].resident = 10;
    },
  ],
  [
    "refund after denial",
    (value) => {
      value.events.push({ type: "release", tag: "backdrop-refund" });
    },
  ],
  [
    "native read after denial",
    (value) => {
      value.events.push({ type: "read-native" });
    },
  ],
  [
    "nonzero held lease",
    (value) => {
      value.events[2].held = 1;
    },
  ],
  [
    "ready lease",
    (value) => {
      value.events[2].ready = true;
    },
  ],
  [
    "closed backdrop window",
    (value) => {
      value.events[2].win = false;
    },
  ],
  [
    "wrong active amount",
    (value) => {
      value.events[2].bytes = 21;
    },
  ],
  [
    "missing candidate boundary",
    (value) => {
      value.events.splice(1, 1);
    },
  ],
  [
    "late candidate boundary",
    (value) => {
      const candidate = value.events.splice(1, 1)[0];
      value.events.push(candidate);
    },
  ],
  [
    "intervening reserve",
    (value) => {
      value.events.splice(2, 0, { type: "reserve", bytes: 0, resident: 11, maxPeak: 30, ok: true });
    },
  ],
  [
    "earlier paint identifier",
    (value) => {
      value.events[2].paintId = 0;
    },
  ],
])
  test(`active peak oracle refuses ${name}`, () => {
    const classify = createClassifier([]),
      { target, value } = example();
    mutate(value);
    assert.throws(() => classify(value, target, 30, null));
  });
test("active peak oracle: local row-copy model uses stable positions, not regenerated identities", () => {
  // This last test models row copying locally; classifier tests above execute the actual extracted body.
  const history = {
    events: [
      { tag: "backdrop-refund", type: "release" },
      { tag: "backdrop-acquire", type: "reserve" },
    ],
  };
  const last = leaseRows(history)[1];
  assert.equal(leaseRows(history).indexOf(last), -1);
  assert.equal(
    leaseRows(history).some((e) => e.i > last.i && e.type === "release"),
    false,
  );
});
