import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { inspect } from "node:util";
import * as reviewApi from "../lib/trace/record-extract/review.ts";
import { StudentGradeService, projectStudentGrades } from "../lib/trace/student-grade-service.ts";
import { fixture } from "./trace-fixture.mjs";
import { ReviewService, reviewDataSchema } from "../lib/trace/review-service.ts";
import { EvidenceService } from "../lib/trace/review-evidence.ts";
import { RecordMapService } from "../lib/trace/record-map-service.ts";
import { emptyReviewData } from "../lib/trace/review-model.ts";
import { hash } from "../lib/trace/crypto.ts";
import {
  requiredExtractionFields,
  requiredSampleRows,
  extractionCandidateDigest,
  warningConfirmationKeys,
  removedExtractionRows,
  validateExtractionReview,
} from "../lib/trace/record-extract/review.ts";

async function setup(bytes = 100) {
  const f = await fixture();
  const student = await f.register("extract-synthetic");
  const teacher = await f.register("extract-teacher", "teacher");
  await f.group([teacher], [student]);
  const sid = student.student.id;
  const document = await f.store.get("student/" + sid);
  const attachmentId = randomUUID(),
    sha256 = await hash("TEST ONLY PDF");
  document.value.files.push({
    id: attachmentId,
    sha256,
    blobId: attachmentId,
    bytes,
    contentType: "application/pdf",
    name: "TEST ONLY.pdf",
    year: 2026,
    createdAt: new Date().toISOString(),
  });
  await f.store.commit({ id: randomUUID(), changes: [document] });
  const source = {
    attachmentId,
    sha256,
    page: 1,
    bbox: [0.1, 0.1, 0.2, 0.1],
    method: "pdf-text",
    extractorVersion: "TRACE-extract-1",
    layoutVersion: "TRACE-nais-1",
  };
  const data = {
    ...emptyReviewData(),
    format: "TRACE-review-data-v2",
    sourceLabel: "TEST ONLY",
    sourceVersion: "synthetic-v2",
    grades: [
      {
        id: "grade-test",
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
        sourceRef: [source],
        subjectMean: 68.5,
        stdDev: null,
        enrollmentCount: 80,
        achievementDistribution: { A: 40, B: 35, C: 25 },
        creditUnit: "credit",
        rawValues: { rawScore: "70.0" },
        valueStates: { rawScore: "value", stdDev: "not-calculated" },
      },
    ],
    attendance: [
      {
        grade: 1,
        schoolDays: 190,
        illness: null,
        unexcused: 0,
        other: 0,
        late: null,
        early: 0,
        missed: 0,
        note: "",
        sourceRef: [source],
        byReason: {
          absence: { illness: null, unexcused: 0, other: 0 },
          late: { illness: null, unexcused: 0, other: 0 },
          early: { illness: 0, unexcused: 0, other: 0 },
          missed: { illness: 0, unexcused: 0, other: 0 },
        },
      },
    ],
    activities: [
      {
        id: "behavior-test",
        kind: "behavior",
        grade: 1,
        semester: null,
        area: "행동특성 및 종합의견",
        subject: "",
        subjectGroup: "",
        credits: null,
        text: "TEST ONLY 관찰 기록",
        sourcePage: "1",
        sourceRef: [source],
        hours: null,
      },
    ],
  };
  const service = new ReviewService(f.store, f.secret);
  const build = async (candidate = data) => {
    const extraction = {
      directoryRevision: (await f.store.get("directory")).revision,
      studentRevision: (await f.store.get("student/" + sid)).revision,
      baseDataRevision: 0,
      attachmentId,
      sha256,
      extractorVersion: source.extractorVersion,
      layoutVersion: source.layoutVersion,
      issues: [],
      review: {
        identityConfirmed: true,
        confirmedFields: requiredExtractionFields(candidate),
        acknowledgedWarnings: [],
        sampledRows: await requiredSampleRows(candidate),
        excludedRows: [],
        removedRows: [],
      },
    };
    extraction.candidateDigest = await extractionCandidateDigest(candidate, extraction);
    return { revision: 0, data: candidate, extraction };
  };
  const write = (input, requestId = randomUUID()) =>
    service.write(f.admin.id, requestId, sid, "saveData", input);
  return { ...f, student, teacher, sid, source, data, service, build, write };
}
const snapshot = (f) => structuredClone([...f.store.rows.entries()]);
const refresh = async (input) => {
  input.extraction.candidateDigest = await extractionCandidateDigest(input.data, input.extraction);
  return input;
};

