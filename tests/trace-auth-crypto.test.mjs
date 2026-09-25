import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { verifyGoogleToken } from "../lib/trace/auth.ts";
import { encrypt, randomKey } from "../lib/trace/crypto.ts";
import { validateRecovery } from "../lib/trace/recovery.ts";
import { parseRosterCSV, rosterTemplate } from "../lib/trace/roster.ts";
import { fixture } from "./trace-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";
import { GET as start } from "../app/api/trace/auth/start/route.ts";
import { GET as callback } from "../app/api/trace/auth/callback/route.ts";
import { writeOrigin } from "../lib/trace/http.ts";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "test-key", alg: "RS256", use: "sig" };
const clientId = "test.apps.googleusercontent.com",
  nonce = "nonce",
  now = Date.now() / 1000;
function jwt(overrides = {}, headerOverrides = {}) {
  const header = Buffer.from(
      JSON.stringify({ alg: "RS256", kid: "test-key", ...headerOverrides }),
    ).toString("base64url"),
    body = Buffer.from(
      JSON.stringify({
        iss: "https://accounts.google.com",
        aud: clientId,
        exp: now + 3600,
        iat: now,
        nonce,
        email_verified: true,
        email: "teacher@goedu.kr",
        hd: "goedu.kr",
        sub: "google-sub",
        ...overrides,
      }),
    ).toString("base64url");
  return (
    header +
    "." +
    body +
    "." +
    sign("RSA-SHA256", Buffer.from(header + "." + body), privateKey).toString("base64url")
  );
}
const keys = async (url, init) => {
  assert.equal(url, "https://www.googleapis.com/oauth2/v3/certs");
  assert.equal(init.redirect, "manual");
  return Response.json({ keys: [jwk] });
};
test("Google JWT requires valid RSA signature and issuer, audience, nonce, expiry, verified email", async () => {
  assert.equal((await verifyGoogleToken(jwt(), clientId, nonce, keys)).sub, "google-sub");
  for (const invalid of [
    { iss: "https://evil.test" },
    { aud: "other" },
    { nonce: "other" },
    { exp: now - 1 },
    { email_verified: false },
    { iat: now + 1000 },
    { azp: "other" },
  ])
    await assert.rejects(() => verifyGoogleToken(jwt(invalid), clientId, nonce, keys));
  await assert.rejects(() => verifyGoogleToken(jwt({}, { alg: "none" }), clientId, nonce, keys));
  const parts = jwt().split(".");
  parts[2] = "AAAA";
  await assert.rejects(() => verifyGoogleToken(parts.join("."), clientId, nonce, keys));
});
test("anonymous OAuth starts use PKCE and sealed secure cookies without contacting storage; CSRF fails before exchange", async () => {
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: "https://trace.example.test",
    TRACE_AUTH_SECRET: randomKey(),
    TRACE_GOOGLE_CLIENT_ID: clientId,
    TRACE_GOOGLE_CLIENT_SECRET: "test-client-secret",
    TRACE_SCHOOL_GOOGLE_ENDPOINT: "https://script.google.com/macros/s/abcdefghijklmnopqrst/exec",
    TRACE_SCHOOL_GOOGLE_SECRET: randomKey(),
    TRACE_SCHOOL_STORAGE_ID: "school-spreadsheet-0001",
  });
  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("unexpected external request");
  };
  try {
    const response = await start(
      new Request("https://trace.example.test/api/trace/auth/start?role=student"),
    );
    assert.equal(response.status, 302);
    const url = new URL(response.headers.get("location"));
    assert.equal(url.origin, "https://accounts.google.com");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("scope"), "openid email");
    assert.match(response.headers.get("set-cookie"), /Secure; HttpOnly; SameSite=Lax/);
    const invalid = await callback(
      new Request("https://trace.example.test/api/trace/auth/callback?state=bad&code=bad", {
        headers: { cookie: response.headers.get("set-cookie").split(";")[0] },
      }),
    );
    assert.equal(invalid.headers.get("location"), "/school?login=failed&reason=state");
    assert.throws(() =>
      writeOrigin(
        new Request("https://trace.example.test/api/trace/school", {
          method: "POST",
          headers: { origin: "https://evil.test" },
        }),
      ),
    );
  } finally {
    globalThis.fetch = original;
  }
});
test("Google key discovery refuses redirect responses even when they contain a valid key set", async () => {
  for (const status of [302, 307]) {
    const requests = [];
    const redirected = async (url, init) => {
      requests.push({ url, init });
      return Response.json(
        { keys: [jwk] },
        { status, headers: { Location: "https://untrusted.example.test/certs" } },
      );
    };
    await assert.rejects(
      () => verifyGoogleToken(jwt(), clientId, nonce, redirected),
      (error) => error.status === 403,
    );
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "https://www.googleapis.com/oauth2/v3/certs");
    assert.equal(requests[0].init.redirect, "manual");
    assert.equal(requests[0].init.body, undefined);
  }
});
test("unregistered Google identity cannot write pending identities", async () => {
  const f = await fixture(),
    before = f.store.rows.size;
  await assert.rejects(() =>
    f.auth.createPending({ sub: "unknown", email: "unknown@example.test" }, "student"),
  );
  assert.equal(f.store.rows.size, before);
});
test("administrator recovery needs the same Google subject and separate recovery secret, and survives response loss", async () => {
  const f = await fixture(),
    key = randomKey(),
    pending = await f.auth.createPending(f.adminIdentity, "teacher");
  await assert.rejects(() => f.auth.recoverAdmin(pending, "wrong", key));
  f.store.lost = true;
  await assert.rejects(() => f.auth.recoverAdmin(pending, key, key));
  const result = await f.auth.recoverAdmin(pending, key, key);
  assert.ok(result.issuedKey);
  await assert.rejects(() => f.auth.session(f.adminToken));
  const token = await f.auth.finish(pending, { key: result.issuedKey });
  assert.equal((await f.auth.session(token)).role, "admin");
});
test("protected auth export validates locally, excludes sessions and fails on incomplete or tampered parts", async () => {
  const h = traceHarness(),
    f = await fixture(h.store),
    key = randomKey();
  await f.register("s");
  await f.service.write(f.admin.id, crypto.randomUUID(), "maintenance", { enabled: true });
  const data = h.rpc("trace.recovery", {
    actorId: f.admin.id,
    version: f.admin.credentialVersion,
    cursor: 2,
  });
  assert.equal(
    data.rows.some((r) => r.key.startsWith("session/")),
    false,
  );
  const part = {
      format: "TRACE-auth-part-v1",
      storageId: h.config.spreadsheetId,
      authSecret: f.secret,
      cursor: 2,
      ...data,
    },
    envelope = await encrypt(key, part);
  const result = await validateRecovery([envelope], key);
  assert.equal(result.rows.filter((r) => r.key.startsWith("account/")).length, 2);
  assert.ok(
    result.rows.find((r) => r.key === "account/" + f.admin.id).value.credentialVersion >
      f.admin.credentialVersion,
  );
  await assert.rejects(() => validateRecovery([envelope], randomKey()));
  await assert.rejects(async () =>
    validateRecovery([await encrypt(key, { ...part, nextCursor: 100 })], key),
  );
});
test("CSV roster preserves zero-padded class and seat digits and rejects invalid grades, duplicates and dates", () => {
  const text = rosterTemplate;
  assert.equal(parseRosterCSV(text)[0].number, "10101");
  assert.throws(() => parseRosterCSV(text.replace("10101", "00101")));
  assert.throws(() => parseRosterCSV(text.replace("2010-01-02", "2010-02-30")));
  assert.throws(() => parseRosterCSV(text + text.split("\n")[1] + "\n"));
  assert.equal(parseRosterCSV(text.replace("가상학생", '"가상,학생"'))[0].name, "가상,학생");
});
test("administrator transfer leaves exactly one admin and invalidates both prior sessions", async () => {
  const f = await fixture(),
    t = await f.register("t", "teacher"),
    p = await f.auth.createPending(
      { sub: "teacher-sub", email: t.account.email, hd: "goedu.kr" },
      "teacher",
    ),
    token = await f.auth.finish(p, {
      key: t.key,
      schoolId: "test-school",
      schoolKey: f.issued.schoolKey,
    });
  await f.service.write(f.admin.id, crypto.randomUUID(), "transferAdmin", { id: t.account.id });
  assert.equal(
    (await f.service.directory()).value.members.filter((m) => m.role === "admin").length,
    1,
  );
  await assert.rejects(() => f.auth.session(f.adminToken));
  await assert.rejects(() => f.auth.session(token));
  assert.equal((await f.service.actor(t.account.id)).value.role, "admin");
});

