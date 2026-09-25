import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./trace-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";
import { GET as status, POST as manage } from "../app/api/trace/admin-transfer/route.ts";
import { POST as accept } from "../app/api/trace/auth/transfer/route.ts";
import { POST as finish } from "../app/api/trace/auth/finish/route.ts";

test("administrator handoff routes require same-origin identity, hide secrets and replace the session", async () => {
  const h = traceHarness(),
    f = await fixture(h.store),
    origin = "https://trace.example.test",
    endpoint = "https://script.google.com/macros/s/admin-transfer-test-endpoint/exec";
  const previousEnv = { ...globalThis.__portalTestEnv },
    originalFetch = globalThis.fetch;
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: f.secret,
    TRACE_GOOGLE_CLIENT_ID: "transfer.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: "fixture-only-client-secret",
    TRACE_SCHOOL_GOOGLE_ENDPOINT: endpoint,
    TRACE_SCHOOL_GOOGLE_SECRET: h.config.secret,
    TRACE_SCHOOL_STORAGE_ID: h.config.spreadsheetId,
  });
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), endpoint, "External requests are forbidden");
    return Response.json(JSON.parse(h.context.doPost({ postData: { contents: init.body } }).text));
  };
  const request = (path, token, body, site = origin, cookie = "__Host-trace-session") =>
    new Request(origin + path, {
      method: body ? "POST" : "GET",
      headers: {
        ...(token ? { cookie: cookie + "=" + token } : {}),
        ...(body ? { Origin: site, "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  try {
    assert.equal((await status(request("/api/trace/admin-transfer", ""))).status, 401);
    const teacher = await f.register("route-teacher", "teacher"),
      identity = { sub: "route-teacher-sub", email: teacher.account.email, hd: "goedu.kr" };
    const teacherPending = await f.auth.createPending(identity, "teacher"),
      teacherToken = await f.auth.finish(teacherPending, {
        key: teacher.key,
        schoolId: "test-school",
        schoolKey: f.issued.schoolKey,
      });
    assert.equal((await status(request("/api/trace/admin-transfer", teacherToken))).status, 403);
    const input = {
      action: "create",
      requestId: crypto.randomUUID(),
      email: "new-admin@gmail.com",
      name: "새 관리자",
    };
    assert.equal(
      (
        await manage(
          request("/api/trace/admin-transfer", f.adminToken, input, "https://outside.example.test"),
        )
      ).status,
      403,
    );
    assert.equal(
      (await manage(request("/api/trace/admin-transfer", teacherToken, input))).status,
      403,
    );
    const response = await manage(request("/api/trace/admin-transfer", f.adminToken, input)),
      issued = await response.json();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(issued.email, input.email);
    assert.match(issued.issuedKey, /^[A-Za-z0-9_-]{43}$/);
    const publicStatus = await status(request("/api/trace/admin-transfer", f.adminToken)),
      summary = await publicStatus.json();
    assert.equal(summary.pending.email, input.email);
    assert.deepEqual(Object.keys(summary.pending).sort(), ["email", "expiresAt", "name"]);
    assert.ok(!JSON.stringify(summary).includes(issued.issuedKey));
    const pending = await f.auth.createPending(
      { sub: "new-admin-sub", email: input.email },
      "teacher",
    );
    assert.equal(
      (
        await finish(
          request(
            "/api/trace/auth/finish",
            pending,
            { key: issued.issuedKey },
            origin,
            "__Host-trace-pending",
          ),
        )
      ).status,
      403,
      "Invitation alone cannot use normal login",
    );
    assert.equal(
      (
        await accept(
          request(
            "/api/trace/auth/transfer",
            pending,
            { key: issued.issuedKey },
            "https://outside.example.test",
            "__Host-trace-pending",
          ),
        )
      ).status,
      403,
    );
    const accepted = await accept(
      request(
        "/api/trace/auth/transfer",
        pending,
        { key: issued.issuedKey },
        origin,
        "__Host-trace-pending",
      ),
    );
    assert.equal(accepted.status, 200);
    assert.deepEqual(await accepted.json(), { ok: true });
    const cookies = accepted.headers.getSetCookie(),
      session = cookies.find((c) => c.startsWith("__Host-trace-session="));
    assert.match(session, /; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=28800/);
    assert.ok(
      cookies.includes("__Host-trace-pending=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0"),
    );
    const token = session.split(";")[0].split("=")[1];
    assert.equal((await f.auth.session(token)).role, "admin");
    assert.equal((await status(request("/api/trace/admin-transfer", f.adminToken))).status, 401);
    const oldPending = await f.auth.createPending(f.adminIdentity, "teacher"),
      oldToken = await f.auth.finish(oldPending, { key: f.issued.issuedKey });
    assert.equal((await f.auth.session(oldToken)).role, "teacher");
    assert.equal((await status(request("/api/trace/admin-transfer", oldToken))).status, 403);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(globalThis.__portalTestEnv))
      delete globalThis.__portalTestEnv[key];
    Object.assign(globalThis.__portalTestEnv, previousEnv);
  }
});
