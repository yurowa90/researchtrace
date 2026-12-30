import test from "node:test";
import assert from "node:assert/strict";
import { context, sessionCookie, pendingCookie } from "../lib/trace/http.ts";
import { traceConfig } from "../lib/trace/config.ts";
import { GET as schoolGet, POST as schoolPost } from "../app/api/trace/school/route.ts";
import { GET as libraryGet, POST as libraryPost } from "../app/api/trace/library/route.ts";
import { GET as filesGet, POST as filesPost } from "../app/api/trace/files/route.ts";
import { POST as logout } from "../app/api/trace/auth/logout/route.ts";
import { POST as backupPost } from "../app/api/trace/backup/route.ts";
import { POST as recoveryPost } from "../app/api/trace/recovery/route.ts";
import { POST as restorePost } from "../app/api/trace/recovery/restore/route.ts";
import { POST as invitePost } from "../app/api/trace/admin-transfer/route.ts";
import { POST as transferPost } from "../app/api/trace/auth/transfer/route.ts";
import { D1Backup } from "../lib/trace/d1-backup.ts";
import { SchoolAuth } from "../lib/trace/auth.ts";
import { fixture } from "./trace-fixture.mjs";
import { d1Fixture } from "./trace-d1-fixture.mjs";
import { randomKey, hash } from "../lib/trace/crypto.ts";
import { driveFixture, syntheticToken, pdfBytes } from "./trace-drive-fixture.mjs";
import { checkSchoolArtifact } from "../scripts/check-school-artifact.mjs";
import { checkSettings } from "../scripts/check-school-settings.mjs";

