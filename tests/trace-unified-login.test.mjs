import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, generateKeyPairSync, sign, createHash } from "node:crypto";
import { fixture, MemoryStore } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { SchoolAuth } from "../lib/trace/auth.ts";
import { AdminTransferService } from "../lib/trace/admin-transfer.ts";
import { hash, randomKey, open } from "../lib/trace/crypto.ts";
import { GET as start } from "../app/api/trace/auth/start/route.ts";
import { GET as callback } from "../app/api/trace/auth/callback/route.ts";
import { POST as bootstrap } from "../app/api/trace/auth/bootstrap/route.ts";
import { POST as finish } from "../app/api/trace/auth/finish/route.ts";

const denied = (expected) => (error) => error.status === expected;
const origin = "https://unified.school.test",
  clientId = "unified.apps.googleusercontent.com";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = {
  ...publicKey.export({ format: "jwk" }),
  kid: "unified-key",
  alg: "RS256",
  use: "sig",
};
const teacherIdentity = (teacher) => ({
  sub: "subject-" + teacher.account.id,
  email: teacher.account.email,
  hd: "goedu.kr",
});
const studentFields = (student) => ({
  key: student.key,
  name: student.account.name,
  number: student.student.number,
  birthDate: "2010-01-02",
});
const cookie = (response, name) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith(name + "="))
    .split(";")[0];
