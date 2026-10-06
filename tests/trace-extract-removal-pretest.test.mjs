import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { ReviewService, reviewDataSchema } from "../lib/trace/review-service.ts";
import { emptyReviewData } from "../lib/trace/review-model.ts";
import { hash } from "../lib/trace/crypto.ts";
import * as extractionReview from "../lib/trace/record-extract/review.ts";

// Frozen deletion contract, tested with synthetic records only. Namespace import
// keeps absent new exports visible as individual pretest failures, not a module error.
const grade = (id, year = 1) => ({
  id,
  grade: year,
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
});
const attendance = (year = 1) => ({
  grade: year,
  schoolDays: 190,
  illness: 0,
  unexcused: 0,
  other: 0,
  late: 0,
  early: 0,
  missed: 0,
  note: "",
});
const activity = (id, year = 1, text = "TEST ONLY 합성 관찰") => ({
  id,
  kind: "subject",
  grade: year,
  semester: 1,
  area: "",
  subject: "가상 수학",
  subjectGroup: "수학",
  credits: 4,
  text,
  sourcePage: "1",
  hours: 10,
});
const data = (rows = {}) => ({
  ...emptyReviewData(),
  format: "TRACE-review-data-v2",
  sourceLabel: "TEST ONLY",
  sourceVersion: "removal-contract-pretest",
  ...rows,
});
const source = {
  attachmentId: "TEST_ONLY_ATTACHMENT",
  sha256: "a".repeat(64),
  page: 1,
  bbox: [0.1, 0.1, 0.2, 0.1],
  method: "pdf-text",
  extractorVersion: "TRACE-extract-1",
  layoutVersion: "TRACE-nais-1",
};
async function removed(before, after) {
  assert.equal(
    reviewDataSchema.safeParse(before).success,
    true,
    "Synthetic prior data must satisfy the existing schema",
  );
  assert.equal(
    reviewDataSchema.safeParse(after).success,
    true,
    "Synthetic candidate must satisfy the existing schema",
  );
  assert.equal(
    typeof extractionReview.removedExtractionRows,
    "function",
    "Frozen contract requires removedExtractionRows export; this is a missing-feature pretest until implemented",
  );
  const keys = extractionReview.removedExtractionRows(before, after);
  assert.ok(Array.isArray(keys), "Deletion helper returns a string array directly");
  return keys;
}

test("removal pretest helper: ID, sourceRef and sourcePage changes are not deletions", async () => {
  const before = data({
    grades: [grade("old-grade")],
    attendance: [attendance()],
    activities: [activity("old-activity")],
  });
  const after = structuredClone(before);
  after.grades[0].id = "new-grade";
  after.activities[0].id = "new-activity";
  for (const kind of ["grades", "attendance", "activities"])
    for (const row of after[kind]) {
      if (kind !== "attendance") row.sourcePage = "2";
      row.sourceRef = [{ ...source, page: 2 }];
    }
  assert.deepEqual(await removed(before, after), []);
  assert.deepEqual(await removed(data(), after), []);
});

test("removal pretest helper: grade semantic fields detect same-ID replacement but content edits do not", async () => {
  const before = data({ grades: [grade("stable-grade")] });
  for (const [field, value] of [
    ["grade", 2],
    ["semester", 2],
    ["subject", "가상 국어"],
    ["scale", "achievement"],
  ]) {
    const after = structuredClone(before);
    after.grades[0][field] = value;
    if (field === "scale") after.grades[0].rank = null;
    assert.equal(reviewDataSchema.safeParse(after).success, true);
    assert.deepEqual(
      await removed(before, after),
      ["grades/stable-grade"],
      `Semantic ${field} is a replacement even with the same ID`,
    );
  }
  const edited = structuredClone(before);
  Object.assign(edited.grades[0], {
    id: "edited-grade",
    credits: 3,
    rawScore: 80,
    rank: 1,
    subjectGroup: "가상 교과군",
  });
  assert.deepEqual(await removed(before, edited), []);
});

test("removal pretest helper: attendance uses grade rather than its numeric contents", async () => {
  const before = data({ attendance: [attendance()] }),
    edited = structuredClone(before);
  Object.assign(edited.attendance[0], { schoolDays: 180, illness: 1, note: "" });
  assert.deepEqual(await removed(before, edited), []);
  edited.attendance[0].grade = 2;
  assert.deepEqual(await removed(before, edited), ["attendance/1"]);
});

