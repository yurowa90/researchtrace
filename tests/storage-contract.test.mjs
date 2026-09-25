import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { getDb } from "../db/index.ts";
import { performPortalAction } from "../lib/data.ts";
import { applyGoogleAction } from "../lib/google-school.ts";
import { emptySchoolState, insertRow, schoolTables, tableNames } from "../lib/school-tables.ts";

class MemoryD1 {
  sql = new DatabaseSync(":memory:");
  constructor() {
    this.sql.exec("PRAGMA foreign_keys=ON");
    for (const name of readdirSync(new URL("../drizzle/", import.meta.url))
      .filter((name) => name.endsWith(".sql"))
      .sort()) {
      this.sql.exec(readFileSync(new URL(`../drizzle/${name}`, import.meta.url), "utf8"));
    }
  }
  prepare(query) {
    const { sql } = this;
    const statement = (parameters) => ({
      bind(...values) {
        return statement(values);
      },
      async raw() {
        const prepared = sql.prepare(query);
        prepared.setReturnArrays(true);
        return prepared.all(...parameters);
      },
      async all() {
        return { success: true, results: sql.prepare(query).all(...parameters), meta: {} };
      },
      async run() {
        sql.prepare(query).run(...parameters);
        return { success: true, results: [], meta: {} };
      },
    });
    return statement([]);
  }
  async batch(statements) {
    this.sql.exec("BEGIN");
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.all());
      this.sql.exec("COMMIT");
      return results;
    } catch (error) {
      this.sql.exec("ROLLBACK");
      throw error;
    }
  }
}

function normalized(value) {
  if (Array.isArray(value)) return value.map(normalized);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .map(([key, item]) => [
          key,
          key === "inviteCode"
            ? "<generated code>"
            : key.endsWith("At") && item !== null
              ? "<timestamp>"
              : normalized(item),
        ]),
    );
  return value;
}

async function fixture(context) {
  const state = emptySchoolState(),
    initialTime = "2001-01-01T00:00:00.000Z";
  const account = (authUserId, role, status = "approved") =>
    insertRow(state, "users", {
      authUserId,
      role,
      status,
      email: `${authUserId}@example.test`,
      displayName: `가상 ${authUserId}`,
      createdAt: initialTime,
    });
  const admin = account("admin", "admin"),
    teacher = account("teacher", "teacher"),
    student = account("student", "student"),
    otherTeacher = account("other-teacher", "teacher"),
    pending = account("pending", "student", "pending");
  insertRow(state, "classes", {
    teacherId: teacher.id,
    name: "담당 학급",
    grade: 2,
    schoolYear: 2026,
    inviteCode: "ONE",
    createdAt: initialTime,
  });
  insertRow(state, "classes", {
    teacherId: otherTeacher.id,
    name: "다른 학급",
    grade: 3,
    schoolYear: 2026,
    inviteCode: "TWO",
    createdAt: initialTime,
  });
  insertRow(state, "students", {
    classId: 1,
    userId: student.id,
    name: "가상 학생",
    studentNumber: "001",
    email: student.email,
    createdAt: initialTime,
  });
  insertRow(state, "students", {
    classId: 2,
    name: "다른 학생",
    studentNumber: "002",
    email: "other@example.test",
    createdAt: initialTime,
  });
  insertRow(state, "subjects", { classId: 1, name: "기존 과목", sortOrder: 4 });
  insertRow(state, "subjects", { classId: 2, name: "다른 학급 과목", sortOrder: 1 });
  for (const [id, status] of [
    [1, "active"],
    [2, "archived"],
    [3, "active"],
  ])
    insertRow(state, "referenceMaterials", {
      id,
      status,
      category: "evaluation_criteria",
      uploadedBy: admin.id,
      title: `평가 기준 ${id}`,
      objectKey: `reference/${id}`,
      originalName: `guide-${id}.pdf`,
      contentType: "application/pdf",
      sizeBytes: 1,
      sha256: "a",
      createdAt: initialTime,
    });
  const memory = new MemoryD1();
  globalThis.__portalTestEnv.DB = memory;
  context.after(() => {
    delete globalThis.__portalTestEnv.DB;
    memory.sql.close();
  });
  for (const name of tableNames)
    if (state.tables[name].length)
      await getDb().insert(schoolTables[name]).values(state.tables[name]);
  const dump = async () =>
    Object.fromEntries(
      await Promise.all(
        tableNames.map(async (name) => [name, await getDb().select().from(schoolTables[name])]),
      ),
    );
  const equalState = async () =>
    assert.deepEqual(normalized(await dump()), normalized(state.tables));
  const run = async (body, viewer = teacher) => {
    const d1 = await performPortalAction(viewer, structuredClone(body));
    const google = applyGoogleAction(state, viewer, structuredClone(body));
    assert.deepEqual(normalized(d1), normalized(google), `response contract: ${body.action}`);
    await equalState();
    return google;
  };
  const reject = async (body, viewer = teacher) => {
    const beforeD1 = await dump(),
      beforeGoogle = structuredClone(state.tables);
    await assert.rejects(
      () => performPortalAction(viewer, structuredClone(body)),
      `D1 must reject ${body.action}`,
    );
    assert.throws(
      () => applyGoogleAction(state, viewer, structuredClone(body)),
      `Google must reject ${body.action}`,
    );
    assert.deepEqual(await dump(), beforeD1, "rejected D1 action must not mutate data");
    assert.deepEqual(state.tables, beforeGoogle, "rejected Google action must not mutate data");
  };
  return {
    state,
    admin,
    teacher,
    student,
    otherTeacher,
    pending,
    initialTime,
    memory,
    run,
    reject,
  };
}