const request = (path, cookie = "", body, requestOrigin = origin) =>
  new Request(origin + path, {
    headers: { cookie, origin: requestOrigin, "Content-Type": "application/json" },
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
async function replace(store, key, change) {
  const row = await store.get(key);
  await store.commit({ id: randomUUID(), changes: [{ ...row, value: change(row.value) }] });
}
function configure(t, db, secret, extra = {}) {
  const saved = { ...globalThis.__portalTestEnv },
    fetch = globalThis.fetch;
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: secret,
    TRACE_GOOGLE_CLIENT_ID: clientId,
    TRACE_GOOGLE_CLIENT_SECRET: randomKey(),
    TRACE_SCHOOL_STORAGE: "d1",
    TRACE_SCHOOL_STORAGE_ID: randomUUID(),
    TRACE_SCHOOL_DB: db,
    ...extra,
  });
  t.after(() => {
    globalThis.fetch = fetch;
    for (const key of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[key];
    Object.assign(globalThis.__portalTestEnv, saved);
  });
}

test("registered account roles select verification automatically and override old role hints", async () => {
  const f = await fixture(),
    teacher = await f.register("unified-teacher", "teacher"),
    student = await f.register("unified-student");
  for (const hint of [undefined, "auto", "teacher", "student"]) {
    for (const [identity, expected] of [
      [teacherIdentity(teacher), "teacher"],
      [{ sub: "unified-student-sub", email: student.account.email }, "student"],
      [f.adminIdentity, "teacher"],
    ]) {
      const pending = await f.auth.createPendingForLogin(identity, hint);
      assert.equal(pending.role, expected);
      assert.equal(
        (await f.store.get("pending/" + (await hash(pending.token)))).value.role,
        expected,
      );
      await assert.rejects(() => f.auth.session(pending.token), denied(401));
    }
  }
});

test("first teacher connection ignores retired school credentials but still requires the individual key", async () => {
  const f = await fixture(),
    teacher = await f.register("no-shared-key", "teacher"),
    identity = teacherIdentity(teacher),
    before = await f.store.get("directory");
  await replace(f.store, "security", () => null);
  const pending = await f.auth.createPending(identity);
  await assert.rejects(
    () =>
      f.auth.finish(pending, { schoolId: before.value.schoolId, schoolKey: f.issued.schoolKey }),
    denied(403),
  );
  await assert.rejects(() => f.auth.finish(pending, { key: "wrong" }), denied(403));
  f.store.reads = [];
  const token = await f.auth.finish(pending, {
    key: teacher.key,
    get schoolId() {
      throw new Error("Retired field read");
    },
    get schoolKey() {
      throw new Error("Retired field read");
    },
  });
  assert.equal((await f.auth.session(token)).role, "teacher");
  assert.equal(f.store.reads.includes("security"), false);
  assert.deepEqual(await f.store.get("directory"), before);
  await assert.rejects(() => f.auth.finish(pending, { key: teacher.key }), denied(401));
});

test("automatic student login keeps personal identity checks and cannot use a teacher role hint to bypass them", async () => {
  const f = await fixture(),
    student = await f.register("personal-student"),
    identity = { sub: "personal-student-sub", email: student.account.email };
  const pending = await f.auth.createPendingForLogin(identity, "teacher");
  assert.equal(pending.role, "student");
  await assert.rejects(() => f.auth.finish(pending.token, { key: student.key }), denied(403));
  for (const field of ["name", "number", "birthDate"])
    await assert.rejects(
      () => f.auth.finish(pending.token, { ...studentFields(student), [field]: "wrong" }),
      denied(403),
    );
  const token = await f.auth.finish(pending.token, studentFields(student));
  assert.equal((await f.auth.session(token)).role, "student");
  assert.equal((await f.auth.session(token)).studentId, student.student.id);
});

test("stored pending role never grants authority when it disagrees with the current registered account", async () => {
  const f = await fixture(),
    student = await f.register("role-guard");
  const pending = await f.auth.createPending({
    sub: "role-guard-sub",
    email: student.account.email,
  });
  await replace(f.store, "pending/" + (await hash(pending)), (value) => ({
    ...value,
    role: "teacher",
  }));
  await assert.rejects(() => f.auth.finish(pending, studentFields(student)), denied(403));
  const teacher = await f.register("linked-guard", "teacher"),
    p = await f.auth.createPending(teacherIdentity(teacher));
  await replace(f.store, "directory", (d) => ({
    ...d,
    members: d.members.filter((m) => m.id !== teacher.account.id),
  }));
  await assert.rejects(() => f.auth.finish(p, { key: teacher.key }), denied(403));
});

test("unregistered and disabled Google identities cannot use automatic login as public signup", async () => {
  const f = await fixture();
  for (const identity of [
    { sub: "unknown-edu", email: "unknown@goedu.kr", hd: "goedu.kr" },
    { sub: "unknown-personal", email: "unknown@gmail.com" },
  ]) {
    const before = f.store.rows.size;
    await assert.rejects(() => f.auth.createPending(identity), denied(403));
    assert.equal(f.store.rows.size, before);
  }
  const teacher = await f.register("disabled-auto", "teacher");
  await replace(f.store, "account/" + teacher.account.id, (a) => ({ ...a, active: false }));
  await assert.rejects(() => f.auth.createPending(teacherIdentity(teacher)), denied(403));
  await assert.rejects(() => f.auth.finish(randomKey(), { key: teacher.key }), denied(401));
});

test("ordinary teachers still require the education domain and Google subject binding", async () => {
  const f = await fixture(),
    teacher = await f.register("domain-guard", "teacher"),
    identity = teacherIdentity(teacher);
  const missingHd = await f.auth.createPending({ ...identity, hd: undefined });
  await assert.rejects(() => f.auth.finish(missingHd, { key: teacher.key }), denied(403));
  const pending = await f.auth.createPending(identity);
  await f.auth.finish(pending, { key: teacher.key });
  const otherSubject = await f.auth.createPending({ ...identity, sub: "different-google-subject" });
  await assert.rejects(() => f.auth.finish(otherSubject, { key: teacher.key }), denied(403));
});

test("first education administrator can bootstrap with a generated internal school ID and the setup secret", async () => {
  const store = new MemoryStore(),
    secret = randomKey(),
    auth = new SchoolAuth(store, secret),
    setupKey = randomKey();
  const pending = await auth.createPendingForLogin({
    email: "first-admin@goedu.kr",
    hd: "goedu.kr",
    sub: "first-admin-sub",
  });
  assert.equal(pending.role, "teacher");
  await assert.rejects(
    () => auth.bootstrap(pending.token, "wrong", setupKey, "", "가상 학교", "가상 관리자"),
    denied(403),
  );
  const issued = await auth.bootstrap(
    pending.token,
    setupKey,
    setupKey,
    "",
    "가상 학교",
    "가상 관리자",
  );
  const directory = await store.get("directory");
  assert.match(directory.value.schoolId, /^trace-[A-Za-z0-9_-]{20}$/);
  assert.equal(issued.schoolId, directory.value.schoolId);
  const retry = await auth.bootstrap(
    pending.token,
    setupKey,
    setupKey,
    "",
    "가상 학교",
    "가상 관리자",
  );
  assert.equal(retry.issuedKey, issued.issuedKey);
  assert.equal((await store.get("directory")).value.schoolId, directory.value.schoolId);
  assert.equal(
    (await auth.session(await auth.finish(pending.token, { key: issued.issuedKey }))).role,
    "admin",
  );
});

test("automatic login supports invited Gmail administrators without permitting ordinary Gmail teachers", async () => {
  const f = await fixture(),
    transfer = new AdminTransferService(f.store, f.secret),
    identity = { email: "invited-auto@gmail.com", sub: "invited-auto-sub" };
  const issued = await transfer.create(f.admin.id, randomUUID(), {
    email: identity.email,
    name: "가상 새 관리자",
  });
  const pending = await f.auth.createPendingForLogin(identity);
  assert.equal(pending.role, "teacher");
  await assert.rejects(() => f.auth.finish(pending.token, { key: issued.issuedKey }), denied(403));
  const token = await transfer.accept(pending.token, { key: issued.issuedKey });
  const account = await f.auth.session(token);
  assert.equal(account.role, "admin");
  const again = await f.auth.createPending(identity);
  assert.equal(
    (await f.auth.session(await f.auth.finish(again, { key: issued.issuedKey }))).role,
    "admin",
  );
  await replace(f.store, "account/" + account.id, (a) => ({ ...a, role: "teacher" }));
  await replace(f.store, "directory", (d) => ({
    ...d,
    members: d.members.map((m) => (m.id === account.id ? { ...m, role: "teacher" } : m)),
  }));
  const invalid = await f.auth.createPending(identity);
  await assert.rejects(() => f.auth.finish(invalid, { key: issued.issuedKey }), denied(403));
});

test("default and auto OAuth starts retain secure PKCE state and reject malformed role hints before external calls", async (t) => {
  const { db } = d1Fixture(t);
  configure(t, db, randomKey());
  globalThis.fetch = async () => {
    throw new Error("Anonymous start must not contact an external service");
  };
  for (const path of ["/api/trace/auth/start", "/api/trace/auth/start?role=auto"]) {
    const response = await start(request(path));
    assert.equal(response.status, 302);
    const url = new URL(response.headers.get("location")),
      token = cookie(response, "__Host-trace-oauth").split("=")[1];
    const state = await open(globalThis.__portalTestEnv.TRACE_AUTH_SECRET, "oauth", token);
    assert.equal(state.role, "auto");
    assert.equal(state.state, url.searchParams.get("state"));
    assert.equal(state.nonce, url.searchParams.get("nonce"));
    assert.equal(
      createHash("sha256").update(state.verifier).digest("base64url"),
      url.searchParams.get("code_challenge"),
    );
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.match(response.headers.get("set-cookie"), /Secure; HttpOnly; SameSite=Lax/);
  }
  for (const path of [
    "/api/trace/auth/start?role=admin",
    "/api/trace/auth/start?role=auto&role=teacher",
  ])
    assert.equal((await start(request(path))).status, 400);
});

test("real callback handlers choose the registered verification screen and still require personal credentials", async (t) => {
  const { db, store } = d1Fixture(t),
    f = await fixture(store);
  configure(t, db, f.secret);
  const teacher = await f.register("callback-auto-teacher", "teacher"),
    student = await f.register("callback-auto-student");
  for (const [person, identity, hint, expected, fields] of [
    [teacher, teacherIdentity(teacher), "", "teacher", { key: teacher.key }],
    [
      student,
      { sub: "callback-auto-student-sub", email: student.account.email },
      "?role=teacher",
      "student",
      studentFields(student),
    ],
    [teacher, teacherIdentity(teacher), "?role=student", "teacher", { key: teacher.key }],
  ]) {
    const begin = await start(request("/api/trace/auth/start" + hint)),
      url = new URL(begin.headers.get("location"));
    let exchanges = 0;
    globalThis.fetch = async (target, init) => {
      if (String(target) === "https://www.googleapis.com/oauth2/v3/certs")
        return Response.json({ keys: [jwk] });
      assert.equal(String(target), "https://oauth2.googleapis.com/token");
      assert.equal(init.redirect, "manual");
      exchanges++;
      const body = new URLSearchParams(init.body);
      assert.equal(
        createHash("sha256").update(body.get("code_verifier")).digest("base64url"),
        url.searchParams.get("code_challenge"),
      );
      const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: jwk.kid })).toString(
        "base64url",
      );
      const payload = Buffer.from(
        JSON.stringify({
          iss: "https://accounts.google.com",
          aud: clientId,
          exp: Date.now() / 1000 + 3600,
          iat: Date.now() / 1000,
          nonce: url.searchParams.get("nonce"),
          email_verified: true,
          ...identity,
        }),
      ).toString("base64url");
      return Response.json({
        id_token:
          header +
          "." +
          payload +
          "." +
          sign("RSA-SHA256", Buffer.from(header + "." + payload), privateKey).toString("base64url"),
      });
    };
    const returned = await callback(
      request(
        "/api/trace/auth/callback?" +
          new URLSearchParams({ code: randomUUID(), state: url.searchParams.get("state") }),
        cookie(begin, "__Host-trace-oauth"),
      ),
    );
    assert.equal(returned.status, 303);
    assert.equal(returned.headers.get("location"), origin + "/school?verify=" + expected);
    assert.equal(exchanges, 1);
    const pending = cookie(returned, "__Host-trace-pending");
    assert.equal((await finish(request("/api/trace/auth/finish", pending, {}))).status, 403);
    const result = await finish(request("/api/trace/auth/finish", pending, fields));
    assert.equal(result.status, 200);
    const token = cookie(result, "__Host-trace-session").split("=")[1];
    assert.equal((await f.auth.session(token)).id, person.account.id);
    assert.equal((await f.auth.session(token)).role, person.account.role);
  }
});

