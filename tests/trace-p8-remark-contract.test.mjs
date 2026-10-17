// Pretests: schema, review helpers and consumers for unresolved remarks. Synthetic only.
import test from "node:test";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import { reviewDataSchema } from "../lib/trace/record-extract/schemas.ts";
import { extractionIssueCodes } from "../lib/trace/record-extract/types.ts";
import * as reviewApi from "../lib/trace/record-extract/review.ts";
import { summarizeGrades } from "../lib/trace/grade-summary.ts";
import { projectCourseAnalysis, courseAnalysisCsv } from "../lib/trace/course-analysis.ts";
import { projectStudentGrades } from "../lib/trace/student-grade-service.ts";
import { emptyReviewData } from "../lib/trace/review-model.ts";

const CANARY = "CANARY가상비고7Q";
const SOURCE = {
  attachmentId: "attach-0001",
  sha256: "a".repeat(64),
  page: 1,
  bbox: [0.1, 0.1, 0.2, 0.1],
  method: "pdf-text",
  extractorVersion: "TRACE-extract-1",
  layoutVersion: "TRACE-nais-1",
};
const ACK_INPUT = {
  attachmentId: SOURCE.attachmentId,
  sha256: SOURCE.sha256,
  extractorVersion: SOURCE.extractorVersion,
  layoutVersion: SOURCE.layoutVersion,
  baseDataRevision: 0,
};
const base = (over = {}) => ({
  id: "grade-a",
  grade: 1,
  semester: 1,
  subject: "가상 수학",
  subjectGroup: "수학",
  credits: 4,
  scale: "rank5",
  rank: 2,
  achievement: "A",
  rawScore: 70,
  major: false,
  recommended: false,
  core: false,
  sourcePage: "1",
  sourceRef: [structuredClone(SOURCE)],
  creditUnit: "credit",
  rawValues: { rawScore: "70.0" },
  valueStates: { rawScore: "value" },
  ...over,
});
const held = (remark = CANARY) => ({
  remarkState: "unresolved",
  rawValues: { rawScore: "70.0", remark },
});
const plain = (g) => {
  const row = { ...g, rawValues: { rawScore: "70.0" } };
  delete row.remarkState;
  return row;
};
const v2 = (grades) => ({
  ...emptyReviewData(),
  format: "TRACE-review-data-v2",
  sourceLabel: "TEST ONLY",
  sourceVersion: "synthetic-v2",
  grades,
});
const remarkIssue = (g) => ({
  code: "REMARK_UNRESOLVED",
  severity: "warning",
  path: `grades/${g.id}/remark`,
  sources: structuredClone(g.sourceRef),
});
const A = base(held());
const B = base({ id: "grade-b", subject: "가상 과학", subjectGroup: "과학", credits: 3, rank: 3 });
const C = base({ id: "grade-c", semester: 2, credits: 2, rank: 1, major: true });
const D = base({
  id: "grade-d",
  grade: 2,
  subject: "가상 과학",
  subjectGroup: "과학",
  credits: 2,
  rank: 4,
});
const ROWS = [A, B, C, D],
  PLAIN = ROWS.map(plain);
const CONFIG = {
  grade: "all",
  groups: ["수학"],
  scale: "rank5",
  unit: "credit",
  average: "weighted",
};

// ---- schema ----
test("P8-C1 schema keeps a raw-only remark verbatim with typed unresolved state", () => {
  assert.ok(extractionIssueCodes.includes("REMARK_UNRESOLVED"));
  for (const remark of [
    "가상",
    " 가상 표기\nB ",
    "가".repeat(100),
    `${"가".repeat(49)}\n${"나".repeat(50)}`,
  ]) {
    const parsed = reviewDataSchema.safeParse(v2([base(held(remark))]));
    assert.equal(parsed.success, true, `len ${remark.length}`);
    assert.equal(parsed.data.grades[0].rawValues.remark, remark);
    assert.equal(parsed.data.grades[0].remarkState, "unresolved");
  }
});
test("P8-C2 schema rejects empty/whitespace/101, split, invented-state, sourceless remarks", () => {
  assert.equal(reviewDataSchema.safeParse(v2([base(held())])).success, true, "control");
  const noSource = base(held());
  delete noSource.sourceRef;
  for (const [name, g] of [
    ["empty", base(held(""))],
    ["whitespace-only", base(held(" \n "))],
    ["101 units", base(held(CANARY + "가".repeat(101 - CANARY.length)))],
    ["state without raw", base({ remarkState: "unresolved" })],
    ["raw without state", base({ rawValues: { rawScore: "70.0", remark: CANARY } })],
    ["resolved state", base({ ...held(), remarkState: "resolved" })],
    ["no sourceRef", noSource],
    ["empty sourceRef", base({ ...held(), sourceRef: [] })],
    [
      "valueStates.remark",
      base({ ...held(), valueStates: { rawScore: "value", remark: "value" } }),
    ],
  ]) {
    const parsed = reviewDataSchema.safeParse(v2([g]));
    assert.equal(parsed.success, false, name);
    assert.equal(inspect(parsed.error, { depth: null }).includes(CANARY), false, `${name}: echo`);
  }
  const v1 = { ...v2([base(held())]), format: "TRACE-review-data-v1" };
  assert.equal(reviewDataSchema.safeParse(v1).success, false);
});
test("P8-C2 D4 schema rejects C0 except LF and isolated surrogates without echo", () => {
  assert.equal(
    reviewDataSchema.safeParse(v2([base(held(`${CANARY}\n표기`))])).success,
    true,
    "control",
  );
  const prohibited = [
    ...Array.from({ length: 32 }, (_, n) => n).filter((n) => n !== 10),
    0xd800,
    0xdc00,
  ];
  for (const n of prohibited) {
    const parsed = reviewDataSchema.safeParse(
      v2([base(held(`${CANARY}${String.fromCharCode(n)}표기`))]),
    );
    assert.equal(parsed.success, false, `U+${n.toString(16)}`);
    assert.equal(inspect(parsed.error, { depth: null }).includes(CANARY), false);
  }
});