test("unlink clears the Google subject index atomically and permits a newly registered email", async () => {
  const f = await fixture(),
    t = await f.register("old-email", "teacher"),
    identity = { sub: "stable-google-user", email: t.account.email, hd: "goedu.kr" };
  const pending = await f.auth.createPending(identity, "teacher"),
    token = await f.auth.finish(pending, {
      key: t.key,
      schoolId: "test-school",
      schoolKey: f.issued.schoolKey,
    });
  await f.service.write(f.admin.id, crypto.randomUUID(), "account", {
    id: t.account.id,
    unlink: true,
  });
  await assert.rejects(() => f.auth.session(token));
  const next = await f.register("new-email", "teacher"),
    p = await f.auth.createPending({ ...identity, email: next.account.email }, "teacher");
  assert.equal(
    (
      await f.auth.session(
        await f.auth.finish(p, {
          key: next.key,
          schoolId: "test-school",
          schoolKey: f.issued.schoolKey,
        }),
      )
    ).id,
    next.account.id,
  );
});
test("bootstrap receipt requires the current administrator subject and credential version", async () => {
  const f = await fixture(),
    other = await f.auth.createPending({ ...f.adminIdentity, sub: "other-google-sub" }, "teacher");
  await assert.rejects(() =>
    f.auth.bootstrap(other, f.setupKey, f.setupKey, "test-school", "가상 학교", "관리자"),
  );
  const p = await f.auth.createPending(f.adminIdentity, "teacher"),
    recoveryKey = randomKey();
  await f.auth.recoverAdmin(p, recoveryKey, recoveryKey);
  await assert.rejects(() =>
    f.auth.bootstrap(p, f.setupKey, f.setupKey, "test-school", "가상 학교", "관리자"),
  );
});
test("administrator recovery clears rate lock and rejects receipts superseded by another recovery", async () => {
  const f = await fixture(),
    key = randomKey(),
    p1 = await f.auth.createPending(f.adminIdentity, "teacher");
  for (let i = 0; i < 5; i++) await assert.rejects(() => f.auth.finish(p1, { key: "wrong" }));
  const first = await f.auth.recoverAdmin(p1, key, key),
    p2 = await f.auth.createPending(f.adminIdentity, "teacher");
  const second = await f.auth.recoverAdmin(p2, key, key);
  assert.notEqual(first.issuedKey, second.issuedKey);
  await assert.rejects(
    () => f.auth.recoverAdmin(p1, key, key),
    (e) => e.status === 409,
  );
  assert.equal(
    (await f.auth.session(await f.auth.finish(p2, { key: second.issuedKey }))).role,
    "admin",
  );
});
test("recovery rejects missing security, missing student identity and inconsistent account identifiers", async () => {
  const h = traceHarness(),
    f = await fixture(h.store);
  await f.register("student");
  await f.service.write(f.admin.id, crypto.randomUUID(), "maintenance", { enabled: true });
  const part = {
      format: "TRACE-auth-part-v1",
      storageId: h.config.spreadsheetId,
      authSecret: f.secret,
      cursor: 2,
      ...h.rpc("trace.recovery", {
        actorId: f.admin.id,
        version: f.admin.credentialVersion,
        cursor: 2,
      }),
    },
    key = randomKey();
  for (const mutate of [
    (p) => {
      p.rows.find((r) => r.key === "security").value = null;
    },
    (p) => {
      p.rows.find((r) => r.value?.role === "student").value.identityHash = "";
    },
    (p) => {
      p.rows.find((r) => r.value?.role === "student").value.email = "changed@example.test";
    },
  ]) {
    const corrupted = structuredClone(part);
    mutate(corrupted);
    await assert.rejects(async () => validateRecovery([await encrypt(key, corrupted)], key));
  }
});