test("bootstrap HTTP generates an internal school identifier and returns only the administrator personal key", async (t) => {
  const { db, store } = d1Fixture(t),
    secret = randomKey(),
    setupKey = randomKey(),
    auth = new SchoolAuth(store, secret);
  configure(t, db, secret, { TRACE_BOOTSTRAP_KEY: setupKey });
  const pending = await auth.createPending({
      email: "bootstrap-auto@goedu.kr",
      hd: "goedu.kr",
      sub: "bootstrap-auto-sub",
    }),
    cookie = "__Host-trace-pending=" + pending;
  const body = {
    setupKey,
    schoolName: "가상 단일 학교",
    name: "가상 관리자",
    schoolId: "client-controlled-id",
  };
  assert.equal(
    (await bootstrap(request("/api/trace/auth/bootstrap", cookie, body, "https://outside.test")))
      .status,
    403,
  );
  assert.equal(
    (await bootstrap(request("/api/trace/auth/bootstrap", cookie, { ...body, setupKey: "wrong" })))
      .status,
    403,
  );
  const response = await bootstrap(request("/api/trace/auth/bootstrap", cookie, body));
  assert.equal(response.status, 200);
  const issued = await response.json();
  assert.deepEqual(Object.keys(issued), ["issuedKey"]);
  assert.equal(issued.issuedKey.length, 43);
  assert.match((await store.get("directory")).value.schoolId, /^trace-[A-Za-z0-9_-]{20}$/);
  assert.notEqual((await store.get("directory")).value.schoolId, body.schoolId);
  const retry = await bootstrap(request("/api/trace/auth/bootstrap", cookie, body));
  assert.deepEqual(await retry.json(), issued);
});