test("removal pretest helper: activity semantic fields detect replacement but text and hours edits do not", async () => {
  const before = data({ activities: [activity("stable-activity")] });
  for (const [field, value] of [
    ["kind", "creative"],
    ["grade", 2],
    ["semester", 2],
    ["subject", "가상 국어"],
    ["area", "TEST ONLY 영역"],
  ]) {
    const after = structuredClone(before);
    after.activities[0][field] = value;
    if (field === "kind") after.activities[0].area = "자율활동";
    assert.equal(reviewDataSchema.safeParse(after).success, true);
    assert.deepEqual(
      await removed(before, after),
      ["activities/stable-activity"],
      `Semantic ${field} is a replacement even with the same ID`,
    );
  }
  const edited = structuredClone(before);
  Object.assign(edited.activities[0], {
    id: "edited-activity",
    text: "TEST ONLY 수정 관찰",
    hours: 20,
    credits: 3,
    subjectGroup: "가상 교과군",
  });
  assert.deepEqual(await removed(before, edited), []);
});

test("removal pretest helper: duplicate activities prefer content equality before old-key order", async () => {
  const a = activity("old-a", 1, "TEST ONLY 내용 A"),
    b = activity("old-b", 1, "TEST ONLY 내용 B");
  const retained = {
    ...structuredClone(b),
    id: "new-copy",
    sourcePage: "2",
    sourceRef: [{ ...source, page: 2 }],
  };
  for (const rows of [
    [a, b],
    [b, a],
  ])
    assert.deepEqual(await removed(data({ activities: rows }), data({ activities: [retained] })), [
      "activities/old-a",
    ]);
});

test("removal pretest helper: duplicate matching is one-to-one and fallback uses sorted previous keys", async () => {
  const a = activity("old-a", 1, "TEST ONLY 내용 A"),
    z = activity("old-z", 1, "TEST ONLY 내용 Z");
  const changed = activity("new-one", 1, "TEST ONLY 새 내용");
  for (const rows of [
    [z, a],
    [a, z],
  ]) {
    const before = data({ activities: rows });
    assert.deepEqual(await removed(before, data({ activities: [changed] })), ["activities/old-z"]);
    assert.deepEqual(
      await removed(before, data({ activities: [changed, { ...changed, id: "new-two" }] })),
      [],
    );
  }
  const all = data({
    grades: [grade("old-grade")],
    attendance: [attendance()],
    activities: [a, z],
  });
  assert.deepEqual(await removed(all, data()), [
    "activities/old-a",
    "activities/old-z",
    "attendance/1",
    "grades/old-grade",
  ]);
});

async function removalFixture() {
  const f = await fixture(),
    student = await f.register("removal-contract-synthetic"),
    sid = student.student.id;
  const attachmentId = randomUUID(),
    sha256 = await hash("TEST ONLY PDF");
  const document = await f.store.get("student/" + sid);
  document.value.files.push({
    id: attachmentId,
    blobId: attachmentId,
    sha256,
    bytes: 100,
    contentType: "application/pdf",
    name: "TEST ONLY.pdf",
    year: 2026,
    createdAt: new Date().toISOString(),
  });
  await f.store.commit({ id: randomUUID(), changes: [document] });
  const previous = data({
    grades: [grade("retained-grade"), grade("removed-grade", 2)],
    attendance: [attendance(), attendance(2)],
    activities: [activity("retained-activity"), activity("removed-activity", 2)],
  });
  const service = new ReviewService(f.store, f.secret);
  const write = (input) => service.write(f.admin.id, randomUUID(), sid, "saveData", input);
  await write({ revision: 0, data: previous });
  const candidate = data({
    grades: [grade("retained-grade")],
    attendance: [attendance()],
    activities: [activity("retained-activity")],
  });
  for (const kind of ["grades", "attendance", "activities"])
    for (const row of candidate[kind]) row.sourceRef = [{ ...source, attachmentId, sha256 }];
  assert.equal(reviewDataSchema.safeParse(candidate).success, true);
  const expectedRemoved = ["activities/removed-activity", "attendance/2", "grades/removed-grade"];
  const build = async () => {
    const extraction = {
      directoryRevision: (await f.store.get("directory")).revision,
      studentRevision: (await f.store.get("student/" + sid)).revision,
      baseDataRevision: 1,
      attachmentId,
      sha256,
      extractorVersion: source.extractorVersion,
      layoutVersion: source.layoutVersion,
      issues: [],
      review: {
        identityConfirmed: true,
        confirmedFields: extractionReview.requiredExtractionFields(candidate),
        sampledRows: await extractionReview.requiredSampleRows(candidate),
        acknowledgedWarnings: [],
        excludedRows: [],
        removedRows: [...expectedRemoved],
      },
    };
    const input = { revision: 1, data: structuredClone(candidate), extraction };
    await redigest(input);
    return input;
  };
  return { ...f, sid, service, write, build, expectedRemoved };
}
const redigest = async (input) => {
  input.extraction.candidateDigest = await extractionReview.extractionCandidateDigest(
    input.data,
    input.extraction,
  );
};
const snapshot = (f) =>
  structuredClone({ rows: [...f.store.rows.entries()], receipts: [...f.store.receipts.entries()] });