test("v2 extraction preserves extended fields and emits only structured provenance audit", async () => {
  const f = await setup(),
    input = await f.build();
  await f.write(input);
  const saved = await f.store.get("review-data/" + f.sid);
  assert.equal(saved.value.grades[0].subjectMean, 68.5);
  assert.equal(saved.value.grades[0].rawValues.rawScore, "70.0");
  assert.deepEqual(saved.value.grades[0].achievementDistribution, { A: 40, B: 35, C: 25 });
  assert.equal(saved.value.attendance[0].illness, null);
  assert.equal(saved.value.activities[0].kind, "behavior");
  assert.equal(saved.value.extractionProvenance.attachmentId, f.source.attachmentId);
  const audit = [...f.store.rows.values()].find((row) =>
    row.key.startsWith("audit/review-extraction/"),
  );
  assert.equal(audit.value.gradeCount, 1);
  assert.equal(JSON.stringify(audit.value).includes("관찰 기록"), false);
  assert.equal(JSON.stringify(audit.value).includes("TEST ONLY.pdf"), false);
  assert.equal(JSON.stringify(audit.value).includes("confirmedFields"), false);
});

test("changed directory identity invalidates earlier extraction confirmation even when the file is unchanged", async () => {
  const f = await setup(),
    input = await f.build();
  const documentRevision = (await f.store.get("student/" + f.sid)).revision;
  const directory = await f.store.get("directory");
  const student = directory.value.students.find((student) => student.id === f.sid);
  student.name = "TEST ONLY renamed";
  student.grade = 2;
  await f.store.commit({ id: randomUUID(), changes: [directory] });
  assert.equal((await f.store.get("student/" + f.sid)).revision, documentRevision);
  const before = snapshot(f);
  await assert.rejects(
    () => f.write(input),
    (error) => error.status === 409,
  );
  assert.deepEqual(snapshot(f), before);
});

test("digest binds corrections, warnings and all confirmation state", async () => {
  for (const mutate of [
    (input) => (input.data.grades[0].rank = 3),
    (input) => input.extraction.review.excludedRows.push("activities/excluded-test"),
    (input) =>
      input.extraction.issues.push({
        code: "ROW_SCALE_EXCEPTION",
        severity: "warning",
        path: "grades/grade-test/scale",
        sources: [input.data.grades[0].sourceRef[0]],
      }),
  ]) {
    const f = await setup(),
      input = await f.build(),
      before = snapshot(f);
    mutate(input);
    await assert.rejects(() => f.write(input));
    assert.deepEqual(snapshot(f), before);
  }
});

test("missing fields, incomplete sample, unacknowledged and blocking issues cannot be saved", async () => {
  for (const mutate of [
    (input) => input.extraction.review.confirmedFields.pop(),
    (input) => input.extraction.review.sampledRows.pop(),
    (input) =>
      input.extraction.issues.push({
        code: "ROW_SCALE_EXCEPTION",
        severity: "warning",
        path: "grades/grade-test/scale",
        sources: [],
      }),
    (input) =>
      input.extraction.issues.push({
        code: "SCALE_AMBIGUOUS",
        severity: "blocking",
        path: "grades/grade-test/scale",
        sources: [],
      }),
  ]) {
    const f = await setup(),
      input = await f.build(),
      before = snapshot(f);
    mutate(input);
    await refresh(input);
    await assert.rejects(() => f.write(input));
    assert.deepEqual(snapshot(f), before);
  }
  const f = await setup(),
    input = await f.build();
  input.extraction.issues.push({
    code: "ROW_SCALE_EXCEPTION",
    severity: "warning",
    path: "grades/grade-test/scale",
    sources: [f.source],
  });
  input.extraction.review.acknowledgedWarnings = warningConfirmationKeys(input.extraction);
  await refresh(input);
  await f.write(input);
});

