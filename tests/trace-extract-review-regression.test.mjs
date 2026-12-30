// Independent preflight regressions; TEST ONLY synthetic data and local adapters.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { ReviewService } from "../lib/trace/review-service.ts";
import { emptyReviewData } from "../lib/trace/review-model.ts";
import {
  extractionCandidateDigest,
  requiredExtractionFields,
  requiredSampleRows,
} from "../lib/trace/record-extract/review.ts";

const data = (version = 1) => ({
  ...emptyReviewData(),
  sourceLabel: "TEST ONLY 가상 회귀 자료",
  sourceVersion: "synthetic-" + version,
  grades: [
    {
      id: "synthetic-grade",
      grade: 1,
      semester: 1,
      subject: "가상 수학",
      subjectGroup: "수학",
      credits: 4,
      scale: "rank5",
      rank: 2,
      achievement: "A",
      rawScore: 90,
      major: false,
      recommended: false,
      core: false,
      sourcePage: "1",
    },
  ],
});

async function setup(store) {
  const f = await fixture(store);
  const student = await f.register("synthetic-regression-student");
  const teacher = await f.register("synthetic-regression-teacher", "teacher");
  await f.group([teacher], [student]);
  return {
    ...f,
    student,
    teacher,
    sid: student.student.id,
    review: new ReviewService(f.store, f.secret),
  };
}

async function save(f, revision, value = data(revision + 1)) {
  return f.review.write(f.admin.id, randomUUID(), f.sid, "saveData", { revision, data: value });
}

async function seedVersions(f, evaluations) {
  // All 100 versions and every evaluation use the actual service. The D1 fixture
  // uses real SQLite transactions and the production 100-key getMany limit.
  for (let revision = 1; revision <= 100; revision++) {
    if (revision === 3) {
      await f.review.write(f.admin.id, randomUUID(), f.sid, "restoreData", {
        revision: 2,
        fromRevision: 1,
        reasonCode: "EXTRACTION_ERROR",
      });
    } else await save(f, revision - 1);
    if (revision <= evaluations) {
      await f.review.write(f.teacher.account.id, randomUUID(), f.sid, "saveEvaluation", {
        revision: revision - 1,
        evaluation: {
          status: "shared",
          dataRevision: revision,
          ratings: [
            { criterionId: "inquiry", score: null, reason: "", evidenceIds: ["synthetic-grade"] },
          ],
          summary: "TEST ONLY 판본 고정 평가",
          questions: "",
          nextSteps: "",
        },
      });
    }
  }
}

for (const [role, evaluations] of [
  ["admin", 47],
  ["teacher", 100],
]) {
  test(`real D1 review view handles ${evaluations} historical evaluations for ${role}`, async (t) => {
    const { store } = d1Fixture(t);
    const f = await setup(store);
    await seedVersions(f, evaluations);
    const actor = role === "admin" ? f.admin : f.teacher.account;
    // admin: 73 retraction keys + 25 histories + 3 base keys = 101.
    // teacher: 100 retraction keys + 3 base keys = 103.
    // a3bffd0 throws from D1Store.getMany here; this is an assertion-path RED,
    // not a missing-module failure or a hand-written mock capacity limit.
    const result = await f.review.view(actor, f.sid);
    assert.equal(result.dataRevision, 100);
    assert.equal(result.evaluations.length, evaluations);
    assert.equal(result.evaluations.find((e) => e.dataRevision === 1).retracted, false);
    assert.equal(result.evaluations.find((e) => e.dataRevision === 2).retracted, true);
    if (role === "admin") {
      assert.equal(result.adminHistory.length, 25);
      assert.deepEqual(
        result.adminHistory.map((row) => row.revision),
        Array.from({ length: 25 }, (_, index) => 99 - index),
      );
    } else assert.equal("adminHistory" in result, false);
  });
}

function assertServerTime(value, before, after, label) {
  assert.equal(typeof value, "string", label + " is missing a server timestamp");
  const millis = Date.parse(value);
  assert.ok(Number.isFinite(millis), label + " is not an ISO timestamp");
  assert.equal(new Date(millis).toISOString(), value, label + " must use canonical ISO UTC");
  assert.ok(millis >= before && millis <= after, label + " is outside the server operation window");
}

