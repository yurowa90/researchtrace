import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { fixture } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { PilotFeedbackService } from "../lib/trace/pilot-feedback.ts";
import { GET, POST } from "../app/api/trace/pilot-feedback/route.ts";

const input = (extra = {}) => ({
  task: "overview",
  outcome: "done",
  message: "가상 자료의 추세를 확인했습니다.",
  expected: "",
  nextFix: "",
  usefulness: 4,
  ...extra,
});
const status = (expected) => (error) => error.status === expected;
function environment(t, values = {}) {
  const previous = { ...globalThis.__portalTestEnv },
    mode = process.env.TRACE_PILOT_MODE;
  delete process.env.TRACE_PILOT_MODE;
  Object.assign(globalThis.__portalTestEnv, { TRACE_PILOT_MODE: "teacher-review" }, values);
  t.after(() => {
    for (const key of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[key];
    Object.assign(globalThis.__portalTestEnv, previous);
    if (mode === undefined) delete process.env.TRACE_PILOT_MODE;
    else process.env.TRACE_PILOT_MODE = mode;
  });
}
async function setup(t) {
  environment(t);
  const f = await fixture(),
    teacher = await f.register("feedback-teacher", "teacher"),
    student = await f.register("feedback-student");
  return { ...f, teacher, student, feedback: new PilotFeedbackService(f.store, f.secret) };
}

test("pilot feedback accepts teachers, derives authors and limits the result list to current administrators", async (t) => {
  const f = await setup(t),
    id = randomUUID();
  await f.feedback.submit(f.teacher.account, id, input());
  const result = await f.feedback.list(f.admin);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].authorId, f.teacher.account.id);
  assert.equal(result.items[0].authorName, f.teacher.account.name);
  assert.equal(result.items[0].version, "teacher-review-0.1");
  assert.equal("digest" in result.items[0], false);
  await assert.rejects(() => f.feedback.list(f.teacher.account), status(403));
  await assert.rejects(() => f.feedback.list(f.student.account), status(403));
  await assert.rejects(
    () => f.feedback.submit(f.student.account, randomUUID(), input()),
    status(403),
  );
  await assert.rejects(
    () => f.feedback.submit(f.teacher.account, randomUUID(), input({ authorId: f.admin.id })),
    /Unrecognized key/,
  );
});

test("pilot feedback retry after lost response is idempotent and bound to the exact payload", async (t) => {
  const f = await setup(t),
    id = randomUUID();
  f.store.lost = true;
  await assert.rejects(() => f.feedback.submit(f.teacher.account, id, input()), /response loss/);
  assert.deepEqual(await f.feedback.submit(f.teacher.account, id, input()), { saved: true });
  assert.equal((await f.feedback.list(f.admin)).items.length, 1);
  await assert.rejects(
    () => f.feedback.submit(f.teacher.account, id, input({ message: "변경" })),
    status(409),
  );
  const account = await f.store.get("account/" + f.teacher.account.id);
  account.value.active = false;
  await f.store.commit({ id: randomUUID(), changes: [account] });
  await assert.rejects(() => f.feedback.submit(f.teacher.account, id, input()), status(403));
});

test("pilot feedback checks disabled pilot, stale sessions, directory membership and maintenance", async (t) => {
  const f = await setup(t);
  globalThis.__portalTestEnv.TRACE_PILOT_MODE = "";
  await assert.rejects(
    () => f.feedback.submit(f.teacher.account, randomUUID(), input()),
    status(404),
  );
  await assert.rejects(() => f.feedback.list(f.admin), status(404));
  globalThis.__portalTestEnv.TRACE_PILOT_MODE = "teacher-review";
  for (const patch of [
    { role: "admin" },
    { credentialVersion: f.teacher.account.credentialVersion + 1 },
  ])
    await assert.rejects(
      () => f.feedback.submit({ ...f.teacher.account, ...patch }, randomUUID(), input()),
      status(403),
    );
  const dir = await f.store.get("directory");
  dir.value.members = dir.value.members.filter((m) => m.id !== f.teacher.account.id);
  dir.value.maintenance = true;
  await f.store.commit({ id: randomUUID(), changes: [dir] });
  await assert.rejects(
    () => f.feedback.submit(f.teacher.account, randomUUID(), input()),
    status(403),
  );
  await assert.rejects(() => f.feedback.submit(f.admin, randomUUID(), input()), status(409));
});

