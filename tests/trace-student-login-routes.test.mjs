import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { seedIdStudent } from "./trace-id-student-fixture.mjs";
import { hash, randomKey } from "../lib/trace/crypto.ts";
import { studentLoginEnabled, studentLoginFloorMs } from "../lib/trace/config.ts";
import { POST as studentLogin } from "../app/api/trace/auth/student-login/route.ts";
import { POST as logout } from "../app/api/trace/auth/logout/route.ts";
import { POST as finish } from "../app/api/trace/auth/finish/route.ts";

// 3-A5 라우트: POST /api/trace/auth/student-login. TRACE_STUDENT_LOGIN이 정확히 "id"일 때만 존재한다.
// 같은 출처 검사와 엄격한 본문 검사는 저장소보다 먼저다. 성공하면 브라우저 세션 쿠키(Max-Age 없음)와
// 400일 기기 쿠키(새 값)를 준다. 모든 거절은 최소 대기 시간을 지난 뒤 같은 모양의 403이다.
// 로그아웃은 기기 쿠키를 지우지 않는다. 교사 Google 로그인은 그대로다. 모든 값은 가상이다.

const KEY = "q8?vend!w";
const WRONG = "wrong-key!2";
const origin = "https://student-login.school.test";
const clientId = "student-login.apps.googleusercontent.com";