const activity = (values = {}) => ({
  action: "addActivity",
  studentId: 1,
  subjectId: 1,
  title: "  광합성 탐구  ",
  activityType: "실험",
  activityDate: "2026-09-19",
  rawText: "빛의 세기에 따라 광합성의 속도가 어떻게 변하는지 측정하고 표로 비교했다.",
  sourceNote: "  수업 기록  ",
  ...values,
});
const thread = (values = {}) => ({
  action: "addThread",
  studentId: 1,
  title: "  생명 연구  ",
  focusQuestion: "  빛과 생물의 관계는 무엇인가?  ",
  ...values,
});

test("D1 and Google create identical class subjects, colors and sort orders", async (context) => {
  const f = await fixture(context);
  const result = await f.run(
    {
      action: "addClass",
      teacherId: f.teacher.id,
      name: "  새 학급  ",
      grade: 3,
      schoolYear: 2027,
    },
    f.admin,
  );
  assert.deepEqual(
    f.state.tables.subjects
      .filter((row) => row.classId === result.classroom.id)
      .map((row) => [row.name, row.color, row.sortOrder]),
    [
      ["통합과학", "#2457d6", 1],
      ["과학탐구실험", "#0d8b72", 2],
      ["생명과학", "#8a4fd3", 3],
    ],
  );
  const added = await f.run({ action: "addSubject", classId: 1, name: "  심화 과학  " });
  assert.equal(added.subject.sortOrder, 5);
  await f.reject({ action: "addSubject", classId: 1, name: "심화 과학" });
  await f.reject({ action: "addClass", name: "잘못된 학급", grade: 1, schoolYear: 2026 });
});

test("single-student registration preserves optional email and rejects invalid or duplicated identities in both stores", async (context) => {
  const f = await fixture(context);
  const missing = await f.run({
    action: "addStudent",
    classId: 1,
    studentNumber: " 0003 ",
    name: " 이메일 없는 학생 ",
  });
  assert.equal(missing.student.email, null);
  assert.equal(missing.student.studentNumber, "0003");
  const linked = await f.run({
    action: "addStudent",
    classId: 1,
    studentNumber: "0004",
    name: "연결할 학생",
    email: " PENDING@EXAMPLE.TEST ",
  });
  assert.equal(linked.student.userId, f.pending.id);
  assert.equal(f.state.tables.users.find((row) => row.id === f.pending.id).status, "approved");
  for (const values of [
    { studentNumber: "0003" },
    { email: "other@example.test" },
    { email: f.teacher.email },
    { email: "invalid" },
    { name: " " },
  ])
    await f.reject({
      action: "addStudent",
      classId: 1,
      studentNumber: "0999",
      name: "가상 신규",
      email: "new@example.test",
      ...values,
    });
});

test("activity, developing thread, sparse sequence and duplicate link contracts agree", async (context) => {
  const f = await fixture(context);
  const first = await f.run(activity()),
    second = await f.run(activity({ title: "두 번째 활동" }));
  assert.equal(first.activity.status, "submitted");
  const result = await f.run(thread());
  assert.equal(result.thread.status, "developing");
  await f.run({
    action: "linkActivity",
    threadId: result.thread.id,
    activityId: first.activity.id,
  });
  f.state.tables.threadActivities[0].sequence = 7;
  f.memory.sql.exec("UPDATE thread_activities SET sequence=7");
  await f.run({
    action: "linkActivity",
    threadId: result.thread.id,
    activityId: second.activity.id,
  });
  await f.run({
    action: "linkActivity",
    threadId: result.thread.id,
    activityId: first.activity.id,
  });
  assert.deepEqual(
    f.state.tables.threadActivities.map((row) => row.sequence),
    [7, 8],
  );
});