test("foreign row or warning sources, non-PDF and changed document revisions are rejected", async () => {
  for (const mutate of [
    (input) => (input.data.grades[0].sourceRef[0].attachmentId = randomUUID()),
    (input) => (input.data.grades[0].sourceRef[0].sha256 = "a".repeat(43)),
    (input) => input.extraction.studentRevision++,
    (input) =>
      input.extraction.issues.push({
        code: "ROW_SCALE_EXCEPTION",
        severity: "warning",
        path: "grades/grade-test/scale",
        sources: [{ ...input.data.grades[0].sourceRef[0], sha256: "a".repeat(43) }],
      }),
  ]) {
    const f = await setup(),
      input = await f.build(),
      before = snapshot(f);
    mutate(input);
    input.extraction.review.acknowledgedWarnings = warningConfirmationKeys(input.extraction);
    await refresh(input);
    await assert.rejects(() => f.write(input));
    assert.deepEqual(snapshot(f), before);
  }
  const f = await setup(),
    input = await f.build(),
    doc = await f.store.get("student/" + f.sid);
  doc.value.files[0].contentType = "text/plain";
  await f.store.commit({ id: randomUUID(), changes: [doc] });
  input.extraction.studentRevision++;
  await refresh(input);
  await assert.rejects(() => f.write(input));
});

test("attachment CAS guards prevent in-flight detach and do not leave review history or audit", async () => {
  const f = await setup(),
    input = await f.build(),
    original = f.store.commit.bind(f.store);
  f.store.commit = async (request) => {
    if (request.id.startsWith("review_")) {
      f.store.commit = original;
      const doc = await f.store.get("student/" + f.sid);
      doc.value.files = [];
      await original({ id: randomUUID(), changes: [doc] });
    }
    return original(request);
  };
  await assert.rejects(
    () => f.write(input),
    (error) => error.status === 409,
  );
  assert.equal((await f.store.get("review-data/" + f.sid)).value, null);
  assert.equal(
    [...f.store.rows.keys()].some((key) => key.startsWith("audit/review-extraction/")),
    false,
  );
});

test("v2 schemas reject unbounded source geometry, unknown fields and attendance narratives", async () => {
  const f = await setup();
  for (const mutate of [
    (data) => (data.grades[0].sourceRef[0].bbox = [0.9, 0.1, 0.2, 0.2]),
    (data) => (data.grades[0].sourceRef[0].bbox[0] = Infinity),
    (data) => (data.attendance[0].note = "TEST ONLY disease detail"),
    (data) => (data.grades[0].rawValues.address = "TEST ONLY forbidden"),
    (data) => (data.attendance[0].byReason.early.illness = 1),
    (data) => (data.grades[0].achievementDistribution.A = 101),
    (data) => (data.grades[0].achievementDistribution.F = 5),
    (data) => (data.grades[0].achievementDistribution = {}),
  ]) {
    const data = structuredClone(f.data);
    mutate(data);
    assert.equal(reviewDataSchema.safeParse(data).success, false);
  }
  assert.equal(reviewDataSchema.safeParse(emptyReviewData()).success, true);
  const v1 = { ...f.data, format: "TRACE-review-data-v1" };
  assert.equal(reviewDataSchema.safeParse(v1).success, false);
});

test("CSV cannot silently erase extended fields and unchanged v2 areas survive partial replacement", async () => {
  const f = await setup();
  await f.write(await f.build());
  const prior = (await f.store.get("review-data/" + f.sid)).value;
  const replacement = structuredClone(prior);
  delete replacement.grades[0].subjectMean;
  const before = snapshot(f);
  await assert.rejects(() => f.write({ revision: 1, data: replacement }));
  assert.deepEqual(snapshot(f), before);
  const distributionLoss = structuredClone(prior);
  delete distributionLoss.grades[0].achievementDistribution.B;
  await assert.rejects(() => f.write({ revision: 1, data: distributionLoss }));
  assert.deepEqual(snapshot(f), before);
  delete replacement.grades[0].sourceRef;
  await f.write({ revision: 1, data: replacement, allowExtendedFieldLoss: true });
  const saved = (await f.store.get("review-data/" + f.sid)).value;
  assert.deepEqual(saved.attendance, prior.attendance);
  assert.deepEqual(saved.activities, prior.activities);
});

