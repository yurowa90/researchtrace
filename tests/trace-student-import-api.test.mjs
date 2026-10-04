import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { GoogleStore } from "../lib/trace/store.ts";
import { hash } from "../lib/trace/crypto.ts";
import { fixture } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { POST as upload } from "../app/api/trace/files/route.ts";
import {
  ready,
  routeEnvironment,
  request,
  login,
  origin,
  endpoint,
} from "./trace-student-import-helper.mjs";

// Dynamic loading keeps a missing new route as an explicit RED test failure,
// while the existing Store, upload and Apps Script tests still run.
const handlers = () => import("../app/api/trace/student-files/route.ts");

test("student source route authenticates and denies origin before source RPCs", async (t) => {
  const x = await ready(),
    operations = routeEnvironment(t, x.f, x.h);
  const { GET, POST } = await handlers();
  for (const token of ["", "invalid-session"])
    for (const method of ["GET", "POST"]) {
      const r = await (method === "GET" ? GET(request(token)) : POST(request(token, "", {})));
      assert.equal(r.status, 401);
    }
  for (const header of [
    { origin: "https://outside.example.test" },
    { "sec-fetch-site": "cross-site" },
  ]) {
    const before = operations.length;
    assert.equal((await POST(request(x.f.adminToken, "", {}, header))).status, 403);
    assert.equal(operations.length, before);
  }
  for (const user of [x.t, x.st]) {
    const token = await login(x, user);
    assert.equal((await GET(request(token))).status, 403);
    assert.equal(
      (await POST(request(token, "", { action: "scan-start", id: randomUUID(), year: 2026 })))
        .status,
      403,
    );
  }
  assert.equal(operations.filter((p) => p.operation === "trace.studentFiles").length, 0);
});

test("flat strict student source inputs enforce UTF-8 4000 bytes and hide internal RPC actions", async (t) => {
  const x = await ready(),
    operations = routeEnvironment(t, x.f, x.h);
  const { POST } = await handlers(),
    value = { action: "import", ...x.input() };
  const pad = "가".repeat(1400);
  assert.ok(pad.length < 4000 && Buffer.byteLength(pad) > 4000);
  assert.equal((await POST(request(x.f.adminToken, "", { ...value, pad }))).status, 413);
  for (const body of [
    { ...value, folderId: "synthetic-folder" },
    { ...value, changes: [] },
    { ...value, blobId: "synthetic-blob" },
    { ...value, commit: {} },
    { action: "import", input: x.input() },
    { action: "copy", sourceId: value.sourceId, fingerprint: value.fingerprint },
    { action: "finalize", requestId: value.requestId, changes: [] },
    { action: "scan-start", id: randomUUID(), year: 2026, folderId: "synthetic-folder" },
    { ...value, mode: "manual", confirmed: "true" },
    { ...value, mode: "manual", confirmed: 1 },
  ])
    assert.equal((await POST(request(x.f.adminToken, "", body))).status, 400);
  assert.equal(operations.filter((p) => p.operation === "trace.studentFiles").length, 0);
});

for (const backend of ["pilot", "d1"])
  test(backend + " keeps student source capabilities false and blocks mutations", async (t) => {
    const x = await ready();
    let f = x.f,
      extra = { TRACE_PILOT_MODE: "teacher-review" };
    if (backend === "d1") {
      const { db, store } = d1Fixture(t);
      f = await fixture(store);
      extra = { TRACE_SCHOOL_STORAGE: "d1", TRACE_SCHOOL_DB: db };
    }
    const operations = routeEnvironment(t, f, x.h, extra),
      { GET, POST } = await handlers();
    const result = await GET(request(f.adminToken));
    assert.equal(result.status, 200);
    assert.equal((await result.json()).available, false);
    for (const body of [
      { action: "scan-start", id: randomUUID(), year: 2026 },
      { action: "scan-step", id: randomUUID() },
      { action: "scan-cancel", id: randomUUID() },
      { action: "import", ...x.input() },
      {
        action: "detach",
        requestId: randomUUID(),
        studentId: x.st.student.id,
        fileId: randomUUID(),
      },
    ])
      assert.equal((await POST(request(f.adminToken, "", body))).status, 503);
    assert.equal(operations.filter((p) => p.operation === "trace.studentFiles").length, 0);
  });