const badRequest = (error) => error.status === 400 || error.name === "ZodError";
async function rejectedMutation(mutate, { digest = true, predicate = badRequest } = {}) {
  const f = await removalFixture(),
    input = await f.build();
  mutate(input);
  if (digest) await redigest(input);
  const before = snapshot(f);
  await assert.rejects(() => f.write(input), predicate);
  assert.deepEqual(
    snapshot(f),
    before,
    "Rejected confirmation must leave current, history, audit and receipts unchanged",
  );
}

test("removal pretest API: exact unique removal acknowledgement succeeds irrespective of list order", async () => {
  const f = await removalFixture(),
    input = await f.build();
  input.extraction.review.removedRows.reverse();
  await redigest(input);
  await f.write(input);
  const view = await f.service.view(f.admin, f.sid);
  assert.equal(view.dataRevision, 2);
  assert.deepEqual(
    view.data.grades.map((row) => row.id),
    ["retained-grade"],
  );
  assert.deepEqual(
    view.data.attendance.map((row) => row.grade),
    [1],
  );
  assert.deepEqual(
    view.data.activities.map((row) => row.id),
    ["retained-activity"],
  );
});

test("removal pretest API: missing deletion acknowledgements reject even when every kind remains nonempty", async () => {
  for (const missing of [[], ["grades/removed-grade"]])
    await rejectedMutation((input) => {
      input.extraction.review.removedRows = missing;
    });
});

test("removal pretest API: extra deletion acknowledgement rejects", async () => {
  await rejectedMutation((input) => {
    input.extraction.review.removedRows.push("grades/unknown-prior-row");
  });
});

test("removal pretest API: duplicate deletion acknowledgement rejects", async () => {
  await rejectedMutation((input) => {
    input.extraction.review.removedRows.push(input.extraction.review.removedRows[0]);
  });
});

test("removal pretest API: stale baseDataRevision rejects despite current request revision and renewed digest", async () => {
  await rejectedMutation(
    (input) => {
      input.extraction.baseDataRevision = 0;
    },
    { predicate: (error) => badRequest(error) || error.status === 409 },
  );
});

test("removal pretest API: changing acknowledgement order without renewing digest rejects", async () => {
  await rejectedMutation(
    (input) => {
      input.extraction.review.removedRows.reverse();
    },
    { digest: false, predicate: (error) => error.status === 409 },
  );
});

test("removal pretest API: omitted baseDataRevision rejects", async () => {
  await rejectedMutation((input) => {
    delete input.extraction.baseDataRevision;
  });
});

test("removal pretest API: omitted removedRows rejects", async () => {
  await rejectedMutation((input) => {
    delete input.extraction.review.removedRows;
  });
});

test("removal pretest helper: identical-content ties keep old-key order across both permutations", async () => {
  const a = activity("old-a", 1, "TEST ONLY 동일 내용"),
    b = activity("old-b", 1, "TEST ONLY 동일 내용"),
    z = activity("old-z", 1, "TEST ONLY 다른 내용");
  const retained = { ...structuredClone(b), id: "new-identical", sourcePage: "2" },
    other = { ...structuredClone(z), id: "new-other", sourcePage: "3" };
  for (const prior of [
    [a, b, z],
    [z, b, a],
    [b, a, z],
  ])
    for (const candidate of [
      [retained, other],
      [other, retained],
    ])
      assert.deepEqual(
        await removed(data({ activities: prior }), data({ activities: candidate })),
        ["activities/old-b"],
        "Equal-content ties retain the smallest previous key independently of either row order",
      );
});
