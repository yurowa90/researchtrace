// Local synthetic benchmark only: no remote bindings, credentials or Drive calls.
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { performance } from "node:perf_hooks";
import { D1Store } from "../lib/trace/d1-store.ts";
import { SchoolAuth } from "../lib/trace/auth.ts";
import { SchoolService } from "../lib/trace/service.ts";
import { hash, randomKey } from "../lib/trace/crypto.ts";
import { emptyStudent, memberOf } from "../lib/trace/model.ts";
import { SQLiteD1 } from "../tests/trace-d1-fixture.mjs";

const entriesPerStudent = 10,
  body = "가".repeat(2000),
  bodyBytes = Buffer.byteLength(body);
const at = "2026-09-20T00:00:00.000Z";
const refusedBlobs = {
  async putBlob() {
    throw Error("Synthetic metadata benchmark cannot write Drive");
  },
  async getBlob() {
    throw Error("Synthetic metadata benchmark cannot read Drive");
  },
};

class Meter {
  scope = new AsyncLocalStorage();
  maxSize = 0;
  constructor(db) {
    this.db = db;
  }
  add(result) {
    const m = this.scope.getStore();
    for (const r of Array.isArray(result) ? result : [result]) {
      this.maxSize = Math.max(this.maxSize, r.meta?.size_after || 0);
      if (!m) continue;
      m.returnedRows += (r.results || []).length;
      if (Number.isFinite(r.meta?.rows_read)) {
        m.rowsRead = (m.rowsRead ?? 0) + r.meta.rows_read;
        m.rowsWritten = (m.rowsWritten ?? 0) + (r.meta.rows_written || 0);
      }
    }
  }
  count(n = 1) {
    const m = this.scope.getStore();
    if (m) m.queries += n;
  }
  prepare(query) {
    const wrap = (raw) => ({
      raw,
      bind: (...values) => wrap(raw.bind(...values)),
      all: async () => {
        this.count();
        const r = await raw.all();
        this.add(r);
        return r;
      },
      first: async (column) => {
        this.count();
        const r = await raw.all();
        this.add(r);
        return column === undefined ? (r.results[0] ?? null) : (r.results[0]?.[column] ?? null);
      },
      run: async () => {
        this.count();
        const r = await raw.run();
        this.add(r);
        return r;
      },
    });
    return wrap(this.db.prepare(query));
  }
  async batch(statements) {
    this.count(statements.length);
    const result = await this.db.batch(statements.map((s) => s.raw));
    this.add(result);
    return result;
  }
  async invocation(fn) {
    const metrics = { queries: 0, returnedRows: 0, rowsRead: null, rowsWritten: null },
      start = performance.now();
    return this.scope.run(metrics, async () => {
      try {
        return { ok: true, value: await fn(), ...metrics, ms: performance.now() - start };
      } catch (error) {
        return {
          ok: false,
          status: error.status || 500,
          ...metrics,
          ms: performance.now() - start,
        };
      }
    });
  }
}

async function runtime(engine) {
  if (engine === "sqlite") {
    const db = new SQLiteD1();
    return {
      db,
      close: () => db.close(),
      clear: () => {
        db.batches.length = 0;
        db.reads.length = 0;
      },
      size: () =>
        Number(db.sql.prepare("PRAGMA page_count").get().page_count) *
        Number(db.sql.prepare("PRAGMA page_size").get().page_size),
    };
  }
  if (engine !== "workerd") throw Error("Use sqlite or workerd");
  const require = createRequire(import.meta.url),
    wranglerRequire = createRequire(require.resolve("wrangler")),
    { Miniflare } = wranglerRequire("miniflare");
  const mf = new Miniflare({
    modules: true,
    script: 'export default {fetch(){return new Response("Synthetic local D1 benchmark");}}',
    compatibilityDate: "2026-05-15",
    d1Databases: ["DB"],
    d1Persist: false,
  });
  const db = await mf.getD1Database("DB"),
    migration = readFileSync(
      new URL("../migrations/trace-school/0001_trace_school.sql", import.meta.url),
      "utf8",
    )
      .replace(/--[^\n]*/g, "")
      .trim()
      .split(/\n(?=CREATE )/)
      .map((s) => s.replace(/\s+/g, " ").trim())
      .join("\n");
  await db.exec(migration);
  return { db, close: () => mf.dispose(), clear: () => {}, size: () => null };
}

