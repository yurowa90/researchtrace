import assert from "node:assert/strict";
import test from "node:test";
import { GET as history } from "../app/api/trace/history/route.ts";
import { GET as school, POST as save } from "../app/api/trace/school/route.ts";
import { randomKey } from "../lib/trace/crypto.ts";
import { sessionCookie } from "../lib/trace/http.ts";
import { fixture } from "./trace-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";
import { login, origin, routeEnvironment } from "./trace-student-import-helper.mjs";

async function call(handler, token, path, status, body) {
  const response = await handler(
    new Request(origin + "/api/trace/" + path, {
      headers: { origin, cookie: sessionCookie + "=" + token, "Content-Type": "application/json" },
      ...(body && { method: "POST", body: JSON.stringify(body) }),
    }),
  );
  assert.equal(response.status, status, body?.action ?? path);
  return response.json();
}
const view = (token, query = "", status = 200) => call(school, token, "school" + query, status);
async function write(token, action, input, status = 200, requestId = crypto.randomUUID()) {
  const viewerId = action === "saveEntry" ? (await view(token)).viewer.id : undefined;
  return call(save, token, "school", status, { action, input, requestId, viewerId });
}

async function checkRoster(token, visible, hidden) {
  const list = await view(token);
  assert.deepEqual(list.students.map((s) => s.id).sort(), visible.map((s) => s.id).sort());
  const serialized = JSON.stringify(list);
  for (const student of hidden) {
    assert.ok(!serialized.includes(student.id));
    assert.ok(!serialized.includes(student.name));
  }
}

async function setup(t) {
  const h = traceHarness();
  const f = await fixture(h.store);
  routeEnvironment(t, f, h);
  const admin = f.adminToken;
  const teacher = await f.register("g14-teacher", "teacher");
  const colleague = await f.register("g14-colleague", "teacher");
  const signIn = () => login({ f }, teacher);
  const teacherId = teacher.account.id;
  const otherId = colleague.account.id;
  await write(admin, "registerStudents", {
    year: 2026,
    students: [
      { number: "30101", name: "가상하늘" },
      { number: "30102", name: "가상구름" },
      { number: "20201", name: "가상바다" },
      { number: "10301", name: "가상노을" },
    ],
  });
  const roster = await view(admin);
  const [target, classmate, clubmate, outside] = ["30101", "30102", "20201", "10301"].map(
    (number) => roster.students.find((s) => s.number === number),
  );
  const classroom = roster.groups.find((g) => g.kind === "class" && g.students.includes(target.id));
  const club = {
    id: crypto.randomUUID(),
    name: "가상 탐구반",
    kind: "club",
    teachers: [teacherId],
    students: [target.id, clubmate.id],
  };
  const assign = async (group) =>
    write(admin, "saveGroup", { ...group, revision: (await view(admin)).directoryRevision });
  await assign({ ...classroom, teachers: [teacherId, otherId] });
  await assign(club);

  const { keys } = await write(admin, "issueStudentKeys", { studentIds: [target.id] });
  const { session } = await f.auth.studentLogin(keys[0].loginId, keys[0].key, randomKey());
  const entry = {
    studentId: target.id,
    year: 2026,
    kind: "plan",
    title: "가상 탐구",
    revision: 0,
    body: "처음 계획",
  };
  const id = crypto.randomUUID();
  await write(session, "saveEntry", entry, 200, id);
  await write(session, "saveEntry", { ...entry, id, revision: 1, body: "수정한 계획" });
  const previous = (token, status = 200, studentId = target.id) =>
    call(history, token, `history?student=${studentId}&entry=${id}&revision=1`, status);
  return {
    admin,
    teacherId,
    otherId,
    signIn,
    other: await login({ f }, colleague),
    session,
    target,
    classmate,
    clubmate,
    outside,
    classroom,
    club,
    assign,
    previous,
  };
}

