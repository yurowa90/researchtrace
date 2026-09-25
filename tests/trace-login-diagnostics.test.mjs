import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { GoogleVerificationRequired, LoginRejected, SchoolAuth } from "../lib/trace/auth.ts";
import { hash } from "../lib/trace/crypto.ts";
import { Conflict, TraceError } from "../lib/trace/model.ts";
import { POST as finish } from "../app/api/trace/auth/finish/route.ts";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const genericMessage = "로그인 정보를 확인하거나 관리자에게 발급정보를 문의하세요.";
function capture(t) {
  const logs = [];
  t.mock.method(console, "warn", (...args) => logs.push(args));
  return logs;
}
function assertLog(logs, error, reason) {
  assert.ok(error instanceof LoginRejected);
  assert.equal(error.status, 403);
  assert.equal(error.code, "LOGIN_REJECTED");
  assert.equal(error.message, genericMessage);
  assert.match(error.diagnosticId, uuid);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].length, 1);
  assert.deepEqual(JSON.parse(logs[0][0]), {
    event: "trace_login_rejected",
    reason,
    diagnosticId: error.diagnosticId,
  });
  assert.equal("reason" in error, false, "The internal reason is not attached to the public error");
}
async function replaceRow(store, key, replace) {
  const row = await store.get(key);
  await store.commit({
    id: crypto.randomUUID(),
    changes: [{ key, revision: row.revision, value: replace(row.value) }],
  });
}
async function rejected(operation) {
  try {
    await operation();
    assert.fail("Expected rejection");
  } catch (error) {
    assert.ok(error instanceof LoginRejected);
    return error;
  }
}
const sessions = (store) =>
  [...store.rows.keys()].filter((key) => key.startsWith("session/")).length;

test("first account or directory failure logs one fixed stage without inspecting credentials", async (t) => {
  const logs = capture(t);
  for (const [reason, change] of [
    ["account_context", async (f) => replaceRow(f.store, "account/" + f.admin.id, () => null)],
    [
      "account_context",
      async (f) => replaceRow(f.store, "account/" + f.admin.id, (a) => ({ ...a, active: false })),
    ],
    [
      "account_context",
      async (f) =>
        replaceRow(f.store, "account/" + f.admin.id, (a) => ({
          ...a,
          subject: "synthetic-other-subject",
        })),
    ],
    ["directory_context", async (f) => replaceRow(f.store, "directory", () => null)],
    [
      "directory_context",
      async (f) => replaceRow(f.store, "directory", (d) => ({ ...d, members: [] })),
    ],
    [
      "directory_context",
      async (f) =>
        replaceRow(f.store, "directory", (d) => ({
          ...d,
          members: d.members.map((m) => ({ ...m, role: "teacher" })),
        })),
    ],
  ]) {
    const f = await fixture(),
      pending = await f.auth.createPending(f.adminIdentity),
      pendingKey = "pending/" + (await hash(pending));
    const before = await f.store.get(pendingKey),
      sessionCount = sessions(f.store);
    await change(f);
    logs.length = 0;
    const error = await rejected(() =>
      f.auth.finish(pending, {
        get key() {
          throw new Error("Credential read after earlier rejection");
        },
      }),
    );
    assertLog(logs, error, reason);
    assert.deepEqual(await f.store.get(pendingKey), before);
    assert.equal((await f.store.get("rate/" + f.admin.id)).value.failures, 1);
    assert.equal(sessions(f.store), sessionCount);
  }
});

test("credential failure precedes Google policy and repeated failures use unrelated diagnostic IDs", async (t) => {
  const logs = capture(t),
    f = await fixture(),
    teacher = await f.register("diagnostic-teacher", "teacher");
  const pending = await f.auth.createPending({
    sub: "synthetic-policy-subject",
    email: teacher.account.email,
    hd: "other.example.test",
  });
  let previous;
  for (let attempt = 1; attempt <= 2; attempt++) {
    logs.length = 0;
    const error = await rejected(() =>
      f.auth.finish(pending, { key: "synthetic-wrong-key-do-not-log" }),
    );
    assertLog(logs, error, "credential");
    assert.notEqual(error.diagnosticId, previous);
    previous = error.diagnosticId;
    assert.equal((await f.store.get("rate/" + teacher.account.id)).value.failures, attempt);
  }
  logs.length = 0;
  const error = await rejected(() => f.auth.finish(pending, { key: teacher.key }));
  assertLog(logs, error, "google_policy");
});

test("student context and identity failures remain distinct only in fixed server logs", async (t) => {
  const logs = capture(t);
  for (const reason of ["student_context", "student_identity"]) {
    const f = await fixture(),
      student = await f.register("diagnostic-student");
    const pending = await f.auth.createPending({
      sub: "synthetic-student-subject",
      email: student.account.email,
    });
    if (reason === "student_context")
      await replaceRow(f.store, "directory", (d) => ({ ...d, students: [] }));
    const fields =
      reason === "student_context"
        ? {
            key: student.key,
            get name() {
              throw new Error("Student input read after context rejection");
            },
          }
        : {
            key: student.key,
            name: "synthetic-wrong-name",
            number: student.student.number,
            birthDate: "2010-01-02",
          };
    logs.length = 0;
    const error = await rejected(() => f.auth.finish(pending, fields));
    assertLog(logs, error, reason);
    assert.equal((await f.store.get("rate/" + student.account.id)).value.failures, 1);
  }
});