test("pilot feedback validates bounds and accepts retries at its 100 entry limit", async (t) => {
  const f = await setup(t);
  for (const patch of [
    { task: "unknown" },
    { outcome: "unknown" },
    { message: "a".repeat(1001) },
    { expected: "a".repeat(1001) },
    { nextFix: "a".repeat(1001) },
    { usefulness: 0 },
    { usefulness: 6 },
    { usefulness: 1.5 },
  ])
    await assert.rejects(() => f.feedback.submit(f.teacher.account, randomUUID(), input(patch)));
  const requestId = randomUUID();
  await f.feedback.submit(f.teacher.account, requestId, input());
  const row = await f.store.get("pilot-feedback");
  row.value = Array.from({ length: 100 }, (_, i) => ({
    ...row.value[0],
    id: i === 0 ? requestId : randomUUID(),
  }));
  await f.store.commit({ id: randomUUID(), changes: [row] });
  assert.deepEqual(await f.feedback.submit(f.teacher.account, requestId, input()), { saved: true });
  await assert.rejects(
    () => f.feedback.submit(f.teacher.account, randomUUID(), input()),
    status(413),
  );
});

// T-7b: 저장 충돌은 서버가 권한을 다시 확인하고 재시도한다. 동시 추가는 모두 저장되고, 도중에 정지된 계정은 403으로 거부된다.
test("pilot feedback retries concurrent appends and refuses an account revoked mid-commit", async (t) => {
  const f = await setup(t),
    get = f.store.get.bind(f.store);
  let waiting = 0,
    release;
  const bothRead = new Promise((resolve) => {
    release = resolve;
  });
  f.store.get = async (key) => {
    const row = await get(key);
    if (key === "pilot-feedback") {
      waiting++;
      if (waiting === 2) release();
      await bothRead;
    }
    return row;
  };
  const results = await Promise.allSettled([
    f.feedback.submit(f.teacher.account, randomUUID(), input()),
    f.feedback.submit(f.admin, randomUUID(), input()),
  ]);
  f.store.get = get;
  assert.equal(results.filter((v) => v.status === "fulfilled").length, 2);
  const commit = f.store.commit.bind(f.store);
  f.store.commit = async (request) => {
    f.store.commit = commit;
    const account = await f.store.get("account/" + f.teacher.account.id);
    account.value.active = false;
    await commit({ id: randomUUID(), changes: [account] });
    return commit(request);
  };
  await assert.rejects(
    () => f.feedback.submit(f.teacher.account, randomUUID(), input()),
    status(403),
  );
  assert.equal((await f.feedback.list(f.admin)).items.length, 2);
});

test("pilot feedback rechecks admin permission after fetching the list", async (t) => {
  const f = await setup(t),
    get = f.store.get.bind(f.store);
  f.store.get = async (key) => {
    const row = await get(key);
    if (key === "pilot-feedback") {
      f.store.get = get;
      const account = await get("account/" + f.admin.id);
      account.value.role = "teacher";
      await f.store.commit({ id: randomUUID(), changes: [account] });
    }
    return row;
  };
  await assert.rejects(() => f.feedback.list(f.admin), status(403));
});

test("pilot feedback HTTP API enforces sessions, origin, strict input and no-store with real D1", async (t) => {
  const { db, store } = d1Fixture(t),
    f = await fixture(store),
    origin = "https://pilot-feedback.test";
  environment(t, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: f.secret,
    TRACE_GOOGLE_CLIENT_ID: "synthetic.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: "synthetic-only",
    TRACE_SCHOOL_STORAGE: "d1",
    TRACE_SCHOOL_STORAGE_ID: randomUUID(),
    TRACE_SCHOOL_DB: db,
  });
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("No external network");
  });
  const request = (token, body, requestOrigin = origin) =>
    new Request(origin + "/api/trace/pilot-feedback", {
      method: body ? "POST" : "GET",
      headers: {
        origin: requestOrigin,
        cookie: "__Host-trace-session=" + token,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const body = { requestId: randomUUID(), input: input() };
  assert.equal((await GET(request(""))).status, 401);
  assert.equal((await POST(request("", body))).status, 401);
  assert.equal((await POST(request(f.adminToken, body, "https://outside.test"))).status, 403);
  assert.equal((await POST(request(f.adminToken, { ...body, authorId: f.admin.id }))).status, 400);
  assert.equal((await POST(request(f.adminToken, body))).status, 200);
  const result = await GET(request(f.adminToken));
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("Cache-Control"), "private, no-store");
  assert.equal((await result.json()).items.length, 1);
  assert.equal((await POST(request(f.adminToken, body))).status, 200);
  assert.equal(
    (
      await POST(
        request(f.adminToken, {
          requestId: randomUUID(),
          input: input({ message: "a".repeat(17000) }),
        }),
      )
    ).status,
    413,
  );
});