test("API connects versioned capabilities, scan status, complete-list classification, import and detach", async (t) => {
  const x = await ready(),
    operations = routeEnvironment(t, x.f, x.h),
    { GET, POST } = await handlers();
  const cap = await GET(request(x.f.adminToken));
  assert.equal(cap.status, 200);
  const capabilities = await cap.json();
  assert.equal(capabilities.available, true);
  assert.ok(capabilities.version >= 2);
  const scanId = randomUUID();
  assert.equal(
    (await POST(request(x.f.adminToken, "", { action: "scan-start", id: scanId, year: 2026 })))
      .status,
    200,
  );
  const status = await GET(
    new Request(origin + "/api/trace/student-files?action=status&id=" + scanId, {
      headers: { cookie: "__Host-trace-session=" + x.f.adminToken },
    }),
  );
  assert.equal(status.status, 200);
  assert.equal((await status.json()).id, scanId);
  const cancelled = await POST(request(x.f.adminToken, "", { action: "scan-cancel", id: scanId }));
  assert.equal(cancelled.status, 200);
  x.scan();
  const list = await GET(
    new Request(origin + "/api/trace/student-files?action=list&year=2026", {
      headers: { cookie: "__Host-trace-session=" + x.f.adminToken },
    }),
  );
  assert.equal(list.status, 200);
  assert.equal((await list.json()).counts.exact, 1);
  const imported = await POST(request(x.f.adminToken, "", { action: "import", ...x.input() }));
  assert.equal(imported.status, 200);
  const fileId = (await imported.json()).fileId;
  const detached = await POST(
    request(x.f.adminToken, "", {
      action: "detach",
      requestId: randomUUID(),
      studentId: x.st.student.id,
      fileId,
    }),
  );
  assert.equal(detached.status, 200);
  assert.equal((await detached.json()).saved, true);
  assert.deepEqual(await x.attachments(), []);
  assert.ok(
    operations.some((p) => p.operation === "trace.studentFiles" && p.data.action === "finalize"),
  );
  assert.equal(detached.headers.get("Cache-Control"), "private, no-store");
});

test("v1 deployed script cannot advertise import availability", async (t) => {
  const x = await ready();
  routeEnvironment(t, x.f, x.h);
  const { GET } = await handlers();
  const fetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const payload = JSON.parse(JSON.parse(init.body).payload);
    if (
      String(url) === endpoint &&
      payload.operation === "trace.studentFiles" &&
      payload.data.action === "capabilities"
    )
      return Response.json({ ok: true, data: { available: true } });
    return fetch(url, init);
  });
  const cap = await GET(request(x.f.adminToken));
  assert.equal(cap.status, 200);
  const value = await cap.json();
  assert.equal(value.available, false);
  assert.equal(value.reason, "SCRIPT_OUTDATED");
});

for (const status of [429, 503])
  test(
    "capability provider " + status + " stays retryable without exposing provider details",
    async (t) => {
      const x = await ready();
      routeEnvironment(t, x.f, x.h);
      const { GET } = await handlers(),
        detail = "synthetic-private-provider-detail";
      const fetch = x.h.context.UrlFetchApp.fetch;
      x.h.context.UrlFetchApp.fetch = (url, init) =>
        String(url).includes("googleapis.com/drive/v3/files/")
          ? { getResponseCode: () => status, getContentText: () => detail }
          : fetch(url, init);
      const messages = [];
      t.mock.method(console, "warn", (message) => messages.push(message));
      const result = await GET(request(x.f.adminToken));
      assert.equal(result.status, 503);
      assert.equal((await result.text()).includes(detail), false);
      assert.equal(messages.join(" ").includes(detail), false);
    },
  );

test("student list limit preserves default 25 and allows at most 100 rows", async () => {
  const x = await ready(120);
  assert.equal(x.admin({ action: "list" }).rows.length, 25);
  const page = x.admin({ action: "list", limit: 100 });
  assert.equal(page.rows.length, 100);
  assert.equal(typeof page.nextCursor, "number");
  assert.equal(x.admin({ action: "list", limit: 100, cursor: page.nextCursor }).rows.length, 20);
  for (const limit of [0, 101, 1.5, "25", null])
    assert.throws(() => x.admin({ action: "list", limit }), /INVALID_STATE/);
});

test("GoogleStore source methods authenticate RPCs and validate copied blob identity", async () => {
  const x = await ready(),
    store = new GoogleStore(),
    calls = [];
  const copied = x.copy(x.made[0]),
    input = { sourceId: x.made[0].id, fingerprint: x.input().fingerprint };
  store.rpc = async (op, data) => {
    calls.push({ op, data });
    return copied;
  };
  assert.deepEqual(await store.copySource(x.adminAcc, input), copied);
  assert.equal(calls[0].op, "trace.studentFiles");
  assert.equal(calls[0].data.actorId, x.adminAcc.id);
  assert.equal(calls[0].data.version, x.adminAcc.credentialVersion);
  assert.equal(calls[0].data.action, "copy");
  await store.studentFiles(x.adminAcc, { action: "list", limit: 100 });
  assert.equal(calls[1].data.action, "list");
  await store.finalizeStudentFile(x.adminAcc, { requestId: randomUUID(), changes: [] });
  assert.equal(calls[2].data.action, "finalize");
});

for (const [field, value] of [
  ["id", "A".repeat(43)],
  ["sha256", "bad-hash"],
  ["bytes", 0],
  ["bytes", 1.5],
  ["bytes", 20 * 1024 * 1024 + 1],
  ["bytes", Number.MAX_SAFE_INTEGER + 1],
])
  test("GoogleStore refuses invalid copy " + field + "=" + value, async () => {
    const x = await ready(),
      store = new GoogleStore(),
      copied = x.copy(x.made[0]);
    store.rpc = async () => ({ ...copied, [field]: value });
    await assert.rejects(
      () =>
        store.copySource(x.adminAcc, {
          sourceId: x.made[0].id,
          fingerprint: x.input().fingerprint,
        }),
      (e) => e.status === 503,
    );
  });