async function extractionInput(f) {
  const attachmentId = randomUUID();
  const pdf = new TextEncoder().encode("%PDF-1.7\nTEST ONLY AUDIT REGRESSION\n%%EOF");
  await f.service.attach(
    f.admin.id,
    attachmentId,
    f.sid,
    2026,
    "TEST_ONLY.pdf",
    pdf,
    "application/pdf",
  );
  const document = await f.store.get("student/" + f.sid);
  const attachment = document.value.files.find((file) => file.id === attachmentId);
  const candidate = { ...data(), format: "TRACE-review-data-v2" };
  const provenance = {
    attachmentId,
    sha256: attachment.sha256,
    extractorVersion: "TRACE-extract-1",
    layoutVersion: "TRACE-nais-1",
  };
  candidate.grades[0].sourceRef = [
    {
      ...provenance,
      method: "pdf-text",
      page: 1,
      bbox: [0.1, 0.1, 0.8, 0.1],
    },
  ];
  const extraction = {
    ...provenance,
    directoryRevision: (await f.store.get("directory")).revision,
    studentRevision: document.revision,
    baseDataRevision: 0,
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
}

test("extraction audit stores server ISO time and replay retains that original time", async () => {
  const f = await setup();
  const requestId = randomUUID();
  const input = await extractionInput(f);
  const before = Date.now();
  await f.review.write(f.admin.id, requestId, f.sid, "saveData", input);
  const after = Date.now();
  const key = "audit/review-extraction/" + f.sid + "/" + requestId;
  const audit = await f.store.get(key);
  assertServerTime(audit.value.at, before, after, "extraction audit");
  await f.review.write(f.admin.id, requestId, f.sid, "saveData", input);
  assert.deepEqual(await f.store.get(key), audit);
});

for (const kind of ["restore", "retraction"]) {
  test(`${kind} record stores server ISO time and replay cannot rewrite it`, async () => {
    const f = await setup();
    await save(f, 0);
    await save(f, 1);
    const requestId = randomUUID();
    const input = { revision: 2, fromRevision: 1, reasonCode: "EXTRACTION_ERROR" };
    const before = Date.now();
    await f.review.write(f.admin.id, requestId, f.sid, "restoreData", input);
    const after = Date.now();
    const key =
      kind === "restore"
        ? "audit/review-restore/" + f.sid + "/" + requestId
        : "audit/review-retraction/" + f.sid + "/2";
    const row = await f.store.get(key);
    assertServerTime(row.value.at, before, after, kind);
    await f.review.write(f.admin.id, requestId, f.sid, "restoreData", input);
    assert.deepEqual(await f.store.get(key), row);
    const audit = await f.store.get("audit/review-restore/" + f.sid + "/" + requestId);
    const marker = await f.store.get("audit/review-retraction/" + f.sid + "/2");
    assert.equal(audit.value.at, marker.value.at, "One restoration must share one event timestamp");
  });
}

test("G7: service checks the directory identity before committing a teacher-edited activity", async () => {
  const f = await setup();
  const input = await extractionInput(f);
  const row = {
    id: "synthetic-masked",
    kind: "creative",
    grade: 1,
    semester: null,
    area: "자율활동",
    subject: "",
    subjectGroup: "",
    credits: null,
    text: "활동 참여자 " + f.student.student.name + ".",
    sourcePage: "1",
    sourceRef: input.data.grades[0].sourceRef,
  };
  input.data.activities.push(row);
  const x = input.extraction;
  async function submit() {
    x.review.confirmedFields = requiredExtractionFields(input.data);
    x.review.sampledRows = await requiredSampleRows(input.data);
    x.candidateDigest = await extractionCandidateDigest(input.data, x);
    return f.review.write(f.admin.id, randomUUID(), f.sid, "saveData", input);
  }
  await assert.rejects(submit(), /가림/);
  assert.equal((await f.store.get("review-data/" + f.sid)).revision, 0);
  row.text = "활동 참여자 [이름 가림].";
  const path = "activities/" + row.id + "/redacted_name";
  x.issues.push({ code: "MISSING_VALUE", severity: "warning", path, sources: row.sourceRef });
  x.review.acknowledgedWarnings.push("0/MISSING_VALUE/" + path);
  await submit();
  assert.equal((await f.store.get("review-data/" + f.sid)).value.activities[0].text, row.text);
});