const origin = "https://d1-preview.school.test";
async function setup(t) {
  const { db, store } = d1Fixture(t),
    f = await fixture(store),
    oldFetch = globalThis.fetch,
    oldEnv = { ...globalThis.__portalTestEnv };
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_AUTH_MODE: "google",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: f.secret,
    TRACE_GOOGLE_CLIENT_ID: "synthetic.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: randomKey(),
    TRACE_SCHOOL_STORAGE: "d1",
    TRACE_SCHOOL_STORAGE_ID: crypto.randomUUID(),
    TRACE_SCHOOL_DB: db,
  });
  // D1 metadata must not depend on any Google endpoint, credential or network.
  for (const k of Object.keys(globalThis.__portalTestEnv))
    if (k.startsWith("TRACE_DRIVE_") || k.startsWith("TRACE_SCHOOL_GOOGLE_"))
      delete globalThis.__portalTestEnv[k];
  globalThis.fetch = async () => {
    throw Error("Unexpected external connection in metadata test");
  };
  t.after(() => {
    globalThis.fetch = oldFetch;
    for (const k of Object.keys(globalThis.__portalTestEnv)) delete globalThis.__portalTestEnv[k];
    Object.assign(globalThis.__portalTestEnv, oldEnv);
  });
  function request(path = "/api/trace/school", token = f.adminToken, body) {
    return new Request(origin + path, {
      method: body ? "POST" : "GET",
      headers: { cookie: sessionCookie + "=" + token, origin, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  }
  return { ...f, db, request };
}
test("D1 school route reads and changes metadata with no Google storage configuration", async (t) => {
  const f = await setup(t);
  assert.equal(traceConfig().storage, "d1");
  const initial = await schoolGet(f.request());
  assert.equal(initial.status, 200);
  assert.equal((await initial.json()).viewer.role, "admin");
  const student = await f.register("synthetic-student");
  const response = await schoolPost(
    f.request("/api/trace/school", f.adminToken, {
      requestId: crypto.randomUUID(),
      action: "saveEntry",
      viewerId: f.admin.id,
      input: {
        studentId: student.student.id,
        revision: 0,
        kind: "feedback",
        title: "가상 피드백",
        body: "가상 자료의 검증 문장",
        year: 2026,
        sharedWith: [],
      },
    }),
  );
  assert.equal(response.status, 200);
  const read = await schoolGet(f.request("/api/trace/school?student=" + student.student.id));
  assert.equal(read.status, 200);
  assert.equal((await read.json()).document.entries.length, 1);
  const library = await libraryGet(f.request("/api/trace/library"));
  assert.equal(library.status, 200);
  assert.deepEqual((await library.json()).items, []);
});
test("D1 routes enforce teacher/student scope, graduation privacy and session revocation", async (t) => {
  const f = await setup(t),
    teacher = await f.register("synthetic-teacher", "teacher"),
    student = await f.register("synthetic-student"),
    other = await f.register("synthetic-other");
  await f.group([teacher], [student]);
  const pending = await f.auth.createPending(
    { sub: "synthetic-teacher-sub", email: teacher.account.email, hd: "goedu.kr" },
    "teacher",
  );
  const token = await f.auth.finish(pending, {
    key: teacher.key,
    schoolId: "test-school",
    schoolKey: f.issued.schoolKey,
  });
  const view = await schoolGet(f.request("/api/trace/school", token));
  assert.equal(view.status, 200);
  assert.deepEqual(
    (await view.json()).students.map((s) => s.id),
    [student.student.id],
  );
  assert.equal(
    (await schoolGet(f.request("/api/trace/school?student=" + other.student.id, token))).status,
    404,
  );
  assert.equal((await schoolGet(f.request("/api/trace/school?archive=true", token))).status, 403);
  const studentPending = await f.auth.createPending(
    { sub: "synthetic-student-sub", email: student.account.email },
    "student",
  );
  const studentToken = await f.auth.finish(studentPending, {
    key: student.key,
    name: student.account.name,
    number: student.student.number,
    birthDate: "2010-01-02",
  });
  assert.equal(
    (await schoolGet(f.request("/api/trace/school?student=" + other.student.id, studentToken)))
      .status,
    404,
  );
  const closed = await logout(f.request("/api/trace/auth/logout", token, {}));
  assert.equal(closed.status, 200);
  assert.equal((await closed.json()).revocationConfirmed, true);
  assert.equal((await schoolGet(f.request("/api/trace/school", token))).status, 401);
});

test("D1 routes transfer the sole administrator to a synthetic Gmail account and demote the education account", async (t) => {
  const f = await setup(t),
    identity = { email: "synthetic-next-admin@gmail.com", sub: "synthetic-next-admin-sub" };
  const invitation = await invitePost(
    f.request("/api/trace/admin-transfer", f.adminToken, {
      action: "create",
      requestId: crypto.randomUUID(),
      email: identity.email,
      name: "가상 관리자",
    }),
  );
  assert.equal(invitation.status, 200);
  const issued = await invitation.json();
  const pending = await f.auth.createPending(identity, "teacher");
  const accepted = await transferPost(
    new Request(origin + "/api/trace/auth/transfer", {
      method: "POST",
      headers: {
        origin,
        cookie: pendingCookie + "=" + pending,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ key: issued.issuedKey }),
    }),
  );
  assert.equal(accepted.status, 200);
  const token = accepted.headers
    .getSetCookie()
    .find((c) => c.startsWith(sessionCookie + "="))
    .split(";")[0]
    .slice(sessionCookie.length + 1);
  const view = await (await schoolGet(f.request("/api/trace/school", token))).json();
  assert.equal(view.viewer.email, identity.email);
  assert.equal(view.viewer.role, "admin");
  assert.equal((await schoolGet(f.request("/api/trace/school", f.adminToken))).status, 401);
  const teacherPending = await f.auth.createPending(f.adminIdentity, "teacher"),
    teacherToken = await f.auth.finish(teacherPending, { key: f.issued.issuedKey });
  assert.equal((await f.auth.session(teacherToken)).role, "teacher");
  assert.equal(
    (await schoolGet(f.request("/api/trace/school?archive=true", teacherToken))).status,
    403,
  );
  const directory = (await f.store.get("directory")).value;
  assert.equal(directory.members.filter((m) => m.active && m.role === "admin").length, 1);
});
test("D1 misconfiguration never falls back to the Google bridge", async (t) => {
  await setup(t);
  delete globalThis.__portalTestEnv.TRACE_SCHOOL_DB;
  assert.throws(
    () => context(),
    (e) => e.status === 503,
  );
  globalThis.__portalTestEnv.TRACE_SCHOOL_STORAGE = "unrecognized";
  assert.throws(
    () => traceConfig(),
    (e) => e.status === 503,
  );
});
test("D1 library route never exposes an unpublished source ID in its page cursor", async (t) => {
  const f = await setup(t);
  for (let offset = 0; offset < 501; offset += 100)
    await f.store.commit({
      id: crypto.randomUUID(),
      changes: Array.from({ length: Math.min(100, 501 - offset) }, (_, i) => {
        const id = "unpublished-source-" + String(i + offset).padStart(4, "0");
        return {
          key: "library/" + id,
          revision: 0,
          value: { id, latest: 0, published: false, audience: "school" },
        };
      }),
    });
  const response = await libraryGet(f.request("/api/trace/library?perspective=student"));
  assert.equal(response.status, 200);
  const page = await response.json();
  assert.deepEqual(page.items, []);
  assert.equal(typeof page.nextCursor, "string");
  assert.equal(JSON.stringify(page).includes("unpublished-source"), false);
  const next = await libraryGet(
    f.request(
      "/api/trace/library?" +
        new URLSearchParams({ perspective: "student", cursor: page.nextCursor }),
    ),
  );
  assert.equal(next.status, 200);
  assert.deepEqual((await next.json()).items, []);
  assert.equal(
    (
      await libraryGet(
        f.request(
          "/api/trace/library?" +
            new URLSearchParams({ perspective: "student", cursor: page.nextCursor, q: "changed" }),
        ),
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await libraryGet(
        f.request(
          "/api/trace/library?" +
            new URLSearchParams({
              perspective: "student",
              cursor: "library/unpublished-source-0499",
            }),
        ),
      )
    ).status,
    400,
  );
});
test("D1 preview artifact allows exactly the isolated local binding and no secrets", () => {
  const config = {
    name: "researchtrace-school-d1-preview",
    vars: { TRACE_AUTH_MODE: "google", TRACE_SCHOOL_STORAGE: "d1" },
    d1_databases: [
      {
        binding: "TRACE_SCHOOL_DB",
        database_name: "trace-school-local",
        database_id: "00000000-0000-4000-8000-000000000001",
      },
    ],
    main: "index.js",
    assets: { directory: "../client" },
  };
  assert.deepEqual(checkSchoolArtifact(config), []);
  for (const bad of [
    { name: "researchtrace-school" },
    { d1_databases: [] },
    { d1_databases: [{ ...config.d1_databases[0], database_id: crypto.randomUUID() }] },
    { vars: { ...config.vars, TRACE_DRIVE_REFRESH_TOKEN: "private" } },
  ])
    assert.ok(checkSchoolArtifact({ ...config, ...bad }).length);
});
test("D1 offline preflight requires independent backup credentials and direct private folders", () => {
  const settings = {
    TRACE_AUTH_MODE: "google",
    TRACE_SCHOOL_STORAGE: "d1",
    TRACE_PUBLIC_ORIGIN: origin,
    TRACE_AUTH_SECRET: randomKey(),
    TRACE_ADMIN_RECOVERY_KEY: randomKey(),
    TRACE_BACKUP_SECRET: randomKey(),
    TRACE_SCHOOL_STORAGE_ID: crypto.randomUUID(),
    TRACE_GOOGLE_CLIENT_ID: "synthetic.apps.googleusercontent.com",
    TRACE_GOOGLE_CLIENT_SECRET: randomKey(),
    TRACE_DRIVE_CLIENT_ID: "synthetic-owner.apps.googleusercontent.com",
    TRACE_DRIVE_CLIENT_SECRET: randomKey(),
    TRACE_DRIVE_REFRESH_TOKEN: randomKey(),
    TRACE_DRIVE_OWNER_EMAIL: "owner@school.test",
    ...Object.fromEntries(
      ["ROOT", "RECORDS", "REFERENCES", "RESULTS", "BACKUPS"].map((k) => [
        "TRACE_DRIVE_" + k,
        crypto.randomUUID(),
      ]),
    ),
  };
  assert.deepEqual(checkSettings(settings, { phase: "after-bootstrap" }), []);
  for (const bad of [
    { TRACE_BACKUP_SECRET: settings.TRACE_AUTH_SECRET },
    { TRACE_DRIVE_REFRESH_TOKEN: "" },
    { TRACE_DRIVE_RECORDS: settings.TRACE_DRIVE_ROOT },
    { TRACE_SCHOOL_GOOGLE_SECRET: randomKey() },
  ])
    assert.ok(checkSettings({ ...settings, ...bad }, { phase: "after-bootstrap" }).length);
});

test("actual D1 API routes connect 15MB Drive records, reviewed publication, binary download and withdrawal", async (t) => {
  const f = await setup(t),
    d = driveFixture(),
    student = await f.register("synthetic-api-student");
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_DRIVE_CLIENT_ID: "owner-synthetic.apps.googleusercontent.com",
    TRACE_DRIVE_CLIENT_SECRET: randomKey(),
    TRACE_DRIVE_REFRESH_TOKEN: randomKey(),
    TRACE_DRIVE_OWNER_EMAIL: d.config.ownerEmail,
    ...Object.fromEntries(
      ["root", "records", "references", "results", "backups"].map((k) => [
        "TRACE_DRIVE_" + k.toUpperCase(),
        d.config[k],
      ]),
    ),
  });
  globalThis.fetch = (url, init) =>
    String(url) === "https://oauth2.googleapis.com/token"
      ? Promise.resolve(
          Response.json({ access_token: syntheticToken, token_type: "Bearer", expires_in: 3600 }),
        )
      : d.fetcher(url, init);
  const bytes = new Uint8Array(15_000_000).fill(32);
  bytes.set(pdfBytes);
  const expected = await hash(bytes),
    requestId = crypto.randomUUID();
  let from = d.requests.length;
  const upload = await filesPost(
    new Request(
      origin +
        "/api/trace/files?" +
        new URLSearchParams({
          requestId,
          student: student.student.id,
          year: "2026",
          name: "합성-15MB.pdf",
        }),
      {
        method: "POST",
        headers: {
          origin,
          cookie: sessionCookie + "=" + f.adminToken,
          "Content-Type": "application/pdf",
        },
        body: bytes,
      },
    ),
  );
  assert.equal(upload.status, 200);
  assert.ok(d.requests.length - from <= 40);
  const read = await filesGet(
    f.request(
      "/api/trace/files?" + new URLSearchParams({ student: student.student.id, id: requestId }),
    ),
  );
  assert.equal(read.status, 200);
  assert.equal(read.headers.get("Cache-Control"), "private, no-store");
  assert.equal(await hash(new Uint8Array(await read.arrayBuffer())), expected);
  d.add("synthetic-admission-15mb", d.config.references, bytes, { name: "가상-모집요강.pdf" });
  const scanId = crypto.randomUUID();
  assert.equal(
    (
      await libraryPost(
        f.request("/api/trace/library", f.adminToken, { action: "scan-start", id: scanId }),
      )
    ).status,
    200,
  );
  let scan;
  for (let i = 0; i < 10; i++) {
    from = d.requests.length;
    const r = await libraryPost(
      f.request("/api/trace/library", f.adminToken, { action: "scan-step", id: scanId }),
    );
    assert.equal(r.status, 200);
    scan = await r.json();
    assert.ok(d.requests.length - from <= 40);
    if (scan.status === "complete") break;
  }
  assert.equal(scan.status, "complete");
  let page = await (await libraryGet(f.request("/api/trace/library"))).json();
  const item = page.items.find((x) => x.id === "synthetic-admission-15mb");
  assert.ok(item);
  assert.equal(item.published, false);
  const preview = await (
    await libraryGet(f.request("/api/trace/library?perspective=student"))
  ).json();
  assert.deepEqual(preview.items, []);
  from = d.requests.length;
  const published = await libraryPost(
    f.request("/api/trace/library", f.adminToken, {
      action: "publish",
      id: item.id,
      requestId: crypto.randomUUID(),
      revision: item.revision,
      fingerprint: item.fingerprint,
      title: "가상 모집요강",
      university: "가상 대학교",
      category: "모집요강",
      admissionYear: 2027,
      sourceUrl: "https://university.example.test/admission",
      checkedAt: "2026-09-20",
      notes: "합성 검증 자료",
      audience: "school",
    }),
  );
  assert.equal(published.status, 200);
  assert.ok(d.requests.length - from <= 40);
  assert.equal((await published.json()).number, 1);
  const publishedBytes = await libraryGet(
    f.request(
      "/api/trace/library?" +
        new URLSearchParams({ action: "file", id: item.id, number: "1", perspective: "student" }),
    ),
  );
  assert.equal(publishedBytes.status, 200);
  assert.equal(publishedBytes.headers.get("Content-Type"), "application/pdf");
  assert.equal(await hash(new Uint8Array(await publishedBytes.arrayBuffer())), expected);
  page = await (await libraryGet(f.request("/api/trace/library"))).json();
  const fresh = page.items.find((x) => x.id === item.id);
  assert.equal(
    (
      await libraryPost(
        f.request("/api/trace/library", f.adminToken, {
          action: "withdraw",
          id: item.id,
          revision: fresh.revision,
          requestId: crypto.randomUUID(),
        }),
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await libraryGet(
        f.request(
          "/api/trace/library?" +
            new URLSearchParams({
              action: "file",
              id: item.id,
              number: "1",
              perspective: "student",
            }),
        ),
      )
    ).status,
    404,
  );
});

test("D1 backup and encrypted auth recovery routes restore a separate login without changing the active school", async (t) => {
  const f = await setup(t),
    d = driveFixture(),
    backupSecret = randomKey(),
    recoveryKey = randomKey(),
    jobId = crypto.randomUUID();
  const s = await f.register("synthetic-backup-student");
  await f.write(f.admin, s, "feedback");
  Object.assign(globalThis.__portalTestEnv, {
    TRACE_BACKUP_SECRET: backupSecret,
    TRACE_DRIVE_CLIENT_ID: "owner-synthetic.apps.googleusercontent.com",
    TRACE_DRIVE_CLIENT_SECRET: randomKey(),
    TRACE_DRIVE_REFRESH_TOKEN: randomKey(),
    TRACE_DRIVE_OWNER_EMAIL: d.config.ownerEmail,
    ...Object.fromEntries(
      ["root", "records", "references", "results", "backups"].map((k) => [
        "TRACE_DRIVE_" + k.toUpperCase(),
        d.config[k],
      ]),
    ),
  });
  globalThis.fetch = (url, init) =>
    String(url) === "https://oauth2.googleapis.com/token"
      ? Promise.resolve(
          Response.json({ access_token: syntheticToken, token_type: "Bearer", expires_in: 3600 }),
        )
      : d.fetcher(url, init);
  const bytes = new Uint8Array(15_000_000).fill(32);
  bytes.set(pdfBytes);
  const fileId = crypto.randomUUID();
  await context().service.attach(
    f.admin.id,
    fileId,
    s.student.id,
    2026,
    "가상-백업.pdf",
    bytes,
    "application/pdf",
  );
  await f.service.write(f.admin.id, crypto.randomUUID(), "maintenance", { enabled: true });
  async function backup(action) {
    const from = d.requests.length,
      r = await backupPost(f.request("/api/trace/backup", f.adminToken, { action, id: jobId }));
    assert.equal(r.status, 200);
    assert.ok(d.requests.length - from <= 40);
    return r.json();
  }
  await backup("start");
  let job;
  for (let i = 0; i < 100; i++) {
    job = await backup("step");
    if (job.status === "complete") break;
  }
  assert.equal(job.status, "complete");
  assert.ok(job.manifest);
  for (let i = 0; i < 100; i++) {
    job = await backup("rehearse");
    if (job.rehearsalStatus === "complete") break;
  }
  assert.equal(job.rehearsalStatus, "complete");
  const parts = [];
  let cursor = 2,
    directoryRevision;
  while (cursor !== null) {
    const r = await recoveryPost(
      f.request("/api/trace/recovery", f.adminToken, {
        key: recoveryKey,
        cursor,
        directoryRevision,
      }),
    );
    assert.equal(r.status, 200);
    const v = await r.json();
    parts.push(v.envelope);
    cursor = v.nextCursor;
    directoryRevision = v.directoryRevision;
  }
  const restored = await restorePost(
    f.request("/api/trace/recovery/restore", f.adminToken, {
      id: jobId,
      key: recoveryKey,
      page: 0,
      parts,
    }),
  );
  assert.equal(restored.status, 200);
  assert.deepEqual(await restored.json(), {
    restored: true,
    complete: true,
    productionChanged: false,
  });
  const current = await f.auth.session(f.adminToken);
  assert.equal(current.credentialVersion, 1);
  const service = new D1Backup(context().store, () => d.drive, {
      storageId: traceConfig().storageId,
      authSecret: f.secret,
      backupSecret,
    }),
    candidate = service.candidate(jobId),
    auth = new SchoolAuth(candidate, f.secret);
  await assert.rejects(
    () => auth.session(f.adminToken),
    (e) => e.status === 401,
  );
  const pending = await auth.createPending(f.adminIdentity, "teacher"),
    token = await auth.finish(pending, { key: f.issued.issuedKey });
  assert.equal((await auth.session(token)).role, "admin");
  assert.equal((await auth.session(token)).credentialVersion, 2);
  assert.equal(await hash(await candidate.getBlob(fileId)), await hash(bytes));
  assert.equal((await f.store.get("directory")).value.maintenance, true);
});