function configure(t, db, secret, extra = {}) {
  const saved = { ...globalThis.__portalTestEnv },
    savedProcess = {
      TRACE_STUDENT_LOGIN: process.env.TRACE_STUDENT_LOGIN,
      TRACE_STUDENT_LOGIN_FLOOR_MS: process.env.TRACE_STUDENT_LOGIN_FLOOR_MS,
    };
  delete process.env.TRACE_STUDENT_LOGIN;
  delete process.env.TRACE_STUDENT_LOGIN_FLOOR_MS;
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
  for (const key of ["TRACE_STUDENT_LOGIN", "TRACE_STUDENT_LOGIN_FLOOR_MS"])
    if (!(key in extra)) delete globalThis.__portalTestEnv[key];
  t.after(() => {
    for (const key of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[key];
    Object.assign(globalThis.__portalTestEnv, saved);
    for (const [key, value] of Object.entries(savedProcess))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  });
}
const post = (path, { body, cookie = "", from = origin, raw } = {}) =>
  new Request(origin + path, {
    method: "POST",
    headers: {
      ...(from ? { origin: from } : {}),
      cookie,
      "Content-Type": "application/json",
    },
    body: raw ?? JSON.stringify(body ?? {}),
  });
const login = (body, cookie) =>
  studentLogin(post("/api/trace/auth/student-login", { body, cookie }));
const setCookie = (response, name) =>
  response.headers.getSetCookie().find((value) => value.startsWith(name + "="));
const value = (header) => header.split(";")[0].split("=").slice(1).join("=");
async function setup(t, extra = {}) {
  const { db, store } = d1Fixture(t),
    f = await fixture(store);
  const s = await seedIdStudent(f, { number: "10101", key: KEY });
  configure(t, db, f.secret, { TRACE_STUDENT_LOGIN: "id", ...extra });
  return { db, f, s };
}

test("the route does not exist unless TRACE_STUDENT_LOGIN is exactly id", async (t) => {
  const { db, store } = d1Fixture(t),
    f = await fixture(store);
  await seedIdStudent(f, { number: "10101", key: KEY });
  for (const flag of [undefined, "", "ID", "true", "id "])
    await t.test(JSON.stringify(flag), async (t2) => {
      configure(t2, db, f.secret, flag === undefined ? {} : { TRACE_STUDENT_LOGIN: flag });
      const reads = db.reads.length,
        batches = db.batches.length;
      const response = await login({ loginId: "2026-10101", key: KEY });
      assert.equal(response.status, 404);
      assert.equal(db.reads.length, reads);
      assert.equal(db.batches.length, batches);
      assert.deepEqual(response.headers.getSetCookie(), []);
    });
});

test("cross-origin, missing-origin, malformed, extra-field and oversized requests are refused before storage", async (t) => {
  const { db } = await setup(t, { TRACE_STUDENT_LOGIN_FLOOR_MS: "0" });
  const reads = db.reads.length,
    batches = db.batches.length;
  const path = "/api/trace/auth/student-login";
  for (const [request, status] of [
    [
      post(path, {
        body: { loginId: "2026-10101", key: KEY },
        from: "https://foreign.example.test",
      }),
      403,
    ],
    [post(path, { body: { loginId: "2026-10101", key: KEY }, from: "" }), 403],
    [post(path, { body: { loginId: "2026-10101", key: KEY, role: "teacher" } }), 400],
    [post(path, { body: { loginId: "2026-10101" } }), 400],
    [post(path, { body: { loginId: 202610101, key: KEY } }), 400],
    [post(path, { raw: "{not json" }), 400],
    [post(path, { body: { loginId: "2026-10101", key: "x".repeat(3000) } }), 413],
  ]) {
    const response = await studentLogin(request);
    assert.equal(response.status, status);
  }
  assert.equal(db.reads.length, reads);
  assert.equal(db.batches.length, batches);
});

test("successful login sets a browser-session cookie and a rotated long-lived device cookie", async (t) => {
  const { f, s } = await setup(t, { TRACE_STUDENT_LOGIN_FLOOR_MS: "60" });
  const response = await login({ loginId: "202610101", key: " Q8?VEND!W " });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  const session = setCookie(response, "__Host-trace-session");
  assert.match(session, /; Path=\/; Secure; HttpOnly; SameSite=Lax/);
  assert.doesNotMatch(session, /Max-Age/);
  assert.equal((await f.auth.session(value(session))).id, s.account.id);
  const device = setCookie(response, "__Host-trace-device");
  assert.match(device, /; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=34560000$/);
  assert.match(value(device), /^[A-Za-z0-9_-]{43}$/);

  // 보낸 기기 값은 성공 뒤 새 값으로 바뀌고, 신뢰 표시는 새 값에만 붙는다.
  const sent = randomKey();
  const second = await login({ loginId: "2026-10101", key: KEY }, "__Host-trace-device=" + sent);
  assert.equal(second.status, 200);
  const rotated = value(setCookie(second, "__Host-trace-device"));
  assert.notEqual(rotated, sent);
  const trusted = async (device) =>
    (await f.store.get(`rate/${s.account.id}/trusted/${await hash(device)}`)).value;
  assert.ok(await trusted(rotated));
  assert.equal(await trusted(sent), null);
});

test("unknown ID, wrong key, unissued and locked responses are indistinguishable and all wait the floor", async (t) => {
  const { f } = await setup(t, { TRACE_STUDENT_LOGIN_FLOOR_MS: "60" });
  await seedIdStudent(f, { number: "10102" });
  const locked = randomKey();
  for (let i = 0; i < 5; i++)
    await login({ loginId: "2026-10101", key: WRONG }, "__Host-trace-device=" + locked);
  const probes = [
    [{ loginId: "2026-19999", key: KEY }, ""],
    [{ loginId: "2026-10101", key: WRONG }, "__Host-trace-device=" + randomKey()],
    [{ loginId: "2026-10102", key: KEY }, ""],
    [{ loginId: "2026-10101", key: KEY }, "__Host-trace-device=" + locked],
  ];
  const bodies = [];
  for (const [body, cookie] of probes) {
    const started = performance.now();
    const response = await login(body, cookie);
    const elapsed = performance.now() - started;
    assert.ok(elapsed >= 55, `answered after ${elapsed.toFixed(1)}ms`);
    assert.equal(response.status, 403);
    const data = await response.json();
    assert.deepEqual(Object.keys(data).sort(), ["code", "diagnosticId", "error"]);
    assert.equal(data.code, "LOGIN_REJECTED");
    assert.match(data.diagnosticId, /^[0-9a-f-]{36}$/);
    assert.ok(data.error.endsWith(data.diagnosticId));
    bodies.push(data.error.replace(data.diagnosticId, ""));
    assert.equal(setCookie(response, "__Host-trace-session"), undefined);
    // 기기 쿠키가 없던 요청에만 새 기기 쿠키를 준다.
    assert.equal(Boolean(setCookie(response, "__Host-trace-device")), cookie === "");
  }
  assert.equal(new Set(bodies).size, 1);
});

test("logout keeps the device cookie so the same browser stays trusted", async (t) => {
  await setup(t, { TRACE_STUDENT_LOGIN_FLOOR_MS: "0" });
  const first = await login({ loginId: "2026-10101", key: KEY });
  const session = value(setCookie(first, "__Host-trace-session")),
    device = value(setCookie(first, "__Host-trace-device"));
  const out = await logout(
    post("/api/trace/auth/logout", {
      cookie: `__Host-trace-session=${session}; __Host-trace-device=${device}`,
    }),
  );
  assert.equal(out.status, 200);
  assert.equal(setCookie(out, "__Host-trace-device"), undefined);
  for (let i = 0; i < 19; i++) await login({ loginId: "2026-10101", key: WRONG });
  const locked = await login({ loginId: "2026-10101", key: KEY });
  assert.equal(locked.status, 403);
  const again = await login({ loginId: "2026-10101", key: KEY }, "__Host-trace-device=" + device);
  assert.equal(again.status, 200);
});

test("teacher Google login is unchanged when student ID login is enabled", async (t) => {
  const { f } = await setup(t, { TRACE_STUDENT_LOGIN_FLOOR_MS: "0" });
  const teacher = await f.register("student-route-teacher", "teacher");
  const pending = await f.auth.createPending(
    { sub: "student-route-teacher-sub", email: teacher.account.email, hd: "goedu.kr" },
    "teacher",
  );
  const response = await finish(
    post("/api/trace/auth/finish", {
      body: { key: teacher.key },
      cookie: "__Host-trace-pending=" + pending,
    }),
  );
  assert.equal(response.status, 200);
  assert.match(setCookie(response, "__Host-trace-session"), /Max-Age=28800/);
  const refused = await login({ loginId: teacher.account.email, key: teacher.key });
  assert.equal(refused.status, 403);
});

test("student ID login is enabled only by the exact value id and the floor has safe defaults", (t) => {
  configure(t, null, randomKey());
  const set = (key, v) => {
    if (v === undefined) delete globalThis.__portalTestEnv[key];
    else globalThis.__portalTestEnv[key] = v;
  };
  for (const [v, expected] of [
    [undefined, false],
    ["", false],
    ["id", true],
    ["ID", false],
    ["true", false],
    ["id ", false],
  ]) {
    set("TRACE_STUDENT_LOGIN", v);
    assert.equal(studentLoginEnabled(), expected, JSON.stringify(v));
  }
  for (const [v, google, d1] of [
    [undefined, 2500, 400],
    ["60", 60, 60],
    ["0", 0, 0],
    ["10000", 10000, 10000],
    ["10001", 2500, 400],
    ["-1", 2500, 400],
    ["1.5", 2500, 400],
    ["abc", 2500, 400],
  ]) {
    set("TRACE_STUDENT_LOGIN_FLOOR_MS", v);
    assert.equal(studentLoginFloorMs("google"), google, JSON.stringify(v));
    assert.equal(studentLoginFloorMs("d1"), d1, JSON.stringify(v));
  }
});