// ---- review helpers ----
test("P8-C3 mandatory issues are derived from typed rows; generic keys skip them", () => {
  const c = base({
    id: "grade-c",
    subject: "가상 체육",
    subjectGroup: "체육",
    ...held("가상개설\n표기"),
  });
  assert.deepEqual(reviewApi.remarkIssues(v2([A, B, c])), [remarkIssue(A), remarkIssue(c)]);
  const generic = {
    code: "ROW_SCALE_EXCEPTION",
    severity: "warning",
    path: "grades/grade-b/scale",
    sources: [SOURCE],
  };
  assert.deepEqual(reviewApi.warningConfirmationKeys({ issues: [remarkIssue(A), generic] }), [
    "1/ROW_SCALE_EXCEPTION/grades/grade-b/scale",
  ]);
  assert.deepEqual(
    reviewApi.requiredExtractionFields(v2([A, c])),
    reviewApi.requiredExtractionFields(v2([plain(A), plain(c)])),
  );
});
test("P8-C4 ack keys bind raw text, row values, source, versions and base revision", async () => {
  const c = base({
    id: "grade-c",
    subject: "가상 체육",
    subjectGroup: "체육",
    ...held("가상개설\n표기"),
  });
  const keys = await reviewApi.remarkAcknowledgementKeys(v2([A, c]), ACK_INPUT);
  assert.equal(keys.length, 2);
  assert.deepEqual(keys, [...keys].sort());
  for (const k of keys) assert.match(k, /^remark\/grade-(a|c)\/[A-Za-z0-9_-]{43,64}$/);
  assert.equal(keys.join("\n").includes(CANARY), false);
  const keyOf = async (rows, input = ACK_INPUT, id = "grade-a") =>
    (await reviewApi.remarkAcknowledgementKeys(v2(rows), input)).find((k) =>
      k.startsWith(`remark/${id}/`),
    );
  const original = await keyOf([A, c]);
  for (const [name, rows, input] of [
    ["remark trailing space", [base(held(CANARY + " ")), c]],
    ["rank value", [{ ...A, rank: 3 }, c]],
    ["source bbox", [{ ...A, sourceRef: [{ ...SOURCE, bbox: [0.1, 0.1, 0.2, 0.2] }] }, c]],
    ["base revision", [A, c], { ...ACK_INPUT, baseDataRevision: 1 }],
    ["sha256", [A, c], { ...ACK_INPUT, sha256: "b".repeat(64) }],
    ["attachment", [A, c], { ...ACK_INPUT, attachmentId: "attach-0002" }],
    ["extractor version", [A, c], { ...ACK_INPUT, extractorVersion: "TRACE-extract-2" }],
    ["layout version", [A, c], { ...ACK_INPUT, layoutVersion: "TRACE-nais-2" }],
  ])
    assert.notEqual(await keyOf(rows, input), original, name);
  assert.equal(
    await keyOf([{ ...A, rank: 3 }, c], ACK_INPUT, "grade-c"),
    await keyOf([A, c], ACK_INPUT, "grade-c"),
  );
  assert.equal(await keyOf([Object.fromEntries(Object.entries(A).reverse()), c]), original);
});
test("P8-C7 D5 unresolved membership holds metrics even outside chosen unit or scale", () => {
  for (const config of [
    { ...CONFIG, unit: "unit" },
    { ...CONFIG, scale: "rank9" },
  ]) {
    const result = projectCourseAnalysis(ROWS, config);
    assert.equal(result.semesters[0].all.held, true);
    assert.equal(result.semesters[0].all.display, "보류");
    assert.equal(result.semesters[0].all.mean, null);
    assert.equal(result.semesters[0].related.held, true);
    assert.equal(result.totals.credit.held, true);
    assert.equal(result.totals.unit.held, true);
    assert.equal(result.heldCount, 1);
  }
  const unrelated = projectCourseAnalysis(ROWS, { ...CONFIG, groups: ["과학"] });
  assert.equal(unrelated.semesters[0].all.held, true);
  assert.equal(unrelated.semesters[0].related.held, false);
  assert.equal(unrelated.semesters[0].related.display, "3.00");
  const otherGrade = projectCourseAnalysis(ROWS, { ...CONFIG, grade: "2" });
  assert.equal(otherGrade.heldCount, 0);
  assert.equal(otherGrade.totals.credit.held, false);
  assert.deepEqual(
    otherGrade.rows.map((r) => r.row),
    [D],
  );
});
test("P8-C6 held row with not-calculated rank retains numbers and value state", () => {
  const g = base({
    ...held(),
    rank: null,
    valueStates: { rawScore: "value", rank: "not-calculated" },
  });
  const result = summarizeGrades([g, B]);
  assert.equal(result.semesters[0].held, true);
  assert.equal(result.semesters[0].display, "보류");
  assert.equal(result.cumulative.average, null);
  assert.deepEqual(result.rows, [g, B]);
  assert.equal(
    result.semesters[0].excludedCount,
    summarizeGrades([plain(g), B]).semesters[0].excludedCount,
  );
});
test("P8-C5 re-extraction and CSV helpers surface remark transitions", () => {
  const plainA = plain(A),
    changed = base(held("가상 대체"));
  assert.deepEqual(reviewApi.removedExtractionRows(v2([plainA]), v2([A])), ["grades/grade-a"]);
  assert.deepEqual(reviewApi.removedExtractionRows(v2([A]), v2([plainA])), ["grades/grade-a"]);
  assert.deepEqual(reviewApi.removedExtractionRows(v2([A]), v2([changed])), []);
  assert.deepEqual(reviewApi.changedRemarkRows(v2([A]), v2([changed])), ["grades/grade-a"]);
  assert.deepEqual(reviewApi.changedRemarkRows(v2([plainA]), v2([A])), ["grades/grade-a"]);
  assert.deepEqual(reviewApi.changedRemarkRows(v2([A]), v2([A])), []);
  const stateLost = { ...A };
  delete stateLost.remarkState;
  assert.equal(reviewApi.losesExtendedFields(v2([A]), v2([stateLost])), true);
  const csvRow = { ...plainA, id: "csv-1" };
  delete csvRow.sourceRef;
  assert.equal(reviewApi.changesUnresolvedRemark(v2([A]), v2([csvRow])), true);
  assert.equal(reviewApi.changesUnresolvedRemark(v2([A]), v2([changed])), true);
  assert.equal(reviewApi.changesUnresolvedRemark(v2([A]), v2([structuredClone(A)])), false);
  assert.equal(reviewApi.changesUnresolvedRemark(v2([A]), v2([])), false);
});

