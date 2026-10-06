import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { ReviewService, reviewDataSchema } from "../lib/trace/review-service.ts";
import { emptyReviewData } from "../lib/trace/review-model.ts";
import { hash } from "../lib/trace/crypto.ts";
import {
  requiredExtractionFields,
  requiredSampleRows,
} from "../lib/trace/record-extract/review.ts";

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
          sampledRows: await requiredSampleRows(input.data),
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
const snapshot = (f) =>
  structuredClone({ rows: [...f.store.rows.entries()], receipts: [...f.store.receipts.entries()] });

// CSV conversion must not invent a value where the prior structured record
// explicitly said missing, invalid, not-applicable or not-calculated.
const stateTransitions = [
  ["activity hours", "activities", "hours", 0],
  ["attendance schoolDays", "attendance", "schoolDays", 0],
  ["grade achievementDistribution", "grades", "achievementDistribution", { A: 0 }],
  ["activity credits", "activities", "credits", 0],
  ["activity semester", "activities", "semester", 1],
];
function stateData(base, kind, field, state) {
  const data = structuredClone(base),
    row = data[kind][0];
  // Subject activities support optional semester and credits in the v2 contract.
  if (kind === "activities") {
    row.kind = "subject";
    row.area = "";
    row.subject = "가상 수학";
    row.subjectGroup = "수학";
  }
  if (field === "achievementDistribution") delete row[field];
  else row[field] = null;
  row.valueStates = { ...row.valueStates, [field]: state };
  return reviewDataSchema.parse(data);
}
for (const [label, kind, field, value] of stateTransitions)
  for (const state of ["missing", "invalid", "not-applicable", "not-calculated"])
    test(`Opus storage r1 regression: CSV ${label} ${state} to value requires explicit loss consent`, async () => {
      const f = await storageFixture();
      const previous = stateData(f.data, kind, field, state);
      await f.write({ revision: 0, data: previous });
      const next = structuredClone(previous);
      next[kind][0][field] = value;
      next[kind][0].valueStates[field] = "value";
      assert.equal(reviewDataSchema.safeParse(next).success, true);
      const before = snapshot(f);
      await assert.rejects(
        () => f.write({ revision: 1, data: next }),
        (error) => error.status === 400,
      );
      assert.deepEqual(
        snapshot(f),
        before,
        "Rejected replacement must leave current, history, audit and receipt unchanged",
      );
    });

for (const [label, kind, field, value] of stateTransitions)
  test(`Opus storage r1 control: explicitly consented CSV ${label} replacement is valid`, async () => {
    const f = await storageFixture();
    const previous = stateData(f.data, kind, field, "missing");
    await f.write({ revision: 0, data: previous });
    const next = structuredClone(previous);
    next[kind][0][field] = value;
    next[kind][0].valueStates[field] = "value";
    await f.write({ revision: 1, data: next, allowExtendedFieldLoss: true });
    const view = await f.service.view(f.admin, f.sid);
    assert.equal(view.dataRevision, 2);
    assert.deepEqual(view.data[kind][0][field], value);
  });

for (const kind of ["grades", "activities"])
  test(`Opus storage r1 regression: extraction cannot silently remove prior ${kind} while retaining other rows`, async () => {
    const f = await storageFixture(),
      previous = structuredClone(f.data);
    previous[kind].push({
      ...structuredClone(previous[kind][0]),
      id: "prior-omitted-row",
      grade: 2,
    });
    await f.write({ revision: 0, data: previous });
    const input = await f.build(f.data, "extraction");
    input.revision = 1;
    input.extraction.baseDataRevision = input.revision;
    const { candidateDigest: _previousDigest, ...extraction } = input.extraction;
    void _previousDigest;
    input.extraction.candidateDigest = await hash(
      JSON.stringify(canonicalWire({ data: input.data, extraction })),
    );
    // All existing confirmation gates are satisfied. No invented removal contract:
    // this unchanged wire payload has no acknowledgement of the prior omitted row.
    assert.ok(input.data[kind].length > 0);
    assert.deepEqual(input.extraction.review.excludedRows, []);
    const before = snapshot(f);
    await assert.rejects(
      () => f.write(input),
      (error) => error.status === 400,
    );
    assert.deepEqual(
      snapshot(f),
      before,
      "Unacknowledged removal must not persist any row or receipt",
    );
  });