async function seed(store, count, clear) {
  const grades = count === 300 ? 1 : 3,
    classSize = count / (grades * 10),
    students = [],
    teachers = [],
    directory = {
      schoolId: "synthetic-school",
      schoolName: "가상 학교",
      members: [],
      students: [],
      groups: [],
      references: [],
      maintenance: false,
    };
  let changes = [];
  const put = async (key, value) => {
    changes.push({ key, revision: 0, value });
    if (changes.length === 80) {
      await store.commit({ id: randomUUID(), changes });
      changes = [];
      clear();
    }
  };
  const account = (id, role, studentId = null) => ({
    id,
    role,
    studentId,
    email: id + "@example.test",
    name: "가상 " + id,
    active: true,
    allStudents: false,
    subject: "synthetic-" + id,
    credentialVersion: 1,
    credentialHash: "synthetic-unused",
    identityHash: "synthetic-unused",
  });
  const admin = account("scale-admin", "admin");
  directory.members.push(memberOf(admin));
  await put("account/" + admin.id, admin);
  for (let i = 0; i < 20; i++) {
    const teacher = account("scale-teacher-" + String(i).padStart(2, "0"), "teacher");
    teacher.allStudents = i === 19;
    teachers.push(teacher);
    directory.members.push(memberOf(teacher));
    await put("account/" + teacher.id, teacher);
  }
  for (let i = 0; i < count; i++) {
    const id = "scale-student-" + String(i).padStart(4, "0"),
      sid = "scale-record-" + String(i).padStart(4, "0"),
      a = account(id, "student", sid),
      grade = Math.floor(i / (classSize * 10)) + 1,
      classNumber = (Math.floor(i / classSize) % 10) + 1;
    const student = {
        id: sid,
        accountId: id,
        name: a.name,
        number:
          String(grade) +
          String(classNumber).padStart(2, "0") +
          String((i % classSize) + 1).padStart(2, "0"),
        grade,
        year: 2026,
        className: classNumber + "반",
        status: "active",
      },
      token = randomKey();
    directory.members.push(memberOf(a));
    directory.students.push(student);
    await put("account/" + id, a);
    await put("session/" + (await hash(token)), {
      accountId: id,
      version: 1,
      expires: Date.now() + 3600000,
      revoked: false,
    });
    const doc = emptyStudent();
    for (let j = 0; j < entriesPerStudent; j++) {
      const eid = "scale-entry-" + String(j).padStart(2, "0"),
        entry = {
          id: eid,
          kind: "activity",
          title: "가상 연구 " + j,
          body,
          authorId: id,
          authorName: a.name,
          sharedWith: [],
          year: 2026,
          revision: 1,
          createdAt: at,
          updatedAt: at,
        };
      const { body: excluded, ...summary } = entry;
      void excluded;
      doc.entries.push(summary);
      await put("entry/" + sid + "/" + eid, entry);
    }
    await put("student/" + sid, doc);
    students.push({ account: a, student, token });
  }
  for (let grade = 1; grade <= grades; grade++)
    for (let n = 1; n <= 10; n++)
      directory.groups.push({
        id: "scale-class-" + grade + "-" + String(n).padStart(2, "0"),
        name: grade + "학년 " + n + "반",
        kind: "class",
        teachers: [teachers[n - 1].id],
        students: students
          .filter((s) => s.student.grade === grade && s.student.className === n + "반")
          .map((s) => s.student.id),
      });
  for (let n = 0; n < 10; n++)
    directory.groups.push({
      id: "scale-program-" + n,
      name: "진학지도 가상 그룹 " + n,
      kind: "first_academy",
      teachers: [teachers[10 + n].id, teachers[10 + ((n + 1) % 10)].id],
      students: students.filter((_, i) => i % 10 === n || i % 17 === n).map((s) => s.student.id),
    });
  await put("directory", directory);
  await put("archive-index", [
    {
      id: "scale-hidden-alumnus",
      accountId: "scale-hidden-account",
      name: "숨김 가상 졸업생",
      status: "graduated",
    },
  ]);
  if (changes.length) await store.commit({ id: randomUUID(), changes });
  clear();
  return {
    students,
    teachers,
    groups: directory.groups,
    admin,
    grades,
    classSize,
    directoryBytes: Buffer.byteLength(JSON.stringify(directory)),
  };
}