// ---- consumers ----
test("P8-C6 grade summary holds only points containing an unresolved row", () => {
  const before = summarizeGrades(PLAIN),
    after = summarizeGrades(ROWS);
  assert.equal(before.semesters[0].display, "2.43", "harness");
  assert.deepEqual(after.semesters[0], {
    ...before.semesters[0],
    numerator: null,
    denominator: null,
    exactNumerator: null,
    exactDenominator: null,
    average: null,
    display: "보류",
    totalCredits: null,
    held: true,
  });
  for (const i of [1, 2, 3, 4, 5])
    assert.deepEqual(after.semesters[i], { ...before.semesters[i], held: false });
  assert.deepEqual([after.cumulative.held, after.cumulative.average], [true, null]);
  assert.equal(after.heldCount, 1);
  assert.deepEqual(after.rows, ROWS);
  assert.deepEqual(summarizeGrades(ROWS, "major").cumulative, {
    ...summarizeGrades(PLAIN, "major").cumulative,
    held: false,
  });
});
test("P8-C7 course analysis: affected averages/credits/ratios null+held, others unchanged", () => {
  const before = projectCourseAnalysis(PLAIN, CONFIG),
    after = projectCourseAnalysis(ROWS, CONFIG);
  assert.equal(before.semesters[0].all.display, "2.43", "harness");
  const heldMetric = (m) => ({
    ...m,
    mean: null,
    display: "보류",
    exactNumerator: null,
    exactDenominator: null,
    totalCredits: null,
    averageCredits: null,
    held: true,
  });
  const s = before.semesters[0];
  assert.deepEqual(after.semesters[0].all, heldMetric(s.all));
  assert.deepEqual(after.semesters[0].related, heldMetric(s.related));
  assert.deepEqual(after.semesters[0].groups[0], heldMetric(s.groups[0]));
  for (const i of [1, 2, 3, 4, 5])
    for (const k of ["all", "related"])
      assert.deepEqual(
        after.semesters[i][k],
        { ...before.semesters[i][k], held: false },
        `${i}/${k}`,
      );
  const heldTotal = (t) => ({ ...t, total: null, related: null, share: null, held: true });
  assert.deepEqual(after.years[0].totals.credit, heldTotal(before.years[0].totals.credit));
  assert.deepEqual(after.years[1].totals.credit, { ...before.years[1].totals.credit, held: false });
  assert.deepEqual(after.totals.credit, heldTotal(before.totals.credit));
  assert.equal(after.totals.unit.held, true, "D5 membership policy");
  assert.deepEqual(after.years[0].groups, [
    { ...before.years[0].groups[0], held: false },
    { group: "수학", credit: null, unit: null, held: true },
  ]);
  assert.deepEqual(
    after.rows.map((r) => r.held),
    [true, false, false, false],
  );
  assert.deepEqual(after.rows[0].row, A);
  assert.equal(after.heldCount, 1);
  assert.equal(after.excludedCount, before.excludedCount);
});
test("P8-C8 course CSV marks held semester and leaves unaffected lines identical", () => {
  const before = courseAnalysisCsv(projectCourseAnalysis(PLAIN, CONFIG)).split("\r\n");
  const after = courseAnalysisCsv(projectCourseAnalysis(ROWS, CONFIG)).split("\r\n");
  const lines = (csv, label) => csv.filter((l) => l.startsWith(`"${label}",`));
  assert.ok(
    lines(before, "1-1").some((l) => l.includes('"2.43"')),
    "harness",
  );
  assert.equal(
    lines(after, "1-1").some((l) => l.includes("2.43") || l.includes("2.428")),
    false,
  );
  assert.ok(lines(after, "1-1").some((l) => l.includes('"보류"')));
  assert.deepEqual(lines(after, "1-2"), lines(before, "1-2"));
});
test("guard: student projection never carries remark, state or source", () => {
  const out = projectStudentGrades(ROWS);
  assert.deepEqual(out, projectStudentGrades(PLAIN));
  assert.equal(inspect(out, { depth: null }).includes(CANARY), false);
  for (const r of out)
    for (const k of ["rawValues", "remarkState", "sourceRef", "id"]) assert.equal(k in r, false);
});
test("guard: teacher-only course CSV retains the literal raw remark in 원문 표기 (D7)", () => {
  const remark = `${CANARY}\n표기A`,
    g = base(held(remark));
  const csv = courseAnalysisCsv(projectCourseAnalysis([g], CONFIG));
  assert.ok(csv.includes('"원문 표기"'));
  const record = csv.split("\r\n").find((line) => line.startsWith('"grade-a",'));
  assert.ok(record);
  assert.ok(record.includes(JSON.stringify(g.rawValues).replaceAll('"', '""')));
});