test("omitting extraction confirmation cannot bypass source verification through the CSV path", async () => {
  const f = await setup(),
    before = snapshot(f);
  await assert.rejects(() => f.write({ revision: 0, data: f.data }));
  assert.deepEqual(snapshot(f), before);
  await f.write(await f.build());
  const sourced = (await f.store.get("review-data/" + f.sid)).value;
  sourced.grades[0].sourceRef[0].sha256 = "a".repeat(43);
  const saved = snapshot(f);
  await assert.rejects(() => f.write({ revision: 1, data: sourced, allowExtendedFieldLoss: true }));
  assert.deepEqual(snapshot(f), saved);
});

test("candidate sampling is stable across JSON key order and parser normalization", async () => {
  const f = await setup();
  f.data.grades = Array.from({ length: 6 }, (_, index) => ({
    ...f.data.grades[0],
    id: "grade-" + index,
    subject: "가상 과목 " + index,
  }));
  const reordered = {
    activities: f.data.activities,
    attendance: f.data.attendance,
    grades: f.data.grades.map((row) => Object.fromEntries(Object.entries(row).reverse())),
    courseBasis: f.data.courseBasis,
    sourceVersion: f.data.sourceVersion,
    sourceLabel: f.data.sourceLabel,
    format: f.data.format,
  };
  assert.deepEqual(await requiredSampleRows(f.data), await requiredSampleRows(reordered));
  await f.write(await f.build(reordered));
  assert.equal((await f.store.get("review-data/" + f.sid)).value.grades.length, 6);
});

test("restore preserves versioned evidence and map interpretation and exposes retractions", async () => {
  const f = await setup();
  await f.write(await f.build());
  const map = new RecordMapService(f.store, f.secret);
  await f.service.write(f.teacher.account.id, randomUUID(), f.sid, "saveEvaluation", {
    revision: 0,
    evaluation: {
      status: "shared",
      dataRevision: 1,
      ratings: [],
      summary: "TEST ONLY",
      questions: "",
      nextSteps: "",
    },
  });
  await map.write(f.teacher.account.id, randomUUID(), f.sid, "saveLayer", {
    revision: 0,
    layer: { title: "TEST ONLY", dataRevision: 1, status: "draft", nodes: [], edges: [] },
  });
  const second = structuredClone((await f.store.get("review-data/" + f.sid)).value);
  second.sourceVersion = "synthetic-3";
  await f.write({ revision: 1, data: second });
  await f.service.write(f.teacher.account.id, randomUUID(), f.sid, "saveEvaluation", {
    revision: 1,
    evaluation: {
      status: "shared",
      dataRevision: 2,
      ratings: [],
      summary: "TEST ONLY",
      questions: "",
      nextSteps: "",
    },
  });
  await map.write(f.teacher.account.id, randomUUID(), f.sid, "saveLayer", {
    revision: 1,
    layer: { title: "TEST ONLY current", dataRevision: 2, status: "draft", nodes: [], edges: [] },
  });
  const board = await f.store.get("review-board/" + f.sid),
    mapBoard = await f.store.get("review-map/" + f.sid);
  const requestId = randomUUID(),
    input = { revision: 2, fromRevision: 1, reasonCode: "EXTRACTION_ERROR" };
  await f.service.write(f.admin.id, requestId, f.sid, "restoreData", input);
  const restored = snapshot(f);
  await f.service.write(f.admin.id, requestId, f.sid, "restoreData", input);
  assert.deepEqual(snapshot(f), restored);
  assert.deepEqual(await f.store.get("review-board/" + f.sid), board);
  assert.deepEqual(await f.store.get("review-map/" + f.sid), mapBoard);
  const review = await f.service.view(f.teacher.account, f.sid);
  assert.equal(review.evaluations.find((e) => e.dataRevision === 2).retracted, true);
  assert.equal(review.evaluations.find((e) => e.dataRevision === 1).retracted, false);
  assert.equal("adminHistory" in review, false);
  assert.equal((await f.service.view(f.admin, f.sid)).adminHistory.length, 2);
  const evidence = await new EvidenceService(f.store).view(
    f.teacher.account,
    f.sid,
    2,
    "grade-test",
  );
  assert.equal(evidence.retracted, true);
  assert.equal(evidence.sourceVersion, "synthetic-3");
  assert.equal(
    (await map.view(f.teacher.account, f.sid)).layers.find((l) => l.dataRevision === 2).retracted,
    true,
  );
  await assert.rejects(
    () =>
      f.service.write(f.admin.id, randomUUID(), f.sid, "restoreData", {
        revision: 3,
        fromRevision: 2,
        reasonCode: "ADMIN_CORRECTION",
      }),
    (error) => error.status === 409,
  );
});