test("G14: removing each overlap updates the same sessions, share targets, history and writing rights", async (t) => {
  const {
    teacherId,
    otherId,
    signIn,
    other,
    target,
    classmate,
    clubmate,
    outside,
    classroom,
    club,
    assign,
    previous,
  } = await setup(t);
  const token = await signIn();
  const detail = "?student=" + target.id;
  const recipients = async () => (await view(other, detail)).shareTargets.map((m) => m.id).sort();
  await checkRoster(token, [target, classmate, clubmate], [outside]);
  assert.deepEqual(await recipients(), [teacherId, otherId].sort());

  await assign({ ...classroom, teachers: [otherId] });
  await checkRoster(token, [target, clubmate], [classmate, outside]);
  await view(token, "?student=" + classmate.id, 404);
  assert.equal((await view(token, detail)).document.entries[0].body, "수정한 계획");
  assert.equal((await previous(token)).body, "처음 계획");
  assert.deepEqual(await recipients(), [teacherId, otherId].sort());
  const note = {
    studentId: target.id,
    year: 2026,
    kind: "counseling",
    title: "가상 상담",
    body: "다음 탐구 질문",
    revision: 0,
  };
  const requestId = crypto.randomUUID();
  await write(token, "saveEntry", note, 200, requestId);

  await assign({ ...club, students: [clubmate.id] });
  await checkRoster(token, [clubmate], [target, classmate, outside]);
  await checkRoster(other, [target, classmate], [clubmate, outside]);
  assert.deepEqual(await recipients(), [otherId]);
  await view(token, detail, 404);
  await previous(token, 404);
  await write(token, "saveEntry", note, 404);
  // Even a retry with a previously successful receipt must recheck the current assignment.
  await write(token, "saveEntry", note, 404, requestId);
  assert.equal((await previous(other)).body, "처음 계획");
});

test("G14: all-school access expires existing sessions in both directions and excludes graduates even with overlapping groups", async (t) => {
  const {
    admin,
    teacherId,
    signIn,
    other,
    session,
    target,
    classmate,
    clubmate,
    outside,
    previous,
  } = await setup(t);
  const initial = await signIn();
  const outsideDetail = "?student=" + outside.id;
  await view(initial, outsideDetail, 404);
  await write(initial, "account", { id: teacherId, allStudents: true }, 403);
  await write(admin, "account", { id: teacherId, allStudents: true });
  await view(initial, "", 401);
  const schoolwide = await signIn();
  await checkRoster(schoolwide, [target, classmate, clubmate, outside], []);
  assert.equal((await view(schoolwide, outsideDetail)).student.id, outside.id);
  assert.equal((await previous(schoolwide)).body, "처음 계획");

  await write(admin, "student", {
    id: target.id,
    name: target.name,
    number: target.number,
    year: target.year,
    revision: (await view(admin)).directoryRevision,
    graduate: true,
  });
  await view(session, "", 401);
  await checkRoster(schoolwide, [classmate, clubmate, outside], [target]);
  await checkRoster(other, [classmate], [target, clubmate, outside]);
  const unknown = crypto.randomUUID();
  const detail = "?student=" + target.id;
  for (const token of [schoolwide, other]) {
    assert.deepEqual(await view(token, detail, 404), await view(token, "?student=" + unknown, 404));
    assert.deepEqual(await previous(token, 404), await previous(token, 404, unknown));
    await view(token, detail + "&archive=true", 403);
  }
  const archive = await view(admin, detail + "&archive=true");
  assert.equal(archive.student.status, "graduated");
  assert.ok(archive.groups.every((group) => !group.students.includes(target.id)));
  assert.equal(archive.document.entries[0].body, "수정한 계획");
  assert.equal((await previous(admin)).body, "처음 계획");

  await write(admin, "account", { id: teacherId, allStudents: false });
  await view(schoolwide, outsideDetail, 401);
  const restricted = await signIn();
  await checkRoster(restricted, [classmate, clubmate], [target, outside]);
  await view(restricted, outsideDetail, 404);
  await view(restricted, detail, 404);
});

test("G14: changing the session cannot save one teacher's private note under a colleague", async (t) => {
  const { other, teacherId, target } = await setup(t);
  const entry = {
    requestId: crypto.randomUUID(),
    action: "saveEntry",
    input: {
      studentId: target.id,
      year: 2026,
      kind: "counseling",
      title: "초안 소유권",
      body: "가상 상담 임시 저장",
      revision: 0,
    },
  };
  await call(save, other, "school", 403, { ...entry, viewerId: teacherId });
  await call(save, other, "school", 400, entry);
  const now = await view(other, "?student=" + target.id);
  assert.ok(!now.document.entries.some((e) => e.id === entry.requestId));
});
