import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { ReviewService, reviewDataSchema } from "../lib/trace/review-service.ts";
import { emptyReviewData } from "../lib/trace/review-model.ts";
import { hash } from "../lib/trace/crypto.ts";
import { requiredExtractionFields } from "../lib/trace/record-extract/review.ts";

// A client can forge a digest without running our schema. Model that wire
// payload here so the server, not the test's payload builder, rejects it.
const canonicalWire = (value) => {
  if (Array.isArray(value)) return value.map(canonicalWire);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => [key, canonicalWire(item)]),
    );
  return value;
};

// Official Opus storage review regressions. Every record and attachment is synthetic.
async function storageFixture() {
  const f = await fixture();
  const student = await f.register("opus-storage-synthetic");
  const teacher = await f.register("opus-storage-author", "teacher");
  const otherTeacher = await f.register("opus-storage-reader", "teacher");
  await f.group([teacher, otherTeacher], [student]);
  const sid = student.student.id;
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
    sourceVersion: "opus-storage-v2",
    grades: [
      {
        id: "opus-grade",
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
        subjectMean: 68,
        stdDev: null,
        enrollmentCount: 80,
        creditUnit: "credit",
        valueStates: { stdDev: "not-calculated" },
      },
    ],
    attendance: [
      {
        grade: 1,
        schoolDays: 190,
        illness: 0,
        unexcused: 0,
        other: 0,
        late: 0,
        early: 0,
        missed: 0,
        note: "",
      },
    ],
    activities: [
      {
        id: "opus-activity",
        kind: "behavior",
        grade: 1,
        semester: null,
        area: "행동특성 및 종합의견",
        subject: "",
        subjectGroup: "",
        credits: null,
        text: "TEST ONLY 관찰 기록",
        sourcePage: "1",
        hours: null,
      },
    ],
  };
  const service = new ReviewService(f.store, f.secret);
  const build = async (candidate, path) => {
    const input = { revision: 0, data: structuredClone(candidate) };
    if (path === "extraction") {
      for (const kind of ["grades", "attendance", "activities"])
        for (const row of input.data[kind]) row.sourceRef = [source];
      const extraction = {
        directoryRevision: (await f.store.get("directory")).revision,
        studentRevision: (await f.store.get("student/" + sid)).revision,
        baseDataRevision: input.revision,
        attachmentId,
        sha256,
        extractorVersion: source.extractorVersion,
        layoutVersion: source.layoutVersion,
        issues: [],
        review: {
          identityConfirmed: true,
          confirmedFields: requiredExtractionFields(input.data),
          // Exactly one row per kind: all three must be sampled regardless of seed.
          sampledRows: ["activities/opus-activity", "attendance/1", "grades/opus-grade"],
          acknowledgedWarnings: [],
          excludedRows: [],
          removedRows: [],
        },
      };
      extraction.candidateDigest = await hash(
        JSON.stringify(canonicalWire({ data: input.data, extraction })),
      );
      input.extraction = extraction;
    }
    return input;
  };
  const write = (input) => service.write(f.admin.id, randomUUID(), sid, "saveData", input);
  return { ...f, sid, teacher, otherTeacher, data, service, build, write };
}
const snapshot = (f) => structuredClone([...f.store.rows.entries()]);
const mismatches = [
  [
    "grade rawScore zero marked missing",
    (data) => {
      data.grades[0].rawScore = 0;
      data.grades[0].valueStates.rawScore = "missing";
    },
  ],
  [
    "grade rank marked not-applicable",
    (data) => {
      data.grades[0].valueStates.rank = "not-applicable";
    },
  ],
  [
    "grade credits marked missing",
    (data) => {
      data.grades[0].valueStates.credits = "missing";
    },
  ],
  [
    "grade null stdDev marked value",
    (data) => {
      data.grades[0].valueStates.stdDev = "value";
    },
  ],
  [
    "attendance zero marked missing",
    (data) => {
      data.attendance[0].valueStates = { illness: "missing" };
    },
  ],
  [
    "activity hours zero marked not-calculated",
    (data) => {
      data.activities[0].hours = 0;
      data.activities[0].valueStates = { hours: "not-calculated" };
    },
  ],
];

test("Opus storage regression: forged-wire harness also accepts coherent reviewed data", async () => {
  for (const path of ["CSV", "extraction"]) {
    const f = await storageFixture();
    const result = await f.write(await f.build(f.data, path));
    assert.equal(result.saved, true);
    assert.equal((await f.store.get("review-data/" + f.sid)).revision, 1);
  }
});

test("Opus storage regression: v2 schema rejects values inconsistent with their states", async (t) => {
  const f = await storageFixture();
  assert.equal(reviewDataSchema.safeParse(f.data).success, true, "The control is valid v2 data");
  for (const [name, mutate] of mismatches)
    await t.test(name, () => {
      const data = structuredClone(f.data);
      mutate(data);
      assert.equal(reviewDataSchema.safeParse(data).success, false);
    });
});