// ---- P8 unresolved remark pretests: public synthetic data only ----
const CANARY = "CANARY가상비고7Q";
const BOTH = { "grade-test": `${CANARY}\n표기A`, "grade-test-2": "가상개설\n표기B" };
function twoRowData(f, remarks = {}) {
  const data = structuredClone(f.data);
  data.grades.push({
    ...structuredClone(data.grades[0]),
    id: "grade-test-2",
    subject: "가상 과학",
    subjectGroup: "과학",
    credits: 3,
    rank: 3,
  });
  for (const g of data.grades)
    if (remarks[g.id] !== undefined) {
      g.rawValues = { ...g.rawValues, remark: remarks[g.id] };
      g.remarkState = "unresolved";
    }
  return data;
}
const remarkIssue = (g) => ({
  code: "REMARK_UNRESOLVED",
  severity: "warning",
  path: `grades/${g.id}/remark`,
  sources: structuredClone(g.sourceRef),
});
async function acknowledge(input) {
  const x = input.extraction;
  x.review.acknowledgedWarnings = [
    ...warningConfirmationKeys(x),
    ...(await reviewApi.remarkAcknowledgementKeys(input.data, x)),
  ];
  return refresh(input);
}
async function remarkInput(f, remarks = BOTH, { revision = 0, prior = null } = {}) {
  const input = await f.build(twoRowData(f, remarks));
  input.revision = revision;
  input.extraction.baseDataRevision = revision;
  input.extraction.review.removedRows = removedExtractionRows(prior, input.data);
  input.extraction.issues = input.data.grades.filter((g) => g.remarkState).map(remarkIssue);
  return acknowledge(input);
}
async function quietAsync(fn) {
  const logs = [],
    saved = {};
  for (const k of ["log", "info", "warn", "error", "debug"]) {
    saved[k] = console[k];
    console[k] = (...a) =>
      logs.push(a.map((x) => (typeof x === "string" ? x : inspect(x, { depth: null }))).join(" "));
  }
  try {
    return [
      await fn().then(
        (v) => ({ v }),
        (e) => ({ e }),
      ),
      logs.join("\n"),
    ];
  } finally {
    Object.assign(console, saved);
  }
}
async function publish(f) {
  const grades = new StudentGradeService(f.store),
    m = await grades.manage(f.admin, f.sid);
  return grades.write(f.admin, f.sid, randomUUID(), {
    action: "publish",
    dataRevision: m.dataRevision,
    publicationRevision: m.publicationRevision,
    confirmed: true,
  });
}

test("harness: two-row plain extraction saves, publishes and is student-readable", async () => {
  const f = await setup();
  assert.ok(f.student.account, "harness: student account");
  await f.write(await f.build(twoRowData(f)));
  assert.deepEqual(
    (await f.store.get("review-data/" + f.sid)).value.grades.map((g) => g.id),
    ["grade-test", "grade-test-2"],
  );
  assert.deepEqual(await publish(f), { state: "published" });
  const view = await new StudentGradeService(f.store).view(f.student.account, f.sid);
  assert.equal(view.publication.rows.length, 2);
});

test("P8-S1 two unresolved remarks with two row-bound acks save verbatim; no canary in audit/logs", async () => {
  const f = await setup(),
    input = await remarkInput(f);
  const [result, logs] = await quietAsync(() => f.write(input));
  assert.ok(result.v, inspect(result.e));
  const saved = (await f.store.get("review-data/" + f.sid)).value;
  assert.deepEqual(
    saved.grades.map((g) => [g.id, g.remarkState, g.rawValues.remark]),
    Object.entries(BOTH).map(([id, remark]) => [id, "unresolved", remark]),
  );
  assert.equal(
    saved.grades.some((g) => g.valueStates && "remark" in g.valueStates),
    false,
  );
  const audits = [...f.store.rows.values()].filter((r) => r.key.startsWith("audit/"));
  assert.equal(inspect(audits, { depth: null }).includes(CANARY), false);
  assert.equal(logs.includes(CANARY), false);
});

