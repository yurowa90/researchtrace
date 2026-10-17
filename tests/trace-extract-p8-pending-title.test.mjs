// Independent Astra pretests: public synthetic same-cell title line wrapping only.
import test from "node:test";
import assert from "node:assert/strict";
import { parseNativeRecord } from "../lib/trace/record-extract/neis-parser.ts";
import { ruledRecordFixture, ruledText } from "./fixtures/record-extract/ruled-corpus.mjs";
const run = (f) => parseNativeRecord(f.pages, f.context);
const blocking = (r) => r.issues.some((i) => i.severity === "blocking");
const subjects = (r) => r.data.activities.filter((a) => a.kind === "subject");
function fixture(lines, next = []) {
  const f = ruledRecordFixture();
  f.pages[1].items = f.pages[1].items.filter((i) => !(i.y >= 0.605 && i.y < 0.88));
  f.pages[2].items = f.pages[2].items.filter((i) => !(i.y >= 0.085 && i.y < 0.18));
  lines.forEach((s, i) => ruledText(f.pages[1], s, 0.046, 0.63 + i * 0.03, 0.72));
  next.forEach((s, i) => ruledText(f.pages[2], s, 0.046, 0.11 + i * 0.03, 0.72));
  return f;
}
test("P8 pending title joins one same-cell body with exact combined source range", () => {
  const r = run(fixture(["(1학기) 가상 수학:", "자료를 비교함.", "결론: 결과를 설명함."]));
  assert.equal(blocking(r), false);
  const rows = subjects(r);
  assert.equal(rows.length, 1);
  assert.deepEqual(
    [rows[0].subject, rows[0].semester, rows[0].credits, rows[0].text],
    ["가상 수학", 1, 4, "자료를 비교함.\n결론: 결과를 설명함."],
  );
  assert.equal(rows[0].sourcePage, "2");
  assert.equal(rows[0].sourceRef.length, 1);
  const ref = rows[0].sourceRef[0];
  assert.equal(ref.page, 2);
  for (const [i, x] of [0.046, 0.63, 0.72, 0.071].entries())
    assert.ok(Math.abs(ref.bbox[i] - x) < 1e-12);
});
test("P8 pending title without explicit semester never infers semester or credits", () => {
  const r = run(fixture(["가상 수학:", "자료를 비교함."]));
  assert.equal(blocking(r), false);
  const rows = subjects(r);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].semester, null);
  assert.equal(rows[0].credits, null);
  assert.equal(rows[0].text, "자료를 비교함.");
});
for (const [name, lines] of [
  ["empty body", ["(1학기) 가상 수학:"]],
  ["explicit year boundary", ["(1학기) 가상 수학:", "[2학년]", "자료를 비교함."]],
  ["unregistered title", ["(1학기) 미등록 과목:", "자료를 비교함."]],
  ["joint title", ["가상 수학·가상 과학:", "자료를 비교함."]],
  ["unknown colon label", ["가상 수학:", "미확인표지: 자료를 비교함."]],
  ["orphan body", ["자료를 비교함."]],
])
  test("P8 pending narrative rejects " + name, () => {
    const r = run(fixture(lines));
    assert.equal(blocking(r), true);
    assert.ok(r.issues.some((issue) => issue.code === "CONTINUATION_AMBIGUOUS"));
    assert.equal(subjects(r).length, 0);
  });
test("P8 new registered title never supplies an earlier pending title body", () => {
  const r = run(fixture(["(1학기) 가상 수학:", "가상 과학: 생태 자료를 비교함."]));
  assert.equal(blocking(r), true);
  assert.ok(r.issues.some((issue) => issue.code === "CONTINUATION_AMBIGUOUS"));
  assert.equal(
    subjects(r).some((a) => a.subject === "가상 수학"),
    false,
  );
});
test("P8 pending title cannot acquire body from another page", () => {
  const r = run(fixture(["(1학기) 가상 수학:"], ["자료를 비교함."]));
  assert.equal(blocking(r), true);
  assert.ok(r.issues.some((issue) => issue.code === "CONTINUATION_AMBIGUOUS"));
  assert.equal(subjects(r).length, 0);
});
test("P8 pending title cannot cross a closed cell boundary", () => {
  const f = fixture(["(1학기) 가상 수학:", "자료를 비교함."]);
  f.pages[1].structure.rules.push({ x0: 0.04, y0: 0.655, x1: 0.96, y1: 0.655 });
  const r = run(f);
  assert.ok(r.issues.some((issue) => issue.code === "TABLE_UNRECOGNIZED"));
  assert.equal(blocking(r), true);
  assert.ok(r.issues.some((issue) => issue.code === "CONTINUATION_AMBIGUOUS"));
  assert.equal(subjects(r).length, 0);
});
test("P8 split colon label remains blocking", () => {
  const r = run(fixture(["(1학기) 가상 수학:", "자료를 비교함.", "결론", ": 결과를 설명함."]));
  assert.equal(blocking(r), true);
  assert.ok(r.issues.some((issue) => issue.code === "CONTINUATION_AMBIGUOUS"));
});

test("P8 pending title skips whitespace-only line before same-cell body", () => {
  const r = run(fixture(["(1학기) 가상 수학:", "   ", "자료를 비교함."]));
  assert.equal(blocking(r), false);
  const rows = subjects(r);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].text, "자료를 비교함.");
});