test("analysis, edits, approval, return and reanalysis retain identical statuses and approval metadata", async (context) => {
  const f = await fixture(context),
    created = await f.run(activity());
  f.state.tables.activities[0].updatedAt = f.initialTime;
  f.memory.sql.prepare("UPDATE activities SET updated_at=?").run(f.initialTime);
  const analysis = await f.run({ action: "analyzeActivity", activityId: created.activity.id });
  assert.notEqual(f.state.tables.activities[0].updatedAt, f.initialTime);
  const fingerprintId = analysis.fingerprint.id;
  await f.run({
    action: "updateFingerprint",
    fingerprintId,
    summary: "  원문을 대조한 분석  ",
    keywords: ["  빛  ", " ", 5, ...Array.from({ length: 25 }, (_, index) => `키워드 ${index}`)],
    methods: null,
    evidence: ["측정 기록"],
  });
  assert.equal(JSON.parse(f.state.tables.fingerprints[0].keywordsJson).length, 20);
  for (const action of ["approveFingerprint", "returnFingerprint", "approveFingerprint"]) {
    f.state.tables.activities[0].updatedAt = f.initialTime;
    f.memory.sql.prepare("UPDATE activities SET updated_at=?").run(f.initialTime);
    await f.run({ action, fingerprintId });
    assert.notEqual(f.state.tables.activities[0].updatedAt, f.initialTime);
  }
  await f.run({ action: "analyzeActivity", activityId: created.activity.id });
  const row = f.state.tables.fingerprints[0];
  assert.equal(row.status, "draft");
  assert.equal(row.approvedBy, null);
  assert.equal(row.approvedAt, null);
});

test("activity and thread validation rejects invalid fields, roles and cross-student links without writes", async (context) => {
  const f = await fixture(context);
  for (const body of [
    activity({ title: " " }),
    activity({ title: "x".repeat(181) }),
    activity({ sourceNote: "x".repeat(601) }),
    activity({ studentId: 2, subjectId: 2 }),
    activity({ subjectId: 2 }),
    thread({ focusQuestion: " " }),
    thread({ studentId: 2 }),
    thread({ title: "x".repeat(161) }),
  ])
    await f.reject(body);
  for (const viewer of [
    f.student,
    { ...f.teacher, status: "pending" },
    { ...f.teacher, status: "suspended" },
  ]) {
    // Persist the account state as it would be resolved by both request paths.
    f.state.tables.users.find((row) => row.id === viewer.id).status = viewer.status;
    f.memory.sql.prepare("UPDATE users SET status=? WHERE id=?").run(viewer.status, viewer.id);
    await f.reject(activity(), viewer);
    await f.reject(thread(), viewer);
  }
  f.state.tables.users.find((row) => row.id === f.teacher.id).status = "approved";
  f.memory.sql.prepare("UPDATE users SET status='approved' WHERE id=?").run(f.teacher.id);
  const own = await f.run(thread());
  const other = await f.run(activity({ studentId: 2, subjectId: 2 }), f.admin);
  await f.reject({
    action: "linkActivity",
    threadId: own.thread.id,
    activityId: other.activity.id,
  });
  const analysis = await f.run(
    { action: "analyzeActivity", activityId: other.activity.id },
    f.admin,
  );
  await f.reject({ action: "approveFingerprint", fingerprintId: analysis.fingerprint.id });
  await f.reject({
    action: "updateFingerprint",
    fingerprintId: analysis.fingerprint.id,
    summary: "다른 학생",
  });
});

test("reference selections replace and clear consistently and accept only active unique numeric IDs", async (context) => {
  const f = await fixture(context);
  await f.run({ action: "setReferenceSelection", materialIds: [1, 3] });
  await f.run({ action: "setReferenceSelection", materialIds: [3] });
  await f.run({ action: "setReferenceSelection", materialIds: [] });
  for (const materialIds of [
    [2],
    [999],
    [1, 1],
    ["1"],
    [0],
    Array.from({ length: 21 }, (_, index) => index + 1),
  ])
    await f.reject({ action: "setReferenceSelection", materialIds });
  await f.reject({ action: "setReferenceSelection", materialIds: [1] }, f.student);
  await f.reject({ action: "setReferenceStatus", materialId: 1, status: "archived" });
  await f.reject({ action: "setReferenceStatus", materialId: "1", status: "archived" }, f.admin);
  await f.run({ action: "setReferenceStatus", materialId: 1, status: "archived" }, f.admin);
  await f.reject({ action: "setReferenceSelection", materialIds: [1] });
  await f.run({ action: "setReferenceStatus", materialId: 1, status: "active" }, f.admin);
});

test("graduation, archive and restoration use the same action contract and preserve history fields", async (context) => {
  const f = await fixture(context);
  await f.run({
    action: "updateStudentStatus",
    studentId: 1,
    status: "graduated",
    graduatedYear: 2028,
  });
  await f.run({ action: "archiveStudent", studentId: 1 });
  assert.equal(f.state.tables.students[0].graduatedYear, 2028);
  await f.run({ action: "updateStudentStatus", studentId: 1, status: "active" });
  assert.equal(f.state.tables.students[0].graduatedYear, null);
  await f.reject({ action: "updateStudentStatus", studentId: 1, status: "archived" });
  await f.reject({
    action: "updateStudentStatus",
    studentId: 1,
    status: "graduated",
    graduatedYear: 2021,
  });
  await f.reject({ action: "archiveStudent", studentId: 2 });
});
