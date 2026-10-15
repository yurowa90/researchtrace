import test from "node:test";
import assert from "node:assert/strict";
import { parseNativeRecord } from "../lib/trace/record-extract/neis-parser.ts";
import { ruledRecordFixture } from "./fixtures/record-extract/ruled-corpus.mjs";
const run = (f) => parseNativeRecord(f.pages, f.context);
const blocked = (r) => r.issues.some((i) => i.severity === "blocking");
function replaceHeaders(f, suffix = "") {
  for (const p of f.pages)
    for (const i of p.items)
      if (i.text === "과 목 / 세부능력 및 특기사항") i.text = "과 목 세부능력 및 특기사항" + suffix;
}
test("P8 exact registered slash-free narrative header preserves every activity and source", () => {
  const baseline = run(ruledRecordFixture());
  const f = ruledRecordFixture();
  replaceHeaders(f);
  const r = run(f);
  assert.equal(blocked(r), false);
  assert.deepEqual(r.data.activities, baseline.data.activities);
});
test("P8 narrative header rejects unregistered suffix rather than substring matching", () => {
  const f = ruledRecordFixture();
  replaceHeaders(f, " 임의추가");
  assert.equal(blocked(run(f)), true);
});
