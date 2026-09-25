import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";
import {
  isTeacherPilot,
  pilotFilesUnavailable,
  pilotLibraryUnavailable,
} from "../lib/trace/pilot.ts";
import { GET, POST } from "../app/api/trace/files/route.ts";
import { GET as libraryGet, POST as libraryPost } from "../app/api/trace/library/route.ts";
import { libraryFixture } from "./trace-library-fixture.mjs";

const origin = "https://pilot.school.test";
function environment(t, values) {
  const previous = { ...globalThis.__portalTestEnv },
    processMode = process.env.TRACE_PILOT_MODE;
  delete process.env.TRACE_PILOT_MODE;
  for (const key of Object.keys(globalThis.__portalTestEnv)) delete globalThis.__portalTestEnv[key];
  Object.assign(globalThis.__portalTestEnv, values);
  t.after(() => {
    for (const key of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[key];
    Object.assign(globalThis.__portalTestEnv, previous);
    if (processMode === undefined) delete process.env.TRACE_PILOT_MODE;
    else process.env.TRACE_PILOT_MODE = processMode;
  });
}
function config(f, extra) {
  return {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: f.secret,
    TRACE_GOOGLE_CLIENT_ID: "synthetic.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: "synthetic-only",
    TRACE_SCHOOL_STORAGE_ID: randomUUID(),
    ...extra,
  };
}
function request(token, method = "GET", payload = "%PDF-1.7\nsynthetic", extra = {}) {
  return new Request(origin + "/api/trace/files?student=synthetic-student&id=synthetic-file", {
    method,
    headers: { origin, cookie: "__Host-trace-session=" + token, ...extra },
    ...(method === "POST" ? { body: payload } : {}),
  });
}

test("teacher pilot is enabled only by the exact runtime setting", (t) => {
  environment(t, {});
  assert.equal(isTeacherPilot(), false);
  for (const value of ["", "false", "true", "teacher", "TEACHER-REVIEW"]) {
    globalThis.__portalTestEnv.TRACE_PILOT_MODE = value;
    assert.equal(isTeacherPilot(), false);
  }
  globalThis.__portalTestEnv.TRACE_PILOT_MODE = "teacher-review";
  assert.equal(isTeacherPilot(), true);
});

test("pilot rejects authenticated upload and download before PDF body consumption or Drive access", async (t) => {
  const { db, store } = d1Fixture(t),
    f = await fixture(store);
  environment(
    t,
    config(f, {
      TRACE_SCHOOL_STORAGE: "d1",
      TRACE_SCHOOL_DB: db,
      TRACE_PILOT_MODE: "teacher-review",
    }),
  );
  const network = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("External access forbidden");
  });
  const writes = db.batches.length;
  for (const method of ["POST", "GET"]) {
    const req = request(f.adminToken, method, new Uint8Array(21 * 1024 * 1024));
    const response = await (method === "POST" ? POST(req) : GET(req));
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: pilotFilesUnavailable });
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(req.bodyUsed, false);
  }
  assert.equal(db.batches.length, writes);
  assert.equal(network.mock.callCount(), 0);
});

test("pilot still checks session and upload origin before showing the feature limitation", async (t) => {
  const { db, store } = d1Fixture(t),
    f = await fixture(store);
  environment(
    t,
    config(f, {
      TRACE_SCHOOL_STORAGE: "d1",
      TRACE_SCHOOL_DB: db,
      TRACE_PILOT_MODE: "teacher-review",
    }),
  );
  const network = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("External access forbidden");
  });
  for (const token of ["", "invalid-session"])
    for (const method of ["GET", "POST"]) {
      const req = request(token, method),
        response = await (method === "POST" ? POST(req) : GET(req));
      assert.equal(response.status, 401);
      assert.equal(req.bodyUsed, false);
      assert.notEqual((await response.json()).error, pilotFilesUnavailable);
    }
  const crossOrigin = request(f.adminToken, "POST", "%PDF-1.7", { origin: "https://outside.test" });
  assert.equal((await POST(crossOrigin)).status, 403);
  assert.equal(crossOrigin.bodyUsed, false);
  await f.auth.logout(f.adminToken);
  assert.equal((await GET(request(f.adminToken))).status, 401);
  assert.equal(network.mock.callCount(), 0);
});