test("Opus storage regression: neither CSV nor reviewed extraction persists contradictory value states", async (t) => {
  for (const path of ["CSV", "extraction"])
    for (const [name, mutate] of mismatches)
      await t.test(`${path}: ${name}`, async () => {
        const f = await storageFixture(),
          data = structuredClone(f.data);
        mutate(data);
        const input = await f.build(data, path),
          before = snapshot(f);
        await assert.rejects(
          () => f.write(input),
          (error) => error.status === 400 || error.name === "ZodError",
        );
        assert.deepEqual(
          snapshot(f),
          before,
          "Rejected data must not write history, audit or current rows",
        );
      });
});

test("Opus storage regression: replacing unsourced grade nulls needs explicit CSV loss consent", async (t) => {
  for (const [field, state, replacement] of [
    ["stdDev", "not-calculated", 0],
    ["subjectMean", "missing", 0],
    ["enrollmentCount", "missing", 1],
    ["rawScore", "missing", 0],
  ])
    await t.test(field, async () => {
      const f = await storageFixture(),
        prior = structuredClone(f.data);
      prior.grades[0][field] = null;
      prior.grades[0].valueStates[field] = state;
      await f.write({ revision: 0, data: prior });
      const next = structuredClone((await f.store.get("review-data/" + f.sid)).value);
      assert.equal(next.grades[0].sourceRef, undefined);
      next.grades[0][field] = replacement;
      next.grades[0].valueStates[field] = "value";
      assert.equal(
        reviewDataSchema.safeParse(next).success,
        true,
        "Replacement is internally coherent",
      );
      const before = snapshot(f);
      await assert.rejects(
        () => f.write({ revision: 1, data: next }),
        (error) => error.status === 400 || error.name === "ZodError",
      );
      assert.deepEqual(snapshot(f), before);
      await f.write({ revision: 1, data: next, allowExtendedFieldLoss: true });
      assert.equal((await f.store.get("review-data/" + f.sid)).value.grades[0][field], replacement);
    });
});

test("Opus storage regression: authors can withdraw unchanged shared evaluations of replaced and retracted data", async (t) => {
  for (const mode of ["replacement", "restore WRONG_SOURCE"])
    await t.test(mode, async () => {
      const f = await storageFixture();
      await f.write({ revision: 0, data: f.data });
      let dataRevision = 1;
      if (mode.startsWith("restore")) {
        const second = structuredClone(f.data);
        second.sourceVersion = "opus-storage-second";
        await f.write({ revision: 1, data: second });
        dataRevision = 2;
      }
      const evaluationId = randomUUID(),
        evaluation = {
          status: "shared",
          dataRevision,
          ratings: [
            {
              criterionId: "inquiry",
              score: 3,
              reason: "TEST ONLY 근거",
              evidenceIds: ["opus-grade"],
            },
          ],
          summary: "TEST ONLY 평가",
          questions: "TEST ONLY 질문",
          nextSteps: "TEST ONLY 후속",
        };
      await f.service.write(f.teacher.account.id, evaluationId, f.sid, "saveEvaluation", {
        revision: 0,
        evaluation,
      });
      await f.service.write(f.otherTeacher.account.id, randomUUID(), f.sid, "addComment", {
        revision: 1,
        evaluationId,
        criterionId: "inquiry",
        body: "TEST ONLY 토론",
      });
      if (mode === "replacement") {
        const next = structuredClone(f.data);
        next.sourceVersion = "opus-storage-next";
        next.grades[0].id = "replacement-grade";
        await f.write({ revision: 1, data: next, allowExtendedFieldLoss: true });
      } else
        await f.service.write(f.admin.id, randomUUID(), f.sid, "restoreData", {
          revision: 2,
          fromRevision: 1,
          reasonCode: "WRONG_SOURCE",
        });
      const shared = await f.service.view(f.otherTeacher.account, f.sid);
      assert.equal(shared.evaluations.length, 1);
      assert.equal(shared.comments.length, 1);
      const board = await f.store.get("review-board/" + f.sid);
      await f.service.write(f.teacher.account.id, randomUUID(), f.sid, "saveEvaluation", {
        revision: board.revision,
        evaluation: { ...evaluation, id: evaluationId, status: "draft" },
      });
      const author = await f.service.view(f.teacher.account, f.sid);
      assert.equal(author.evaluations[0].status, "draft");
      assert.equal(author.evaluations[0].dataRevision, dataRevision);
      assert.deepEqual(author.evaluations[0].ratings, evaluation.ratings);
      assert.equal(author.evaluations[0].summary, evaluation.summary);
      const hidden = await f.service.view(f.otherTeacher.account, f.sid);
      assert.deepEqual(hidden.evaluations, []);
      assert.deepEqual(hidden.comments, []);
      assert.equal(
        (await f.store.get("review-board/" + f.sid)).value.comments.length,
        1,
        "Withdrawal preserves stored discussion",
      );
    });
});
