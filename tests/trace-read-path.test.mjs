import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./trace-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";
import { GET as school } from "../app/api/trace/school/route.ts";

async function login(f, person) {
  const teacher = person.account.role === "teacher";
  const pending = await f.auth.createPending(
    {
      sub: "read-path-" + person.account.id,
      email: person.account.email,
      ...(teacher ? { hd: "goedu.kr" } : {}),
    },
    teacher ? "teacher" : "student",
  );
  return f.auth.finish(
    pending,
    teacher
      ? { key: person.key, schoolId: "test-school", schoolKey: f.issued.schoolKey }
      : {
          key: person.key,
          name: person.account.name,
          number: person.student.number,
          birthDate: "2010-01-02",
        },
  );
}

async function routeContext(run) {
  const h = traceHarness(),
    f = await fixture(h.store),
    calls = [];
  const origin = "https://trace.example.test",
    endpoint = "https://script.google.com/macros/s/read-path-school-test/exec";
  const previousEnv = { ...globalThis.__portalTestEnv },
    originalFetch = globalThis.fetch;
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: f.secret,
    TRACE_GOOGLE_CLIENT_ID: "read-path.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: "fixture-only-client-secret",
    TRACE_SCHOOL_GOOGLE_ENDPOINT: endpoint,
    TRACE_SCHOOL_GOOGLE_SECRET: h.config.secret,
    TRACE_SCHOOL_STORAGE_ID: h.config.spreadsheetId,
  });
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), endpoint, "No external network requests are allowed");
    const payload = JSON.parse(JSON.parse(init.body).payload);
    calls.push({ operation: payload.operation, data: payload.data });
    return Response.json(JSON.parse(h.context.doPost({ postData: { contents: init.body } }).text));
  };
  const read = async (token, query = "") => {
    calls.length = 0;
    return school(
      new Request(origin + "/api/trace/school" + query, {
        headers: { cookie: "__Host-trace-session=" + token },
      }),
    );
  };
  try {
    return await run({ f, calls, read });
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[key];
    Object.assign(globalThis.__portalTestEnv, previousEnv);
  }
}

test("school lists recheck account and directory after role-specific projection", async () => {
  await routeContext(async ({ f, calls, read }) => {
    const first = await f.register("read-first"),
      second = await f.register("read-second"),
      teacher = await f.register("read-teacher", "teacher");
    await f.group([teacher], [first]);
    const teacherToken = await login(f, teacher),
      studentToken = await login(f, first);
    for (const [token, role, ids] of [
      [f.adminToken, "admin", [first.student.id, second.student.id]],
      [teacherToken, "teacher", [first.student.id]],
      [studentToken, "student", [first.student.id]],
    ]) {
      const response = await read(token),
        body = await response.json();
      assert.equal(response.status, 200);
      assert.equal(body.viewer.role, role);
      assert.deepEqual(body.students.map((s) => s.id).sort(), ids.sort());
      assert.deepEqual(
        calls.map((c) => c.operation),
        ["trace.get", "trace.getMany", "trace.get", "trace.getMany"],
      );
      assert.equal(calls.filter((c) => c.data.key === "directory").length, 0);
      const serialized = JSON.stringify(body);
      assert.ok(!serialized.includes("credentialHash"));
      assert.ok(!serialized.includes("identityHash"));
      if (role !== "admin") assert.ok(!serialized.includes(second.student.id));
    }
    const emptyDetail = await read(studentToken, "?student=" + first.student.id);
    assert.equal(emptyDetail.status, 200);
    assert.deepEqual((await emptyDetail.json()).document.entries, []);
    assert.deepEqual(
      calls.map((c) => c.operation),
      ["trace.get", "trace.getMany", "trace.get", "trace.get", "trace.getMany"],
    );
    assert.ok(!calls.some((c) => c.operation === "trace.getMany" && c.data.keys.length === 0));
  });
});

test("every school request observes assignment withdrawal and refuses archives before reading them", async () => {
  await routeContext(async ({ f, calls, read }) => {
    const student = await f.register("read-revoked"),
      teacher = await f.register("read-assignee", "teacher");
    const group = await f.group([teacher], [student]),
      token = await login(f, teacher);
    assert.equal((await read(token, "?student=" + student.student.id)).status, 200);
    await f.group([], [], group);
    const list = await read(token),
      body = await list.json();
    assert.equal(list.status, 200);
    assert.deepEqual(body.students, []);
    assert.ok(!JSON.stringify(body).includes(student.student.id));
    assert.equal((await read(token, "?student=" + student.student.id)).status, 404);
    assert.deepEqual(
      calls.map((c) => c.operation),
      ["trace.get", "trace.getMany", "trace.get"],
    );
    assert.equal((await read(token, "?archive=true")).status, 403);
    assert.ok(
      !calls.some((c) => c.data.key === "archive-index" || c.data.keys?.includes("archive-index")),
    );
  });
});

test("administrator archives do not mutate the authenticated directory or leak into role previews", async () => {
  const f = await fixture(),
    student = await f.register("read-graduate"),
    teacher = await f.register("read-all", "teacher", { allStudents: true });
  const d = await f.service.directory();
  await f.service.write(f.admin.id, crypto.randomUUID(), "student", {
    id: student.student.id,
    revision: d.revision,
    name: student.account.name,
    number: student.student.number,
    grade: 3,
    year: 2026,
    className: "1반",
    graduate: true,
  });
  const current = await f.service.directory(),
    before = structuredClone(current);
  const archived = await f.service.view(f.admin, undefined, undefined, 0, true, current);
  assert.ok(archived.students.some((s) => s.id === student.student.id));
  assert.deepEqual(current, before);
  const normal = await f.service.view(f.admin, undefined, undefined, 0, false, current);
  assert.ok(!JSON.stringify(normal).includes(student.student.id));
  const teacherPreview = await f.service.view(
    f.admin,
    undefined,
    "teacher:" + teacher.account.id,
    0,
    true,
    current,
  );
  assert.ok(!JSON.stringify(teacherPreview).includes(student.student.id));
  await assert.rejects(
    () => f.service.view(f.admin, student.student.id, "student", 0, true, current),
    (e) => e.status === 404,
  );
  assert.deepEqual(current, before);
  await assert.rejects(
    () =>
      f.service.view(f.admin, undefined, undefined, 0, false, {
        key: "directory",
        revision: 0,
        value: null,
      }),
    (e) => e.status === 503,
  );
});
