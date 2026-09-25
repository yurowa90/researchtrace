import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { GoogleVerificationRequired, LoginRejected } from "../lib/trace/auth.ts";
import { hash, randomKey } from "../lib/trace/crypto.ts";
import { POST as finish } from "../app/api/trace/auth/finish/route.ts";

const origin = "https://login-verification.example.test";
const required = (error) =>
  error instanceof GoogleVerificationRequired &&
  error.status === 401 &&
  error.code === "LOGIN_GOOGLE_REQUIRED";
const invalidKey = (error) =>
  error instanceof LoginRejected && error.status === 403 && error.code === "LOGIN_REJECTED";
async function expire(store, token) {
  const row = await store.get("pending/" + (await hash(token)));
  await store.commit({
    id: crypto.randomUUID(),
    changes: [{ ...row, value: { ...row.value, expires: Date.now() - 1 } }],
  });
}
function configure(t, db, secret) {
  const saved = { ...globalThis.__portalTestEnv };
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: secret,
    TRACE_GOOGLE_CLIENT_ID: "verification-test.apps.googleusercontent.com",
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
}
const request = (token, fields, requestOrigin = origin) =>
  new Request(origin + "/api/trace/auth/finish", {
    method: "POST",
    headers: {
      origin: requestOrigin,
      "Content-Type": "application/json",
      cookie: token ? "__Host-trace-pending=" + token : "",
    },
    body: JSON.stringify(fields),
  });

test("missing and malformed Google verification require a fresh check without reading credentials or storage", async () => {
  const f = await fixture(),
    before = structuredClone(f.store.rows);
  for (const token of ["", "invalid", "a".repeat(42), "a".repeat(44), "%".repeat(43)]) {
    f.store.reads = [];
    await assert.rejects(
      () =>
        f.auth.finish(token, {
          get key() {
            throw new Error("Credential must not be inspected");
          },
        }),
      required,
    );
    assert.deepEqual(f.store.reads, []);
    assert.deepEqual(f.store.rows, before);
  }
});

test("absent expired and already consumed verification are distinguishable from an incorrect key", async () => {
  const f = await fixture(),
    expired = await f.auth.createPending(f.adminIdentity),
    consumed = await f.auth.createPending(f.adminIdentity);
  await expire(f.store, expired);
  await f.auth.finish(consumed, { key: f.issued.issuedKey });
  const before = structuredClone(f.store.rows);
  for (const token of [randomKey(), expired, consumed]) {
    f.store.reads = [];
    await assert.rejects(
      () =>
        f.auth.finish(token, {
          get key() {
            throw new Error("Credential must not be inspected");
          },
        }),
      required,
    );
    assert.deepEqual(f.store.reads, ["pending/" + (await hash(token))]);
    assert.deepEqual(f.store.rows, before, "Missing verification does not consume a key attempt");
  }
});

test("a wrong key keeps the verified identity available for retry and retains five-attempt lockout", async () => {
  const f = await fixture(),
    pending = await f.auth.createPending(f.adminIdentity);
  const before = await f.store.get("pending/" + (await hash(pending)));
  for (let attempt = 1; attempt <= 5; attempt++) {
    await assert.rejects(() => f.auth.finish(pending, { key: "synthetic-wrong-key" }), invalidKey);
    assert.deepEqual(await f.store.get(before.key), before);
    assert.equal((await f.store.get("rate/" + f.admin.id)).value.failures, attempt);
  }
  await assert.rejects(
    () => f.auth.finish(pending, { key: f.issued.issuedKey }),
    (error) => error.status === 429,
  );
});

test("one account may independently verify and log in on two browsers without invalidating either session", async () => {
  const f = await fixture(),
    first = await f.auth.createPending(f.adminIdentity),
    second = await f.auth.createPending(f.adminIdentity);
  const firstSession = await f.auth.finish(first, { key: f.issued.issuedKey });
  const secondSession = await f.auth.finish(second, { key: f.issued.issuedKey });
  assert.notEqual(firstSession, secondSession);
  assert.equal((await f.auth.session(firstSession)).id, f.admin.id);
  assert.equal((await f.auth.session(secondSession)).id, f.admin.id);
  await assert.rejects(() => f.auth.finish(first, { key: f.issued.issuedKey }), required);
  await f.auth.logout(firstSession);
  await assert.rejects(
    () => f.auth.session(firstSession),
    (error) => error.status === 401,
  );
  assert.equal((await f.auth.session(secondSession)).id, f.admin.id);
});

test("finish HTTP reports the safe restart code and clears only the unusable pending cookie", async (t) => {
  const { db, store } = d1Fixture(t),
    f = await fixture(store);
  configure(t, db, f.secret);
  const expired = await f.auth.createPending(f.adminIdentity),
    consumed = await f.auth.createPending(f.adminIdentity);
  await expire(store, expired);
  await f.auth.finish(consumed, { key: f.issued.issuedKey });
  for (const token of ["", "malformed", randomKey(), expired, consumed]) {
    const response = await finish(request(token, { key: f.issued.issuedKey }));
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      error: new GoogleVerificationRequired().message,
      code: "LOGIN_GOOGLE_REQUIRED",
    });
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.deepEqual(response.headers.getSetCookie(), [
      "__Host-trace-pending=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0",
    ]);
  }
  assert.equal(
    (await f.auth.session(f.adminToken)).id,
    f.admin.id,
    "Unrelated logged-in sessions remain valid",
  );
});

test("finish HTTP leaves a valid pending cookie intact on a wrong key then permits successful retry", async (t) => {
  const { db, store } = d1Fixture(t),
    f = await fixture(store);
  configure(t, db, f.secret);
  const pending = await f.auth.createPending(f.adminIdentity);
  const denied = await finish(request(pending, { key: "synthetic-wrong-key" }));
  assert.equal(denied.status, 403);
  const denial = await denied.json();
  assert.match(
    denial.diagnosticId,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
  );
  assert.deepEqual(denial, {
    error:
      "로그인 정보를 확인하거나 관리자에게 발급정보를 문의하세요. 문의 코드: " +
      denial.diagnosticId,
    code: "LOGIN_REJECTED",
    diagnosticId: denial.diagnosticId,
  });
  assert.deepEqual(denied.headers.getSetCookie(), []);
  const accepted = await finish(request(pending, { key: f.issued.issuedKey }));
  assert.equal(accepted.status, 200);
  assert.deepEqual(await accepted.json(), { ok: true });
  assert.equal(accepted.headers.getSetCookie().length, 2);
  const issued = accepted.headers
    .getSetCookie()
    .find((value) => value.startsWith("__Host-trace-session="));
  const session = issued.split(";")[0].slice("__Host-trace-session=".length);
  assert.equal((await f.auth.session(session)).id, f.admin.id);
});

test("untrusted origins cannot trigger verification-cookie clearing or bypass origin protection", async (t) => {
  const { db, store } = d1Fixture(t),
    f = await fixture(store);
  configure(t, db, f.secret);
  const response = await finish(
    request("", { key: "synthetic-key" }, "https://foreign.example.test"),
  );
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "TRACE 화면에서 다시 실행하세요." });
  assert.deepEqual(response.headers.getSetCookie(), []);
});
