import assert from "node:assert/strict";
import test from "node:test";
import { parseNativeRecord } from "../lib/trace/record-extract/neis-parser.ts";
import { remarkIssues, warningConfirmationKeys } from "../lib/trace/record-extract/review.ts";
import { ruledRecordFixture } from "./fixtures/record-extract/ruled-corpus.mjs";
import { compareClassDrafts } from "../scripts/g34-class-audit.mjs";

// Parse synthetic pages first, then inject a known distribution of review tasks.
// Counts below are the exercise's answer key, never a claim about source accuracy.
const drafts = Array.from({ length: 25 }, (_, index) => {
  const { pages, context } = ruledRecordFixture();
  context.attachmentId = "fixture-attachment-" + index;
  context.sha256 = (index + 1).toString(16).padStart(64, "0");
  const draft = parseNativeRecord(pages, context);
  const { activities, attendance, grades } = draft.data;
  const issue = (code, path, row) =>
    draft.issues.push({ code, path, severity: "warning", sources: row.sourceRef });
  for (const row of attendance) issue("ATTENDANCE_INCOMPLETE", "attendance/" + row.grade, row);
  if (index < 23) activities.push({ ...structuredClone(activities[3]), id: "extra-subject" });
  activities.forEach((row, i) => {
    if (row.kind === "subject" || row.kind === "behavior" || i === 0 || (i === 1 && index < 4))
      issue("TEXT_LENGTH_EXCEEDED", "activities/" + i, row);
  });
  if (index < 11) issue("MISSING_VALUE", "sections/6", activities[1]);
  if (index < 6) {
    activities[0].text += " [이름 가림] 발표함.";
    issue("MISSING_VALUE", "activities/" + activities[0].id + "/redacted_name", activities[0]);
  }
  // Match the documented class volume. Additional synthetic rows do not add warnings.
  const subjectTarget = 23 + Number(index < 2);
  let subjects = activities.filter((row) => row.kind === "subject").length;
  for (let n = grades.length; n < 30 + Number(index < 2); n++) {
    const subject = "가상 과목 " + n;
    grades.push({ ...structuredClone(grades[0]), id: "grade-" + n, subject });
    if (subjects < subjectTarget) {
      subjects++;
      activities.push({ ...structuredClone(activities[3]), id: "subject-" + n, subject });
    }
  }
  for (let n = 0; n < 2 + Number(index < 14); n++)
    activities.push({ ...structuredClone(activities[1]), id: "extra-" + n });
  if (index < 2) {
    grades[0].remarkState = "unresolved";
    grades[0].rawValues.remark = "가상 비고";
    draft.issues.push(...remarkIssues(draft.data));
  }
  return draft;
});

test("G34 preserves warnings per document despite equal local keys and automated checks", () => {
  const localKeys = drafts.flatMap(warningConfirmationKeys);
  assert.equal(localKeys.length, 194);
  assert.ok(new Set(localKeys).size < localKeys.length);
  const copies = structuredClone(drafts).reverse();
  for (const copy of copies) copy.review = { acknowledgedWarnings: localKeys };
  assert.deepEqual(compareClassDrafts(drafts, copies), {
    documents: 25,
    grades: 752,
    attendance: 50,
    activities: 766,
    subject: 577,
    pending: 196,
    groups: {
      attendance: 50,
      subject: 73,
      creative: 29,
      behavior: 25,
      clubBlank: 11,
      masked: 6,
      remark: 2,
    },
    requiresHumanReview: true,
  });
});

test("G34 rejects lost or substituted documents and moved warnings even at unchanged totals", () => {
  for (const edit of [
    (c) => c.pop(),
    (c) => (c[1] = c[0]),
    (c) => (c[1].data.extractionProvenance.sha256 = c[0].data.extractionProvenance.sha256),
    (c) => c[1].issues.push(c[0].issues.pop()),
    (c) => (c[0].issues[0] = c[0].issues[1]),
    (c) => (c[0].issues[0].sources[0].page += 1),
    (c) => (c[0].data.grades[0].rawScore -= 1),
    (c) => (c[0].data.attendance[0].schoolDays -= 1),
    (c) => (c[0].data.activities[3].subject += " 변경"),
    (c) => (c[0].data.activities[3].text += " 변경"),
  ]) {
    const copies = structuredClone(drafts);
    edit(copies);
    assert.throws(() => compareClassDrafts(drafts, copies), /대조/);
  }
});

test("G34 matching invalid drafts cannot hide a missing remark, mask or blocking issue", () => {
  for (const edit of [
    (c) => c.pop(),
    (c) => c[0].issues.pop(),
    (c) => (c[0].issues = c[0].issues.filter((i) => !i.path.endsWith("/redacted_name"))),
    (c) => (c[0].issues[0].severity = "blocking"),
    (c) => (c[0].identity = "unknown"),
    (c) => (c[0].issues[0].sources = c[1].issues[0].sources),
    (c) => (c[0].data.grades[0].sourceRef = c[1].data.grades[0].sourceRef),
  ]) {
    const copies = structuredClone(drafts);
    edit(copies);
    assert.throws(() => compareClassDrafts(copies, structuredClone(copies)), /대조/);
  }
});
