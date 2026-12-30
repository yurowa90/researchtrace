// TEST ONLY: independently specified empty liberal-table geometry, with no real PDF data.
import test from "node:test";
import assert from "node:assert/strict";
import { parseRecord } from "../lib/trace/record-extract/parse.ts";
import { ruledRecordFixture, ruledText } from "./fixtures/record-extract/ruled-corpus.mjs";

const xs = [0.04, 0.1, 0.24, 0.52, 0.64, 0.84, 0.96];
const summaryXs = [0.04, 0.52, 0.64, 0.84, 0.96];
const near = (a, b) => Math.abs(a - b) < 1e-8;
const blocked = (result) => result.issues.some((issue) => issue.severity === "blocking");
const expected = [
  [1, 1, "가상 수학", 4, "A", 2, 90, 70],
  [1, 1, "가상 과학", 3, "B", 3, 82, 74],
  [1, 1, "가상 체육", 2, "B", null, null, null],
];
const values = (result) =>
  result.data.grades.map((grade) => [
    grade.grade,
    grade.semester,
    grade.subject,
    grade.credits,
    grade.achievement,
    grade.rank,
    grade.rawScore,
    grade.subjectMean,
  ]);
const withoutActivityIds = (rows) =>
  rows.map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== "id")));
function runUnchanged(f) {
  const before = JSON.stringify(f),
    result = parseRecord(f.pages, f.context);
  assert.equal(JSON.stringify(f), before);
  return result;
}
const baseline = runUnchanged(ruledRecordFixture());
assert.equal(blocked(baseline), false);

function rectangle(page, x0, y0, x1, y1) {
  page.structure.rules.push(
    { x0, y0, x1, y1: y0 },
    { x0: x1, y0, x1, y1 },
    { x0: x1, y0: y1, x1: x0, y1 },
    { x0, y0: y1, x1: x0, y1: y0 },
  );
}
function fixture({ summary = true, missingTotalCell = false, reversed = false } = {}) {
  const f = ruledRecordFixture(),
    page = f.pages[1];
  page.items = page.items.filter((item) => !(item.y >= 0.485 && item.y + item.height <= 0.53));
  if (summary) {
    for (let index = 0; index < summaryXs.length - 1; index++) {
      if (missingTotalCell && index === 1) continue;
      rectangle(page, summaryXs[index], 0.53, summaryXs[index + 1], 0.55);
    }
    ruledText(page, "이수학점합계", 0.046, 0.5345, 0.15, 0.011);
  }
  if (reversed) for (const p of f.pages) p.items.reverse();
  return f;
}
function assertIndependent(result) {
  assert.deepEqual(values(result), expected);
  // Paired preservation checks complement the manually specified values above.
  assert.deepEqual(result.data.grades, baseline.data.grades.slice(0, 3));
  assert.equal(
    result.data.grades.some((grade) => grade.subjectGroup === "교양"),
    false,
  );
  assert.equal(
    result.data.grades.some((grade) => grade.credits === 0 || grade.achievement === "P"),
    false,
  );
}
function assertRejected(f, { documentFailure = false, forbidden = ["가상 교양"] } = {}) {
  const result = runUnchanged(f);
  assert.equal(blocked(result), true);
  for (const subject of forbidden)
    assert.equal(
      result.data.grades.some((grade) => grade.subject === subject),
      false,
    );
  if (!documentFailure || result.data.grades.length) assertIndependent(result);
}

for (const reversed of [false, true])
  test(`P8 empty liberal closed body and blank total preserve source values (${reversed ? "reversed" : "forward"})`, () => {
    const result = runUnchanged(fixture({ reversed }));
    assert.equal(blocked(result), false);
    assertIndependent(result);
    assert.deepEqual(result.data.attendance, baseline.data.attendance);
    assert.deepEqual(
      withoutActivityIds(result.data.activities),
      withoutActivityIds(baseline.data.activities),
    );
    assert.equal(result.data.activities.length, 7);
  });

for (const token of ["0", "1", "-", "P"])
  test(`P8 empty liberal refuses literal total ${JSON.stringify(token)} as missing`, () => {
    const f = fixture();
    ruledText(f.pages[1], token, 0.526, 0.5345, 0.012, 0.011);
    assertRejected(f);
  });