const round = (n) => Number(n.toFixed(2));
function summarize(results, wallMs, cpu) {
  const times = results.map((r) => r.ms).sort((a, b) => a - b),
    successful = results.filter((r) => r.ok);
  return {
    invocations: results.length,
    success: successful.length,
    conflicts: results.filter((r) => !r.ok && r.status === 409).length,
    failures: results.filter((r) => !r.ok && r.status !== 409).length,
    maxQueries: Math.max(...results.map((r) => r.queries)),
    returnedRows: results.reduce((n, r) => n + r.returnedRows, 0),
    rowsRead:
      results[0].rowsRead === null ? null : results.reduce((n, r) => n + (r.rowsRead || 0), 0),
    rowsWritten:
      results[0].rowsWritten === null
        ? null
        : results.reduce((n, r) => n + (r.rowsWritten || 0), 0),
    localWallMs: round(wallMs),
    localLatencyP50Ms: round(times[Math.floor(times.length * 0.5)]),
    localLatencyP95Ms: round(times[Math.min(times.length - 1, Math.floor(times.length * 0.95))]),
    nodeProcessCpuMs: round((cpu.user + cpu.system) / 1000),
  };
}
async function stats(db) {
  return db
    .prepare(
      "SELECT count(*) AS documents, sum(length(CAST(value AS BLOB))) AS documentBytes FROM trace_school_documents",
    )
    .first();
}
async function batch(meter, operations) {
  const started = performance.now(),
    cpu = process.cpuUsage(),
    results = await Promise.all(operations.map((fn) => meter.invocation(fn)));
  return {
    results,
    summary: summarize(results, performance.now() - started, process.cpuUsage(cpu)),
  };
}

function validateStudentView(view, actor, { student, account }) {
  const own = (row) =>
    row?.id === student.id && row.accountId === account.id && row.status === "active";
  if (
    actor.id !== account.id ||
    actor.studentId !== student.id ||
    view.viewer.id !== account.id ||
    view.viewer.studentId !== student.id ||
    view.viewer.role !== "student" ||
    !own(view.student) ||
    view.students.length !== 1 ||
    !own(view.students[0]) ||
    // This synthetic workload contains only the requesting student's own activities.
    view.document.entries.some((entry) => entry.authorId !== account.id) ||
    view.members.some((m) => m.role === "student" && m.id !== account.id)
  )
    throw Error("Synthetic scope leak");
  return Buffer.byteLength(JSON.stringify(view));
}

function matchesRoster(view, teacher, groups, students) {
  const expected = new Set(
    teacher.allStudents
      ? students.map((s) => s.student.id)
      : groups.filter((g) => g.teachers.includes(teacher.id)).flatMap((g) => g.students),
  );
  // Deleting on the first occurrence also rejects duplicates that mask a missing student.
  return (
    view.viewer.id === teacher.id &&
    view.students.length === expected.size &&
    view.students.every((s) => s.status === "active" && expected.delete(s.id))
  );
}

async function deniedDetail(service, teacher, sid) {
  try {
    await service.view(teacher, sid);
    return false;
  } catch (error) {
    if (error.status !== 404) throw error;
    return true;
  }
}

async function verifyHandoff(service, fixture) {
  const [outgoing, incoming] = fixture.teachers;
  const { student } = fixture.students[0];
  const classroom = fixture.groups.find(
    (g) => g.kind === "class" && g.students.includes(student.id),
  );
  const updated = { ...classroom, teachers: [incoming.id] };
  const groups = fixture.groups.map((g) => (g === classroom ? updated : g));
  if ((await service.view(outgoing, student.id)).student.id !== student.id) return false;
  if (!(await deniedDetail(service, incoming, student.id))) return false;
  await service.write(fixture.admin.id, randomUUID(), "saveGroup", {
    ...updated,
    revision: (await service.directory()).revision,
  });
  return (
    (await deniedDetail(service, outgoing, student.id)) &&
    (await service.view(incoming, student.id)).student.id === student.id &&
    matchesRoster(await service.view(outgoing), outgoing, groups, fixture.students) &&
    matchesRoster(await service.view(incoming), incoming, groups, fixture.students)
  );
}