test("P8-S2 one ack for two rows, index-keyed or foreign ack is rejected without canary leak", async () => {
  for (const mutate of [
    (x, keys) =>
      (x.review.acknowledgedWarnings = keys.filter((k) => !k.startsWith("remark/grade-test-2/"))),
    (x, keys) =>
      (x.review.acknowledgedWarnings = [
        ...keys.filter((k) => !k.startsWith("remark/grade-test-2/")),
        "1/REMARK_UNRESOLVED/grades/grade-test-2/remark",
      ]),
    (x, keys) =>
      (x.review.acknowledgedWarnings = [...keys, "remark/grade-test-3/" + "A".repeat(43)]),
    (x, keys) => (x.review.acknowledgedWarnings = [...keys, keys[0]]),
  ]) {
    const f = await setup(),
      input = await remarkInput(f);
    await validateExtractionReview(input.data, input.extraction); // control
    mutate(input.extraction, [...input.extraction.review.acknowledgedWarnings]);
    await refresh(input);
    const before = snapshot(f);
    const [result, logs] = await quietAsync(() => f.write(input));
    assert.ok(result.e, "rejected");
    assert.equal(inspect(result.e, { depth: null }).includes(CANARY), false);
    assert.equal(logs.includes(CANARY), false);
    assert.deepEqual(snapshot(f), before);
  }
});

for (const [name, mutate] of [
  ["missing issue", (x) => x.issues.pop()],
  ["severity", (x) => (x.issues[0].severity = "blocking")],
  ["code downgrade", (x) => (x.issues[0].code = "ROW_SCALE_EXCEPTION")],
  ["field path", (x) => (x.issues[0].path = "grades/grade-test/rank")],
  ["index path", (x) => (x.issues[0].path = "grades/0/remark")],
  ["re-pathed duplicate", (x) => (x.issues[0].path = "grades/grade-test-2/remark")],
  ["duplicate", (x) => x.issues.push(structuredClone(x.issues[0]))],
  ["empty sources", (x) => (x.issues[0].sources = [])],
  ["moved source", (x) => (x.issues[0].sources[0].bbox = [0.5, 0.5, 0.1, 0.1])],
  [
    "undeclared row",
    (x) => x.issues.push({ ...structuredClone(x.issues[0]), path: "grades/grade-test-3/remark" }),
  ],
])
  test(`P8-S3 remark issue tamper (${name}) is rejected with a fresh digest`, async () => {
    const f = await setup(),
      input = await remarkInput(f);
    await validateExtractionReview(input.data, input.extraction); // control
    mutate(input.extraction);
    await acknowledge(input);
    const before = snapshot(f);
    await assert.rejects(() => f.write(input));
    assert.deepEqual(snapshot(f), before);
  });

test("P8-S4 excluded remark row needs no ack (D3)", async () => {
  const f = await setup(),
    data = twoRowData(f, BOTH),
    row2 = data.grades.pop(),
    input = await f.build(data);
  input.extraction.issues = [remarkIssue(data.grades[0]), remarkIssue(row2)];
  input.extraction.review.excludedRows = ["grades/grade-test-2"];
  await acknowledge(input);
  assert.deepEqual(
    input.extraction.review.acknowledgedWarnings.map((k) => k.split("/").slice(0, 2).join("/")),
    ["remark/grade-test"],
  );
  await f.write(input);
});
test("P8-S4 an excluded row does not exempt a retained row's issue or acknowledgment (D3)", async () => {
  for (const mutate of [
    (x) => (x.review.acknowledgedWarnings = []),
    (x) => x.issues.splice(0, 1),
    (x) => (x.issues[0].path = "grades/grade-test-2/remark"),
  ]) {
    const f = await setup(),
      data = twoRowData(f, BOTH),
      row2 = data.grades.pop(),
      input = await f.build(data);
    input.extraction.issues = [remarkIssue(data.grades[0]), remarkIssue(row2)];
    input.extraction.review.excludedRows = ["grades/grade-test-2"];
    await acknowledge(input);
    await validateExtractionReview(input.data, input.extraction);
    mutate(input.extraction);
    await refresh(input);
    const before = snapshot(f);
    await assert.rejects(() => f.write(input));
    assert.deepEqual(snapshot(f), before);
  }
});