test("P8-C7 group totals remain held when an unresolved member has unknown credits", () => {
  const unknown = { ...A, creditUnit: null };
  const sameGroup = { ...C, semester: 1 };
  const result = projectCourseAnalysis([unknown, sameGroup, B], CONFIG);
  const math = result.years[0].groups.find((g) => g.group === "수학");
  const science = result.years[0].groups.find((g) => g.group === "과학");
  assert.equal(result.rows[0].creditExclusion, "단위·학점 구분 미확인");
  assert.deepEqual(math, { group: "수학", held: true, credit: null, unit: null });
  assert.equal(science.held, false);
  assert.equal(science.credit, 3);
});

test("P8 remark acknowledgement matches schema-normalized row text without trimming raw remark", async () => {
  const dirty = v2([{ ...A, subject: ` ${A.subject} `, sourcePage: " 1 " }]);
  const clean = reviewDataSchema.parse(dirty);
  assert.equal(clean.grades[0].subject, A.subject);
  assert.deepEqual(
    await reviewApi.remarkAcknowledgementKeys(dirty, ACK_INPUT),
    await reviewApi.remarkAcknowledgementKeys(clean, ACK_INPUT),
  );
  const rawChange = structuredClone(clean);
  rawChange.grades[0].rawValues.remark += " ";
  assert.notDeepEqual(
    await reviewApi.remarkAcknowledgementKeys(clean, ACK_INPUT),
    await reviewApi.remarkAcknowledgementKeys(rawChange, ACK_INPUT),
  );
});
