import { performance } from "node:perf_hooks";
import { fixture } from "../tests/trace-fixture.mjs";
import { emptyStudent, memberOf } from "../lib/trace/model.ts";
const results = [];
for (const count of [300, 900, 1140]) {
  const f = await fixture(),
    d = await f.service.directory(),
    students = [];
  function seed(key, value) {
    f.store.rows.set(key, { key, revision: 1, value });
  }
  for (let i = 0; i < count; i++) {
    const id = crypto.randomUUID(),
      sid = crypto.randomUUID(),
      account = {
        ...f.admin,
        id,
        role: "student",
        email: "fixture" + i + "@example.test",
        name: "가상학생" + i,
        studentId: sid,
        subject: null,
      },
      student = {
        id: sid,
        name: account.name,
        number: String(10000 + i),
        grade: (i % 3) + 1,
        year: 2026,
        className: (i % 30) + 1 + "반",
        accountId: id,
        status: "active",
      };
    d.value.students.push(student);
    d.value.members.push(memberOf(account));
    seed("account/" + id, account);
    const doc = emptyStudent();
    for (let j = 0; j < 10; j++) {
      const eid = crypto.randomUUID(),
        entry = {
          id: eid,
          kind: "plan",
          title: "연구 계획 " + j,
          body: "관찰과 근거를 기록한다. ".repeat(100),
          authorId: id,
          authorName: account.name,
          sharedWith: [],
          year: 2026,
          revision: 1,
          createdAt: "2026-09-19T00:00:00Z",
          updatedAt: "2026-09-19T00:00:00Z",
        };
      const { body, ...summary } = entry;
      void body;
      doc.entries.push(summary);
      seed("entry/" + sid + "/" + eid, entry);
    }
    seed("student/" + sid, doc);
    students.push({ account, student });
  }
  seed("directory", d.value);
  const alumni = Array.from({ length: 1800 }, (_, i) => ({
    id: crypto.randomUUID(),
    name: "가상졸업생" + i,
    number: String(i),
    grade: 3,
    year: 2020,
    className: "졸업반",
    accountId: crypto.randomUUID(),
    status: "graduated",
  }));
  seed("archive-index", alumni);
  f.store.reads = [];
  const before = performance.now(),
    view = await f.service.view(students[0].account, students[0].student.id);
  const readMs = performance.now() - before,
    bodyBytes = Buffer.byteLength(JSON.stringify(view));
  if (view.students.length !== 1 || f.store.reads.includes("archive-index"))
    throw Error("projection leak");
  const concurrency = [];
  for (const writers of [38, 76]) {
    const start = performance.now(),
      writes = await Promise.allSettled(
        students
          .slice(0, writers)
          .map((s, i) => f.write(s, s, "activity", { body: "동시 작성 " + i })),
      );
    if (writes.some((r) => r.status !== "fulfilled")) throw Error("different-student write failed");
    concurrency.push({
      writers,
      success: writes.length,
      conflicts: 0,
      syntheticMs: Math.round(performance.now() - start),
    });
  }
  results.push({
    activeStudents: count,
    alumni: alumni.length,
    entriesPerStudent: 10,
    studentResponseBytes: bodyBytes,
    syntheticReadMs: Number(readMs.toFixed(2)),
    archiveReads: 0,
    concurrency,
  });
}
console.log(
  JSON.stringify(
    { kind: "synthetic-in-memory-not-live-Google", generatedAt: new Date().toISOString(), results },
    null,
    2,
  ),
);