function removeVertical(page, x, top, bottom) {
  const removed = page.structure.rules.filter(
    (rule) =>
      near(rule.x0, x) &&
      near(rule.x1, x) &&
      near(Math.min(rule.y0, rule.y1), top) &&
      near(Math.max(rule.y0, rule.y1), bottom),
  );
  assert.ok(removed.length > 0);
  page.structure.rules = page.structure.rules.filter((rule) => !removed.includes(rule));
}
for (const [label, make] of [
  ["missing total cell", () => fixture({ missingTotalCell: true })],
  ["absent summary", () => fixture({ summary: false })],
  [
    "open body edge",
    () => {
      const f = fixture();
      removeVertical(f.pages[1], 0.96, 0.485, 0.53);
      return f;
    },
  ],
  [
    "merged body columns",
    () => {
      const f = fixture();
      removeVertical(f.pages[1], 0.24, 0.485, 0.53);
      return f;
    },
  ],
  [
    "absent closed body cells",
    () => {
      const f = fixture(),
        p = f.pages[1];
      p.structure.rules = p.structure.rules.filter(
        (rule) =>
          !(
            near(rule.x0, rule.x1) &&
            near(Math.min(rule.y0, rule.y1), 0.485) &&
            near(Math.max(rule.y0, rule.y1), 0.53)
          ),
      );
      return f;
    },
  ],
  [
    "open summary edge",
    () => {
      const f = fixture();
      removeVertical(f.pages[1], 0.96, 0.53, 0.55);
      return f;
    },
  ],
  [
    "merged total and remainder cells",
    () => {
      const f = fixture();
      removeVertical(f.pages[1], 0.64, 0.53, 0.55);
      return f;
    },
  ],
  [
    "wrong merged label span",
    () => {
      const f = fixture();
      f.pages[1].structure.rules.push({ x0: 0.24, y0: 0.53, x1: 0.24, y1: 0.55 });
      return f;
    },
  ],
])
  test(`P8 empty liberal requires real closed cells: ${label}`, () => assertRejected(make()));

for (const [label, mutate] of [
  ["residual body item", (p) => ruledText(p, "잔여", 0.3, 0.495, 0.02, 0.01)],
  ["residual summary remainder", (p) => ruledText(p, "잔여", 0.7, 0.534, 0.02, 0.01)],
  ["cross-cell summary item", (p) => ruledText(p, "1", 0.635, 0.5345, 0.02, 0.011)],
  [
    "unregistered label suffix",
    (p) => {
      p.items.find((item) => item.text === "이수학점합계").text = "이수학점합계 임의";
    },
  ],
  ["duplicate label", (p) => ruledText(p, "이수학점합계", 0.046, 0.5345, 0.15, 0.011)],
  [
    "duplicate summary row",
    (p) => {
      for (let index = 0; index < summaryXs.length - 1; index++)
        rectangle(p, summaryXs[index], 0.55, summaryXs[index + 1], 0.565);
      ruledText(p, "이수학점합계", 0.046, 0.552, 0.15, 0.011);
    },
  ],
])
  test(`P8 empty liberal rejects ${label}`, () => {
    const f = fixture();
    mutate(f.pages[1]);
    assertRejected(f);
  });

for (const [region, bbox] of [
  ["body", [0.3, 0.495, 0.02, 0.01]],
  ["total", [0.54, 0.534, 0.02, 0.01]],
  ["remainder", [0.7, 0.534, 0.02, 0.01]],
])
  for (const evidence of ["visible textPaint", "hidden textPaint", "image", "hazard", "fill"])
    test(`P8 empty liberal rejects item-free ${evidence} in ${region}`, () => {
      const f = fixture(),
        p = f.pages[1];
      if (evidence === "image") {
        p.hasImages = true;
        p.structure.images.push({
          page: 2,
          kind: "image",
          x: bbox[0],
          y: bbox[1],
          width: bbox[2],
          height: bbox[3],
        });
      } else if (evidence === "hazard") p.structure.hazards.push({ bbox, reason: "unknown" });
      else if (evidence === "fill") p.structure.paints.push({ bbox, order: 99 });
      else
        p.structure.textPaints.push({ bbox, order: 99, visible: evidence === "visible textPaint" });
      assertRejected(f, { documentFailure: true });
    });

