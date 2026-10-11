import test from "node:test";
import assert from "node:assert/strict";
import { fixture } from "./trace-fixture.mjs";
import { traceHarness } from "./trace-script-harness.mjs";
import { seedSession } from "./trace-id-student-fixture.mjs";
import { GET, POST } from "../app/api/trace/student-grades/route.ts";

test("P2 actual grade routes enforce authentication, administrator management and same origin", async () => {
  const h = traceHarness(),
    f = await fixture(h.store),
    s = await f.register("grade-route-student"),
    t = await f.register("grade-route-teacher", "teacher");
  await f.group([t], [s]);
  const origin = "https://trace.example.test",
    endpoint = "https://script.google.com/macros/s/grade-route-test-endpoint/exec",
    previous = { ...globalThis.__portalTestEnv },
    fetch = globalThis.fetch;
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: f.secret,
    TRACE_GOOGLE_CLIENT_ID: "grade-route.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: "fixture-only-client-secret",
    TRACE_SCHOOL_GOOGLE_ENDPOINT: endpoint,
    TRACE_SCHOOL_GOOGLE_SECRET: h.config.secret,
    TRACE_SCHOOL_STORAGE_ID: h.config.spreadsheetId,
  });
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), endpoint);
    return Response.json(JSON.parse(h.context.doPost({ postData: { contents: init.body } }).text));
  };
  const request = (token, body, site = origin, manage = false) =>
    new Request(
      origin + "/api/trace/student-grades?student=" + s.student.id + (manage ? "&manage=true" : ""),
      {
        method: body ? "POST" : "GET",
        headers: {
          ...(token ? { cookie: "__Host-trace-session=" + token } : {}),
          ...(body ? { origin: site, "content-type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      },
    );
  try {
    const st = await seedSession(f, s.account),
      tt = await seedSession(f, t.account);
    assert.equal((await GET(request(""))).status, 401);
    for (const token of [st, tt]) {
      assert.equal((await GET(request(token, undefined, origin, true))).status, 403);
      for (const input of [
        { action: "publish", dataRevision: 1, publicationRevision: 0, confirmed: true },
        { action: "retract", publicationRevision: 0 },
      ])
        assert.equal(
          (
            await POST(
              request(token, { studentId: s.student.id, requestId: crypto.randomUUID(), input }),
            )
          ).status,
          403,
        );
    }
    assert.equal(
      (
        await POST(
          request(
            f.adminToken,
            {
              studentId: s.student.id,
              requestId: crypto.randomUUID(),
              input: { action: "retract", publicationRevision: 0 },
            },
            "https://outside.example.test",
          ),
        )
      ).status,
      403,
    );
    const visible = await GET(request(st));
    assert.equal(visible.status, 200);
    assert.match(visible.headers.get("cache-control"), /no-store/);
    assert.deepEqual(await visible.json(), {
      student: { name: s.student.name, number: s.student.number, year: s.student.year },
      publication: null,
    });
  } finally {
    globalThis.fetch = fetch;
    globalThis.__portalTestEnv = previous;
  }
});