test("P8-S5 metadata on identical numbers revokes publication; publish/read refused; no student leak", async () => {
  const f = await setup(),
    grades = new StudentGradeService(f.store);
  await f.write(await f.build(twoRowData(f)));
  await publish(f);
  const prior = (await f.store.get("review-data/" + f.sid)).value;
  const input = await remarkInput(f, BOTH, { revision: 1, prior });
  assert.deepEqual(input.extraction.review.removedRows, [
    "grades/grade-test",
    "grades/grade-test-2",
  ]);
  await f.write(input);
  const saved = (await f.store.get("review-data/" + f.sid)).value;
  assert.deepEqual(projectStudentGrades(saved.grades), projectStudentGrades(prior.grades));
  assert.equal((await f.store.get("student-grade-publication/" + f.sid)).value.state, "withdrawn");
  const view = await grades.view(f.student.account, f.sid);
  assert.equal(view.publication, null);
  assert.equal(inspect(view, { depth: null }).includes(CANARY), false);
  await assert.rejects(
    () => publish(f),
    (e) => !inspect(e, { depth: null }).includes(CANARY),
  );
  assert.equal((await grades.view(f.student.account, f.sid)).publication, null);
  const m = await grades.manage(f.admin, f.sid);
  assert.deepEqual([m.summary.cumulative.held, m.summary.cumulative.average], [true, null]);
  assert.equal(inspect(m.rows, { depth: null }).includes(CANARY), false);
});
test("P8-S5 current unresolved metadata independently hides a stale published projection and refuses publish (D8)", async () => {
  const f = await setup(),
    grades = new StudentGradeService(f.store);
  await f.write(await f.build(twoRowData(f)));
  await publish(f);
  const data = await f.store.get("review-data/" + f.sid);
  // Simulate a stale persisted publication independently of the withdrawal write.
  // Only public synthetic rows are inserted into the in-memory store.
  await f.store.commit({
    id: randomUUID(),
    changes: [{ ...data, value: { ...data.value, grades: twoRowData(f, BOTH).grades } }],
  });
  assert.equal((await f.store.get("student-grade-publication/" + f.sid)).value.state, "published");
  const view = await grades.view(f.student.account, f.sid);
  assert.equal(view.publication, null);
  assert.equal(inspect(view, { depth: null }).includes(CANARY), false);
  const before = snapshot(f);
  await assert.rejects(
    () => publish(f),
    (error) => {
      assert.equal(error.status, 400);
      assert.equal(error.message, "입력 내용을 확인하세요.");
      assert.equal(inspect(error, { depth: null }).includes(CANARY), false);
      return true;
    },
  );
  assert.deepEqual(snapshot(f), before);
});