for (const evidence of ["none", "visible textPaint", "hidden textPaint", "hazard"])
  test(`P8 empty liberal rejects separated closed columns with gap evidence: ${evidence}`, () => {
    const f = fixture(),
      p = f.pages[1];
    for (const rule of p.structure.rules) {
      const lo = Math.min(rule.x0, rule.x1),
        hi = Math.max(rule.x0, rule.x1);
      if (
        near(rule.y0, rule.y1) &&
        rule.y0 >= 0.45 &&
        rule.y0 <= 0.53 &&
        near(lo, 0.1) &&
        near(hi, 0.24)
      ) {
        if (near(rule.x0, 0.24)) rule.x0 = 0.23;
        if (near(rule.x1, 0.24)) rule.x1 = 0.23;
      }
    }
    p.structure.rules.push(
      { x0: 0.23, y0: 0.45, x1: 0.23, y1: 0.485 },
      { x0: 0.23, y0: 0.485, x1: 0.23, y1: 0.53 },
    );
    const bbox = [0.234, 0.495, 0.002, 0.01];
    if (evidence === "hazard") p.structure.hazards.push({ bbox, reason: "unknown" });
    else if (evidence !== "none")
      p.structure.textPaints.push({ bbox, order: 99, visible: evidence === "visible textPaint" });
    assertRejected(f);
  });

function addLiberalCourse(page, subject, credits) {
  const row = ["1", "교양", subject, credits, "P", ""];
  row.forEach((text, index) => {
    if (text)
      ruledText(
        page,
        text,
        xs[index] + 0.006,
        0.5005,
        Math.min(xs[index + 1] - xs[index] - 0.012, [...text].length * 0.006),
        0.011,
      );
  });
}
function precedingPFixture({ lastCourse = false } = {}) {
  const f = ruledRecordFixture(),
    p = f.pages[1];
  p.items = p.items.filter((item) => item.y < 0.485 || item.y >= 0.92);
  p.structure.rules = p.structure.rules.filter(
    (rule) => Math.max(rule.y0, rule.y1) <= 0.53 + 1e-8 || Math.min(rule.y0, rule.y1) >= 0.92,
  );
  addLiberalCourse(p, "가상 교양가", "4");
  const next = fixture().pages[1];
  next.items = next.items.filter((item) => item.y >= 0.425);
  next.structure.rules = next.structure.rules.filter((rule) => Math.min(rule.y0, rule.y1) >= 0.45);
  ruledText(next, "[1학년]", 0.04, 0.04, 0.12, 0.011);
  if (lastCourse) {
    addLiberalCourse(next, "가상 교양나", "3");
    ruledText(next, "7", 0.526, 0.5345, 0.012, 0.011);
  }
  f.pages.splice(2, 0, next);
  f.pages.forEach((page, index) => {
    page.page = index + 1;
    for (const item of page.items)
      if (near(item.x, 0.5) && near(item.y, 0.933)) item.text = `${page.page} / 4`;
  });
  return f;
}
test("P8 preceding-P rejection fixture has a valid literal four-plus-three control", () => {
  const result = runUnchanged(precedingPFixture({ lastCourse: true }));
  assert.equal(blocked(result), false);
  assert.deepEqual(values(result), [
    ...expected,
    [1, 1, "가상 교양가", 4, "P", null, null, null],
    [1, 1, "가상 교양나", 3, "P", null, null, null],
  ]);
  assert.deepEqual(result.data.grades.slice(0, 3), baseline.data.grades.slice(0, 3));
  assert.deepEqual(
    result.data.grades.slice(3).map((grade) => grade.sourceRef.map((ref) => ref.page)),
    [[2], [3]],
  );
});
test("P8 empty last liberal table cannot erase a preceding P course or treat its blank total as zero", () => {
  assertRejected(precedingPFixture(), { forbidden: ["가상 교양", "가상 교양가", "가상 교양나"] });
});