test("without the pilot flag original file routes still roundtrip and enforce student exclusion", async (t) => {
  const h = traceHarness(),
    f = await fixture(h.store),
    student = await f.register("synthetic-student");
  const endpoint = "https://script.google.com/macros/s/abcdefghijklmnopqrstuvwx/exec";
  environment(
    t,
    config(f, {
      TRACE_SCHOOL_STORAGE: "google",
      TRACE_SCHOOL_GOOGLE_ENDPOINT: endpoint,
      TRACE_SCHOOL_GOOGLE_SECRET: h.config.secret,
      TRACE_SCHOOL_STORAGE_ID: h.config.spreadsheetId,
    }),
  );
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(String(url), endpoint);
    return Response.json(JSON.parse(h.context.doPost({ postData: { contents: init.body } }).text));
  });
  const id = randomUUID(),
    bytes = new TextEncoder().encode("%PDF-1.7\nsynthetic-only\n%%EOF");
  const query = new URLSearchParams({
    student: student.student.id,
    requestId: id,
    year: "2026",
    name: "synthetic.pdf",
    id,
  });
  const headers = { origin, cookie: "__Host-trace-session=" + f.adminToken };
  const uploaded = await POST(
    new Request(origin + "/api/trace/files?" + query, { method: "POST", headers, body: bytes }),
  );
  assert.equal(uploaded.status, 200);
  assert.deepEqual(await uploaded.json(), { saved: true });
  const downloaded = await GET(new Request(origin + "/api/trace/files?" + query, { headers }));
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.headers.get("Content-Type"), "application/pdf");
  assert.deepEqual(new Uint8Array(await downloaded.arrayBuffer()), bytes);
  const pending = await f.auth.createPending(
    { sub: "synthetic-student-sub", email: student.account.email },
    "student",
  );
  const token = await f.auth.finish(pending, {
    key: student.key,
    name: student.account.name,
    number: student.student.number,
    birthDate: "2010-01-02",
  });
  const denied = await GET(
    new Request(origin + "/api/trace/files?" + query, {
      headers: { cookie: "__Host-trace-session=" + token },
    }),
  );
  assert.equal(denied.status, 404);
});

test("pilot blocks library file/scan/publish but retains authentication and metadata operations", async (t) => {
  const { h, f, t: teacher, upload, scan, input, rpc } = await libraryFixture();
  const file = upload(),
    scanned = scan();
  const publish = input(file.id);
  rpc(f.admin, publish);
  const endpoint = "https://script.google.com/macros/s/abcdefghijklmnopqrstuvwx/exec";
  environment(
    t,
    config(f, {
      TRACE_SCHOOL_STORAGE: "google",
      TRACE_SCHOOL_GOOGLE_ENDPOINT: endpoint,
      TRACE_SCHOOL_GOOGLE_SECRET: h.config.secret,
      TRACE_SCHOOL_STORAGE_ID: h.config.spreadsheetId,
      TRACE_PILOT_MODE: "teacher-review",
    }),
  );
  const operations = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(String(url), endpoint);
    const data = JSON.parse(JSON.parse(init.body).payload);
    operations.push(data);
    return Response.json(JSON.parse(h.context.doPost({ postData: { contents: init.body } }).text));
  });
  const req = (token = f.adminToken, action = "list", payload) =>
    new Request(
      origin + "/api/trace/library?" + new URLSearchParams({ action, id: file.id, number: "1" }),
      {
        method: payload ? "POST" : "GET",
        headers: { origin, cookie: "__Host-trace-session=" + token },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      },
    );
  assert.equal((await libraryGet(req("", "file"))).status, 401);
  const blockedFile = await libraryGet(req(f.adminToken, "file"));
  assert.equal(blockedFile.status, 503);
  assert.deepEqual(await blockedFile.json(), { error: pilotLibraryUnavailable });
  for (const payload of [
    { action: "scan-start", id: randomUUID() },
    { action: "scan-step", id: randomUUID() },
    input(file.id),
  ]) {
    assert.equal((await libraryPost(req("", "", payload))).status, 401);
    const blocked = await libraryPost(req(f.adminToken, "", payload));
    assert.equal(blocked.status, 503);
    assert.deepEqual(await blocked.json(), { error: pilotLibraryUnavailable });
  }
  assert.equal(
    operations.some((row) => row.operation === "trace.library"),
    false,
  );
  const pending = await f.auth.createPending(
    { sub: "synthetic-library-teacher", email: teacher.account.email, hd: "goedu.kr" },
    "teacher",
  );
  const teacherToken = await f.auth.finish(pending, {
    key: teacher.key,
    schoolId: "test-school",
    schoolKey: f.issued.schoolKey,
  });
  assert.equal(
    (await libraryPost(req(teacherToken, "", { action: "scan-start", id: randomUUID() }))).status,
    403,
  );
  assert.equal((await libraryGet(req())).status, 200);
  const detail = await libraryGet(req(f.adminToken, "detail"));
  assert.equal(detail.status, 200);
  assert.equal((await detail.json()).title, publish.title);
  const status = await libraryPost(
    req(f.adminToken, "", { action: "scan-status", id: scanned.id }),
  );
  assert.equal(status.status, 200);
  delete globalThis.__portalTestEnv.TRACE_PILOT_MODE;
  const normalFile = await libraryGet(req(f.adminToken, "file"));
  assert.equal(normalFile.status, 200);
  assert.equal(await normalFile.text(), "%PDF-reference-one");
  const newScan = await libraryPost(
    req(f.adminToken, "", { action: "scan-start", id: randomUUID() }),
  );
  assert.equal(newScan.status, 200);
});
