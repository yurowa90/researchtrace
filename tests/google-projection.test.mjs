import assert from "node:assert/strict";
import test from "node:test";
import { googlePortalData } from "../lib/google-school.ts";
import { insertRow } from "../lib/school-tables.ts";
import { studentReadiness, studentReadinessLookup } from "../lib/portal-workflow.ts";
import { adminOverview } from "../lib/admin-overview.ts";
import { syntheticSchool } from "./fixtures/synthetic-school.mjs";

function assertProjectionScope(fixture, viewer, expectedIds) {
  const data = googlePortalData(fixture.state, viewer),
    allowed = new Set(expectedIds);
  assert.deepEqual(
    data.students.map((row) => row.id).sort((a, b) => a - b),
    expectedIds.toSorted((a, b) => a - b),
  );
  for (const name of [
    "activities",
    "fingerprints",
    "threads",
    "records",
    "profileSnapshots",
    "profileSections",
    "academicCourses",
  ]) {
    assert.ok(
      data[name].every((row) => allowed.has(row.studentId)),
      `${name} must remain within the viewer scope`,
    );
  }
  const classes = new Set(data.classes.map((row) => row.id));
  const expectedSubjects = fixture.state.tables.subjects
    .filter(
      (row) =>
        classes.has(row.classId) ||
        data.activities.some((activity) => activity.subjectId === row.id),
    )
    .sort((a, b) => a.sortOrder - b.sortOrder);
  assert.deepEqual(data.subjects, expectedSubjects);
  const expectedPending = fixture.state.tables.users
    .filter(
      (row) =>
        row.status === "pending" &&
        (data.viewer.role === "admin" ||
          data.students.some(
            (student) => student.email?.toLowerCase() === row.email.toLowerCase(),
          )),
    )
    .map((row) => row.id);
  assert.deepEqual(
    data.pendingUsers.map((row) => row.id),
    data.viewer.role === "student" ? [] : expectedPending,
  );
  assert.ok(
    data.records.every(
      (row) => !Object.hasOwn(row, "objectKey") && !Object.hasOwn(row, "ownerUserId"),
    ),
  );
  assert.ok(
    data.profileSnapshots.every(
      (row) => !Object.hasOwn(row, "rawJson") && !Object.hasOwn(row, "createdBy"),
    ),
  );
  return data;
}

test("indexed Google projections keep student and teacher scopes while preserving old subjects after a transfer", () => {
  const fixture = syntheticSchool(90, 3),
    { state, admin, teachers, students } = fixture;
  const unchanged = structuredClone(state);
  assertProjectionScope(
    fixture,
    admin,
    Array.from({ length: 90 }, (_, index) => index + 1),
  );
  assertProjectionScope(
    fixture,
    teachers[0],
    Array.from({ length: 30 }, (_, index) => index + 1),
  );
  assertProjectionScope(fixture, { ...students[0], role: "admin" }, [1]);
  assert.deepEqual(state, unchanged, "projection must not mutate source data");
  state.tables.students[0].classId = 2;
  const transferred = assertProjectionScope(fixture, teachers[1], [
    1,
    ...Array.from({ length: 30 }, (_, index) => index + 31),
  ]);
  assert.ok(
    transferred.subjects.some((row) => row.classId === 1),
    "historical subjects follow the transferred student's activities",
  );
  assertProjectionScope(
    fixture,
    teachers[0],
    Array.from({ length: 29 }, (_, index) => index + 2),
  );
  teachers[1].status = "suspended";
  assertProjectionScope(fixture, { ...teachers[1], status: "approved" }, []);
  teachers[1].status = "approved";
  state.tables.classes[1].teacherId = teachers[0].id;
  assertProjectionScope(fixture, teachers[1], []);
  assertProjectionScope(
    fixture,
    teachers[0],
    Array.from({ length: 60 }, (_, index) => index + 1),
  );
});

test("indexed reference visibility preserves selection order and student double-link checks include archived rows", () => {
  const fixture = syntheticSchool(31, 1),
    { state, admin, students } = fixture;
  for (const [id, status] of [
    [1, "active"],
    [2, "archived"],
    [3, "active"],
  ])
    insertRow(state, "referenceMaterials", {
      id,
      status,
      title: `가상 기준 ${id}`,
      uploadedBy: admin.id,
      category: "other",
      objectKey: `private/${id}`,
      originalName: "가상.pdf",
      contentType: "application/pdf",
      sizeBytes: 1,
      sha256: "a",
    });
  insertRow(state, "referenceSelections", { userId: admin.id, materialIdsJson: '[3,"1",2,999]' });
  assert.deepEqual(googlePortalData(state, admin).selectedReferenceMaterialIds, [3, 1]);
  assert.deepEqual(googlePortalData(state, students[0]).referenceMaterials, []);
  state.tables.referenceMaterials[2].status = "archived";
  assert.deepEqual(googlePortalData(state, admin).selectedReferenceMaterialIds, [1]);
  state.tables.students[30].userId = students[0].id;
  state.tables.students[30].status = "archived";
  assert.throws(() => googlePortalData(state, students[0]), /여러 학생/);
});

test("readiness lookup matches scans, keeps first active version and class, and respects interleaved record ownership", () => {
  const data = {
    classes: [
      { id: 1, grade: 2 },
      { id: 2, grade: 3 },
      { id: 1, grade: 3 },
    ],
    students: [
      { id: 1, classId: 1, status: "active", isExample: false, userId: null },
      { id: 2, classId: 2, status: "active", isExample: false, userId: 2 },
      { id: 3, classId: 999, status: "graduated", isExample: false, userId: null },
    ],
    records: [
      { id: 1, studentId: 1, recordGrade: 1, schoolYear: 2025 },
      { id: 2, studentId: 2, recordGrade: 2, schoolYear: 2025 },
      { id: 3, studentId: 1, coverage: [{ grade: 2, schoolYear: 2026 }] },
      { id: 4, studentId: 2, recordGrade: 1, schoolYear: 2024 },
    ],
    profileSnapshots: [
      { id: 1, studentId: 1, isActive: false },
      { id: 2, studentId: 2, isActive: true },
      { id: 3, studentId: 1, isActive: true },
      { id: 4, studentId: 1, isActive: true },
    ],
  };
  const before = structuredClone(data),
    lookup = studentReadinessLookup(data);
  for (const student of data.students)
    assert.deepEqual(lookup(student), studentReadiness(data, student));
  assert.equal(lookup(data.students[0]).classroom.grade, 2);
  assert.equal(lookup(data.students[0]).profile.id, 3);
  assert.deepEqual(lookup(data.students[1]).covered, [
    { grade: 2, schoolYear: 2025 },
    { grade: 1, schoolYear: 2024 },
  ]);
  assert.deepEqual(
    adminOverview(data, lookup),
    adminOverview(data, (student) => studentReadiness(data, student)),
  );
  assert.deepEqual(data, before);
  data.profileSnapshots[2].isActive = false;
  assert.equal(
    studentReadinessLookup(data)(data.students[0]).profile.id,
    4,
    "a new report uses a fresh index",
  );
});