test("P8-R4 source-reviewed plain re-extraction restores student publication after held remarks", async () => {
  const f = await setup(),
    grades = new StudentGradeService(f.store);
  await f.write(await remarkInput(f, {}));
  await publish(f);
  const published = (await f.store.get("review-data/" + f.sid)).value;
  await f.write(await remarkInput(f, BOTH, { revision: 1, prior: published }));
  const held = (await f.store.get("review-data/" + f.sid)).value;
  assert.equal((await grades.manage(f.admin, f.sid)).summary.cumulative.held, true);
  assert.equal((await f.store.get("student-grade-publication/" + f.sid)).value.state, "withdrawn");
  assert.equal((await grades.view(f.student.account, f.sid)).publication, null);
  await assert.rejects(
    () => publish(f),
    (error) => {
      assert.equal(error.status, 400);
      assert.equal(inspect(error, { depth: null }).includes(CANARY), false);
      return true;
    },
  );

  // The teacher compared a fresh synthetic source and explicitly confirms replacement.
  // This does not establish detection of simultaneous source/state/issue deletion.
  const replacement = await remarkInput(f, {}, { revision: 2, prior: held });
  assert.deepEqual(replacement.extraction.review.removedRows, [
    "grades/grade-test",
    "grades/grade-test-2",
  ]);
  replacement.extraction.review.removedRows = [];
  await refresh(replacement);
  const before = snapshot(f);
  await assert.rejects(
    () => f.write(replacement),
    (error) => {
      assert.equal(inspect(error, { depth: null }).includes(CANARY), false);
      return true;
    },
  );
  assert.deepEqual(snapshot(f), before);
  replacement.extraction.review.removedRows = removedExtractionRows(held, replacement.data);
  await acknowledge(replacement);
  await f.write(replacement);
  assert.equal((await grades.manage(f.admin, f.sid)).summary.cumulative.held, false);
  assert.equal((await grades.view(f.student.account, f.sid)).publication, null);
  assert.deepEqual(await publish(f), { state: "published" });
  const view = await grades.view(f.student.account, f.sid);
  assert.deepEqual(view.publication.rows, projectStudentGrades(replacement.data.grades));
  assert.equal(view.publication.rows.length, 2);
  assert.equal(inspect(view, { depth: null }).includes(CANARY), false);
  assert.equal(inspect(view, { depth: null }).includes("remarkState"), false);
});

test("P8-S6 re-extraction with a changed remark or base revision invalidates old acks", async () => {
  const f = await setup(),
    first = await remarkInput(f);
  await f.write(first);
  const prior = (await f.store.get("review-data/" + f.sid)).value,
    stale = first.extraction.review.acknowledgedWarnings;
  const next = await remarkInput(
    f,
    { ...BOTH, "grade-test-2": "가상개설\n표기C" },
    { revision: 1, prior },
  );
  assert.deepEqual(next.extraction.review.removedRows, []);
  assert.deepEqual(reviewApi.changedRemarkRows(prior, next.data), ["grades/grade-test-2"]);
  const fresh = next.extraction.review.acknowledgedWarnings;
  assert.equal(fresh.filter((k) => stale.includes(k)).length, 0);
  next.extraction.review.acknowledgedWarnings = stale;
  await refresh(next);
  const before = snapshot(f);
  await assert.rejects(() => f.write(next));
  assert.deepEqual(snapshot(f), before);
  next.extraction.review.acknowledgedWarnings = fresh;
  await refresh(next);
  await f.write(next);
});

test("P8-S7 CSV cannot launder unresolved remark metadata even with loss consent", async () => {
  const f = await setup();
  await f.write(await remarkInput(f));
  const prior = (await f.store.get("review-data/" + f.sid)).value,
    before = snapshot(f);
  for (const strip of [
    (g) => {
      delete g.remarkState;
      delete g.rawValues.remark;
      delete g.sourceRef;
    },
    (g) => {
      delete g.remarkState;
      delete g.rawValues.remark;
    },
    (g) => (g.rawValues.remark = "가상 대체"),
  ]) {
    const replacement = structuredClone(prior);
    strip(replacement.grades[0]);
    await assert.rejects(
      () => f.write({ revision: 1, data: replacement, allowExtendedFieldLoss: true }),
      (e) => !inspect(e, { depth: null }).includes(CANARY),
    );
    assert.deepEqual(snapshot(f), before);
  }
  const unrelated = structuredClone(prior);
  unrelated.sourceVersion = "synthetic-3";
  await f.write({ revision: 1, data: unrelated });
  assert.equal(
    (await f.store.get("review-data/" + f.sid)).value.grades[0].rawValues.remark,
    BOTH["grade-test"],
  );
});

test("G33 reviewed PDF size is bounded separately from the JSON request", async () => {
  for (const bytes of [15_000_000, 16_777_216, 16_777_217, 1.5, 0]) {
    const f = await setup(bytes);
    const input = await f.build();
    if (bytes === 15_000_000 || bytes === 16_777_216) {
      await f.write(input);
      assert.equal(
        (await f.service.view(f.admin, f.sid)).data.extractionProvenance.sha256,
        f.source.sha256,
      );
    } else {
      const before = snapshot(f);
      await assert.rejects(f.write(input), /PDF 판본/);
      assert.deepEqual(snapshot(f), before);
    }
  }
});