test("new direct upload cannot inject the deterministic student-source copy blob namespace", async (t) => {
  const x = await ready(),
    copied = x.copy(x.made[0]),
    bytes = new Uint8Array(x.made[0].bytes);
  const before = await x.attachments();
  await assert.rejects(
    () =>
      x.svc.attach(
        x.adminAcc.id,
        copied.id,
        x.st.student.id,
        2026,
        "2026.pdf",
        bytes,
        "application/pdf",
      ),
    (e) => e.status === 400,
  );
  assert.deepEqual(await x.attachments(), before);
  routeEnvironment(t, x.f, x.h);
  const query = new URLSearchParams({
    requestId: copied.id,
    student: x.st.student.id,
    year: "2026",
    name: "2026.pdf",
  });
  const response = await upload(
    new Request(origin + "/api/trace/files?" + query, {
      method: "POST",
      headers: { origin, cookie: "__Host-trace-session=" + x.f.adminToken },
      body: bytes,
    }),
  );
  assert.equal(response.status, 400);
  assert.deepEqual(await x.attachments(), []);
});

test("existing legacy direct-upload attachment retains exact replay compatibility", async () => {
  const x = await ready(),
    id = await hash("synthetic-legacy-upload"),
    bytes = new Uint8Array(x.made[0].bytes);
  const blob = await x.h.store.putBlob(id, bytes, "application/pdf");
  await x.change("student/" + x.st.student.id, () => ({
    entries: [],
    files: [
      {
        id,
        blobId: id,
        name: "legacy.pdf",
        year: 2026,
        bytes: bytes.length,
        sha256: blob.sha256,
        contentType: "application/pdf",
        createdAt: new Date().toISOString(),
      },
    ],
  }));
  assert.deepEqual(
    await x.svc.attach(
      x.adminAcc.id,
      id,
      x.st.student.id,
      2026,
      "legacy.pdf",
      bytes,
      "application/pdf",
    ),
    { saved: true },
  );
  assert.equal((await x.attachments()).length, 1);
});

test("missing Store source capabilities report unavailable without a raw TypeError", async () => {
  const x = await ready();
  delete x.h.store.copySource;
  delete x.h.store.studentFiles;
  delete x.h.store.finalizeStudentFile;
  await assert.rejects(
    () => x.svc.importDriveFile(x.adminAcc, x.input()),
    (e) => e.status === 503 && !(e instanceof TypeError),
  );
});

test("route invalid GET actions and limits cannot expose raw source operations", async (t) => {
  const x = await ready(),
    operations = routeEnvironment(t, x.f, x.h),
    { GET } = await handlers();
  for (const query of [
    "action=copy",
    "action=finalize",
    "action=list&year=2026&limit=101",
    "action=list&year=2026&limit=0",
    "action=list&year=2026&limit=1.5",
  ])
    assert.equal(
      (
        await GET(
          new Request(origin + "/api/trace/student-files?" + query, {
            headers: { cookie: "__Host-trace-session=" + x.f.adminToken },
          }),
        )
      ).status,
      400,
    );
  assert.equal(operations.filter((p) => p.operation === "trace.studentFiles").length, 0);
});

test("duplicate GET parameters reject before any student-source RPC", async (t) => {
  const x = await ready(),
    operations = routeEnvironment(t, x.f, x.h);
  const { GET } = await handlers();
  for (const query of [
    "action=capabilities&action=capabilities",
    "action=list&year=2026&year=2026",
    "action=list&year=2026&limit=25&limit=25",
  ])
    assert.equal(
      (
        await GET(
          new Request(origin + "/api/trace/student-files?" + query, {
            headers: { cookie: "__Host-trace-session=" + x.f.adminToken },
          }),
        )
      ).status,
      400,
    );
  assert.equal(operations.filter((p) => p.operation === "trace.studentFiles").length, 0);
});

test("a v1 list response rejects import with SCRIPT_OUTDATED before copying or finalizing", async (t) => {
  const x = await ready();
  routeEnvironment(t, x.f, x.h);
  const { POST } = await handlers(),
    fetch = globalThis.fetch,
    sourceCalls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const payload = JSON.parse(JSON.parse(init.body).payload);
    if (payload.operation === "trace.studentFiles") sourceCalls.push(payload.data.action);
    if (
      String(url) === endpoint &&
      payload.operation === "trace.studentFiles" &&
      payload.data.action === "list"
    )
      return Response.json({ ok: true, data: { rows: [], nextCursor: null } });
    return fetch(url, init);
  });
  const result = await POST(request(x.f.adminToken, "", { action: "import", ...x.input() }));
  assert.equal(result.status, 503);
  assert.equal((await result.json()).code, "SCRIPT_OUTDATED");
  assert.deepEqual(sourceCalls, ["list"]);
  assert.equal(x.copies().length, 0);
  assert.deepEqual(await x.attachments(), []);
});