export async function benchmarkD1School({ count = 300, engine = "sqlite" } = {}) {
  if (![300, 900, 1140].includes(count)) throw Error("Use a documented synthetic school size");
  const rt = await runtime(engine),
    meter = new Meter(rt.db),
    store = new D1Store(meter, refusedBlobs),
    secret = randomKey(),
    auth = new SchoolAuth(store, secret),
    service = new SchoolService(store, secret);
  try {
    const initialMemory = process.memoryUsage(),
      fixture = await seed(store, count, rt.clear),
      initial = await stats(rt.db),
      databaseBytesBefore = rt.size() ?? meter.maxSize,
      scenarios = [];
    for (const concurrency of [38, 76]) {
      const read = await batch(
        meter,
        fixture.students.slice(0, concurrency).map((s) => async () => {
          const { actor, directory } = await auth.sessionWithDirectory(s.token);
          const view = await service.view(actor, s.student.id, undefined, 0, false, directory);
          return validateStudentView(view, actor, s);
        }),
      );
      scenarios.push({
        kind: "student-read",
        concurrency,
        ...read.summary,
        responseBytes: read.results[0].value,
      });
      rt.clear();
      const before = await stats(rt.db),
        write = await batch(
          meter,
          fixture.students.slice(0, concurrency).map((s) => async () => {
            const actor = await auth.session(s.token);
            return service.write(actor.id, randomUUID(), "saveEntry", {
              studentId: s.student.id,
              revision: 0,
              kind: "activity",
              title: "가상 동시 연구 기록",
              body,
              year: 2026,
              sharedWith: [],
            });
          }),
        );
      const after = await stats(rt.db);
      scenarios.push({
        kind: "independent-student-save",
        concurrency,
        ...write.summary,
        documentGrowthBytes: after.documentBytes - before.documentBytes,
      });
      rt.clear();
    }
    const target = fixture.students[0],
      beforeEdit = await stats(rt.db),
      edit = await batch(meter, [
        async () => {
          const actor = await auth.session(target.token);
          return service.write(actor.id, randomUUID(), "saveEntry", {
            id: "scale-entry-01",
            studentId: target.student.id,
            revision: 1,
            kind: "activity",
            title: "가상 연구 기록 수정",
            body: body + "수정",
            year: 2026,
            sharedWith: [],
          });
        },
      ]);
    const afterEdit = await stats(rt.db);
    scenarios.push({
      kind: "single-entry-revision",
      concurrency: 1,
      ...edit.summary,
      documentGrowthBytes: afterEdit.documentBytes - beforeEdit.documentBytes,
    });
    rt.clear();
    const race = await batch(
      meter,
      Array.from({ length: 38 }, () => async () => {
        const actor = await auth.session(target.token);
        return service.write(actor.id, randomUUID(), "saveEntry", {
          id: "scale-entry-00",
          studentId: target.student.id,
          revision: 1,
          kind: "activity",
          title: "가상 동일 기록 경합",
          body: body + "수정",
          year: 2026,
          sharedWith: [],
        });
      }),
    );
    scenarios.push({ kind: "same-entry-race", concurrency: 38, ...race.summary });
    rt.clear();
    const teacher = await service.view(fixture.teachers[0]),
      unassignedDenied = await deniedDetail(
        service,
        fixture.teachers[0],
        fixture.students[fixture.classSize].student.id,
      ),
      all = await service.view(fixture.teachers[19]),
      final = await stats(rt.db),
      dbSize = rt.size() ?? meter.maxSize,
      memory = process.memoryUsage();

    // Keep the extra roster reads and reassignment out of all load and storage measurements.
    const matchedTeachers = new Set();
    for (const [i, actor] of fixture.teachers.entries()) {
      const view = i === 0 ? teacher : i === 19 ? all : await service.view(actor);
      if (matchesRoster(view, actor, fixture.groups, fixture.students))
        matchedTeachers.add(actor.id);
    }
    const handoffVerified = await verifyHandoff(service, fixture);
    const studentReads = scenarios.filter((s) => s.kind === "student-read");
    const creation = scenarios.filter((s) => s.kind === "independent-student-save"),
      newSaveBytes =
        creation.reduce((n, s) => n + s.documentGrowthBytes, 0) /
        creation.reduce((n, s) => n + s.success, 0),
      editBytes = afterEdit.documentBytes - beforeEdit.documentBytes;
    const dailySaves = count * 2,
      dailyNewRecords = Math.round(dailySaves * 0.25),
      dailyEdits = dailySaves - dailyNewRecords,
      dailyPayloadGrowth = dailyNewRecords * newSaveBytes + dailyEdits * editBytes;
    const read = scenarios[0],
      write = creation[0],
      dailyRowsRead =
        read.rowsRead === null
          ? null
          : Math.ceil(
              (count * 20 * read.rowsRead) / read.success +
                (dailyNewRecords * write.rowsRead) / write.success +
                dailyEdits * edit.summary.rowsRead,
            ),
      dailyRowsWritten =
        write.rowsWritten === null
          ? null
          : Math.ceil(
              (dailyNewRecords * write.rowsWritten) / write.success +
                dailyEdits * edit.summary.rowsWritten,
            );
    return {
      engine:
        engine === "workerd"
          ? "local-workerd-D1-binding-node-application"
          : "local-node-sqlite-real-D1Store",
      students: count,
      teachers: fixture.teachers.length,
      administrators: 1,
      grades: fixture.grades,
      classesPerGrade: 10,
      classSize: fixture.classSize,
      entriesPerStudent,
      entryBodyBytes: bodyBytes,
      directoryBytes: fixture.directoryBytes,
      initialDocuments: initial.documents,
      initialDocumentBytes: initial.documentBytes,
      databaseBytesBefore,
      databaseBytesAfter: dbSize,
      finalDocuments: final.documents,
      scenarios,
      authorization: {
        unassignedTeacherDenied: unassignedDenied,
        homeroomVisible: teacher.students.length,
        wholeSchoolTeacherVisible: all.students.length,
        matchedTeacherRosters: matchedTeachers.size,
        handoffVerified,
        studentRowsOnlyOwn:
          studentReads.length > 0 && studentReads.every((s) => s.success === s.concurrency),
      },
      memory: {
        nodeRssDeltaBytes: memory.rss - initialMemory.rss,
        nodeHeapDeltaBytes: memory.heapUsed - initialMemory.heapUsed,
      },
      projection: {
        assumption:
          "Every student saves twice per school day; 25% are new records, 75% revisions; all full revisions and receipts retained; 200 school days/year",
        dailySaves,
        dailyStudentReads: count * 20,
        estimatedDailyRowsRead: dailyRowsRead,
        estimatedDailyRowsWritten: dailyRowsWritten,
        measuredNewSaveDocumentBytes: round(newSaveBytes),
        measuredRevisionDocumentBytes: editBytes,
        estimatedAnnualDocumentGrowthBytes: Math.round(dailyPayloadGrowth * 200),
        estimatedThreeYearDocumentBytes: Math.round(
          initial.documentBytes + dailyPayloadGrowth * 600,
        ),
        excludes:
          "SQLite indexes/page overhead, authentication and SQL request ledgers, future text growth, teacher/admin activity, backups and Drive binaries; no retention cleanup assumed",
      },
    };
  } finally {
    await rt.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const engine = process.argv.find((a) => a.startsWith("--engine="))?.slice(9) || "sqlite",
    selected = process.argv.find((a) => a.startsWith("--students="))?.slice(11),
    counts = selected ? [Number(selected)] : [300, 900, 1140],
    results = [];
  for (const count of counts) results.push(await benchmarkD1School({ count, engine }));
  console.log(
    JSON.stringify(
      {
        kind: "synthetic-local-no-production-no-network-Google",
        generatedAt: new Date().toISOString(),
        limitations: [
          "Application JavaScript runs in Node; local-workerd mode measures D1 binding SQL metadata only.",
          "Node aggregate CPU/RSS and concurrent latency are not per-request Worker CPU or production capacity.",
          "SQLite rows returned are not Cloudflare billable rows; rowsRead/rowsWritten are null outside local-workerd.",
          "Failed SQL does not return meta, so race rowsRead/rowsWritten exclude failed statements.",
          "Database and growth estimates do not guarantee permanent Free-tier capacity.",
        ],
        results,
      },
      null,
      2,
    ),
  );
}
