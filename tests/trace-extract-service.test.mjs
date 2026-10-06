import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
} from "../lib/trace/record-extract/review.ts";

async function setup() {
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
    bytes: 100,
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