test("subject collision is diagnosed after credentials without creating a session", async (t) => {
  const logs = capture(t),
    f = await fixture(),
    pending = await f.auth.createPending(f.adminIdentity),
    before = sessions(f.store);
  await replaceRow(f.store, "subject/" + (await hash(f.adminIdentity.sub)), () => ({
    accountId: "synthetic-other-account",
  }));
  logs.length = 0;
  const error = await rejected(() => f.auth.finish(pending, { key: f.issued.issuedKey }));
  assertLog(logs, error, "subject_index");
  assert.equal(sessions(f.store), before);
});

test("successful login, missing verification, lockout and storage/CAS failures produce no rejection diagnostics", async (t) => {
  const logs = capture(t),
    f = await fixture();
  const valid = await f.auth.createPending(f.adminIdentity);
  await f.auth.finish(valid, { key: f.issued.issuedKey });
  await assert.rejects(
    () => f.auth.finish("", {}),
    (error) => error instanceof GoogleVerificationRequired,
  );
  const pending = await f.auth.createPending(f.adminIdentity);
  await replaceRow(f.store, "rate/" + f.admin.id, () => ({
    failures: 5,
    until: Date.now() + 900000,
  }));
  await assert.rejects(
    () =>
      f.auth.finish(pending, {
        get key() {
          throw new Error("Locked input was read");
        },
      }),
    (error) => error.status === 429,
  );
  await replaceRow(f.store, "rate/" + f.admin.id, () => null);
  for (const failure of [new Conflict(), new TraceError("접근할 권한이 없습니다.", 403)]) {
    const auth = new SchoolAuth(
      {
        get: f.store.get.bind(f.store),
        getMany: f.store.getMany.bind(f.store),
        commit: async () => {
          throw failure;
        },
      },
      f.secret,
    );
    await assert.rejects(
      () =>
        auth.finish(pending, {
          get key() {
            throw new Error("Input was read before reservation");
          },
        }),
      (error) => error === failure,
    );
  }
  assert.deepEqual(logs, []);
});

test("HTTP rejection exposes only the generic error and matching random support ID while preserving retry and origin guards", async (t) => {
  const logs = capture(t),
    { db, store } = d1Fixture(t),
    f = await fixture(store),
    origin = "https://login-diagnostics.example.test";
  const saved = { ...globalThis.__portalTestEnv };
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: f.secret,
    TRACE_GOOGLE_CLIENT_ID: "diagnostic-test.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: "synthetic-secret",
    TRACE_SCHOOL_STORAGE: "d1",
    TRACE_SCHOOL_STORAGE_ID: crypto.randomUUID(),
    TRACE_SCHOOL_DB: db,
  });
  t.after(() => {
    for (const name of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[name];
    Object.assign(globalThis.__portalTestEnv, saved);
  });
  const pending = await f.auth.createPending(f.adminIdentity);
  const request = (key, requestOrigin = origin) =>
    new Request(origin + "/api/trace/auth/finish", {
      method: "POST",
      headers: {
        origin: requestOrigin,
        "Content-Type": "application/json",
        cookie: "__Host-trace-pending=" + pending,
      },
      body: JSON.stringify({ key }),
    });
  const denied = await finish(request("synthetic-wrong-key-do-not-log")),
    data = await denied.json();
  assert.equal(denied.status, 403);
  assert.match(data.diagnosticId, uuid);
  assert.deepEqual(data, {
    error: genericMessage + " 문의 코드: " + data.diagnosticId,
    code: "LOGIN_REJECTED",
    diagnosticId: data.diagnosticId,
  });
  assert.deepEqual(logs, [
    [
      JSON.stringify({
        event: "trace_login_rejected",
        reason: "credential",
        diagnosticId: data.diagnosticId,
      }),
    ],
  ]);
  assert.equal(denied.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(denied.headers.getSetCookie(), []);
  logs.length = 0;
  const untrusted = await finish(request("synthetic-wrong-key", "https://foreign.example.test"));
  assert.equal(untrusted.status, 403);
  assert.deepEqual(await untrusted.json(), { error: "TRACE 화면에서 다시 실행하세요." });
  assert.deepEqual(logs, []);
  assert.deepEqual(untrusted.headers.getSetCookie(), []);
  const accepted = await finish(request(f.issued.issuedKey));
  assert.equal(accepted.status, 200);
  assert.deepEqual(await accepted.json(), { ok: true });
  assert.equal(accepted.headers.getSetCookie().length, 2);
  assert.deepEqual(logs, []);
});
